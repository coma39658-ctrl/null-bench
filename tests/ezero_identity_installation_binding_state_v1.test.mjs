import test from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign, webcrypto } from "node:crypto";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { canonicalBindingV1 } from "../signaling/cloudflare/src/identity_installation_binding_v1.mjs";
import {
  issueIdentityInstallationBindingChallenge,
  completeIdentityInstallationBinding,
  resolveActiveIdentityInstallationBinding,
  pruneExpiredIdentityInstallationBindingChallenges
} from "../signaling/cloudflare/src/identity_installation_binding_state_v1.mjs";

const NOW = 1795800000000;
const trustedFriendsProducerSource = await readFile(new URL("../js/ezero_connect_trust_v1.js", import.meta.url), "utf8");
const installationId = "A".repeat(32);
const relationshipId = "b".repeat(64);
const b64 = value => Buffer.from(value).toString("base64url");
const spkiBytes = pair => pair.publicKey.export({ type: "spki", format: "der" });
const spki = pair => b64(spkiBytes(pair));
const identity = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const installation = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const identityFingerprint = createHash("sha256").update(spkiBytes(identity)).digest("hex")
  .toUpperCase().match(/.{2}/g).join(":");
const installationFingerprint = createHash("sha256").update(spkiBytes(installation)).digest("hex");
const rootFingerprint = identityFingerprint.replaceAll(":", "").toLowerCase();
const signP1363 = (pair, bytes) => b64(sign("sha256", Buffer.from(bytes), {
  key: pair.privateKey, dsaEncoding: "ieee-p1363"
}));
class MemoryStorage {
  values = new Map();
  async put(key, value) { this.values.set(key, structuredClone(value)); }
  async get(key) { return structuredClone(this.values.get(key)); }
  async delete(key) { return this.values.delete(key); }
  async list({ prefix = "", limit = 100 } = {}) {
    return new Map([...this.values.entries()].filter(([key]) => key.startsWith(prefix)).slice(0, limit)
      .map(([key, value]) => [key, structuredClone(value)]));
  }
  transactionSync(callback) {
    const tx = {
      get: key => structuredClone(this.values.get(key)),
      put: (key, value) => this.values.set(key, structuredClone(value)),
      delete: key => this.values.delete(key)
    };
    return callback(tx);
  }
}
function makeEnv({ friendshipActive = true, installationActive = true, rootActive = true,
  enrollmentRootFingerprint = rootFingerprint } = {}) {
  const calls = [];
  return {
    calls,
    FRIENDSHIP_REGISTRY: {
      async fetch(url, init) {
        const body = JSON.parse(init.body);
        calls.push({ url, body });
        return new Response(JSON.stringify({
          active: friendshipActive,
          relationshipId: body.relationshipId,
          identityFingerprint: body.identityFingerprint,
          identitySpki: spki(identity)
        }), { status: 200 });
      }
    },
    ENROLLMENT_REGISTRY: {
      async fetch(url, init) {
        const body = JSON.parse(init.body);
        calls.push({ url, body });
        return new Response(JSON.stringify({
          active: installationActive,
          rootActive,
          rootFingerprint: enrollmentRootFingerprint,
          installationId: body.installationId,
          installationFingerprint: body.installationFingerprint,
          installationSpki: spki(installation)
        }), { status: 200 });
      }
    }
  };
}
const input = {
  relationshipId, identityFingerprint, installationId, installationFingerprint
};
async function fixture(options = {}) {
  const storage = new MemoryStorage();
  const env = makeEnv(options);
  const { statement } = await issueIdentityInstallationBindingChallenge({
    env, storage, request: input, now: NOW
  });
  const bytes = canonicalBindingV1(statement);
  return {
    env, storage, statement,
    identitySignature: signP1363(identity, bytes),
    installationSignature: signP1363(installation, bytes)
  };
}

test("issues a 60-second challenge only after authoritative friendship and enrolled-device checks", async () => {
  const storage = new MemoryStorage(), env = makeEnv();
  const result = await issueIdentityInstallationBindingChallenge({
    env, storage, request: input, now: NOW
  });
  assert.equal(result.statement.expiresAt, String(NOW + 60_000));
  assert.equal(result.statement.relationshipId, relationshipId);
  assert.equal(env.calls.length, 2);
  assert.equal(env.calls[0].url, "https://friendship-registry.internal/v1/bindings/resolve-participant");
  assert.equal(env.calls[1].url, "https://enrollment-registry.internal/internal/v1/installations/resolve");
  assert.equal(Object.keys(result.statement).includes("identitySpki"), false);
  assert.equal(Object.keys(result.statement).includes("fcmToken"), false);
  assert.equal([...storage.values.keys()].filter(key => key.startsWith("binding-challenge:")).length, 1);
});

test("rejects non-canonical server installation ID lengths before registry access", async () => {
  for (const installationId of ["A".repeat(31), "A".repeat(33)]) {
    await assert.rejects(() => issueIdentityInstallationBindingChallenge({
      env: makeEnv(), storage: new MemoryStorage(),
      request: { ...input, installationId }, now: NOW
    }), /BINDING_REQUEST_INVALID/);
  }
});

test("fails closed when either authoritative registry is missing or rejects the binding", async () => {
  const storage = new MemoryStorage();
  await assert.rejects(() => issueIdentityInstallationBindingChallenge({
    env: {}, storage, request: input, now: NOW
  }), /BINDING_FRIENDSHIP_REGISTRY_UNAVAILABLE/);
  await assert.rejects(() => issueIdentityInstallationBindingChallenge({
    env: makeEnv({ friendshipActive: false }), storage: new MemoryStorage(),
    request: input, now: NOW
  }), /BINDING_FRIENDSHIP_NOT_ACTIVE/);
  await assert.rejects(() => issueIdentityInstallationBindingChallenge({
    env: makeEnv({ installationActive: false }), storage: new MemoryStorage(),
    request: input, now: NOW
  }), /BINDING_INSTALLATION_NOT_ACTIVE/);
  await assert.rejects(() => issueIdentityInstallationBindingChallenge({
    env: makeEnv({ rootActive: false }), storage: new MemoryStorage(),
    request: input, now: NOW
  }), /BINDING_INSTALLATION_NOT_ACTIVE/);
  await assert.rejects(() => issueIdentityInstallationBindingChallenge({
    env: makeEnv({ enrollmentRootFingerprint: "c".repeat(64) }), storage: new MemoryStorage(),
    request: input, now: NOW
  }), /BINDING_INSTALLATION_NOT_ACTIVE/);
});

test("unverified requests cannot consume a saved identity's challenge rate limit", async () => {
  const storage = new MemoryStorage();
  await assert.rejects(() => issueIdentityInstallationBindingChallenge({
    env: makeEnv({ friendshipActive: false }), storage, request: input, now: NOW
  }), /BINDING_FRIENDSHIP_NOT_ACTIVE/);
  assert.equal(storage.values.has("binding-challenge-rate:" + identityFingerprint), false);

  const env = makeEnv();
  for (let i = 0; i < 5; i++) {
    await issueIdentityInstallationBindingChallenge({
      env, storage, request: input, now: NOW + i
    });
  }
  await assert.rejects(() => issueIdentityInstallationBindingChallenge({
    env, storage, request: input, now: NOW + 5
  }), /BINDING_CHALLENGE_RATE_LIMITED/);
});

test("requires exact request schema and rejects IDs that are not the saved-friend SHA-256 format", async () => {
  await assert.rejects(() => issueIdentityInstallationBindingChallenge({
    env: makeEnv(), storage: new MemoryStorage(),
    request: { ...input, extra: true }, now: NOW
  }), /BINDING_REQUEST_INVALID/);
  await assert.rejects(() => issueIdentityInstallationBindingChallenge({
    env: makeEnv(), storage: new MemoryStorage(),
    request: { ...input, relationshipId: "relationship_1234567890" }, now: NOW
  }), /BINDING_REQUEST_INVALID/);
});

test("valid dual signatures atomically create a minimal active binding record", async () => {
  const f = await fixture();
  const result = await completeIdentityInstallationBinding({
    env: f.env, storage: f.storage,
    request: {
      statement: f.statement,
      identitySignature: f.identitySignature,
      installationSignature: f.installationSignature
    },
    now: NOW + 1000
  });
  assert.equal(result.ok, true);
  assert.equal(result.status, "ACTIVE");
  const records = [...f.storage.values.entries()].filter(([key]) =>
    key.startsWith("identity-installation-binding:"));
  assert.equal(records.length, 1);
  const record = records[0][1];
  assert.equal(record.relationshipId, relationshipId);
  assert.equal(record.identityFingerprint, identityFingerprint);
  assert.equal(record.installationId, installationId);
  assert.equal(record.installationFingerprint, installationFingerprint);
  assert.equal(record.status, "ACTIVE");
  assert.equal("identitySignature" in record, false);
  assert.equal("installationSignature" in record, false);
  assert.equal("identitySpki" in record, false);
  assert.equal("installationSpki" in record, false);
  assert.equal("fcmToken" in record, false);
});

test("consumes challenge on first completion and rejects replay", async () => {
  const f = await fixture();
  const request = {
    statement: f.statement,
    identitySignature: f.identitySignature,
    installationSignature: f.installationSignature
  };
  await completeIdentityInstallationBinding({
    env: f.env, storage: f.storage, request, now: NOW + 1000
  });
  await assert.rejects(() => completeIdentityInstallationBinding({
    env: f.env, storage: f.storage, request, now: NOW + 1000
  }), /BINDING_CHALLENGE_UNKNOWN_USED_OR_MISMATCHED/);
});

test("concurrent completions cannot both consume one challenge", async () => {
  const f = await fixture();
  const request = {
    statement: f.statement,
    identitySignature: f.identitySignature,
    installationSignature: f.installationSignature
  };
  const results = await Promise.allSettled([
    completeIdentityInstallationBinding({ env: f.env, storage: f.storage, request, now: NOW + 1000 }),
    completeIdentityInstallationBinding({ env: f.env, storage: f.storage, request, now: NOW + 1000 })
  ]);
  assert.equal(results.filter(x => x.status === "fulfilled").length, 1);
  assert.equal(results.filter(x => x.status === "rejected").length, 1);
});

test("invalid signature consumes the challenge and cannot be retried with a different proof", async () => {
  const f = await fixture();
  const request = {
    statement: f.statement,
    identitySignature: "A".repeat(86),
    installationSignature: f.installationSignature
  };
  await assert.rejects(() => completeIdentityInstallationBinding({
    env: f.env, storage: f.storage, request, now: NOW + 1000
  }), /IDENTITY_SIGNATURE_INVALID/);
  await assert.rejects(() => completeIdentityInstallationBinding({
    env: f.env, storage: f.storage,
    request: { ...request, identitySignature: f.identitySignature },
    now: NOW + 1000
  }), /BINDING_CHALLENGE_UNKNOWN_USED_OR_MISMATCHED/);
});

test("a different statement cannot borrow a valid challenge", async () => {
  const f = await fixture();
  const altered = { ...f.statement, installationFingerprint: "c".repeat(64) };
  await assert.rejects(() => completeIdentityInstallationBinding({
    env: f.env, storage: f.storage,
    request: {
      statement: altered,
      identitySignature: f.identitySignature,
      installationSignature: f.installationSignature
    },
    now: NOW + 1000
  }), /BINDING_CHALLENGE_UNKNOWN_USED_OR_MISMATCHED/);
});

test("V1 relationship IDs are produced by the actual Trusted Friends transcript builder", async () => {
  const context = {
    crypto: webcrypto, TextEncoder, TextDecoder, Uint8Array, btoa, atob
  };
  runInNewContext(trustedFriendsProducerSource, context);
  const inviter = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const responder = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const inviterSpki = spkiBytes(inviter);
  const responderSpki = spkiBytes(responder);
  const fingerprint = bytes => createHash("sha256").update(bytes).digest("hex")
    .toUpperCase().match(/.{2}/g).join(":");
  const invite = {
    inviterFingerprint: fingerprint(inviterSpki),
    inviterPublicKeySpki: b64(inviterSpki),
    roomId: "R".repeat(32),
    nonce: "N".repeat(32),
    issuedAt: NOW - 20_000,
    expiresAt: NOW + 10_000
  };
  const responderIdentity = {
    fingerprint: fingerprint(responderSpki),
    publicKeySpki: b64(responderSpki)
  };
  const first = await context.EZERO_CONNECT_TRUST.buildTranscript(invite, responderIdentity, NOW);
  const second = await context.EZERO_CONNECT_TRUST.buildTranscript(invite, responderIdentity, NOW);
  assert.match(first.relationshipId, /^[a-f0-9]{64}$/);
  assert.equal(first.relationshipId, second.relationshipId);
  assert.equal(first.transcript.protocol, "E-ZERO-TRUST-1");
  assert.equal(first.transcript.purpose, "mutual-contact-save");
  assert.equal(first.transcript.participants.length, 2);
  assert.equal(first.transcript.participants[0].fingerprint < first.transcript.participants[1].fingerprint, true);
  assert.match(trustedFriendsProducerSource, /protocol: "E-ZERO-TRUST-2"/);
  assert.match(trustedFriendsProducerSource, /const relationshipId = await hashHex\(new TextEncoder\(\)\.encode\(stableCanonical\(transcript\)\)\)/);
});

test("bounded cleanup deletes expired uncompleted challenges but preserves live challenges", async () => {
  const storage = new MemoryStorage();
  await storage.put("binding-challenge:expired-a", {
    state: "ISSUED", issuedAt: NOW - 120_000,
    statement: { expiresAt: String(NOW - 60_000) }
  });
  await storage.put("binding-challenge:expired-b", {
    state: "ISSUED", issuedAt: NOW - 90_000,
    statement: { expiresAt: String(NOW - 1) }
  });
  await storage.put("binding-challenge:live", {
    state: "ISSUED", issuedAt: NOW - 10_000,
    statement: { expiresAt: String(NOW + 50_000) }
  });
  const result = await pruneExpiredIdentityInstallationBindingChallenges({ storage, now: NOW, limit: 2 });
  assert.equal(result.scanned, 2);
  assert.equal(result.deleted, 2);
  assert.equal(await storage.get("binding-challenge:expired-a"), undefined);
  assert.equal(await storage.get("binding-challenge:expired-b"), undefined);
  assert.ok(await storage.get("binding-challenge:live"));
});

test("cleanup caps each scan at 100 records", async () => {
  const storage = new MemoryStorage();
  const result = await pruneExpiredIdentityInstallationBindingChallenges({
    storage: { ...storage, list: async args => {
      assert.equal(args.limit, 100);
      return new Map();
    }, delete: async () => true }, now: NOW, limit: 1000
  });
  assert.equal(result.deleted, 0);
});

test("V2 relationship IDs are produced by the actual Trusted Friends saveVerifiedPeer function", async () => {
  const stores = new Map();
  const makeRequest = () => ({ result: undefined, onsuccess: null, onerror: null });
  const indexedDB = {
    open(name, version) {
      const request = makeRequest();
      const db = {
        objectStoreNames: { contains: key => stores.has(key) },
        createObjectStore(key) { stores.set(key, new Map()); },
        transaction(storeName) {
          const tx = { oncomplete: null, onerror: null, onabort: null, pending: 0, finished: false };
          const finish = () => {
            if (!tx.pending && !tx.finished) {
              tx.finished = true;
              queueMicrotask(() => tx.oncomplete?.());
            }
          };
          tx.objectStore = key => {
            const records = stores.get(key);
            return {
              get(id) {
                const req = makeRequest();
                tx.pending++;
                queueMicrotask(() => {
                  req.result = records.get(id);
                  req.onsuccess?.();
                  tx.pending--;
                  finish();
                });
                return req;
              },
              getAll() {
                const req = makeRequest();
                tx.pending++;
                queueMicrotask(() => {
                  req.result = [...records.values()];
                  req.onsuccess?.();
                  tx.pending--;
                  finish();
                });
                return req;
              },
              put(value) {
                const req = makeRequest();
                tx.pending++;
                queueMicrotask(() => {
                  records.set(value.relationshipId ?? value.id, value);
                  req.result = value.relationshipId ?? value.id;
                  req.onsuccess?.();
                  tx.pending--;
                  finish();
                });
                return req;
              }
            };
          };
          return tx;
        },
        close() {}
      };
      queueMicrotask(() => {
        request.result = db;
        request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    }
  };
  const context = {
    crypto: webcrypto, TextEncoder, TextDecoder, Uint8Array, btoa, atob,
    indexedDB, isSecureContext: true, location: { origin: "https://coma39658-ctrl.github.io" },
    queueMicrotask
  };
  runInNewContext(trustedFriendsProducerSource, context);

  const localPair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const peerPair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const localSpki = spkiBytes(localPair);
  const peerSpki = spkiBytes(peerPair);
  const fingerprint = bytes => createHash("sha256").update(bytes).digest("hex")
    .toUpperCase().match(/.{2}/g).join(":");
  const local = { fingerprint: fingerprint(localSpki), publicKeySpki: b64(localSpki) };
  const peer = { fingerprint: fingerprint(peerSpki), publicKeySpki: b64(peerSpki) };
  const intoContext = value => runInNewContext(
    "JSON.parse(" + JSON.stringify(JSON.stringify(value)) + ")", context
  );
  const localInContext = intoContext(local);
  context.EZERO_CONNECT_IDENTITY = {
    async getPublicIdentity() { return localInContext; }
  };
  const invitePayload = {
    origin: context.location.origin,
    roomId: "V".repeat(32),
    nonce: "W".repeat(32),
    issuedAt: NOW - 10_000,
    expiresAt: NOW + 60_000,
    inviterFingerprint: local.fingerprint,
    inviterPublicKeySpki: local.publicKeySpki
  };
  const proof = {
    challenge: b64(Buffer.from("C".repeat(32))),
    challengeExpiresAt: NOW + 30_000,
    fingerprint: peer.fingerprint,
    inviteNonce: invitePayload.nonce,
    origin: invitePayload.origin,
    protocol: "E-ZERO-SIGNAL-HELLO-1",
    publicKeySpki: peer.publicKeySpki,
    roomId: invitePayload.roomId,
    role: "guest",
    v: 1
  };
  const canonical = value => value === null || typeof value !== "object"
    ? JSON.stringify(value)
    : Array.isArray(value) ? "[" + value.map(canonical).join(",") + "]"
    : "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
  // Recreate the proof as a VM-realm plain object: production stableCanonical
  // intentionally rejects objects whose prototype belongs to another realm.
  context.__proofPayload = proof;
  const vmProof = runInNewContext("({...__proofPayload})", context);
  const signature = b64(sign("sha256", Buffer.from(canonical(proof)), {
    key: peerPair.privateKey, dsaEncoding: "ieee-p1363"
  }));
  const proofInContext = intoContext(proof);
  const args = {
    invitePayload, peerHandshake: { payload: proofInContext, signature },
    localRole: "host", peerFingerprint: peer.fingerprint,
    peerPublicKeySpki: peer.publicKeySpki, displayName: "V2 test peer"
  };

  const first = await context.EZERO_CONNECT_TRUST.saveVerifiedPeer(args);
  const participants = [local, peer].map(({ fingerprint: fp, publicKeySpki }) =>
    ({ fingerprint: fp, publicKeySpki }))
    .sort((a, b) => a.fingerprint < b.fingerprint ? -1 : a.fingerprint > b.fingerprint ? 1 : 0);
  const transcript = {
    v: 2, protocol: "E-ZERO-TRUST-2", purpose: "consented-invite-auto-save",
    origin: invitePayload.origin, roomId: invitePayload.roomId,
    inviteNonce: invitePayload.nonce, inviteIssuedAt: invitePayload.issuedAt,
    inviteExpiresAt: invitePayload.expiresAt,
    inviterFingerprint: local.fingerprint, participants
  };
  const expected = createHash("sha256").update(canonical(transcript), "utf8").digest("hex");
  assert.equal(first.relationshipId, expected);
  assert.match(first.relationshipId, /^[a-f0-9]{64}$/);
  assert.equal(first.remoteFingerprint, peer.fingerprint);
  assert.equal(first.status, "TRUSTED");

  const second = await context.EZERO_CONNECT_TRUST.saveVerifiedPeer(args);
  assert.equal(second.relationshipId, expected);
  assert.equal(second.status, "TRUSTED");
  assert.equal(second.alreadySaved, true);
});



test("resolves only one live installation bound to the exact saved-friend identity and relationship", async () => {
  const f = await fixture();
  await completeIdentityInstallationBinding({
    env: f.env, storage: f.storage,
    request: { statement: f.statement, identitySignature: f.identitySignature,
      installationSignature: f.installationSignature },
    now: NOW + 1000
  });
  const resolved = await resolveActiveIdentityInstallationBinding({
    env: f.env, storage: f.storage,
    request: { relationshipId, identityFingerprint }
  });
  assert.deepEqual(resolved, {
    active: true, relationshipId, identityFingerprint,
    installationId, installationFingerprint
  });
  await assert.rejects(() => resolveActiveIdentityInstallationBinding({
    env: f.env, storage: f.storage,
    request: { relationshipId: "c".repeat(64), identityFingerprint }
  }), /BINDING_INSTALLATION_NOT_FOUND/);
  await assert.rejects(() => resolveActiveIdentityInstallationBinding({
    env: makeEnv({ installationActive: false }), storage: f.storage,
    request: { relationshipId, identityFingerprint }
  }), /BINDING_INSTALLATION_NOT_ACTIVE/);
});

test("refuses ambiguous multiple Android installations instead of choosing one", async () => {
  const f = await fixture();
  await completeIdentityInstallationBinding({
    env: f.env, storage: f.storage,
    request: { statement: f.statement, identitySignature: f.identitySignature,
      installationSignature: f.installationSignature },
    now: NOW + 1000
  });
  const secondId = "B".repeat(32);
  const secondFp = "c".repeat(64);
  const secondBindingId = "d".repeat(64);
  await f.storage.put("identity-installation-binding:" + secondBindingId, {
    relationshipId, identityFingerprint, installationId: secondId,
    installationFingerprint: secondFp, status: "ACTIVE"
  });
  const indexKey = "identity-installation-binding-by-identity:" + identityFingerprint;
  await f.storage.put(indexKey, [ 
    ...(await f.storage.get(indexKey)), secondBindingId
  ]);
  await assert.rejects(() => resolveActiveIdentityInstallationBinding({
    env: f.env, storage: f.storage,
    request: { relationshipId, identityFingerprint }
  }), /BINDING_MULTIPLE_INSTALLATIONS_REQUIRE_SELECTION/);
});


test("limits each saved-friend identity to five binding challenges per ten-minute window", async () => {
  const storage = new MemoryStorage();
  const env = makeEnv();
  for (let i = 0; i < 5; i++) {
    await issueIdentityInstallationBindingChallenge({
      env, storage, request: input, now: NOW + i
    });
  }
  await assert.rejects(() => issueIdentityInstallationBindingChallenge({
    env, storage, request: input, now: NOW + 5
  }), /BINDING_CHALLENGE_RATE_LIMITED/);
  const afterWindow = await issueIdentityInstallationBindingChallenge({
    env, storage, request: input, now: NOW + 10 * 60_000
  });
  assert.ok(afterWindow.statement.challengeId);
});

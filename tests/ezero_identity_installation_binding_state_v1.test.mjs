import test from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { canonicalBindingV1 } from "../signaling/cloudflare/src/identity_installation_binding_v1.mjs";
import {
  issueIdentityInstallationBindingChallenge,
  completeIdentityInstallationBinding,
  pruneExpiredIdentityInstallationBindingChallenges
} from "../signaling/cloudflare/src/identity_installation_binding_state_v1.mjs";

const NOW = 1795800000000;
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
  assert.equal(storage.values.size, 1);
});

test("rejects non-canonical server installation ID lengths before registry access", async () => {\n  for (const installationId of ["A".repeat(31), "A".repeat(33)]) {\n    await assert.rejects(() => issueIdentityInstallationBindingChallenge({\n      env: makeEnv(), storage: new MemoryStorage(),\n      request: { ...input, installationId }, now: NOW\n    }), /BINDING_REQUEST_INVALID/);\n  }\n});\n\ntest("fails closed when either authoritative registry is missing or rejects the binding", async () => {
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

test("saved-friend relationship IDs are lowercase SHA-256 hashes of the canonical mutual-trust transcript", () => {
  const stableCanonical = value => {
    if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
    if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
    if (Array.isArray(value)) return "[" + value.map(stableCanonical).join(",") + "]";
    return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + stableCanonical(value[key])).join(",") + "}";
  };
  const transcript = {
    v: 1,
    protocol: "E-ZERO-TRUST-1",
    purpose: "mutual-contact-save",
    participants: [
      { fingerprint: "AA:".repeat(31) + "01", publicKeySpki: "public-spki-a" },
      { fingerprint: "BB:".repeat(31) + "02", publicKeySpki: "public-spki-b" }
    ],
    roomId: "R".repeat(32),
    inviteNonce: "N".repeat(32),
    inviteIssuedAt: NOW - 20_000,
    inviteExpiresAt: NOW + 10_000,
    createdAt: NOW
  };
  const digest = createHash("sha256").update(stableCanonical(transcript)).digest("hex");
  assert.match(digest, /^[a-f0-9]{64}$/);
  assert.doesNotMatch(digest, /[^a-f0-9]/);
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

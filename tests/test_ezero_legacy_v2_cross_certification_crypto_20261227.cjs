"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { webcrypto } = require("node:crypto");
const RegistryModule = require("../signaling/ezero-friendship-registry-v1/worker.mjs");
const { EzeroFriendshipRelationship } = RegistryModule;
const RegistryWorker = RegistryModule.default;

const subtle = webcrypto.subtle;
const b64u = bytes => Buffer.from(bytes).toString("base64url");
const hex = bytes => Buffer.from(bytes).toString("hex");
const canonical = value => {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
};
async function makeIdentity() {
  const legacyPair = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const v2Pair = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const legacySpki = b64u(await subtle.exportKey("spki", legacyPair.publicKey));
  const v2Spki = b64u(await subtle.exportKey("spki", v2Pair.publicKey));
  const legacyBytes = new Uint8Array(await subtle.digest("SHA-256", Buffer.from(legacySpki, "base64url")));
  const v2Bytes = new Uint8Array(await subtle.digest("SHA-256", Buffer.from(v2Spki, "base64url")));
  const legacyFingerprint = hex(legacyBytes);
  const v2Fingerprint = Array.from(v2Bytes, b => b.toString(16).padStart(2, "0").toUpperCase()).join(":");
  return { legacyPair, v2Pair, legacySpki, v2Spki, legacyFingerprint, v2Fingerprint };
}
async function sign(pair, statement) {
  return b64u(await subtle.sign({ name: "ECDSA", hash: "SHA-256" },
    pair.privateKey, new TextEncoder().encode(canonical(statement))));
}
async function fixture() {
  const identities = await Promise.all([makeIdentity(), makeIdentity()]);
  identities.sort((a, b) => a.legacyFingerprint.localeCompare(b.legacyFingerprint));
  const now = Date.now();
  const relationshipId = "a".repeat(64);
  const origin = "https://staging.example.test";
  const transcriptParticipants = identities.map(x => ({ fingerprint: x.v2Fingerprint, publicKeySpki: x.v2Spki }))
    .sort((a, b) => a.fingerprint.localeCompare(b.fingerprint));
  const statement = {
    protocol: "E-ZERO-LEGACY-V2-CROSS-CERTIFICATION-1",
    version: 1, origin, relationshipId, nonce: "b".repeat(32),
    issuedAt: now, expiresAt: now + 60_000,
    participants: identities.map(x => ({
      legacyFingerprint: x.legacyFingerprint,
      v2Fingerprint: x.v2Fingerprint,
      v2PublicKeySpki: x.v2Spki
    }))
  };
  const statementHash = hex(await subtle.digest("SHA-256", new TextEncoder().encode(canonical(statement))));
  const proofs = await Promise.all(identities.map(async identity => ({
    protocol: "E-ZERO-LEGACY-V2-CROSS-CERTIFICATION-PROOF-1",
    signerLegacyFingerprint: identity.legacyFingerprint,
    signerLegacyPublicKeySpki: identity.legacySpki,
    signerV2Fingerprint: identity.v2Fingerprint,
    statementHash,
    legacySignature: await sign(identity.legacyPair, statement),
    v2Signature: await sign(identity.v2Pair, statement)
  })));
  const record = {
    relationshipId, status: "ACTIVE",
    transcript: { origin, participants: transcriptParticipants }
  };
  const storage = {
    value: record,
    values: new Map(),
    async get(key) { return key === "relationship" ? this.value : this.values.get(key); },
    async put(key, value) {
      if (key === "relationship") this.value = value;
      else this.values.set(key, value);
    }
  };
  const ctx = { storage, blockConcurrencyWhile: fn => fn() };
  const pairObjects = new Map();
  const pairNamespace = {
    idFromName: name => name,
    get: id => {
      if (!pairObjects.has(id)) {
        const pairStorage = new Map();
        const pairCtx = {
          storage: {
            async get(key) { return pairStorage.get(key); },
            async put(key, value) { pairStorage.set(key, value); }
          },
          blockConcurrencyWhile: fn => fn()
        };
        pairObjects.set(id, new RegistryModule.EzeroLegacyFriendPair(pairCtx));
      }
      const instance = pairObjects.get(id);
      return { fetch: (url, init) => instance.fetch(url instanceof Request ? url : new Request(url, init)) };
    }
  };
  const env = { LEGACY_FRIEND_PAIRS: pairNamespace };
  const body = {
    protocol: "E-ZERO-LEGACY-V2-CROSS-CERTIFICATION-REGISTER-1",
    relationshipId, statement, proofs
  };
  const worker = new EzeroFriendshipRelationship(ctx, env);
  const send = payload => worker.fetch(new Request("https://relationship.internal/cross-certify", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload)
  }));
  return { worker, storage, body, identities, pairNamespace, send, sendPath: (payload, path) => worker.fetch(new Request("https://relationship.internal" + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) })) };
}

test("Registry accepts two valid Legacy and V2 signatures and stores the binding", async () => {
  const f = await fixture();
  const response = await f.send(f.body);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.status, "ACTIVE");
  assert.equal(f.storage.value.legacyBinding.participants.length, 2);
});

test("Registry rejects a tampered Legacy signature without storing a binding", async () => {
  const f = await fixture();
  f.body.proofs[0].legacySignature = f.body.proofs[0].legacySignature.replace(/^./, f.body.proofs[0].legacySignature[0] === "A" ? "B" : "A");
  const response = await f.send(f.body);
  assert.equal(response.status, 400);
  assert.equal(f.storage.value.legacyBinding, undefined);
});

test("Registry rejects a tampered V2 signature without storing a binding", async () => {
  const f = await fixture();
  f.body.proofs[1].v2Signature = f.body.proofs[1].v2Signature.replace(/^./, f.body.proofs[1].v2Signature[0] === "A" ? "B" : "A");
  const response = await f.send(f.body);
  assert.equal(response.status, 400);
  assert.equal(f.storage.value.legacyBinding, undefined);
});

test("Registry rejects proof sets that omit one participant", async () => {
  const f = await fixture();
  f.body.proofs.pop();
  const response = await f.send(f.body);
  assert.equal(response.status, 400);
  assert.equal(f.storage.value.legacyBinding, undefined);
});

test("Registry rejects a statement bound to a different origin", async () => {
  const f = await fixture();
  f.body.statement.origin = "https://attacker.example.test";
  const response = await f.send(f.body);
  assert.equal(response.status, 400);
  assert.equal(f.storage.value.legacyBinding, undefined);
});

test("Registry rejects two Legacy participants mapped to the same V2 identity", async () => {
  const f = await fixture();
  const shared = f.identities[0];
  f.body.statement.participants[1].v2Fingerprint = shared.v2Fingerprint;
  f.body.statement.participants[1].v2PublicKeySpki = shared.v2Spki;
  const statementBytes = new TextEncoder().encode(canonical(f.body.statement));
  const statementHash = hex(await subtle.digest("SHA-256", statementBytes));
  for (let i = 0; i < f.body.proofs.length; i++) {
    const identity = f.identities[i];
    f.body.proofs[i].signerV2Fingerprint = shared.v2Fingerprint;
    f.body.proofs[i].statementHash = statementHash;
    f.body.proofs[i].legacySignature = await sign(identity.legacyPair, f.body.statement);
    f.body.proofs[i].v2Signature = await sign(shared.v2Pair, f.body.statement);
  }
  const response = await f.send(f.body);
  assert.equal(response.status, 400);
  assert.equal(f.storage.value.legacyBinding, undefined);
});


async function sendPublic(f, payload, origin = f.body.statement.origin, method = "POST", path = "/v1/relationships/cross-certify") {
  const headers = { "Content-Type": "application/json" };
  if (origin !== undefined && origin !== null) headers.Origin = origin;
  const request = new Request("https://registry.example.test" + path, {
    method, headers, ...(method === "POST" ? { body: JSON.stringify(payload) } : {})
  });
  const env = {
    PUBLIC_ORIGIN: f.body.statement.origin,
    RELATIONSHIPS: {
      idFromName: relationshipId => relationshipId,
      get: () => ({ fetch: (url, init) => f.worker.fetch(new Request(url, init)) })
    },
    LEGACY_FRIEND_PAIRS: f.pairNamespace
  };
  return RegistryWorker.fetch(request, env);
}

test("Public Registry route accepts the exact configured Origin and forwards both signatures", async () => {
  const f = await fixture();
  const response = await sendPublic(f, f.body);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.status, "ACTIVE");
  assert.equal(f.storage.value.legacyBinding.participants.length, 2);
});

test("Public Registry route rejects a different Origin before Durable Object access", async () => {
  const f = await fixture();
  const response = await sendPublic(f, f.body, "https://attacker.example.test");
  assert.equal(response.status, 403);
  assert.equal(f.storage.value.legacyBinding, undefined);
});

test("Public Registry route rejects a missing Origin before Durable Object access", async () => {
  const f = await fixture();
  const response = await sendPublic(f, f.body, null);
  assert.equal(response.status, 403);
  assert.equal(f.storage.value.legacyBinding, undefined);
});

test("Public Registry route rejects non-POST requests", async () => {
  const f = await fixture();
  const response = await sendPublic(f, f.body, f.body.statement.origin, "GET");
  assert.equal(response.status, 403);
  assert.equal(f.storage.value.legacyBinding, undefined);
});

async function makeRevocation(f, signerIndex = 0) {
  const identity = f.identities[signerIndex];
  const statement = {
    protocol: "E-ZERO-LEGACY-V2-CROSS-CERTIFICATION-REVOCATION-1",
    version: 1,
    origin: f.body.statement.origin,
    relationshipId: f.body.relationshipId,
    legacyBindingStatementHash: f.storage.value.legacyBinding.statementHash,
    revocationId: "c".repeat(32),
    nonce: "d".repeat(32),
    issuedAt: Date.now(),
    expiresAt: Date.now() + 60_000,
    revokerV2Fingerprint: identity.v2Fingerprint
  };
  return {
    protocol: "E-ZERO-LEGACY-V2-CROSS-CERTIFICATION-REVOKE-1",
    relationshipId: f.body.relationshipId,
    statement,
    signature: await sign(identity.v2Pair, statement)
  };
}
async function activateBinding(f) {
  const response = await f.send(f.body);
  assert.equal(response.status, 200);
  return f.storage.value.legacyBinding;
}

test("Either participant can unilaterally revoke the additive binding", async () => {
  for (const signerIndex of [0, 1]) {
    const f = await fixture();
    const original = await activateBinding(f);
    const revoke = await makeRevocation(f, signerIndex);
    const response = await f.sendPath(revoke, "/cross-certify/revoke");
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.status, "REVOKED");
    assert.equal(result.idempotent, false);
    assert.equal(f.storage.value.status, "ACTIVE");
    assert.equal(f.storage.value.legacyBinding.status, "REVOKED");
    assert.equal(f.storage.value.legacyBinding.statementHash, original.statementHash);
    assert.deepEqual(f.storage.value.legacyBinding.participants, original.participants);
    assert.equal(f.storage.value.legacyBinding.revocation.signerV2Fingerprint,
      f.identities[signerIndex].v2Fingerprint);
  }
});

test("Exact revocation retry is idempotent and retains the same tombstone", async () => {
  const f = await fixture();
  await activateBinding(f);
  const revoke = await makeRevocation(f, 1);
  const first = await f.sendPath(revoke, "/cross-certify/revoke");
  assert.equal(first.status, 200);
  const tombstone = structuredClone(f.storage.value.legacyBinding);
  const second = await f.sendPath(revoke, "/cross-certify/revoke");
  assert.equal(second.status, 200);
  assert.equal((await second.json()).idempotent, true);
  assert.deepEqual(f.storage.value.legacyBinding, tombstone);
});

test("Replaying the original cross-certification after revocation reports REVOKED, never ACTIVE", async () => {
  const f = await fixture();
  await activateBinding(f);
  const revoke = await makeRevocation(f, 0);
  const revoked = await f.sendPath(revoke, "/cross-certify/revoke");
  assert.equal(revoked.status, 200);
  const tombstone = structuredClone(f.storage.value.legacyBinding);
  const replay = await f.send(f.body);
  assert.equal(replay.status, 200);
  const result = await replay.json();
  assert.equal(result.status, "REVOKED");
  assert.equal(result.idempotent, true);
  assert.deepEqual(f.storage.value.legacyBinding, tombstone);
});

test("Revocation rejects an invalid V2 signature without mutating the ACTIVE binding", async () => {
  const f = await fixture();
  await activateBinding(f);
  const revoke = await makeRevocation(f);
  revoke.signature = revoke.signature.replace(/^./, revoke.signature[0] === "A" ? "B" : "A");
  const before = structuredClone(f.storage.value.legacyBinding);
  const response = await f.sendPath(revoke, "/cross-certify/revoke");
  assert.equal(response.status, 400);
  assert.deepEqual(f.storage.value.legacyBinding, before);
});

test("Revocation rejects a signer that is not a stored participant", async () => {
  const f = await fixture();
  await activateBinding(f);
  const outsider = await makeIdentity();
  const revoke = await makeRevocation(f);
  revoke.statement.revokerV2Fingerprint = outsider.v2Fingerprint;
  revoke.signature = await sign(outsider.v2Pair, revoke.statement);
  const response = await f.sendPath(revoke, "/cross-certify/revoke");
  assert.equal(response.status, 400);
  assert.equal(f.storage.value.legacyBinding.status, "ACTIVE");
});

test("A different revocation cannot overwrite an existing REVOKED tombstone", async () => {
  const f = await fixture();
  await activateBinding(f);
  const first = await makeRevocation(f, 0);
  assert.equal((await f.sendPath(first, "/cross-certify/revoke")).status, 200);
  const second = await makeRevocation(f, 1);
  second.statement.revocationId = "e".repeat(32);
  second.statement.nonce = "f".repeat(32);
  second.signature = await sign(f.identities[1].v2Pair, second.statement);
  const response = await f.sendPath(second, "/cross-certify/revoke");
  assert.equal(response.status, 409);
  assert.equal(f.storage.value.legacyBinding.revocation.revocationId, first.statement.revocationId);
});

test("Public revocation route accepts the exact configured Origin", async () => {
  const f = await fixture();
  await activateBinding(f);
  const revoke = await makeRevocation(f);
  const response = await sendPublic(f, revoke, f.body.statement.origin, "POST",
    "/v1/relationships/cross-certify/revoke");
  assert.equal(response.status, 200);
  assert.equal(f.storage.value.legacyBinding.status, "REVOKED");
});

test("Public revocation route rejects a missing or different Origin", async () => {
  for (const origin of [null, "https://attacker.example.test"]) {
    const f = await fixture();
    await activateBinding(f);
    const revoke = await makeRevocation(f);
    const response = await sendPublic(f, revoke, origin, "POST",
      "/v1/relationships/cross-certify/revoke");
    assert.equal(response.status, 403);
    assert.equal(f.storage.value.legacyBinding.status, "ACTIVE");
  }
});

test("Public revocation route rejects non-POST requests", async () => {
  const f = await fixture();
  await activateBinding(f);
  const revoke = await makeRevocation(f);
  const response = await sendPublic(f, revoke, f.body.statement.origin, "GET",
    "/v1/relationships/cross-certify/revoke");
  assert.equal(response.status, 403);
  assert.equal(f.storage.value.legacyBinding.status, "ACTIVE");
});

test("Exact signed revocation retry remains idempotent after its short expiry", async () => {
  const f = await fixture();
  await activateBinding(f);
  const revoke = await makeRevocation(f, 0);
  const first = await f.sendPath(revoke, "/cross-certify/revoke");
  assert.equal(first.status, 200);
  const tombstone = structuredClone(f.storage.value.legacyBinding);
  const realNow = Date.now;
  Date.now = () => realNow() + 180_000;
  try {
    const retry = await f.sendPath(revoke, "/cross-certify/revoke");
    assert.equal(retry.status, 200);
    assert.equal((await retry.json()).idempotent, true);
    assert.deepEqual(f.storage.value.legacyBinding, tombstone);
  } finally {
    Date.now = realNow;
  }
});


async function authorizeOrdinaryV2(f, callSuffix = "G") {
  const caller = f.identities[0];
  const recipient = f.identities[1];
  const now = Date.now();
  const invite = {
    v: 1,
    protocol: "E-ZERO-SAVED-FRIEND-CALL-1",
    origin: f.body.statement.origin,
    callerFingerprint: caller.v2Fingerprint,
    callerPublicKeySpki: caller.v2Spki,
    recipientFingerprint: recipient.v2Fingerprint,
    relationshipId: f.body.relationshipId,
    callId: callSuffix.repeat(32),
    nonce: (callSuffix === "G" ? "H" : "J").repeat(32),
    mode: "audio",
    issuedAt: now,
    expiresAt: now + 20_000
  };
  const signedInvite = { payload: invite, signature: await sign(caller.v2Pair, invite) };
  const body = {
    protocol: "E-ZERO-SAVED-FRIEND-AUTH-1",
    relationshipId: f.body.relationshipId,
    callerFingerprint: caller.v2Fingerprint,
    recipientFingerprint: recipient.v2Fingerprint,
    callId: invite.callId,
    nonce: invite.nonce,
    mode: invite.mode,
    expiresAt: invite.expiresAt,
    signedInvite,
    expectedOrigin: f.body.statement.origin
  };
  return f.sendPath(body, "/authorize");
}

test("ordinary V2 call authorization does not require a Legacy cross-certification mapping", async () => {
  const f = await fixture();
  assert.equal(f.storage.value.legacyBinding, undefined);
  const response = await authorizeOrdinaryV2(f);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.authorized, true);
  assert.equal(result.relationshipId, f.body.relationshipId);
});

test("ordinary V2 call authorization remains available after Legacy mapping is REVOKED", async () => {
  const f = await fixture();
  await activateBinding(f);
  const revoke = await makeRevocation(f, 1);
  const revoked = await f.sendPath(revoke, "/cross-certify/revoke");
  assert.equal(revoked.status, 200);
  assert.equal(f.storage.value.legacyBinding.status, "REVOKED");

  const response = await authorizeOrdinaryV2(f, "K");
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.authorized, true);
  assert.equal(result.relationshipId, f.body.relationshipId);
  assert.equal(f.storage.value.legacyBinding.status, "REVOKED");
});



async function makeLegacyAccessUpdate(f, actorIndex, blocked, sequence = 1) {
  const actor = f.identities[actorIndex];
  const target = f.identities[1 - actorIndex];
  const statement = {
    protocol: "E-ZERO-LEGACY-FRIEND-ACCESS-1",
    version: 1,
    origin: f.body.statement.origin,
    relationshipId: f.body.relationshipId,
    legacyBindingStatementHash: f.storage.value.legacyBinding.statementHash,
    actorLegacyFingerprint: actor.legacyFingerprint,
    targetLegacyFingerprint: target.legacyFingerprint,
    actorV2Fingerprint: actor.v2Fingerprint,
    blocked,
    sequence,
    nonce: (String(actorIndex + 1) + String(sequence).padStart(31, "0")).slice(0,32),
    issuedAt: Date.now(),
    expiresAt: Date.now() + 60_000
  };
  return {
    protocol: "E-ZERO-LEGACY-FRIEND-ACCESS-UPDATE-1",
    relationshipId: f.body.relationshipId,
    statement,
    signature: await sign(actor.v2Pair, statement)
  };
}
async function updateLegacyAccess(f, actorIndex, blocked, sequence = 1) {
  const payload = await makeLegacyAccessUpdate(f, actorIndex, blocked, sequence);
  return f.sendPath(payload, "/legacy-access/update");
}
async function seedLegacyAccess(f, blockedA = false, blockedB = false) {
  const a = await updateLegacyAccess(f, 0, blockedA, 1);
  const b = await updateLegacyAccess(f, 1, blockedB, 1);
  assert.equal(a.status, 200, await a.clone().text());
  assert.equal(b.status, 200, await b.clone().text());
}

async function authorizeLegacyCall(f, suffix = "L") {
  const caller = f.identities[0];
  const recipient = f.identities[1];
  const now = Date.now();
  const invite = {
    v: 1,
    protocol: "E-ZERO-SAVED-FRIEND-CALL-1",
    origin: f.body.statement.origin,
    callerFingerprint: caller.v2Fingerprint,
    callerPublicKeySpki: caller.v2Spki,
    recipientFingerprint: recipient.v2Fingerprint,
    relationshipId: f.body.relationshipId,
    callId: suffix.repeat(32),
    nonce: (suffix === "L" ? "M" : "N").repeat(32),
    mode: "audio",
    issuedAt: now,
    expiresAt: now + 20_000
  };
  const signedInvite = { payload: invite, signature: await sign(caller.v2Pair, invite) };
  const body = {
    protocol: "E-ZERO-LEGACY-SAVED-FRIEND-CALL-AUTH-1",
    relationshipId: f.body.relationshipId,
    callerLegacyFingerprint: caller.legacyFingerprint,
    recipientLegacyFingerprint: recipient.legacyFingerprint,
    callerFingerprint: caller.v2Fingerprint,
    recipientFingerprint: recipient.v2Fingerprint,
    callId: invite.callId,
    nonce: invite.nonce,
    mode: invite.mode,
    expiresAt: invite.expiresAt,
    signedInvite,
    expectedOrigin: f.body.statement.origin
  };
  return { body, response: await f.sendPath(body, "/authorize-legacy-call") };
}

test("Stable pair ledger retains monotonic Block/Unblock sequence across relationship recreation", async () => {
  const f = await fixture();
  await activateBinding(f);
  const actor = f.identities[0];
  const target = f.identities[1];
  const pair = [actor.legacyFingerprint, target.legacyFingerprint].sort();
  const pairName = hex(await subtle.digest("SHA-256",
    new TextEncoder().encode("E-ZERO-LEGACY-FRIEND-PAIR-1:" + pair.join(":"))));
  const pairObject = f.pairNamespace.get(pairName);
  async function submit(sequence, blocked, relationshipId) {
    const statement = {
      protocol: "E-ZERO-LEGACY-FRIEND-ACCESS-1",
      version: 1,
      origin: f.body.statement.origin,
      relationshipId,
      legacyBindingStatementHash: f.storage.value.legacyBinding.statementHash,
      actorLegacyFingerprint: actor.legacyFingerprint,
      targetLegacyFingerprint: target.legacyFingerprint,
      actorV2Fingerprint: actor.v2Fingerprint,
      blocked, sequence,
      nonce: String(sequence).padStart(32, "0"),
      issuedAt: Date.now(),
      expiresAt: Date.now() + 60_000
    };
    return pairObject.fetch(new Request("https://legacy-pair.internal/update", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ statement, signature: await sign(actor.v2Pair, statement),
        publicKeySpki: actor.v2Spki })
    }));
  }
  const first = await submit(1, true, f.body.relationshipId);
  assert.equal(first.status, 200, await first.clone().text());
  const recreatedRelationshipId = "c".repeat(64);
  const second = await submit(2, false, recreatedRelationshipId);
  assert.equal(second.status, 200, await second.clone().text());
  const stale = await submit(1, true, recreatedRelationshipId);
  assert.equal(stale.status, 409);
  const read = await pairObject.fetch(new Request("https://legacy-pair.internal/read", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ actorLegacyFingerprint: actor.legacyFingerprint,
      targetLegacyFingerprint: target.legacyFingerprint })
  }));
  const states = (await read.json()).states;
  assert.equal(states[actor.legacyFingerprint].sequence, 2);
  assert.equal(states[actor.legacyFingerprint].blocked, false);
  assert.equal(states[actor.legacyFingerprint].relationshipId, recreatedRelationshipId);
});

test("Legacy call authorization requires an ACTIVE cross-certification mapping and validates both participant mappings", async () => {
  const f = await fixture();
  await activateBinding(f);
  await seedLegacyAccess(f);
  const { response } = await authorizeLegacyCall(f);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.authorized, true);
  assert.equal(result.legacyAuthorized, true);
  assert.equal(result.relationshipId, f.body.relationshipId);
});

test("Legacy call authorization fails closed when no cross-certification mapping exists", async () => {
  const f = await fixture();
  const { response } = await authorizeLegacyCall(f);
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, "LEGACY_CROSS_CERTIFICATION_NOT_ACTIVE");
});

test("Legacy call authorization fails closed when persisted Block state belongs to an older binding hash", async () => {
  const f = await fixture();
  await activateBinding(f);
  await seedLegacyAccess(f);
  f.storage.value.legacyBinding.statementHash = "d".repeat(64);
  const { response } = await authorizeLegacyCall(f);
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, "LEGACY_FRIEND_ACCESS_STATE_UNKNOWN");
});

test("Legacy call authorization rejects a request routed under a different relationship ID", async () => {
  const f = await fixture();
  await activateBinding(f);
  await seedLegacyAccess(f);
  const { body } = await authorizeLegacyCall(f, "P");
  body.relationshipId = "c".repeat(64);
  body.signedInvite.payload.relationshipId = body.relationshipId;
  body.signedInvite.signature = await sign(f.identities[0].v2Pair, body.signedInvite.payload);
  const response = await f.sendPath(body, "/authorize-legacy-call");
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, "LEGACY_FRIEND_ACCESS_STATE_UNKNOWN");
});

test("Legacy call authorization fails closed after unilateral cross-certification revocation", async () => {
  const f = await fixture();
  await activateBinding(f);
  const revoke = await makeRevocation(f, 1);
  assert.equal((await f.sendPath(revoke, "/cross-certify/revoke")).status, 200);
  const { response } = await authorizeLegacyCall(f, "O");
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, "LEGACY_CROSS_CERTIFICATION_NOT_ACTIVE");
});

test("Legacy call authorization rejects a swapped or unknown Legacy fingerprint", async () => {
  const f = await fixture();
  await activateBinding(f);
  const { body } = await authorizeLegacyCall(f);
  body.callerLegacyFingerprint = "f".repeat(64);
  const response = await f.sendPath(body, "/authorize-legacy-call");
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, "LEGACY_CALL_PARTICIPANT_BINDING_MISMATCH");
});

test("Legacy call authorization rejects a modified V2 call signature", async () => {
  const f = await fixture();
  await activateBinding(f);
  await seedLegacyAccess(f);
  const { body } = await authorizeLegacyCall(f);
  body.signedInvite.signature = body.signedInvite.signature.replace(/^./,
    body.signedInvite.signature[0] === "A" ? "B" : "A");
  const response = await f.sendPath(body, "/authorize-legacy-call");
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, "LEGACY_CALL_AUTH_SIGNATURE_INVALID");
});

test("Legacy call authorization rejects a replay with a different invite digest", async () => {
  const f = await fixture();
  await activateBinding(f);
  await seedLegacyAccess(f);
  const { body, response } = await authorizeLegacyCall(f);
  assert.equal(response.status, 200);
  const changed = structuredClone(body);
  changed.signedInvite.payload.mode = "video";
  changed.mode = "video";
  changed.signedInvite.signature = await sign(f.identities[0].v2Pair, changed.signedInvite.payload);
  const replay = await f.sendPath(changed, "/authorize-legacy-call");
  assert.equal(replay.status, 409);
});

test("Public Legacy call authorization route enforces the exact configured Origin", async () => {
  const f = await fixture();
  await activateBinding(f);
  await seedLegacyAccess(f);
  const { body } = await authorizeLegacyCall(f);
  const accepted = await sendPublic(f, body, f.body.statement.origin, "POST", "/v1/authorize-legacy-call");
  assert.equal(accepted.status, 200, await accepted.clone().text());
  const rejected = await sendPublic(f, body, "https://attacker.example.test", "POST", "/v1/authorize-legacy-call");
  assert.equal(rejected.status, 403);
});

// Re-certification uses a fresh relationship ceremony while retaining the
// stable Legacy-pair ledger. Old signed material must not authorize the new
// relationship; both participants must sign the new mapping and re-issue
// their independent access state under the new binding hash.
async function rotateV2Identity(identity) {
  const v2Pair = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const v2Spki = b64u(await subtle.exportKey("spki", v2Pair.publicKey));
  const v2Bytes = new Uint8Array(await subtle.digest("SHA-256", Buffer.from(v2Spki, "base64url")));
  const v2Fingerprint = Array.from(v2Bytes, b => b.toString(16).padStart(2, "0").toUpperCase()).join(":");
  return { ...identity, v2Pair, v2Spki, v2Fingerprint };
}
async function makeFreshBindingFixture(previous, identities, relationshipId) {
  const origin = previous.body.statement.origin;
  const transcriptParticipants = identities.map(x => ({ fingerprint: x.v2Fingerprint, publicKeySpki: x.v2Spki }))
    .sort((a, b) => a.fingerprint.localeCompare(b.fingerprint));
  const record = { relationshipId, status: "ACTIVE", transcript: { origin, participants: transcriptParticipants } };
  const storage = {
    value: record,
    async get(key) { return key === "relationship" ? this.value : undefined; },
    async put(key, value) { if (key === "relationship") this.value = value; }
  };
  const worker = new EzeroFriendshipRelationship({ storage, blockConcurrencyWhile: fn => fn() },
    { LEGACY_FRIEND_PAIRS: previous.pairNamespace });
  const statement = {
    protocol: "E-ZERO-LEGACY-V2-CROSS-CERTIFICATION-1",
    version: 1, origin, relationshipId, nonce: "9".repeat(32),
    issuedAt: Date.now(), expiresAt: Date.now() + 60_000,
    participants: identities.map(x => ({
      legacyFingerprint: x.legacyFingerprint,
      v2Fingerprint: x.v2Fingerprint,
      v2PublicKeySpki: x.v2Spki
    }))
  };
  const statementHash = hex(await subtle.digest("SHA-256", new TextEncoder().encode(canonical(statement))));
  const proofs = await Promise.all(identities.map(async identity => ({
    protocol: "E-ZERO-LEGACY-V2-CROSS-CERTIFICATION-PROOF-1",
    signerLegacyFingerprint: identity.legacyFingerprint,
    signerLegacyPublicKeySpki: identity.legacySpki,
    signerV2Fingerprint: identity.v2Fingerprint,
    statementHash,
    legacySignature: await sign(identity.legacyPair, statement),
    v2Signature: await sign(identity.v2Pair, statement)
  })));
  const body = {
    protocol: "E-ZERO-LEGACY-V2-CROSS-CERTIFICATION-REGISTER-1",
    relationshipId, statement, proofs
  };
  const sendPath = (payload, path) => worker.fetch(new Request("https://relationship.internal" + path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload)
  }));
  return {
    worker, storage, body, identities, pairNamespace: previous.pairNamespace,
    send: payload => sendPath(payload, "/cross-certify"), sendPath
  };
}
async function makeAccessUpdateForBinding(f, identityIndex, blocked, sequence) {
  const actor = f.identities[identityIndex];
  const target = f.identities[1 - identityIndex];
  const statement = {
    protocol: "E-ZERO-LEGACY-FRIEND-ACCESS-1",
    version: 1,
    origin: f.body.statement.origin,
    relationshipId: f.body.relationshipId,
    legacyBindingStatementHash: f.storage.value.legacyBinding.statementHash,
    actorLegacyFingerprint: actor.legacyFingerprint,
    targetLegacyFingerprint: target.legacyFingerprint,
    actorV2Fingerprint: actor.v2Fingerprint,
    blocked, sequence,
    nonce: (String(identityIndex + 1) + String(sequence).padStart(31, "0")).slice(0, 32),
    issuedAt: Date.now(), expiresAt: Date.now() + 60_000
  };
  return {
    protocol: "E-ZERO-LEGACY-FRIEND-ACCESS-UPDATE-1",
    relationshipId: f.body.relationshipId,
    statement,
    signature: await sign(actor.v2Pair, statement)
  };
}
async function submitAccessUpdate(f, identityIndex, blocked, sequence) {
  return f.sendPath(await makeAccessUpdateForBinding(f, identityIndex, blocked, sequence), "/legacy-access/update");
}

test("A revoked relationship cannot be re-linked by replaying its stale cross-certification on a new ceremony ID", async () => {
  const old = await fixture();
  await activateBinding(old);
  const revoke = await makeRevocation(old, 0);
  assert.equal((await old.sendPath(revoke, "/cross-certify/revoke")).status, 200);

  const next = await makeFreshBindingFixture(old, old.identities, "b".repeat(64));
  const replay = await next.send(old.body);
  assert.equal(replay.status, 400);
  assert.equal(next.storage.value.legacyBinding, undefined);
});

test("Fresh two-party re-consent under rotated V2 keys requires re-issued Block state and preserves Block until explicit Unblock", async () => {
  const old = await fixture();
  await activateBinding(old);
  const oldBlockA = await updateLegacyAccess(old, 0, true, 1);
  const oldBlockB = await updateLegacyAccess(old, 1, false, 1);
  assert.equal(oldBlockA.status, 200);
  assert.equal(oldBlockB.status, 200);
  const revoke = await makeRevocation(old, 1);
  assert.equal((await old.sendPath(revoke, "/cross-certify/revoke")).status, 200);

  const rotated = await Promise.all(old.identities.map(rotateV2Identity));
  const next = await makeFreshBindingFixture(old, rotated, "e".repeat(64));
  const registered = await next.send(next.body);
  assert.equal(registered.status, 200);
  assert.equal((await registered.json()).status, "ACTIVE");

  const beforeReissue = await authorizeLegacyCall(next, "R");
  assert.equal(beforeReissue.response.status, 403);
  assert.equal((await beforeReissue.response.json()).error, "LEGACY_FRIEND_ACCESS_STATE_UNKNOWN");

  const reissuedA = await submitAccessUpdate(next, 0, true, 2);
  const reissuedB = await submitAccessUpdate(next, 1, false, 2);
  assert.equal(reissuedA.status, 200, await reissuedA.clone().text());
  assert.equal(reissuedB.status, 200, await reissuedB.clone().text());

  const stillBlocked = await authorizeLegacyCall(next, "S");
  assert.equal(stillBlocked.response.status, 403);
  assert.equal((await stillBlocked.response.json()).error, "LEGACY_FRIEND_BLOCKED");

  const explicitUnblock = await submitAccessUpdate(next, 0, false, 3);
  assert.equal(explicitUnblock.status, 200, await explicitUnblock.clone().text());
  const allowedAfterUnblock = await authorizeLegacyCall(next, "T");
  assert.equal(allowedAfterUnblock.response.status, 200, await allowedAfterUnblock.response.clone().text());
});

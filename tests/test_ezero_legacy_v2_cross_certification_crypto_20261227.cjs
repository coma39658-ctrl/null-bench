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
    async get(key) { return key === "relationship" ? this.value : undefined; },
    async put(key, value) { if (key === "relationship") this.value = value; }
  };
  const ctx = { storage, blockConcurrencyWhile: fn => fn() };
  const body = {
    protocol: "E-ZERO-LEGACY-V2-CROSS-CERTIFICATION-REGISTER-1",
    relationshipId, statement, proofs
  };
  const worker = new EzeroFriendshipRelationship(ctx);
  const send = payload => worker.fetch(new Request("https://relationship.internal/cross-certify", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload)
  }));
  return { worker, storage, body, send };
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


async function sendPublic(f, payload, origin = f.body.statement.origin, method = "POST") {
  const headers = { "Content-Type": "application/json" };
  if (origin !== undefined && origin !== null) headers.Origin = origin;
  const request = new Request("https://registry.example.test/v1/relationships/cross-certify", {
    method, headers, ...(method === "POST" ? { body: JSON.stringify(payload) } : {})
  });
  const env = {
    PUBLIC_ORIGIN: f.body.statement.origin,
    RELATIONSHIPS: {
      idFromName: relationshipId => relationshipId,
      get: () => ({ fetch: (url, init) => f.worker.fetch(new Request(url, init)) })
    }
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

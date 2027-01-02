import test from "node:test";
import assert from "node:assert/strict";
import { EzeroOfflineCallQueue } from "../signaling/cloudflare/src/offline_call_queue_do_v1.mjs";

const secret = "queue-internal-secret-value-with-at-least-32-chars";
const callId = "C".repeat(32);
const pending = {
  callId,
  callerFingerprint: "AA:".repeat(31) + "AA",
  relationshipId: "a".repeat(64),
  recipientIdentityFingerprint: "BB:".repeat(31) + "BB",
  recipientInstallationFingerprint: "cc".repeat(32),
  installationId: "I".repeat(32),
  invite: JSON.stringify({ protocol: "PRIVATE-INVITE-MUST-NOT-LEAK" }),
  devicePublicKeySpki: "PRIVATE-DEVICE-KEY-MUST-NOT-LEAK",
  nonce: "N".repeat(32),
  mode: "AUDIO",
  expiresAt: Date.now() + 20_000,
  status: "PENDING"
};

function makeQueue(record = pending, configuredSecret = secret) {
  const storage = {
    async get(key) { return key === "pending" ? record : undefined; },
    async delete() {},
    async put() {}
  };
  const ctx = {
    storage,
    async blockConcurrencyWhile(fn) { return fn(); }
  };
  return new EzeroOfflineCallQueue(ctx, { INTERNAL_QUEUE_SECRET: configuredSecret });
}

function request(body = { callId: pending.callId }, suppliedSecret = secret) {
  return new Request("https://queue.internal/internal/v1/read-pending", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-EZERO-Queue-Internal": suppliedSecret
    },
    body: JSON.stringify(body)
  });
}

test("internal read-pending returns relationship and recipient metadata without invite or key material", async () => {
  const response = await makeQueue().fetch(request());
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body, {
    status: "PENDING",
    callId,
    relationshipId: pending.relationshipId,
    callerFingerprint: pending.callerFingerprint,
    recipientIdentityFingerprint: pending.recipientIdentityFingerprint,
    recipientInstallationFingerprint: pending.recipientInstallationFingerprint,
    installationId: pending.installationId,
    mode: pending.mode,
    expiresAt: pending.expiresAt
  });
  assert.equal("invite" in body, false);
  assert.equal("devicePublicKeySpki" in body, false);
  assert.equal("nonce" in body, false);
});

test("internal read-pending rejects missing or incorrect internal secret", async () => {
  const missing = await makeQueue().fetch(new Request(
    "https://queue.internal/internal/v1/read-pending", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ callId })
    }));
  assert.equal(missing.status, 403);
  assert.deepEqual(await missing.json(), { error: "INTERNAL_UNAUTHORIZED" });

  const wrong = await makeQueue().fetch(request({ callId }, "wrong-secret-value-that-is-not-authorized"));
  assert.equal(wrong.status, 403);
});

test("internal read-pending rejects unexpected fields and malformed call IDs", async () => {
  const extra = await makeQueue().fetch(request({ callId, invite: "must-not-be-supplied" }));
  assert.equal(extra.status, 400);
  assert.deepEqual(await extra.json(), { error: "QUEUE_READ_PENDING_INVALID" });

  const malformed = await makeQueue().fetch(request({ callId: "bad" }));
  assert.equal(malformed.status, 400);
});

test("internal read-pending fails closed for missing, mismatched, expired, or non-pending calls", async () => {
  const cases = [
    [undefined, { callId }],
    [pending, { callId: "D".repeat(32) }],
    [{ ...pending, expiresAt: Date.now() - 1 }, { callId }],
    [{ ...pending, status: "CLAIMED" }, { callId }],
    [{ ...pending, status: "REJECTED" }, { callId }]
  ];
  for (const [record, body] of cases) {
    const response = await makeQueue(record).fetch(request(body));
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: "CALL_NOT_AVAILABLE" });
  }
});

test("internal read-pending rejects non-POST methods", async () => {
  const response = await makeQueue().fetch(new Request(
    "https://queue.internal/internal/v1/read-pending", { method: "GET" }));
  assert.equal(response.status, 405);
});

console.log("EZERO_QUEUE_INTERNAL_READ_PENDING_CONTRACT_PASS");

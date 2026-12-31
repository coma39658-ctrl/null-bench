import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { EzeroOfflineCallQueue } from "../signaling/cloudflare/src/offline_call_queue_do_v1.mjs";
import { createPendingCall } from "../signaling/cloudflare/src/call_delivery_private_worker_v1.js";

globalThis.crypto ??= webcrypto;

const b64url = bytes => Buffer.from(bytes).toString("base64url");
const hex = bytes => Buffer.from(bytes).toString("hex");
const colonFp = value => value.toUpperCase().match(/../g).join(":");
async function makeDeviceKey() {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]
  );
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", pair.publicKey));
  const fp = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", spki)));
  return { spki: b64url(spki), fp, colon: colonFp(fp) };
}
function memoryQueue(secret) {
  const values = new Map();
  const ctx = {
    storage: {
      async get(key) { return values.get(key); },
      async put(key, value) { values.set(key, structuredClone(value)); },
      async delete(key) { values.delete(key); }
    },
    blockConcurrencyWhile(fn) { return fn(); }
  };
  const queue = new EzeroOfflineCallQueue(ctx, { INTERNAL_QUEUE_SECRET: secret });
  return {
    async fetch(url, init) {
      return queue.fetch(new Request(url, init));
    },
    values
  };
}
const queueSecret = "queue-internal-secret-value-longer-than-32-characters";
const callId = "C".repeat(32);
const installationId = "I".repeat(32);
const relationshipId = "c".repeat(64);
const nonce = "N".repeat(32);
const callerFingerprint = "AA".repeat(32).match(/../g).join(":");
const recipientIdentityFingerprint = "BB".repeat(32).match(/../g).join(":");

function queueBody({ devicePublicKeySpki, recipientInstallationFingerprint }) {
  return {
    callId, callerFingerprint, recipientIdentityFingerprint,
    recipientInstallationFingerprint, relationshipId, installationId,
    devicePublicKeySpki, invite: JSON.stringify({ protocol: "fixture", signature: "fixture" }),
    mode: "AUDIO", nonce, expiresAt: Date.now() + 20_000
  };
}
test("real Queue accepts a valid P-256 SPKI when fingerprint uses its canonical colon format", async () => {
  const key = await makeDeviceKey();
  const q = memoryQueue(queueSecret);
  const body = queueBody({
    devicePublicKeySpki: key.spki,
    recipientInstallationFingerprint: key.colon
  });
  const response = await q.fetch("https://queue.internal/internal/v1/create", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-EZERO-Queue-Internal": queueSecret },
    body: JSON.stringify(body)
  });
  assert.equal(response.status, 201);
  assert.equal((await response.json()).status, "PENDING");
  assert.equal(q.values.get("pending").recipientInstallationFingerprint, key.colon);
});

test("real Queue rejects a different SPKI and does not create a pending record", async () => {
  const enrolledKey = await makeDeviceKey();
  const attackerKey = await makeDeviceKey();
  const q = memoryQueue(queueSecret);
  const body = queueBody({
    devicePublicKeySpki: attackerKey.spki,
    recipientInstallationFingerprint: enrolledKey.colon
  });
  const response = await q.fetch("https://queue.internal/internal/v1/create", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-EZERO-Queue-Internal": queueSecret },
    body: JSON.stringify(body)
  });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "QUEUE_DEVICE_FINGERPRINT_MISMATCH" });
  assert.equal(q.values.has("pending"), false);
});

test("Coordinator normalizes the enrolled fingerprint, creates the Queue record, then sends the wake", async () => {
  const enrolledKey = await makeDeviceKey();
  const q = memoryQueue(queueSecret);
  const now = Date.now();
  const expiresAt = now + 20_000;
  const signedInvite = {
    payload: {
      protocol: "E-ZERO-SAVED-FRIEND-CALL-1", relationshipId, callId, nonce,
      mode: "audio", expiresAt,
      callerFingerprint: "AA".repeat(32).match(/../g).join(":"),
      recipientFingerprint: "BB".repeat(32).match(/../g).join(":")
    },
    signature: "synthetic-caller-signature"
  };
  const body = {
    protocol: "EZERO-OFFLINE-CALL-DELIVERY-1", relationshipId,
    callerFingerprint: signedInvite.payload.callerFingerprint,
    recipientFingerprint: signedInvite.payload.recipientFingerprint,
    callId, nonce, mode: "audio", expiresAt, signedInvite,
    installationId, installationFingerprint: enrolledKey.fp
  };
  const calls = [];
  const sent = [];
  const env = {
    PUBLIC_ORIGIN: "https://coma39658-ctrl.github.io",
    CALL_DELIVERY_INTERNAL_ACCESS_SECRET: "call-delivery-secret-value-longer-than-32-characters",
    ENROLLMENT_REGISTRY_INTERNAL_ACCESS_SECRET: "enrollment-secret-value-longer-than-32-characters",
    INTERNAL_QUEUE_SECRET: queueSecret,
    FRIENDSHIP_REGISTRY: {
      async fetch(_url, init) {
        calls.push("registry");
        return new Response(JSON.stringify({ authorized: true }), { status: 200 });
      }
    },
    ENROLLMENT_REGISTRY: {
      async fetch(_url, init) {
        calls.push("enrollment");
        return new Response(JSON.stringify({
          active: true, installationId, installationFingerprint: enrolledKey.fp,
          installationSpki: enrolledKey.spki,
          fcmToken: "synthetic-fcm-token-value-longer-than-20",
          tokenExpiresAt: now + 60_000
        }), { status: 200 });
      }
    },
    CALL_QUEUE: {
      idFromName() { return installationId; },
      get() {
        return {
          fetch(url, init) {
            calls.push("queue");
            return q.fetch(url, init);
          }
        };
      }
    }
  };
  const request = new Request("https://private.internal/internal/v1/calls/pending", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-EZERO-Call-Delivery-Internal": env.CALL_DELIVERY_INTERNAL_ACCESS_SECRET
    },
    body: JSON.stringify(body)
  });
  const response = await createPendingCall(request, env, {
    now, sendWake: async (_env, input) => { sent.push(input); }
  });
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), {
    status: "PENDING", callId, wakeStatus: "SENT"
  });
  assert.deepEqual(calls, ["registry", "enrollment", "queue"]);
  assert.equal(q.values.get("pending").status, "PENDING");
  assert.equal(q.values.get("pending").recipientInstallationFingerprint, enrolledKey.colon);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], {
    callId, mode: "AUDIO", expiresAt, nonce,
    fcmToken: "synthetic-fcm-token-value-longer-than-20"
  });
});
console.log("EZERO_OFFLINE_CALL_QUEUE_REAL_DO_INTEGRATION_TEST_PASS");

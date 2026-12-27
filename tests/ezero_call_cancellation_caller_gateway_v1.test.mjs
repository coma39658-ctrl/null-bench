import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign, createHash } from "node:crypto";
import { handleCallerCancellation } from "../signaling/cloudflare/src/call_cancellation_caller_gateway_v1.js";

const origin = "https://ezero-staging.example";
const callId = "CALL_123456789012345678901234567";
const nonce = "CALL_NONCE_123456789012345678901";
const relationshipId = "a".repeat(64);
const installationId = "I1234567890123456789012345678901";
const secret = "staging-only-internal-secret-32-chars";

function canonical(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
}
function b64url(value) { return Buffer.from(value).toString("base64url"); }

function fixture(now = 1_800_000_000_000) {
  const pair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const spki = pair.publicKey.export({ type: "spki", format: "der" });
  const callerFingerprint = createHash("sha256").update(spki).digest("hex").toUpperCase().match(/../g).join(":");
  const recipientFingerprint = "BB:".repeat(31) + "BB";
  const invitePayload = {
    v: 1, protocol: "E-ZERO-SAVED-FRIEND-CALL-1", origin,
    callerFingerprint, callerPublicKeySpki: b64url(spki),
    recipientFingerprint, relationshipId, callId, nonce, mode: "audio",
    issuedAt: now - 5_000, expiresAt: now + 25_000
  };
  const inviteSignature = sign("sha256", Buffer.from(canonical(invitePayload)), {
    key: pair.privateKey, dsaEncoding: "ieee-p1363"
  });
  const signedInvite = { payload: invitePayload, signature: b64url(inviteSignature) };
  const cancelPayload = {
    v: 1, protocol: "E-ZERO-SAVED-FRIEND-CALL-CANCEL-1", origin,
    relationshipId, callerFingerprint, recipientFingerprint, callId, nonce,
    mode: "audio", expiresAt: invitePayload.expiresAt, installationId,
    issuedAt: now, cancelNonce: "CANCEL_NONCE_1234567890123456789"
  };
  const cancelSignature = sign("sha256", Buffer.from(canonical(cancelPayload)), {
    key: pair.privateKey, dsaEncoding: "ieee-p1363"
  });
  const body = {
    protocol: "EZERO-CALL-CANCEL-REQUEST-1", relationshipId,
    callerFingerprint, recipientFingerprint, callId, nonce, mode: "audio",
    expiresAt: invitePayload.expiresAt, signedInvite, installationId,
    cancelProof: { payload: cancelPayload, signature: b64url(cancelSignature) }
  };
  const calls = { registry: [], coordinator: [] };
  const env = {
    PUBLIC_ORIGIN: origin,
    CALL_DELIVERY_INTERNAL_ACCESS_SECRET: secret,
    FRIENDSHIP_REGISTRY: {
      async fetch(url, init) {
        calls.registry.push({ url, init });
        return new Response(JSON.stringify({ authorized: true, relationshipId }), { status: 200 });
      }
    },
    CALL_DELIVERY_COORDINATOR: {
      async fetch(url, init) {
        calls.coordinator.push({ url, init });
        return new Response(JSON.stringify({ status: "CANCELLED", callId, wakeStatus: "SENT" }), { status: 200 });
      }
    }
  };
  const request = (payload = body, requestOrigin = origin, method = "POST") =>
    new Request(origin + "/v1/calls/cancel", {
      method, headers: {
        Origin: requestOrigin,
        "Content-Type": "application/json"
      },
      body: method === "POST" ? JSON.stringify(payload) : undefined
    });
  return { pair, body, env, calls, request, now, callerFingerprint };
}

test("valid caller signature reauthorizes exact saved-friend invite and forwards only private cancel contract", async () => {
  const f = fixture();
  const response = await handleCallerCancellation(f.request(), f.env, { now: f.now });
  assert.equal(response.status, 200);
  const publicResult = await response.json();\n  assert.deepEqual(publicResult, { status: "CANCELLED", callId, wakeStatus: "SENT" });
  assert.equal(f.calls.registry.length, 1);
  assert.equal(f.calls.registry[0].url, "https://friendship.internal/v1/authorize-call");
  assert.equal(f.calls.registry[0].init.headers.Origin, origin);
  const registryBody = JSON.parse(f.calls.registry[0].init.body);
  assert.equal(registryBody.protocol, "E-ZERO-SAVED-FRIEND-AUTH-1");
  assert.equal(registryBody.expectedOrigin, undefined);
  assert.equal(f.calls.coordinator.length, 1);
  assert.equal(f.calls.coordinator[0].url, "https://call-delivery.internal/internal/v1/calls/cancel");
  assert.equal(f.calls.coordinator[0].init.headers["X-EZERO-Call-Delivery-Internal"], secret);
  assert.deepEqual(JSON.parse(f.calls.coordinator[0].init.body), {
    protocol: "EZERO-OFFLINE-CALL-CANCEL-1", callId, nonce,
    callerFingerprint: f.callerFingerprint, relationshipId, installationId
  });
  assert.equal(JSON.stringify(publicResult).includes(secret), false);
});

test("tampered cancellation signature is rejected before registry or coordinator access", async () => {
  const f = fixture();
  f.body.cancelProof.signature = b64url(Buffer.alloc(64, 7));
  const response = await handleCallerCancellation(f.request(), f.env, { now: f.now });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, "CALL_CANCEL_SIGNATURE_INVALID");
  assert.equal(f.calls.registry.length, 0);
  assert.equal(f.calls.coordinator.length, 0);
});

test("cancellation proof cannot be moved to another installation", async () => {
  const f = fixture();
  f.body.installationId = "O1234567890123456789012345678901";
  const response = await handleCallerCancellation(f.request(), f.env, { now: f.now });
  assert.equal(response.status, 403);
  assert.equal(f.calls.coordinator.length, 0);
});

test("wrong browser origin is rejected", async () => {
  const f = fixture();
  const response = await handleCallerCancellation(f.request(f.body, "https://attacker.example"), f.env, { now: f.now });
  assert.equal(response.status, 403);
  assert.equal(f.calls.registry.length, 0);
});

test("CORS preflight allows only configured E-ZERO origin", async () => {
  const f = fixture();
  const response = await handleCallerCancellation(f.request(f.body, origin, "OPTIONS"), f.env, { now: f.now });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), origin);
  assert.equal(response.headers.get("Access-Control-Allow-Methods"), "POST, OPTIONS");
});

test("invalid or stale cancellation timestamp is rejected before forwarding", async () => {
  const f = fixture();
  f.body.cancelProof.payload.issuedAt = f.now - 30_001;
  const response = await handleCallerCancellation(f.request(), f.env, { now: f.now });
  assert.equal(response.status, 403);
  assert.equal(f.calls.registry.length, 0);
});

test("provider failure is returned honestly without claiming recipient stopped ringing", async () => {
  const f = fixture();
  f.env.CALL_DELIVERY_COORDINATOR.fetch = async () =>
    new Response(JSON.stringify({
      status: "CANCELLED", callId, wakeStatus: "FAILED", error: "FCM_CANCEL_WAKE_NOT_CONFIRMED"
    }), { status: 503 });
  const response = await handleCallerCancellation(f.request(), f.env, { now: f.now });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    status: "CANCELLED", callId, wakeStatus: "FAILED", error: "FCM_CANCEL_WAKE_NOT_CONFIRMED"
  });
});

test("missing private secret or Service Binding fails closed", async () => {
  const f = fixture();
  delete f.env.CALL_DELIVERY_INTERNAL_ACCESS_SECRET;
  const response = await handleCallerCancellation(f.request(), f.env, { now: f.now });
  assert.equal(response.status, 503);
  assert.equal(f.calls.registry.length, 0);
});

console.log("EZERO_CALL_CANCELLATION_CALLER_GATEWAY_V1_PASS");

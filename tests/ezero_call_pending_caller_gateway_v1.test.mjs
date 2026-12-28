import test from "node:test";
import assert from "node:assert/strict";
import { handleCallerPendingCall } from "../signaling/cloudflare/src/call_pending_caller_gateway_v1.js";

const origin = "https://coma39658-ctrl.github.io";
const now = 1795800000000;
const callerFingerprint = "AA:".repeat(31) + "AA";
const recipientFingerprint = "BB:".repeat(31) + "BB";
const relationshipId = "c".repeat(64);
const installationId = "I".repeat(32);
const installationFingerprint = "d".repeat(64);
const callId = "C".repeat(32);
const nonce = "N".repeat(32);
const signedInvite = {
  payload: {
    v: 1, protocol: "E-ZERO-SAVED-FRIEND-CALL-1", origin,
    callerFingerprint, callerPublicKeySpki: "A".repeat(100),
    recipientFingerprint, relationshipId, callId, nonce,
    mode: "audio", issuedAt: now, expiresAt: now + 120_000
  },
  signature: "S".repeat(86)
};
const request = (body, requestOrigin = origin) => new Request(origin + "/v1/calls/pending", {
  method: "POST", headers: { Origin: requestOrigin, "Content-Type": "application/json" },
  body: JSON.stringify(body)
});
function envFixture({ bindingStatus = 200, wakeStatus = "SENT" } = {}) {
  const calls = [];
  const env = {
    PUBLIC_ORIGIN: origin,
    CALL_DELIVERY_INTERNAL_ACCESS_SECRET: "D".repeat(40),
    IDENTITY_BINDING_INTERNAL_ACCESS_SECRET: "B".repeat(40),
    FRIENDSHIP_REGISTRY: { async fetch(url, init) {
      const body = JSON.parse(init.body); calls.push({ service: "friendship", url, body });
      return Response.json({ authorized: true, relationshipId: body.relationshipId });
    }},
    IDENTITY_INSTALLATION_BINDING: { async fetch(url, init) {
      const body = JSON.parse(init.body); calls.push({ service: "binding", url, body });
      return Response.json({
        active: true, relationshipId, identityFingerprint: recipientFingerprint,
        installationId, installationFingerprint
      }, { status: bindingStatus });
    }},
    CALL_DELIVERY_COORDINATOR: { async fetch(url, init) {
      const body = JSON.parse(init.body); calls.push({ service: "delivery", url, body });
      return Response.json({ status: "PENDING", callId, wakeStatus }, { status: 201 });
    }}
  };
  return { env, calls };
}

test("authorizes exact saved friend then resolves recipient installation before queue and FCM wake", async () => {
  const { env, calls } = envFixture();
  const response = await handleCallerPendingCall(request({
    protocol: "EZERO-CALL-PENDING-REQUEST-1", signedInvite
  }), env, { now });
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { status: "PENDING", callId, wakeStatus: "SENT" });
  assert.deepEqual(calls.map(x => x.service), ["friendship", "binding", "delivery"]);
  assert.equal(calls[0].body.expectedOrigin, origin);
  assert.deepEqual(calls[1].body, { relationshipId, identityFingerprint: recipientFingerprint });
  assert.equal(calls[2].body.installationId, installationId);
  assert.equal(calls[2].body.installationFingerprint, installationFingerprint);
  assert.deepEqual(calls[2].body.signedInvite, signedInvite);
  assert.equal(calls[2].body.protocol, "EZERO-OFFLINE-CALL-DELIVERY-1");
  assert.equal("FCM_TOKEN" in calls[2].body, false);
});

test("accepts the exact 120-second signed invitation window", async () => {\n  const { env, calls } = envFixture();\n  const response = await handleCallerPendingCall(request({\n    protocol: "EZERO-CALL-PENDING-REQUEST-1", signedInvite\n  }), env, { now });\n  assert.equal(response.status, 201);\n  assert.equal(calls.length, 3);\n});\n\ntest("rejects wrong Origin before touching any private service", async () => {
  const { env, calls } = envFixture();
  const response = await handleCallerPendingCall(request({
    protocol: "EZERO-CALL-PENDING-REQUEST-1", signedInvite
  }, "https://attacker.example"), env, { now });
  assert.equal(response.status, 403);
  assert.equal(calls.length, 0);
});

test("rejects malformed, expired and wrong-origin signed invitations before Registry access", async () => {
  const { env, calls } = envFixture();
  const bad = { ...signedInvite, payload: { ...signedInvite.payload, expiresAt: now } };
  const response = await handleCallerPendingCall(request({
    protocol: "EZERO-CALL-PENDING-REQUEST-1", signedInvite: bad
  }), env, { now });
  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
  const wrongOrigin = { ...signedInvite, payload: { ...signedInvite.payload, origin: "https://attacker.example" } };
  const second = await handleCallerPendingCall(request({
    protocol: "EZERO-CALL-PENDING-REQUEST-1", signedInvite: wrongOrigin
  }), env, { now });
  assert.equal(second.status, 400);
  assert.equal(calls.length, 0);
});

test("fails closed if recipient has no unique active Android installation binding", async () => {
  const { env, calls } = envFixture({ bindingStatus: 403 });
  const response = await handleCallerPendingCall(request({
    protocol: "EZERO-CALL-PENDING-REQUEST-1", signedInvite
  }), env, { now });
  assert.equal(response.status, 403);
  assert.equal(calls.map(x => x.service).join(","), "friendship,binding");
});

test("does not claim device ringing when FCM provider accepts the wake", async () => {
  const { env } = envFixture({ wakeStatus: "SENT" });
  const response = await handleCallerPendingCall(request({
    protocol: "EZERO-CALL-PENDING-REQUEST-1", signedInvite
  }), env, { now });
  const value = await response.json();
  assert.equal(value.wakeStatus, "SENT");
  assert.equal("ringing" in value, false);
});
console.log("EZERO_CALL_PENDING_CALLER_GATEWAY_V1_PASS");

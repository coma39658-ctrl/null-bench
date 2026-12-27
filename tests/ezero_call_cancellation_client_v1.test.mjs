import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { webcrypto } from "node:crypto";

const source = await readFile(new URL("../js/ezero_call_cancellation_client_v1.js", import.meta.url), "utf8");
const origin = "https://coma39658-ctrl.github.io";
const now = 1_800_000_000_000;
const callId = "CALL_123456789012345678901234567";
const nonce = "CALL_NONCE_123456789012345678901";
const relationshipId = "a".repeat(64);
const installationId = "I1234567890123456789012345678901";
const callerFingerprint = "AA:".repeat(31) + "AA";
const recipientFingerprint = "BB:".repeat(31) + "BB";
const publicKeySpki = "CALLER_PUBLIC_KEY_SPKI";
const signedInvite = {
  payload: {
    v: 1, protocol: "E-ZERO-SAVED-FRIEND-CALL-1", origin,
    callerFingerprint, callerPublicKeySpki: publicKeySpki,
    recipientFingerprint, relationshipId, callId, nonce,
    mode: "audio", issuedAt: now - 5_000, expiresAt: now + 20_000
  },
  signature: "A".repeat(86)
};

function loadClient({ identity = { fingerprint: callerFingerprint, publicKeySpki }, fetchImpl } = {}) {
  const calls = [];
  const sandbox = {
    isSecureContext: true,
    location: { origin },
    URL,
    crypto: webcrypto,
    btoa, atob,
    Date: class extends Date { static now() { return now; } },
    fetch: async (url, init) => {
      calls.push({ url, init });
      return fetchImpl ? fetchImpl(url, init) :
        new Response(JSON.stringify({ status: "CANCELLED", callId, wakeStatus: "SENT" }), { status: 200 });
    },
    EZERO_CONNECT_IDENTITY: {
      async getPublicIdentity() { return identity; },
      async signCanonical(payload) {
        sandbox.signedPayload = payload;
        return "B".repeat(86);
      }
    }
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(source, sandbox);
  return { api: sandbox.EZERO_CALL_CANCELLATION_V1, calls, sandbox };
}

test("client signs the exact invite-bound cancellation and calls only same-origin endpoint", async () => {
  const f = loadClient();
  const result = await f.api.cancelPendingCall({
    signedInvite, relationshipId, recipientFingerprint, installationId
  });
  assert.equal(JSON.stringify(result), JSON.stringify({
    status: "CANCELLED", callId, wakeStatus: "SENT",
    providerAccepted: true, recipientRingingStopped: false
  }));
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].url, origin + "/v1/calls/cancel");
  assert.equal(f.calls[0].init.credentials, "omit");
  assert.equal(f.calls[0].init.redirect, "error");
  const body = JSON.parse(f.calls[0].init.body);
  assert.equal(body.protocol, "EZERO-CALL-CANCEL-REQUEST-1");
  assert.equal(body.cancelProof.payload.callId, callId);
  assert.equal(body.cancelProof.payload.installationId, installationId);
  assert.equal(body.cancelProof.payload.cancelNonce.length, 32);
  assert.equal(body.cancelProof.signature, "B".repeat(86));
  assert.equal("X-EZERO-Call-Delivery-Internal" in f.calls[0].init.headers, false);
  assert.equal(f.sandbox.signedPayload.protocol, "E-ZERO-SAVED-FRIEND-CALL-CANCEL-1");
});

test("client refuses to sign cancellation for a different caller identity", async () => {
  const f = loadClient({ identity: { fingerprint: recipientFingerprint, publicKeySpki: "OTHER_KEY" } });
  await assert.rejects(() => f.api.cancelPendingCall({
    signedInvite, relationshipId, recipientFingerprint, installationId
  }), /CALL_CANCEL_CALLER_IDENTITY_MISMATCH/);
  assert.equal(f.calls.length, 0);
});

test("client reports provider failure without claiming recipient ringing stopped", async () => {
  const f = loadClient({ fetchImpl: async () => new Response(JSON.stringify({
    status: "CANCELLED", callId, wakeStatus: "FAILED", error: "FCM_CANCEL_WAKE_NOT_CONFIRMED"
  }), { status: 503 }) });
  const result = await f.api.cancelPendingCall({
    signedInvite, relationshipId, recipientFingerprint, installationId
  });
  assert.equal(result.providerAccepted, false);
  assert.equal(result.recipientRingingStopped, false);
});

test("client rejects installation binding not matching the signed invite cancellation context", async () => {
  const f = loadClient();
  await assert.rejects(() => f.api.cancelPendingCall({
    signedInvite, relationshipId, recipientFingerprint, installationId: "bad"
  }), /CALL_CANCEL_INVITE_BINDING_INVALID/);
  assert.equal(f.calls.length, 0);
});

console.log("EZERO_CALL_CANCELLATION_CLIENT_V1_PASS");

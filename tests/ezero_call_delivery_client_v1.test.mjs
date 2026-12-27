import test from "node:test";
import assert from "node:assert/strict";

const b64url = value => Buffer.from(value).toString("base64url");
const origin = "https://coma39658-ctrl.github.io";
const callerFingerprint = "AA:".repeat(31) + "AA";
const recipientFingerprint = "BB:".repeat(31) + "BB";
const relationshipId = "c".repeat(64);
const callId = "C".repeat(32);
const nonce = "N".repeat(32);
const expiresAt = Date.now() + 20_000;
const signedInvite = {
  payload: {
    v: 1, protocol: "E-ZERO-SAVED-FRIEND-CALL-1", origin,
    callerFingerprint, callerPublicKeySpki: "A".repeat(100),
    recipientFingerprint, relationshipId, callId, nonce,
    mode: "video", issuedAt: Date.now(), expiresAt
  },
  signature: "S".repeat(86)
};
const inviteCode = "EZERO-CALL1." + b64url(JSON.stringify(signedInvite));
const source = await import("../js/ezero_call_delivery_client_v1.js");

function setup(fetchImpl) {
  globalThis.isSecureContext = true;
  globalThis.location = { origin };
  globalThis.EZERO_CONNECT_SAVED_CALLS = {
    async createCallInvite(args) {
      assert.deepEqual(args, { recipientFingerprint, mode: "video" });
      return { inviteCode, callId, mode: "video", recipientFingerprint, expiresAt };
    }
  };
  globalThis.fetch = fetchImpl;
  return globalThis.EZERO_CALL_DELIVERY_V1;
}

test("creates a fresh signed saved-friend invite and sends only the signed envelope to the gateway", async () => {
  let captured;
  const api = setup(async (url, init) => {
    captured = { url, init, body: JSON.parse(init.body) };
    return Response.json({ status: "PENDING", callId, wakeStatus: "SENT" }, { status: 201 });
  });
  const result = await api.createPendingCall({ recipientFingerprint, mode: "video" });
  assert.equal(captured.url, origin + "/v1/calls/pending");
  assert.equal(captured.init.credentials, "omit");
  assert.equal(captured.init.redirect, "error");
  assert.deepEqual(captured.body, {
    protocol: "EZERO-CALL-PENDING-REQUEST-1", signedInvite
  });
  assert.equal(result.callId, callId);
  assert.equal(result.providerAccepted, true);
  assert.equal(result.recipientRingingConfirmed, false);
});

test("provider failure is not reported as a pending call", async () => {
  const api = setup(async () => Response.json({ error: "FCM_SEND_FAILED" }, { status: 503 }));
  await assert.rejects(() => api.createPendingCall({ recipientFingerprint, mode: "video" }),
    /FCM_SEND_FAILED/);
});

test("rejects a mismatched invite returned by the saved-call signer", async () => {
  globalThis.isSecureContext = true;
  globalThis.location = { origin };
  globalThis.EZERO_CONNECT_SAVED_CALLS = {
    async createCallInvite() {
      return { inviteCode, callId, mode: "audio", recipientFingerprint, expiresAt };
    }
  };
  globalThis.fetch = async () => { throw new Error("must not fetch"); };
  await assert.rejects(() => globalThis.EZERO_CALL_DELIVERY_V1.createPendingCall({
    recipientFingerprint, mode: "video"
  }), /CALL_DELIVERY_INVITE_CREATION_INVALID/);
});
console.log("EZERO_CALL_DELIVERY_CLIENT_V1_PASS");

import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import { canonicalCallCancel, createSignedCallCancel } from "../signaling/cloudflare/src/fcm_call_wake_sender_v1.js";

const b64url = value => Buffer.from(value).toString("base64url");
const callId = "CALL_123456789012345678901234";
const callNonce = "ORIGINAL_CALL_NONCE_123456";
const cancelNonce = "SERVER_CANCEL_NONCE_123456";

test("server cancellation wake signs exact call ID and original call nonce", async () => {
  const pair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const privateKey = pair.privateKey.export({ format: "der", type: "pkcs8" });
  const publicKey = pair.publicKey;
  const now = 1_800_000_000_000;
  const cancelledAt = now;
  const env = {
    CALL_WAKE_SIGNING_PRIVATE_KEY_PKCS8_BASE64URL: b64url(privateKey)
  };
  const wake = await createSignedCallCancel(env, {
    callId, callNonce, cancelledAt, cancelNonce
  }, now);
  assert.equal(Buffer.from(canonicalCallCancel({
    callId, callNonce, cancelledAt, cancelNonce
  })).toString("utf8"), [
    "EZERO_CALL_CANCEL_V1",
    "cancel_v=1",
    `call_id=${callId}`,
    `call_nonce=${callNonce}`,
    `cancelled_at=${cancelledAt}`,
    `cancel_nonce=${cancelNonce}`,
    ""
  ].join("\n"));
  assert.deepEqual(Object.keys(wake).sort(), [
    "cancel_v", "call_id", "call_nonce", "cancelled_at", "cancel_nonce", "server_sig"
  ].sort());
  assert.equal(wake.cancel_v, "1");
  assert.equal(wake.call_id, callId);
  assert.equal(wake.call_nonce, callNonce);
  assert.equal(wake.cancelled_at, String(cancelledAt));
  const signature = Buffer.from(wake.server_sig, "base64url");
  assert.equal(verify("sha256", Buffer.from(canonicalCallCancel({
    callId, callNonce, cancelledAt, cancelNonce
  })), publicKey, signature), true);
  assert.equal(verify("sha256", Buffer.from(canonicalCallCancel({
    callId, callNonce: "DIFFERENT_ORIGINAL_NONCE_123", cancelledAt, cancelNonce
  })), publicKey, signature), false);
});

test("cancellation sender rejects stale, future, and malformed cancellation envelopes", async () => {
  const pair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const env = {
    CALL_WAKE_SIGNING_PRIVATE_KEY_PKCS8_BASE64URL: b64url(
      pair.privateKey.export({ format: "der", type: "pkcs8" })
    )
  };
  const now = 1_800_000_000_000;
  await assert.rejects(() => createSignedCallCancel(env, {
    callId, callNonce, cancelledAt: now - 120_001, cancelNonce
  }, now), /CALL_CANCEL_TIME_OUT_OF_RANGE/);
  await assert.rejects(() => createSignedCallCancel(env, {
    callId, callNonce, cancelledAt: now + 5_001, cancelNonce
  }, now), /CALL_CANCEL_TIME_OUT_OF_RANGE/);
  await assert.rejects(() => createSignedCallCancel(env, {
    callId, callNonce: "bad", cancelledAt: now, cancelNonce
  }, now), /CALL_CANCEL_CALL_NONCE_INVALID/);
});

console.log("EZERO_FCM_CALL_CANCEL_SENDER_V1_PASS");

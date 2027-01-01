"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { webcrypto } = require("node:crypto");
global.crypto = webcrypto;
global.window = {};
require("../js/ezero_a05_call_wake_adapter_v1.js");
const adapter = global.EZERO_A05_CALL_WAKE_ADAPTER_V1;
const invite = "https://coma39658-ctrl.github.io/null-bench/ezero_trusted_friends_staging_20261106.html?mode=audio#room=ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef.abcdefghijklmnopqrstuvwxyzABCDEFGH1234567890123456789012345";
const now = Date.now();
const base = {
  inviteLink: invite, callId: "0123456789abcdef0123456789abcdef",
  recipientFingerprint: "a".repeat(64), mode: "audio",
  issuedAt: now, wakeExpiresAt: now + 120_000,
  sign: async canonical => "sig:" + "x".repeat(48)
};
test("creates signed wake descriptor bound to existing a05 link without disclosing link or room token", async () => {
  const result = await adapter.prepare(base);
  assert.equal(result.payload.protocol, "E-ZERO-A05-CALL-WAKE-1");
  assert.equal(result.payload.callId, base.callId);
  assert.equal(result.payload.inviteDigest.length, 64);
  assert.equal(result.payload.wakeExpiresAt, base.wakeExpiresAt);
  assert.equal(JSON.stringify(result).includes("guestToken"), false);
  assert.equal(JSON.stringify(result).includes("#room="), false);
  assert.equal(JSON.stringify(result).includes("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef"), false);
});
test("rejects non-canonical origins and unrelated Saved Calls links", async () => {
  await assert.rejects(() => adapter.prepare({...base, inviteLink: invite.replace("coma39658-ctrl.github.io", "evil.example")}), /A05_WAKE_INVITE_NOT_CANONICAL/);
  await assert.rejects(() => adapter.prepare({...base, inviteLink: "https://coma39658-ctrl.github.io/null-bench/?mode=audio#room=x"}), /A05_WAKE_INVITE_NOT_CANONICAL/);
});
test("rejects wake windows longer than 120 seconds", async () => {
  await assert.rejects(() => adapter.prepare({...base, wakeExpiresAt: now + 120_001}), /A05_WAKE_WINDOW_INVALID/);
});
test("rejects a callId that is not the caller's shared 32-hex identity", async () => {
  await assert.rejects(() => adapter.prepare({...base, callId: "different"}), /A05_WAKE_ARGUMENT_INVALID/);
});
test("rejects empty signer output", async () => {
  await assert.rejects(() => adapter.prepare({...base, sign: async () => ""}), /A05_WAKE_SIGNATURE_INVALID/);
});

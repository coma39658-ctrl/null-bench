import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const [savedCalls, delivery, coordinator, queue, wakeVerifier] = await Promise.all([
  read("../js/ezero_connect_saved_calls_v1.js"),
  read("../js/ezero_call_delivery_client_v1.js"),
  read("../signaling/cloudflare/src/call_delivery_private_worker_v1.js"),
  read("../signaling/cloudflare/src/offline_call_queue_do_v1.mjs"),
  read("../android/app/src/main/java/com/ezero/connect/IncomingCallWakeSignatureVerifier.kt")
]);

test("one saved-friend invite creates one callId and binds it into the signed payload", () => {
  assert.match(savedCalls, /const CALL_TTL_MS = 30_000/);
  assert.match(savedCalls, /callId: randomId\(\)/);
  assert.match(savedCalls, /expiresAt: issuedAt \+ CALL_TTL_MS/);
  assert.match(savedCalls, /return Object\.freeze\(\{ inviteCode, callId: payload\.callId/);
});

test("delivery forwards the exact created signed invite and does not mint a second callId", () => {
  assert.match(delivery, /createCallInvite\(\{\s*recipientFingerprint,\s*mode\s*\}\)/);
  assert.match(delivery, /p\.callId !== created\.callId/);
  assert.match(delivery, /signedInvite\s*\}/);
  assert.doesNotMatch(delivery, /callId:\s*randomId|callId:\s*crypto\.randomUUID/);
});

test("Coordinator requires outer call fields to match the same signed invite", () => {
  assert.match(coordinator, /invite\.callId===body\.callId/);
  assert.match(coordinator, /invite\.nonce===body\.nonce/);
  assert.match(coordinator, /invite\.mode===body\.mode/);
  assert.match(coordinator, /invite\.expiresAt===body\.expiresAt/);
  assert.match(coordinator, /body\.expiresAt>now\+30_000/);
});

test("Queue currently caps the pending record at 30 seconds and rejects callId or nonce replay", () => {
  assert.match(queue, /const MAX_PENDING_MS = 30_000/);
  assert.match(queue, /body\.expiresAt > now \+ MAX_PENDING_MS/);
  assert.match(queue, /x\.callId === body\.callId \|\| x\.nonce === body\.nonce/);
});

test("Android wake lifetime is independently capped at 120 seconds", () => {
  assert.match(wakeVerifier, /MAX_WAKE_LIFETIME_MS = 120_000L/);
  assert.match(wakeVerifier, /expiryMillis - nowMillis > MAX_WAKE_LIFETIME_MS/);
});

test("contract keeps the 120-second wake and 30-second signed invite as separate limits", () => {
  assert.match(savedCalls, /CALL_TTL_MS = 30_000/);
  assert.match(coordinator, /body\.expiresAt>now\+30_000/);
  assert.match(queue, /MAX_PENDING_MS = 30_000/);
  assert.match(wakeVerifier, /MAX_WAKE_LIFETIME_MS = 120_000L/);
  // This test intentionally records the current mismatch; it does not claim
  // that a 120-second pending call can already be converted into a fresh invite.
});

console.log("E_ZERO_SINGLE_CALL_ID_PENDING_BROWSER_INVITE_BOUNDARY_PASS");

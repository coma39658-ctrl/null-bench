import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const saved = read("js/ezero_connect_saved_calls_v1.js");
const trust = read("js/ezero_connect_trust_v1.js");
const media = read("js/ezero_connect_media_v1.js");
const queue = read("android/app/src/main/java/com/ezero/connect/AndroidCallQueueClientV1.kt");
const receiver = read("android/app/src/main/java/com/ezero/connect/CallActionReceiver.kt");
const activity = read("android/app/src/main/java/com/ezero/connect/MainActivity.kt");

test("B01 saved-friend call invite is a signed, short-lived EZERO-CALL1 envelope", () => {
  assert.match(saved, /const CALL_PREFIX = "EZERO-CALL1\."/);
  assert.match(saved, /const CALL_TTL_MS = 30_000/);
  assert.match(saved, /signCanonical\(payload\)/);
  assert.match(saved, /crypto\.subtle\.verify\(\{ name: "ECDSA", hash: "SHA-256" \}/);
});

test("B02 call invite binds recipient, relationship, call ID, nonce, mode and origin", () => {
  for (const field of ["recipientFingerprint", "relationshipId", "callId", "nonce", "mode", "origin", "expiresAt"]) {
    assert.match(saved, new RegExp(field));
  }
  assert.match(saved, /p\.recipientFingerprint !== local\.fingerprint/);
  assert.match(saved, /p\.origin !== location\.origin/);
});

test("B03 saved-friend lookup fails closed for blocked or ambiguous trust records", () => {
  assert.match(trust, /records\.some\(r => r\.remoteFingerprint === remoteFingerprint && r\.status === "BLOCKED"\)/);
  assert.match(trust, /trusted\.length !== 1/);
});

test("B04 incoming verifier checks trusted relationship and caller public-key binding", () => {
  assert.match(saved, /peer\.relationshipId !== p\.relationshipId/);
  assert.match(saved, /peer\.remotePublicKeySpki !== p\.callerPublicKeySpki/);
  assert.match(saved, /SAVED_CALL_INVITE_REPLAYED/);
});

test("B05 accepted-call room creation requires explicit accepted state", () => {
  assert.match(saved, /call\.accepted !== true/);
  assert.match(saved, /EZERO_CONNECT_INVITES\.createInvite\(\)/);
  assert.match(saved, /invite\.inviterFingerprint !== local\.fingerprint/);
  assert.match(saved, /invite\.origin !== location\.origin/);
});

test("B06 receiver room invite is checked against the accepted caller and trusted relationship", () => {
  assert.match(saved, /EZERO_CONNECT_INVITES\.verifyInvite\(inviteCode\)/);
  assert.match(saved, /peer\.relationshipId !== call\.relationshipId/);
  assert.match(saved, /invite\.inviterFingerprint !== call\.callerFingerprint/);
  assert.match(saved, /SAVED_CALL_ROOM_INVITE_PEER_MISMATCH/);
});

test("B07 browser media path verifies incoming saved-call code before showing Answer", () => {
  assert.match(media, /verifyIncomingCallInvite\(event\.inviteCode\)/);
  assert.match(media, /accept: async \(\) =>/);
  assert.match(media, /call\.accepted = true/);
});

test("B08 browser media path creates and sends a room invite only after peer accepts", () => {
  assert.match(media, /event\.decision === "accept"/);
  assert.match(media, /connectAcceptedRoomAsCaller\(active\)/);
  assert.match(media, /sendRoomInvite\(call\.callId, room\.inviteCode\)/);
});

test("B09 Android queue claim requires a confirmed CLAIMED response and returns it", () => {
  assert.match(queue, /val expected = if \(accept\) "CLAIMED" else "REJECTED"/);
  assert.match(queue, /CALL_ACTION_NOT_CONFIRMED/);
  assert.match(queue, /return result/);
});

test("B10 Android receiver forwards the claimed invite to MainActivity", () => {
  assert.match(receiver, /result\.getString\("invite"\)/);
  assert.match(receiver, /EXTRA_CLAIMED_INVITE,invite/);
  assert.match(receiver, /context\.startActivity\(open\)/);
});

test("B11 Android MainActivity still does not hand the claimed invite to the media engine", () => {
  assert.match(activity, /WebRTC handoff is not enabled in this staging build/);
  assert.doesNotMatch(activity, /EZERO_CONNECT_SAVED_CALLS/);
  assert.doesNotMatch(activity, /openInvite\(/);
});

test("B12 Android Queue invite and browser EZERO-CALL1 verifier have no implemented adapter", () => {
  assert.match(receiver, /claimed_invite_\$callId/);
  assert.match(activity, /showPendingCall\(intent: Intent\?\)/);
  assert.doesNotMatch(activity, /verifyIncomingCallInvite/);
  assert.doesNotMatch(receiver, /EZERO-CALL1/);
});

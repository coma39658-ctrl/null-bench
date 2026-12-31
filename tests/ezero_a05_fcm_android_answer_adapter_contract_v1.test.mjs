import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const [page, signaling, delivery, media, savedCalls, receiver, main] = await Promise.all([
  read("../ezero_trusted_friends_staging_20261106.html"),
  read("../js/ezero_trusted_stage_signaling_v0_1.js"),
  read("../js/ezero_call_delivery_client_v1.js"),
  read("../js/ezero_connect_media_v1.js"),
  read("../js/ezero_connect_saved_calls_v1.js"),
  read("../android/app/src/main/java/com/ezero/connect/CallActionReceiver.kt"),
  read("../android/app/src/main/java/com/ezero/connect/MainActivity.kt")
]);

test("PR branch uses its startup invite parser, not the preserved baseline public API", () => {
  assert.ok(signaling.includes("const incoming=invitation()"));
  assert.ok(signaling.includes("location.hash"));
  assert.ok(signaling.includes("ezeroAutoAccept"));
  assert.ok(!signaling.includes("window.EZERO_AUTO_CALL"));
  assert.ok(!signaling.includes("openInvite(link)"));
});

test("a05 HTML loads signaling and controls but not candidate media or delivery modules", () => {
  assert.ok(page.includes("ezero_trusted_stage_signaling_v0_1.js"));
  assert.ok(page.includes("ezero_trusted_friend_foreground_client_candidate_v0_1.js"));
  assert.ok(page.includes("ezero_trusted_friends_controls_candidate_v0_1.js"));
  assert.ok(!page.includes("ezero_connect_media_v1.js"));
  assert.ok(!page.includes("ezero_call_delivery_client_v1.js"));
});

test("delivery client forwards the signed invite envelope without inventing a new invite format", () => {
  assert.match(delivery, /EZERO-CALL-PENDING-REQUEST-1/);
  assert.match(delivery, /signedInvite/);
  assert.match(delivery, /recipientRingingConfirmed:\s*false/);
});

test("candidate media module source defines invite creation and foreground inbox delivery", () => {
  assert.match(media, /createCallInvite\(\{\s*recipientFingerprint,\s*mode\s*\}\)/);
  assert.match(media, /sendCallInvite\(invite\.inviteCode\)/);
  assert.match(savedCalls, /createCallInvite/);
  assert.match(savedCalls, /sendCallInvite/);
});

test("native Answer forwards the claimed invite but does not claim WebRTC is connected", () => {
  assert.match(receiver, /EXTRA_CLAIMED_INVITE,\s*invite/);
  assert.match(main, /WebRTC handoff is not enabled/);
});

test("a05 page does not activate the independent delivery client before single-invite adapter exists", () => {
  assert.match(page, /ezero_trusted_friend_foreground_client_candidate_v0_1\.js/);
  assert.doesNotMatch(page, /ezero_call_delivery_client_v1\.js/);
});

test("adapter remains gated until an authenticated native-to-browser handoff is implemented", async () => {
  const contract = await read("../docs/EZERO_A05_FCM_ANDROID_ANSWER_ADAPTER_CONTRACT_STAGING.md");
  assert.match(contract, /Missing adapter seam \(blocking\)/);
  assert.match(contract, /Do not enable the FCM adapter or change the a05 call button/);
  assert.match(contract, /one-time, authenticated Android-to-browser handoff/);
});

console.log("E_ZERO_A05_FCM_ANDROID_ANSWER_ADAPTER_BOUNDARY_PASS");

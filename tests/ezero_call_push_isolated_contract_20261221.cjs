#!/usr/bin/env node
"use strict";

// RED contract for the isolated incoming-call Push implementation.
// Expected to fail against a05 until the dedicated Push path is implemented.
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const read = p => fs.readFileSync(path.join(root, p), "utf8");
const sw = read("service-worker.js");
const app = read("ezero_trusted_friends_staging_20261106.html");
const friendSave = read("js/ezero_saved_friend_stage_people_v0_1.js");
const foreground = read("js/ezero_trusted_friend_foreground_client_candidate_v0_1.js");
const pushClientPath = path.join(root, "js/ezero_call_push_client_v0_1.js");
const pushClient = fs.existsSync(pushClientPath) ? fs.readFileSync(pushClientPath, "utf8") : "";

const checks = [
  ["service worker handles push events", /addEventListener\(["']push["']/.test(sw)],
  ["service worker handles notification clicks", /addEventListener\(["']notificationclick["']/.test(sw)],
  ["secure app registers a push worker", /serviceWorker\.register\(/.test(app + pushClient)],
  ["friend save event is emitted after verified local save", /ezero:friend-local-saved/.test(friendSave)],
  ["verified friend save automatically starts foreground inbox", /addEventListener\(["\x27]ezero:friend-local-saved["\x27]/.test(foreground) && /openOwnerInbox\(\)\.catch/.test(foreground)],
  ["saved friend is automatically trusted after inbox connects", /openOwnerInbox\(\)\.then\(async\(\)=>\s*\{[\s\S]*?await setFriendTrust\(fp,true\)/.test(foreground)],
  ["incoming call UI retains explicit Accept", /id=["']ezeroAutoAccept["']/.test(app)],
  ["foreground inbox does not auto-accept incoming calls", /confirmIncomingVisible/.test(foreground) && !/getUserMedia\(/.test(foreground)],
  ["service worker never requests microphone or camera", !/getUserMedia|mediaDevices|RTCPeerConnection/.test(sw)],
  ["friend-save gesture unlocks ringtone before async save work", /EZERO_INCOMING_RING_UNLOCK/.test(friendSave) && /EZERO_INCOMING_RING_UNLOCK\?\.\(\);[\s\S]*?savingFriend=true/.test(friendSave)],
  ["incoming ringtone is unlocked through the actual immersive call AudioContext", /EZERO_INCOMING_RING_UNLOCK/.test(read("js/ezero_immersive_video_call_v0_1.js")) && /ringContext\.resume\(\)/.test(read("js/ezero_immersive_video_call_v0_1.js"))],
  ["incoming ringtone still waits for a verified visible invite", /document\.addEventListener\(["']ezero:auto-incoming-open["'],showIncoming\)/.test(read("js/ezero_immersive_video_call_v0_1.js")) && /function showIncoming\(\)/.test(read("js/ezero_immersive_video_call_v0_1.js"))],
  ["one explicit Accept opens and starts the existing a05 invitation without a second in-page Accept", /const accept=button\(t\("accept"\),async\(\)=>/.test(read("js/ezero_trusted_friends_controls_candidate_v0_1.js")) && /openInvite\(selected\.invite\)[\s\S]*?EZERO_AUTO_CALL\?\.accept/.test(read("js/ezero_trusted_friends_controls_candidate_v0_1.js")) && /ezeroAutoAccept/.test(app)]
];

let failed = 0;
for (const [name, ok] of checks) {
  process.stdout.write((ok ? "PASS " : "FAIL ") + name + "\n");
  if (!ok) failed++;
}
process.stdout.write(`RESULT ${checks.length - failed} PASS / ${failed} FAIL\n`);
process.exitCode = failed ? 1 : 0;

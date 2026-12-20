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
  ["friend-save gesture unlocks ringtone before async save work", /EZERO_TRUSTED_RINGTONE_UNLOCK/.test(friendSave) && /EZERO_TRUSTED_RINGTONE_UNLOCK\?\.\(\);[\s\S]*?savingFriend=true/.test(friendSave)],
  ["trusted incoming call starts ringtone only after visible verified invite", /api\.on\(["']incoming["']/.test(read("js/ezero_trusted_friends_controls_candidate_v0_1.js")) && /startRingtone\(\)/.test(read("js/ezero_trusted_friends_controls_candidate_v0_1.js"))],
  ["explicit Accept remains required before opening invite", /const review=button\(t\("review"\)/.test(read("js/ezero_trusted_friends_controls_candidate_v0_1.js")) && /ezeroAutoAccept/.test(app)]
];

let failed = 0;
for (const [name, ok] of checks) {
  process.stdout.write((ok ? "PASS " : "FAIL ") + name + "\n");
  if (!ok) failed++;
}
process.stdout.write(`RESULT ${checks.length - failed} PASS / ${failed} FAIL\n`);
process.exitCode = failed ? 1 : 0;

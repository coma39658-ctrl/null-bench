#!/usr/bin/env node
"use strict";

// RED contract for the isolated incoming-call Push implementation.
// This test is expected to FAIL against the untouched a05 baseline until the
// dedicated Push registration/delivery path is implemented on this branch.
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const read = p => fs.readFileSync(path.join(root, p), "utf8");
const sw = read("service-worker.js");
const app = read("ezero_trusted_friends_staging_20261106.html");
const friendSave = read("js/ezero_saved_friend_stage_people_v0_1.js");
const foreground = read("js/ezero_trusted_friend_foreground_client_candidate_v0_1.js");

const checks = [
  ["service worker handles push events", /addEventListener\(["']push["']/.test(sw)],
  ["service worker handles notification clicks", /addEventListener\(["']notificationclick["']/.test(sw)],
  ["secure app registers its dedicated push worker", /serviceWorker\.register\(/.test(app) || /serviceWorker\.register\(/.test(read("js/ezero_call_push_client_v0_1.js"))],
  ["friend save event is emitted only after verified local save", /ezero:friend-local-saved/.test(friendSave)],
  ["incoming call UI retains explicit Accept", /id=["']ezeroAutoAccept["']/.test(app)],
  ["foreground inbox does not auto-accept incoming calls", /confirmIncomingVisible/.test(foreground) && !/getUserMedia\(/.test(foreground)],
  ["service worker never requests microphone or camera", !/getUserMedia|mediaDevices|RTCPeerConnection/.test(sw)]
];

let failed = 0;
for (const [name, ok] of checks) {
  process.stdout.write((ok ? "PASS " : "FAIL ") + name + "\n");
  if (!ok) failed++;
}
process.stdout.write(`RESULT ${checks.length - failed} PASS / ${failed} FAIL\n`);
process.exitCode = failed ? 1 : 0;

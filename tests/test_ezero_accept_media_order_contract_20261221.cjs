#!/usr/bin/env node
"use strict";

// Static source-order contract for explicit Accept -> verified signal -> WebRTC media.
// This proves source wiring only; it does not prove browser permissions or real-phone audio.
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const read = p => fs.readFileSync(path.join(root, p), "utf8");
const engine = read("js/ezero_saved_friend_stage_engine_v0_1.js");
const signaling = read("js/ezero_trusted_stage_signaling_v0_1.js");
const worker = read("service-worker.js");
const foreground = read("js/ezero_trusted_friend_foreground_client_candidate_v0_1.js");
const controls = read("js/ezero_trusted_friends_controls_candidate_v0_1.js");

const acceptStart = signaling.indexOf("async function accept()");
const acceptEnd = signaling.indexOf('document.addEventListener("ezero:signal-ready"', acceptStart);
const acceptBody = acceptStart >= 0 && acceptEnd > acceptStart
  ? signaling.slice(acceptStart, acceptEnd) : "";
const initStart = engine.indexOf("async function initPeer()");
const initEnd = engine.indexOf("function attachChannel(", initStart);
const initBody = initStart >= 0 && initEnd > initStart
  ? engine.slice(initStart, initEnd) : "";
const applyStart = engine.indexOf("function applyIncomingSignal(type)");
const applyEnd = engine.indexOf('$("createOffer").addEventListener', applyStart);
const applyBody = applyStart >= 0 && applyEnd > applyStart
  ? engine.slice(applyStart, applyEnd) : "";
const checks = [
  ["incoming call still requires explicit Accept", /\$\("ezeroAutoAccept"\)\.addEventListener\("click",accept\)/.test(signaling)],
  ["Accept handler starts signaling but does not acquire microphone early", /session=\{role:"guest"/.test(acceptBody) && /connectSocket\(session\)/.test(acceptBody) && !/getUserMedia|mediaDevices/.test(acceptBody)],
  ["verified incoming offer routes through the signed signal controller", /EZERO_SIGNED_SIGNAL_CONTROL\?\.applyIncoming/.test(signaling) && /Promise\.resolve\(\)\.then\(\(\)=>apply\(kind\)\)/.test(signaling)],
  ["signed signal controller is bound to the core incoming offer handler", /EZERO_SIGNED_SIGNAL_CONTROL=Object\.freeze\(\{\s*applyIncoming:applyIncomingSignal/.test(engine)],
  ["incoming offer is verified before peer media is opened", /parseSignal\("offer"\)[\s\S]*?const p=await initPeer\(\)/.test(applyBody)],
  ["WebRTC acquires microphone only inside initPeer after that path", /getUserMedia\(mediaConstraints\(\)\)/.test(initBody)],
  ["audio mode requests microphone and not camera", /audio:\{echoCancellation:true,noiseSuppression:true,autoGainControl:true\}[\s\S]*?video:requestedMode==="video"/.test(engine)],
  ["video mode requests camera only when selected", /video:requestedMode==="video"\?\{facingMode/.test(engine)],
  ["incoming notification has one Accept action, not a review-then-Accept sequence", /const accept=button\(t\("accept"\),async\(\)=>/.test(controls) && !/const review=button\(t\("review"\)/.test(controls)],
  ["one Accept validates the invite, pins the expected friend, opens a05 invite, then starts accept", /safeInvite\(selected\.invite,selected\.kind\)[\s\S]*?ezero:expected-peer-fingerprint[\s\S]*?openInvite\(selected\.invite\)[\s\S]*?const start=window\.EZERO_AUTO_CALL\?\.accept[\s\S]*?await start\(\)/.test(controls)],
  ["decline path remains separate from media acquisition", /function declineIncoming\(\)[\s\S]*?closeRoom\(\)/.test(signaling)],
  ["foreground inbox and service worker do not open call media", !/getUserMedia|mediaDevices/.test(foreground) && !/getUserMedia|mediaDevices|RTCPeerConnection/.test(worker)]
];
let failed = 0;
for (const [name, ok] of checks) {
  process.stdout.write((ok ? "PASS " : "FAIL ") + name + "\n");
  if (!ok) failed++;
}
process.stdout.write(`RESULT ${checks.length - failed} PASS / ${failed} FAIL\n`);
process.exitCode = failed ? 1 : 0;

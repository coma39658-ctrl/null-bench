"use strict";
const fs = require("node:fs");
const assert = require("node:assert/strict");

const workerPath = "signaling/cloudflare/src/worker_pr261_signed_call_challenge_v2_20261130.js";
const smokePath = "tests/ezero_pr266_signaling_worker_live_smoke_20261206.mjs";
const worker = fs.readFileSync(workerPath, "utf8");
const smoke = fs.readFileSync(smokePath, "utf8");

// Match the exact Worker-side envelope contract before accepting the synthetic smoke.
assert.match(worker, /m\.kind!==kind/);
assert.match(worker, /!SIGNAL_ID\.test\(m\.callId\s*\|\|\s*""\)/);
assert.match(worker, /!SIGNAL_ID\.test\(m\.signalId\s*\|\|\s*""\)/);
assert.match(worker, /!SIGNAL_ID\.test\(m\.inReplyToSignalId\s*\|\|\s*""\)/);
assert.match(worker, /host\.offerSignalId!==m\.inReplyToSignalId/);

// Smoke must send the required envelope and correlate its answer to the offer.
assert.match(smoke, /kind:"offer",callId,signalId:offerSignalId,payload:signal\("offer"\)/);
assert.match(smoke, /kind:"answer",callId,signalId:answerSignalId,inReplyToSignalId:offerSignalId,payload:signal\("answer"\)/);
assert.match(smoke, /const callId=randomBytes\(16\)\.toString\("hex"\),offerSignalId=randomBytes\(16\)\.toString\("hex"\),answerSignalId=randomBytes\(16\)\.toString\("hex"\)/);

// Guard against accidentally representing a static contract as a live or device proof.
assert.match(smoke, /synthetic relay smoke/i);
assert.match(smoke, /not ECDSA verification, SDP validation, WebRTC, or a phone call/i);
console.log("PR266_SIGNAL_ENVELOPE_STATIC_CONTRACT: PASS");

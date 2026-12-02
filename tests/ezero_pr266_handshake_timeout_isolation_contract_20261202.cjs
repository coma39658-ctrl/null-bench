"use strict";
const fs = require("node:fs");
const assert = require("node:assert/strict");

const client = fs.readFileSync("js/ezero_trusted_stage_signaling_v0_1.js", "utf8");
const worker = fs.readFileSync(
  "signaling/cloudflare/src/worker_pr261_signed_call_challenge_v2_20261130.js",
  "utf8"
);

// This experiment changes only the client-side WebSocket handshake wait.
assert.match(client, /const SIGNAL_HANDSHAKE_TIMEOUT_MS\s*=\s*20000\s*;/);
assert.match(client, /SIGNAL_WS_TIMEOUT[\s\S]{0,100}SIGNAL_HANDSHAKE_TIMEOUT_MS/);
assert.doesNotMatch(client, /client-timeout[\s\S]{0,80},\s*9000\s*\)/);

// Security gates must remain in place.
assert.match(worker, /request\.headers\.get\("Origin"\)\s*!==\s*env\.PUBLIC_ORIGIN/);
assert.match(worker, /sameProof\(m\.guestProof,ha\.guestProof\)/);
assert.match(client, /SIGNAL_ID\.test\(m\.callId/);
assert.match(client, /SIGNAL_ID\.test\(m\.signalId/);

console.log("PR266 handshake timeout isolation contract: PASS (6 assertions)");

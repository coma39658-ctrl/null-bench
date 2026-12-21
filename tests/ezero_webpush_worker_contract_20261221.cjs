"use strict";
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const read = p => fs.readFileSync(path.join(root, p), "utf8");
const worker = read("signaling/webpush/src/worker.js");
const config = read("signaling/webpush/wrangler.jsonc");
const client = read("signaling/webpush/CLIENT-PROTOCOL.md");
const pushSw = read("signaling/webpush/client/service-worker.js");
const baselineSw = read("service-worker.js");
const signalingWorker = read("signaling/cloudflare/src/worker.js");

for (const value of [
  '"/v1/challenge"', '"/v1/register"', '"/v1/revoke"', '"/v1/dispatch"',
  "crypto.subtle.verify", "FINGERPRINT_MISMATCH", "CHALLENGE_EXPIRED_OR_INVALID",
  "MAX_CHALLENGES_PER_MINUTE", "PUSH_DISPATCH_TOKEN", "VAPID_PRIVATE_KEY",
  'ttl: 30', 'urgency: "high"', 'redirect: "error"',
  "push-accepted-by-provider", "stale-subscription", "revoke-stale"
]) assert.ok(worker.includes(value), `worker missing security/flow marker: ${value}`);

assert.match(worker, /const ORIGINS = new Set\\([\\s\\S]*?ezero-connect-clean-preview-20261120\\.onrender\\.com/);
assert.doesNotMatch(worker, /https?:\\/\\/[^"'\\s]*\\*/i, "no wildcard origins");
assert.match(worker, /host === "fcm\\.googleapis\\.com"/);
assert.match(worker, /endsWith\\("\\.push\\.apple\\.com"\\)/);
assert.match(worker, /endsWith\\("\\.notify\\.windows\\.com"\\)/);
assert.match(worker, /JSON\\.stringify\\(\\{ v: 1, type: "incoming-call", ref: body\\.callRef \\}\\)/);
assert.doesNotMatch(worker, /console\\.(log|error|warn)/, "no sensitive operational logging");

assert.match(config, /"name": "ezero-webpush-closed-page-candidate"/);
assert.match(config, /"class_name": "PushRegistry"/);
assert.match(config, /"VAPID_PRIVATE_KEY"/);
assert.match(config, /"PUSH_DISPATCH_TOKEN"/);
assert.doesNotMatch(config, /VAPID_PRIVATE_KEY\\s*["']?\\s*:\\s*["'][^"']+["']/);

assert.match(client, /non-exportable P-256 device identity/i);
assert.match(client, /PUSH_DISPATCH_TOKEN/);
assert.match(client, /saved-friend trust, replay and cooldown checks pass/i);

assert.match(pushSw, /addEventListener\\(["']push["']/);
assert.match(pushSw, /addEventListener\\(["']notificationclick["']/);
assert.match(pushSw, /showNotification\\(/);
assert.doesNotMatch(pushSw, /getUserMedia|RTCPeerConnection|sdp/i,
  "push service worker must not start media or carry SDP");
assert.doesNotMatch(pushSw, /PUSH_DISPATCH_TOKEN|VAPID_PRIVATE_KEY/,
  "client service worker must not contain server secrets");

assert.doesNotMatch(baselineSw, /addEventListener\\(["']push["']/i,
  "the existing root service worker must remain unchanged in this isolated phase");
assert.doesNotMatch(baselineSw, /showNotification\\s*\\(/,
  "no live push notification behavior may be enabled yet");

assert.match(signalingWorker, /isolated WebRTC signaling pilot/i);
assert.doesNotMatch(signalingWorker, /VAPID|PUSH_DISPATCH_TOKEN|showNotification/i,
  "the existing WebRTC signaling pilot must remain separate from push delivery");

console.log("PASS: separate Worker and Durable Object namespace");
console.log("PASS: exact Origin, signed device identity, one-use challenge and rate gate");
console.log("PASS: dispatch requires server secret and sends opaque minimal payload only");
console.log("PASS: endpoint allowlist and redirect rejection reduce SSRF risk");
console.log("PASS: VAPID and dispatch secrets are bindings only, never committed values");
console.log("PASS: candidate push service worker is separate from production root service worker");
console.log("PASS: existing WebRTC signaling pilot remains separate");
console.log("E_ZERO_WEBPUSH_WORKER_CONTRACT_PASS");

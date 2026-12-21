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
  "ttl: 30", 'urgency: "high"', 'redirect: "error"',
  "push-accepted-by-provider", "stale-subscription", "revoke-stale"
]) assert.ok(worker.includes(value), "worker missing marker: " + value);

assert.ok(worker.includes('const ORIGINS = new Set(['));
assert.ok(worker.includes("https://ezero-connect-clean-preview-20261120.onrender.com"));
assert.ok(worker.includes('host === "fcm.googleapis.com"'));
assert.ok(worker.includes('host.endsWith(".push.apple.com")'));
assert.ok(worker.includes('host.endsWith(".notify.windows.com")'));
assert.ok(worker.includes('JSON.stringify({ v: 1, type: "incoming-call", ref: body.callRef })'));
assert.ok(worker.includes("{32}\\.[A-Za-z0-9_-]{43}"), "invite room separator must match a literal dot");
assert.doesNotMatch(worker, /console\.(log|error|warn)/, "no sensitive operational logging");

assert.ok(config.includes('"name": "ezero-webpush-closed-page-candidate"'));
assert.ok(config.includes('"class_name": "PushRegistry"'));
assert.ok(config.includes('"VAPID_PRIVATE_KEY"'));
assert.ok(config.includes('"PUSH_DISPATCH_TOKEN"'));
assert.doesNotMatch(config, /VAPID_PRIVATE_KEY\s*:\s*["'][^"']+["']/);

assert.match(client, /non-exportable P-256 device identity/i);
assert.ok(client.includes("PUSH_DISPATCH_TOKEN"));
assert.match(client, /saved-friend trust, replay and cooldown checks pass/i);

assert.match(pushSw, /addEventListener\(["']push["']/);
assert.match(pushSw, /addEventListener\(["']notificationclick["']/);
assert.match(pushSw, /showNotification\(/);
assert.doesNotMatch(pushSw, /getUserMedia|RTCPeerConnection|sdp/i);
assert.doesNotMatch(pushSw, /PUSH_DISPATCH_TOKEN|VAPID_PRIVATE_KEY/);

assert.doesNotMatch(baselineSw, /addEventListener\(["']push["']/i);
assert.doesNotMatch(baselineSw, /showNotification\s*\(/);
assert.match(signalingWorker, /isolated WebRTC signaling pilot/i);
assert.doesNotMatch(signalingWorker, /VAPID|PUSH_DISPATCH_TOKEN|showNotification/i);

console.log("PASS: isolated Worker routes and identity-proof markers");
console.log("PASS: exact Origin and literal invite-token separator");
console.log("PASS: candidate push service worker remains separate from root service worker");
console.log("PASS: existing WebRTC signaling pilot remains separate");
console.log("E_ZERO_WEBPUSH_WORKER_CONTRACT_PASS");

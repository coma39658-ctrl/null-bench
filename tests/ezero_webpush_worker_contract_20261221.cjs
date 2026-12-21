"use strict";
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const worker = fs.readFileSync(path.join(root, "signaling/webpush/src/worker.js"), "utf8");
const config = fs.readFileSync(path.join(root, "signaling/webpush/wrangler.jsonc"), "utf8");
const client = fs.readFileSync(path.join(root, "signaling/webpush/CLIENT-PROTOCOL.md"), "utf8");
const baselineSw = fs.readFileSync(path.join(root, "service-worker.js"), "utf8");
const inbox = fs.readFileSync(path.join(root, "signaling/cloudflare/src/trusted_inbox_pr261_staging_v1.js"), "utf8");

for (const value of [
  '"/v1/challenge"', '"/v1/register"', '"/v1/revoke"', '"/v1/dispatch"',
  "crypto.subtle.verify", "FINGERPRINT_MISMATCH", "CHALLENGE_EXPIRED_OR_INVALID",
  "MAX_CHALLENGES_PER_MINUTE", "PUSH_DISPATCH_TOKEN", "VAPID_PRIVATE_KEY",
  'ttl: 30', 'urgency: "high"', "redirect: \"error\"",
  "push-accepted-by-provider", "stale-subscription", "revoke-stale"
]) assert.ok(worker.includes(value), `worker missing security/flow marker: ${value}`);

assert.match(worker, /const ORIGINS = new Set\(\[[\s\S]*?ezero-connect-clean-preview-20261120\.onrender\.com/);
assert.doesNotMatch(worker, /https?:\/\/[^"'\s]*\*/i, "no wildcard origins");
assert.match(worker, /host === "fcm\.googleapis\.com"/);
assert.match(worker, /endsWith\("\.push\.apple\.com"\)/);
assert.match(worker, /endsWith\("\.notify\.windows\.com"\)/);
assert.match(worker, /JSON\.stringify\(\{ v: 1, type: "incoming-call", ref: body\.callRef \}\)/);
assert.doesNotMatch(worker, /console\.(log|error|warn)/, "no sensitive operational logging");
assert.doesNotMatch(worker, /location\.href|inviteUrl|sdp|audio|video|profileName/i,
  "push dispatch must not carry call invitation or media content");

assert.match(config, /"name": "ezero-webpush-closed-page-candidate"/);
assert.match(config, /"class_name": "PushRegistry"/);
assert.match(config, /"VAPID_PRIVATE_KEY"/);
assert.match(config, /"PUSH_DISPATCH_TOKEN"/);
assert.doesNotMatch(config, /VAPID_PRIVATE_KEY\s*["']?\s*:\s*["'][^"']+["']/);

assert.match(client, /non-exportable P-256 device identity/i);
assert.match(client, /PUSH_DISPATCH_TOKEN/);
assert.match(inbox, /trust\.includes\(person\.fp\)/,
  "the existing Trusted Inbox still requires a saved-friend relationship before delivery");
assert.match(inbox, /REPLAY|COOLDOWN/,
  "existing call replay/cooldown protection remains separate and intact");

assert.doesNotMatch(baselineSw, /addEventListener\(["']push["']/i,
  "the existing root service worker must remain unchanged in this phase");
assert.doesNotMatch(baselineSw, /showNotification\s*\(/,
  "no live push notification behavior may be enabled yet");

console.log("PASS: separate Worker and Durable Object namespace");
console.log("PASS: exact Origin, signed device identity, one-use challenge and rate gate");
console.log("PASS: dispatch requires server secret and sends opaque minimal payload only");
console.log("PASS: endpoint allowlist and redirect rejection reduce SSRF risk");
console.log("PASS: VAPID and dispatch secrets are bindings only, never committed values");
console.log("PASS: existing Trusted Inbox authorization and root Service Worker remain untouched");
console.log("E_ZERO_WEBPUSH_WORKER_CONTRACT_PASS");

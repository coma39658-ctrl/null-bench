"use strict";
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");
const read = p => fs.readFileSync(path.join(root, p), "utf8");
const doc = read("signaling/webpush/README.md");
const currentWorker = read("service-worker.js");
const foregroundClient = read("js/ezero_trusted_friend_foreground_client_candidate_v0_1.js");
const signalingReadme = read("signaling/cloudflare/README.md");

for (const phrase of [
  "not deployed",
  "VAPID private key",
  "subscription endpoint and encryption keys",
  "explicitly accepts or rejects",
  "powered-off device",
  "Do not log subscription secrets",
  "separate explicit approval"
]) assert.ok(doc.toLowerCase().includes(phrase.toLowerCase()), `missing contract phrase: ${phrase}`);

assert.doesNotMatch(currentWorker, /addEventListener\(["']push["']/i,
  "baseline root service worker must remain untouched in this isolated phase");
assert.doesNotMatch(currentWorker, /showNotification\s*\(/,
  "no production push notification behavior may be introduced in this isolated phase");
assert.match(foregroundClient, /A browser tab must be open/,
  "baseline foreground inbox limitation must remain documented");
assert.match(signalingReadme, /incoming-call push notifications.*NOT implemented/i,
  "existing signaling pilot must remain separate from push delivery");

for (const forbidden of [
  /VAPID_PRIVATE_KEY\s*=\s*["'][^"']+["']/i,
  /EZERO_WEBPUSH_SECRET\s*=\s*["'][^"']+["']/i,
  /-----BEGIN PRIVATE KEY-----/
]) assert.doesNotMatch(doc, forbidden, "no private key material may appear in the design contract");

console.log("E_ZERO_WEBPUSH_ISOLATED_CONTRACT_PASS");

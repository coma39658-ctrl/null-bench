#!/usr/bin/env node
/* Isolated PR156 Preview contract. Static source/config checks only.
 * This test does not deploy Workers, contact Cloudflare, or prove live calls.
 */
const fs = require("node:fs");
const assert = require("node:assert/strict");

const origin = "https://ezero-save-friend-pr156-preview-v2.onrender.com";
const signalingUrl = "wss://ezero-browser-signaling-pr156-preview-v2.coma39658.workers.dev";
const inboxUrl = "wss://ezero-trusted-inbox-pr156-preview-v2.coma39658.workers.dev";

const signalingConfig = JSON.parse(fs.readFileSync(
  "signaling/cloudflare/wrangler.pr156-preview-v2-20261116.jsonc", "utf8"));
const inboxConfig = JSON.parse(fs.readFileSync(
  "signaling/cloudflare/wrangler.trusted-pr156-preview-v2.jsonc", "utf8"));
const signalingWorker = fs.readFileSync("signaling/cloudflare/src/worker.js", "utf8");
const inboxWorker = fs.readFileSync(
  "signaling/cloudflare/src/trusted_inbox_pr156_preview_v2.js", "utf8");
const inboxFrontend = fs.readFileSync(
  "js/ezero_trusted_inbox_stage_config_20261106.js", "utf8");
const signalingFrontend = fs.readFileSync(
  "js/ezero_auto_signaling_config_pr156_preview_v2_20261116.js", "utf8");
const builder = fs.readFileSync(
  "scripts/build_ezero_secure_app_render_staging_20261107.py", "utf8");
const page = fs.readFileSync("ezero_trusted_friends_staging_20261106.html", "utf8");

assert.equal(signalingConfig.name, "ezero-browser-signaling-pr156-preview-v2");
assert.equal(signalingConfig.vars.PUBLIC_ORIGIN, origin);
assert.equal(signalingConfig.workers_dev, true);
assert.equal(signalingConfig.durable_objects.bindings.length, 1);
assert.equal(signalingConfig.durable_objects.bindings[0].name, "ROOMS");
assert.equal(signalingConfig.durable_objects.bindings[0].class_name, "SignalRoom");
assert.ok(signalingConfig.migrations.some(m =>
  m.tag === "v1" && m.new_sqlite_classes?.includes("SignalRoom")));
assert.ok(signalingWorker.includes("env.PUBLIC_ORIGIN"));
assert.ok(signalingWorker.includes("SignalRoom"));
assert.ok(builder.includes(signalingUrl));
assert.ok(builder.includes('new_ws = "' + signalingUrl + '"'));

assert.equal(inboxConfig.name, "ezero-trusted-inbox-pr156-preview-v2");
assert.equal(inboxConfig.vars.PUBLIC_ORIGIN, origin);
assert.equal(inboxConfig.workers_dev, true);
assert.equal(inboxConfig.durable_objects.bindings.length, 1);
assert.equal(inboxConfig.durable_objects.bindings[0].name, "TRUSTED_INBOXES");
assert.equal(inboxConfig.durable_objects.bindings[0].class_name, "TrustedInbox");
assert.ok(inboxConfig.migrations.some(m =>
  m.tag === "v1" && m.new_sqlite_classes?.includes("TrustedInbox")));
assert.ok(inboxWorker.includes('const ORIGIN="' + origin + '"'));
assert.ok(inboxWorker.includes('const INVITE_PATH="/ezero_trusted_friends_staging_20261106.html"'));
assert.ok(inboxWorker.includes("verifyHello"));
assert.ok(inboxWorker.includes("crypto.subtle.verify"));
assert.ok(inboxWorker.includes("RECIPIENT_OFFLINE"));
assert.ok(inboxWorker.includes("ONE_CALL_PER_SOCKET"));

assert.match(inboxFrontend, /enabled:true/);
assert.ok(inboxFrontend.includes('websocketOrigin:"' + inboxUrl + '"'));
assert.ok(inboxFrontend.includes('version:"pr156-preview-v2-20261119"'));
assert.ok(signalingFrontend.includes('enabled:true'));
assert.ok(signalingFrontend.includes('websocketOrigin:"' + signalingUrl + '"'));
assert.ok(page.includes("ezero_trusted_inbox_stage_config_20261106.js"));
assert.ok(page.includes(inboxUrl), "Page CSP must allow only the intended PR156 inbox endpoint");
assert.ok(page.includes("wss://ezero-browser-signaling-pilot.coma39658.workers.dev"),
  "The source page's existing QR/WebRTC signaling endpoint must remain intact before preview build");
assert.ok(builder.includes('const old_ws = "' + "wss://ezero-browser-signaling-pilot.coma39658.workers.dev" + '"'));
assert.ok(builder.includes('const new_ws = "' + signalingUrl + '"'));
assert.ok(builder.includes('const new_inbox = "' + inboxUrl + '"'));
assert.ok(builder.includes("new_inbox"));
assert.ok(builder.includes("enabled:true"));

for (const source of [inboxFrontend, signalingFrontend]) {
  assert.ok(!/pr261-staging|pr266-staging|preview-origin-contract/.test(source),
    "PR156 frontend config must not silently point to PR261/PR266 or the separate origin-contract branch");
}
assert.ok(!/ezero-browser-signaling-pr266|ezero-trusted-inbox-pr261/.test(builder),
  "PR156 builder must not mix PR266/PR261 Worker endpoints");

console.log("PASS PR156 Render origin and isolated Worker names");
console.log("PASS PR156 Signaling ROOMS/SignalRoom binding and v1 migration");
console.log("PASS PR156 Trusted Inbox TRUSTED_INBOXES/TrustedInbox binding and v1 migration");
console.log("PASS PR156 frontend endpoints, versions, invite path and builder wiring");
console.log("PASS PR156 source page CSP preserves existing QR/WebRTC endpoint");
console.log("PASS PR156 contract remains separate from PR261/PR266");
console.log("NOTE STATIC ONLY: no Cloudflare deployment, live Worker handshake, Render redeploy, or phone/WebRTC test was performed");

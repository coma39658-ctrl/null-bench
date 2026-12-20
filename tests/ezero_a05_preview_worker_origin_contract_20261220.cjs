"use strict";
/*
 * E-ZERO isolated Preview Worker-Origin gate.
 * Static contract only: NEVER deploys Workers or changes Render.
 * Run with EZERO_PREVIEW_ORIGIN=https://<new-service>.onrender.com
 */
const fs = require("node:fs");
const assert = require("node:assert/strict");

const origin = process.env.EZERO_PREVIEW_ORIGIN || "";
assert.ok(origin, "EZERO_PREVIEW_ORIGIN is required; fail closed until the new Render hostname is known");
const parsed = new URL(origin);
assert.equal(parsed.protocol, "https:", "Preview must use HTTPS");
assert.equal(parsed.origin, origin, "Supply only the canonical origin, with no path/query/hash");
assert.match(parsed.hostname, /^[a-z0-9-]+\.onrender\.com$/i, "Preview must be a dedicated Render hostname");
assert.ok(![
  "https://ezero-connect-clean-preview-20261120.onrender.com",
  "https://ezero-saved-friend-inbox-pr261-staging.onrender.com"
].includes(origin), "Do not reuse either existing Render origin");

const read = p => fs.readFileSync(p, "utf8");
const signalingConfig = JSON.parse(read("signaling/cloudflare/wrangler.signaling-pr266-staging-20261206.jsonc"));
const inboxConfig = JSON.parse(read("signaling/cloudflare/wrangler.trusted-pr261-staging-20261129.jsonc"));
const signalingSource = read("signaling/cloudflare/src/worker_pr261_signed_call_challenge_v2_20261130.js");
const inboxSource = read("signaling/cloudflare/src/trusted_inbox_pr261_staging_v1.js");
const signalingFrontend = read("js/ezero_auto_signaling_config_pr261_staging_20261129.js");
const inboxFrontend = read("js/ezero_trusted_inbox_stage_config_20261106.js");
const page = read("ezero_trusted_friends_staging_20261106.html");

const signalingWs = "wss://ezero-browser-signaling-pr266-staging-20261206.coma39658.workers.dev";
const inboxWs = "wss://ezero-trusted-inbox-pr261-staging-20261129.coma39658.workers.dev";

assert.equal(signalingConfig.name, "ezero-browser-signaling-pr266-staging-20261206");
assert.equal(signalingConfig.vars.PUBLIC_ORIGIN, origin,
  "Signaling Worker must allow only the new Preview origin");
assert.equal(signalingConfig.durable_objects.bindings.length, 1);
assert.deepEqual(signalingConfig.durable_objects.bindings[0],
  { name: "ROOMS", class_name: "SignalRoom" });
assert.ok(signalingConfig.migrations.some(m =>
  m.tag === "v1" && Array.isArray(m.new_sqlite_classes) &&
  m.new_sqlite_classes.includes("SignalRoom")));
assert.match(signalingSource,
  /request\.headers\.get\("Origin"\)\s*!==\s*env\.PUBLIC_ORIGIN/,
  "Signaling Worker must reject every non-matching Origin");

assert.equal(inboxConfig.name, "ezero-trusted-inbox-pr261-staging-20261129");
assert.equal(inboxConfig.durable_objects.bindings.length, 1);
assert.deepEqual(inboxConfig.durable_objects.bindings[0],
  { name: "TRUSTED_INBOXES", class_name: "TrustedInbox" });
assert.ok(inboxConfig.migrations.some(m =>
  m.tag === "v1" && Array.isArray(m.new_sqlite_classes) &&
  m.new_sqlite_classes.includes("TrustedInbox")));
assert.notEqual(signalingConfig.durable_objects.bindings[0].class_name,
  inboxConfig.durable_objects.bindings[0].class_name,
  "Signaling and Trusted Inbox Durable Objects must remain separate");

const allowedOrigins = [...inboxSource.matchAll(/"https:\/\/[^"]+"/g)]
  .map(m => m[0].slice(1, -1))
  .filter(value => value.includes(".onrender.com"));
assert.deepEqual(allowedOrigins, [origin],
  "Trusted Inbox source must allow exactly the new Preview origin");
assert.match(inboxSource, /if\s*\(!originAllowed\(origin\)\)/,
  "Trusted Inbox must fail closed for unknown Origins");

assert.ok(signalingFrontend.includes('websocketOrigin:"' + signalingWs + '"'));
assert.ok(inboxFrontend.includes('websocketOrigin:"' + inboxWs + '"'));

const csp = page.match(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/i);
assert.ok(csp, "Page CSP is required");
const cspContent = csp[0].match(/\bcontent="([^"]*)"/i);
assert.ok(cspContent, "Page CSP content is required");
const connectSrc = cspContent[1].split(";").map(x => x.trim())
  .find(x => /^connect-src\s+/i.test(x));
assert.ok(connectSrc, "CSP connect-src is required");
const wsOrigins = connectSrc.split(/\s+/).filter(x => /^wss:\/\//i.test(x));
assert.deepEqual(wsOrigins.sort(), [signalingWs, inboxWs].sort(),
  "CSP must allow only the two dedicated staging Workers");

const workflow = read(".github/workflows/ezero-a05-preview-worker-origin-contract-20261220.yml");
assert.match(workflow, /workflow_dispatch:/,
  "The gate is manually invoked only after the Preview hostname is assigned");
assert.doesNotMatch(workflow, /cloudflare\/wrangler-action|wrangler\s+deploy|CLOUDFLARE_API_TOKEN/,
  "This gate must never deploy or access Cloudflare credentials");

console.log("PREVIEW_ORIGIN_FORMAT: PASS");
console.log("SIGNALING_ORIGIN_AND_NAMESPACE: PASS");
console.log("TRUSTED_INBOX_ORIGIN_AND_NAMESPACE: PASS");
console.log("FRONTEND_AND_CSP_ENDPOINT_BINDING: PASS");
console.log("MANUAL_STATIC_ONLY_NO_DEPLOY_GUARD: PASS");
console.log("E_ZERO_PREVIEW_ORIGIN_CONTRACT: PASS");

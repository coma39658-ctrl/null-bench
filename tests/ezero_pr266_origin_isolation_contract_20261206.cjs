"use strict";
const fs = require("node:fs");
const assert = require("node:assert/strict");

const expectedOrigin = "https://ezero-connect-clean-preview-20261120.onrender.com";
const expectedWorker = "wss://ezero-browser-signaling-pr266-staging-20261206.coma39658.workers.dev";
const oldWorker = "wss://ezero-browser-signaling-pr261-staging-20261129.coma39658.workers.dev";

const appConfig = fs.readFileSync("js/ezero_auto_signaling_config_pr261_staging_20261129.js", "utf8");
assert.match(appConfig, /enabled\s*:\s*true/);
assert.ok(appConfig.includes('websocketOrigin:"' + expectedWorker + '"'));
assert.ok(appConfig.includes('version:"pr266-origin-isolated-signaling-20261206"'));

const html = fs.readFileSync("ezero_trusted_friends_staging_20261106.html", "utf8");
const meta = html.match(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/i);
assert.ok(meta, "CSP meta tag must exist");
const content = meta[0].match(/\bcontent="([^"]*)"/i);
assert.ok(content, "CSP meta content must exist");
const connect = content[1].split(";").map(x => x.trim()).find(x => /^connect-src\s+/i.test(x));
assert.ok(connect, "CSP connect-src must exist");
assert.ok(connect.split(/\s+/).includes(expectedWorker), "PR266 Worker must be allowed by CSP");
assert.ok(!connect.includes(oldWorker), "PR261 Worker must not be retained as PR266 signaling target");

const wrangler = JSON.parse(fs.readFileSync("signaling/cloudflare/wrangler.signaling-pr266-staging-20261206.jsonc", "utf8"));
assert.equal(wrangler.name, "ezero-browser-signaling-pr266-staging-20261206");
assert.equal(wrangler.vars.PUBLIC_ORIGIN, expectedOrigin);
assert.equal(wrangler.durable_objects.bindings[0].name, "ROOMS");
assert.equal(wrangler.durable_objects.bindings[0].class_name, "SignalRoom");
assert.ok(wrangler.migrations.some(x => x.tag === "v1" && x.new_sqlite_classes.includes("SignalRoom")),
  "PR266 must create its own SQLite Durable Object namespace");
assert.ok(fs.existsSync("signaling/cloudflare/" + wrangler.main), "Worker entrypoint must exist");

const pilot = fs.readFileSync("js/ezero_secure_connect_auto_signaling_pilot_v0_1.js", "utf8");
assert.match(pilot, /const toSend=\{t:"signal",kind,callId:session\.callId/,
  "Client must send the Worker-required signal envelope");
assert.match(pilot, /inReplyToSignalId:session\.offerSignalId/,
  "Answer must reference the relayed Offer signal ID");
assert.match(pilot, /s\.callId=m\.callId;s\.offerSignalId=m\.signalId/,
  "Guest must retain the Offer correlation identifiers");
assert.match(pilot, /m\.callId===s\.callId&&m\.inReplyToSignalId===s\.offerSignalId/,
  "Host must reject an Answer for a different Offer");

console.log("PR266_ORIGIN_ISOLATION_CONTRACT: PASS");

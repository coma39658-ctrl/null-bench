#!/usr/bin/env node
/* Static guard: PR261 page must use only its own isolated Trusted Inbox Worker. */
const fs=require("node:fs");
const assert=require("node:assert/strict");
const origin="https://ezero-saved-friend-inbox-pr261-staging.onrender.com";
const endpoint="wss://ezero-trusted-inbox-pr261-staging-20261129.coma39658.workers.dev";
const worker=fs.readFileSync("signaling/cloudflare/src/trusted_inbox_pr261_staging_v1.js","utf8");
const config=JSON.parse(fs.readFileSync("signaling/cloudflare/wrangler.trusted-pr261-staging-20261129.jsonc","utf8"));
const frontend=fs.readFileSync("js/ezero_trusted_inbox_stage_config_20261106.js","utf8");
const page=fs.readFileSync("ezero_trusted_friends_staging_20261106.html","utf8");
assert.equal(config.name,"ezero-trusted-inbox-pr261-staging-20261129");
assert.equal(config.main,"src/trusted_inbox_pr261_staging_v1.js");
assert.equal(config.durable_objects.bindings[0].name,"TRUSTED_INBOXES");
assert.equal(config.durable_objects.bindings[0].class_name,"TrustedInbox");
assert.ok(worker.includes('"'+origin+'"'));
assert.ok(!worker.includes('"https://ezero-save-friend-pr156-preview-v2.onrender.com"'));
assert.ok(worker.includes("originAllowed(origin)"));
assert.ok(worker.includes("crypto.subtle.verify"));
assert.ok(worker.includes('previous.close(4001,"owner-replaced")'),"A verified reconnect must replace an older owner socket");
assert.ok(!worker.includes('return ws.close(1008,"owner-busy")'),"Do not reject the same authenticated owner as busy");
assert.ok(worker.includes("RECIPIENT_OFFLINE"));
assert.ok(worker.includes("delivered-to-active-tab"));
assert.ok(frontend.includes('websocketOrigin:"'+endpoint+'"'));
assert.ok(page.includes(endpoint));
assert.ok(page.includes("wss://ezero-trusted-inbox-pr156-preview-v2.coma39658.workers.dev"),"Keep the old endpoint in CSP for rollback; it is not selected by PR261 config");
console.log("PASS: PR261 frontend targets its dedicated Worker");
console.log("PASS: dedicated Worker allows only the PR261 staging Origin");
console.log("PASS: separate Durable Object namespace and existing receipt/auth gates retained");
console.log("EZERO_PR261_ISOLATED_INBOX_WORKER_CONTRACT_PASS");

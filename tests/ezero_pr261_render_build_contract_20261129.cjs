#!/usr/bin/env node
/* PR261 Render build binding guard. Static source contract only; no live Worker or call proof. */
const fs=require("node:fs");
const assert=require("node:assert/strict");
const builder=fs.readFileSync("scripts/build_ezero_pr261_secure_app_render_staging_20261129.py","utf8");
const config=JSON.parse(fs.readFileSync("signaling/cloudflare/wrangler.trusted-pr261-staging-20261129.jsonc","utf8"));
const worker=fs.readFileSync("signaling/cloudflare/src/trusted_inbox_pr261_staging_v1.js","utf8");
const frontend=fs.readFileSync("js/ezero_trusted_inbox_stage_config_20261106.js","utf8");
const page=fs.readFileSync("ezero_trusted_friends_staging_20261106.html","utf8");
const origin="https://ezero-saved-friend-inbox-pr261-staging.onrender.com";
const endpoint="wss://ezero-trusted-inbox-pr261-staging-20261129.coma39658.workers.dev";
const legacy="wss://ezero-trusted-inbox-pr156-preview-v2.coma39658.workers.dev";
assert.equal(config.name,"ezero-trusted-inbox-pr261-staging-20261129");
assert.equal(config.vars.PUBLIC_ORIGIN,origin);
assert.equal(config.durable_objects.bindings[0].name,"TRUSTED_INBOXES");
assert.equal(config.durable_objects.bindings[0].class_name,"TrustedInbox");
assert.ok(worker.includes('"'+origin+'"'));
assert.ok(!worker.includes('"https://ezero-save-friend-pr156-preview-v2.onrender.com"'));
assert.ok(frontend.includes('websocketOrigin:"'+endpoint+'"'));
assert.ok(frontend.includes('version:"pr261-isolated-worker-20261129"'));
assert.ok(page.includes(endpoint));
assert.ok(page.includes(legacy),"Source CSP retains the old endpoint only for controlled rollback");
assert.ok(builder.includes(endpoint),"PR261 Worker endpoint must be bound into the build");
assert.ok(builder.includes('legacy_inbox = "'+legacy+'"'));
assert.ok(builder.includes("call_html = call_html.replace(legacy_inbox, \"\", 1)"),
  "Published PR261 CSP must remove the legacy PR156 inbox fallback");
assert.ok(builder.includes("Legacy PR156 inbox fallback must not be published in PR261 preview"));
assert.ok(builder.includes("https://ezero-trusted-inbox-pr261-staging-20261129.coma39658.workers.dev/health"),
  "Diagnostic must query the PR261 Worker, not the legacy inbox");
assert.ok(builder.includes("wss://ezero-browser-signaling-pr156-preview-v2.coma39658.workers.dev"),
  "Independent QR/WebRTC signaling binding remains unchanged");
assert.ok(!builder.includes("tests/ezero_pr156_preview_trusted_inbox_origin_contract_20261118.cjs"),
  "PR261 build must not require the PR156 inbox contract");
assert.ok(builder.includes("tests/ezero_pr261_render_build_contract_20261129.cjs"));
console.log("PASS PR261 Render build uses dedicated inbox Worker and exact staging Origin");
console.log("PASS legacy PR156 inbox fallback is removed from published preview");
console.log("PASS independent QR/WebRTC signaling endpoint remains unchanged");
console.log("PR261_RENDER_BUILD_STATIC_CONTRACT_PASS (not a live call test)");

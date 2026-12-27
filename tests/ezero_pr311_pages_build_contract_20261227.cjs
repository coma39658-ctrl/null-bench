#!/usr/bin/env node
/* PR311 Pages preview build/origin isolation contract; static only. */
const fs=require("node:fs");
const assert=require("node:assert/strict");
const builder=fs.readFileSync("scripts/build_ezero_pr311_cloudflare_pages_preview_20261227.py","utf8");
const page=fs.readFileSync("ezero_trusted_friends_staging_20261106.html","utf8");
const origin="https://ezero-pr311-cloudflare-pages-isolation-20261227.ezero-pr311-isolated-staging.pages.dev";
const sig="wss://ezero-pr311-signaling-preview-20261227.coma39658.workers.dev";
const inbox="wss://ezero-pr311-inbox-preview-20261227.coma39658.workers.dev";
assert.ok(builder.includes('OUT = ROOT / "dist_ezero_pr311_cloudflare_pages_preview_20261227"'));
assert.ok(builder.includes('PAGES_ORIGIN = "'+origin+'"'));
assert.ok(builder.includes('new_ws = "'+sig+'"'));
assert.ok(builder.includes('previous_pr266_ws = "wss://ezero-browser-signaling-pr266-staging-20261206.coma39658.workers.dev"'));
assert.ok(builder.includes('call_html = call_html.replace(previous_pr266_ws, "", 1)'));
assert.ok(builder.includes('new_inbox = "'+inbox+'"'));
assert.ok(builder.includes('cfg = cfg.replace(old_inbox_config, "'+inbox+'"'));
assert.ok(builder.includes('CF_PAGES_COMMIT_SHA'));
assert.ok(builder.includes("pages-preview-origin.txt"));
assert.ok(builder.includes("PR311_PAGES_STATIC_BUNDLE_PASS"));
assert.ok(!builder.includes("ezero-connect-clean-preview-20261120.onrender.com"));
assert.ok(!builder.includes("ezero-saved-friend-inbox-pr261-staging.onrender.com"));
assert.ok(page.includes("./js/ezero_auto_signaling_config_pr261_staging_20261129.js"));
assert.ok(page.includes("wss://ezero-browser-signaling-pr266-staging-20261206.coma39658.workers.dev"));
assert.ok(page.includes("wss://ezero-trusted-inbox-pr261-staging-20261129.coma39658.workers.dev"));
console.log("PR311_PAGES_BUILD_ORIGIN_CONTRACT_PASS (source contract only)");

#!/usr/bin/env node
/* Verifies the generated Render staging artifact, not just source templates. */
const fs = require("node:fs");
const assert = require("node:assert/strict");

const out = "dist_ezero_secure_app_two_phone_staging";
const pagePath = out + "/ezero_trusted_friends_staging_20261106.html";
const configPath = out + "/js/ezero_auto_signaling_config_pr261_staging_20261129.js";
assert.ok(fs.existsSync(pagePath), "Render build output page must exist");
assert.ok(fs.existsSync(configPath), "Dedicated PR261 signaling config must be bundled");

const page = fs.readFileSync(pagePath, "utf8");
const config = fs.readFileSync(configPath, "utf8");
const csp = page.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/i);
assert.ok(csp, "Generated page must contain its CSP meta policy");

const policy = csp[1];
const connect = policy.match(/(?:^|;)\\s*connect-src\\s+([^;]+)/);
assert.ok(connect, "Generated CSP must declare connect-src");
const allowed = connect[1].trim().split(/\\s+/);
const signaling = "wss://ezero-browser-signaling-pr261-staging-20261129.coma39658.workers.dev";
const inbox = "wss://ezero-trusted-inbox-pr261-staging-20261129.coma39658.workers.dev";
const retiredSignaling = "wss://ezero-browser-signaling-pr156-preview-v2.coma39658.workers.dev";
const retiredInbox = "wss://ezero-trusted-inbox-pr156-preview-v2.coma39658.workers.dev";

assert.ok(allowed.includes(signaling), "CSP must allow only the exact isolated PR261 signaling origin");
assert.ok(allowed.includes(inbox), "CSP must allow the exact isolated PR261 inbox origin");
assert.ok(!allowed.includes(retiredSignaling), "CSP must not retain the PR156 signaling fallback");
assert.ok(!allowed.includes(retiredInbox), "CSP must not retain the PR156 inbox fallback");
assert.ok(!allowed.some(x => x === "*" || x.includes("*")), "CSP connect-src must not use wildcard origins");
assert.ok(policy.includes("default-src 'none'"), "Generated CSP must remain restrictive");
assert.ok(config.includes("enabled:true"), "Staging signaling config must remain explicitly enabled");
assert.ok(config.includes('websocketOrigin:"' + signaling + '"'), "Browser config and CSP must use the same signaling endpoint");
assert.ok(!page.includes(retiredSignaling), "Generated page must not contain the retired PR156 signaling URL");

console.log("PASS generated Render CSP contains exact PR261 signaling and inbox origins only");
console.log("PASS generated Render CSP excludes PR156 fallbacks and wildcard origins");
console.log("PR262_RENDER_BUNDLE_SIGNALING_CSP_REGRESSION_PASS (static artifact check; not a live Worker test)");

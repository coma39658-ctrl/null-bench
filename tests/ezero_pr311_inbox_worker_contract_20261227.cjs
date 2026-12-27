#!/usr/bin/env node
/* PR311 isolated Pages-preview Trusted Inbox contract; static only. */
const fs=require("node:fs");
const assert=require("node:assert/strict");
const config=JSON.parse(fs.readFileSync("signaling/cloudflare/wrangler.pr311-pages-preview-inbox-20261227.jsonc","utf8"));
const worker=fs.readFileSync("signaling/cloudflare/src/trusted_inbox_pr311_pages_preview_20261227.js","utf8");
const origin="https://ezero-pr311-cloudflare-pages-isolation-20261227.ezero-pr311-isolated-staging.pages.dev";
assert.equal(config.name,"ezero-pr311-inbox-preview-20261227");
assert.equal(config.main,"src/trusted_inbox_pr311_pages_preview_20261227.js");
assert.equal(config.vars.PUBLIC_ORIGIN,origin);
assert.equal(config.durable_objects.bindings[0].name,"TRUSTED_INBOXES");
assert.equal(config.durable_objects.bindings[0].class_name,"Pr311PreviewTrustedInbox");
assert.deepEqual(config.migrations[0].new_sqlite_classes,["Pr311PreviewTrustedInbox"]);
assert.ok(worker.includes('  "'+origin+'"'));
assert.ok(worker.includes("export class Pr311PreviewTrustedInbox extends DurableObject"));
assert.ok(worker.includes("originAllowed(origin)"));
assert.ok(!worker.includes("ezero-saved-friend-inbox-pr261-staging.onrender.com"));
assert.ok(!worker.includes("ezero-trusted-inbox-pr156-preview-v2"));
console.log("PR311_PAGES_INBOX_STATIC_CONTRACT_PASS (no live Worker or call-delivery proof)");

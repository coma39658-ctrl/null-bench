#!/usr/bin/env node
/* PR311 isolated Pages-preview signaling Worker contract; static only. */
const fs=require("node:fs");
const assert=require("node:assert/strict");
const config=JSON.parse(fs.readFileSync("signaling/cloudflare/wrangler.pr311-pages-preview-signaling-20261227.jsonc","utf8"));
const worker=fs.readFileSync("signaling/cloudflare/src/worker_pr311_pages_preview_20261227.js","utf8");
const origin="https://ezero-pr311-cloudflare-pages-isolation-20261227.ezero-pr311-isolated-staging.pages.dev";
assert.equal(config.name,"ezero-pr311-signaling-preview-20261227");
assert.equal(config.main,"src/worker_pr311_pages_preview_20261227.js");
assert.equal(config.vars.PUBLIC_ORIGIN,origin);
assert.equal(config.durable_objects.bindings[0].name,"ROOMS");
assert.equal(config.durable_objects.bindings[0].class_name,"Pr311PreviewSignalRoom");
assert.deepEqual(config.migrations[0].new_sqlite_classes,["Pr311PreviewSignalRoom"]);
assert.ok(worker.includes('request.headers.get("Origin") !== env.PUBLIC_ORIGIN'));
assert.ok(worker.includes("export class Pr311PreviewSignalRoom extends DurableObject"));
assert.ok(!worker.includes("ezero-browser-signaling-pr266-staging-20261206"));
assert.ok(!worker.includes("ezero-browser-signaling-pr156-preview-v2"));
console.log("PR311_PAGES_SIGNALING_STATIC_CONTRACT_PASS (no live Worker or WebRTC proof)");

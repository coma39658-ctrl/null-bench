#!/usr/bin/env node
/* Test-only cache contract. Each changed local script must be referenced by
 * a content-derived SHA-256 URL in source HTML and the built HTML.
 * This checks cache identity, not the CDN's actual response headers.
 */
const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const assert=require("node:assert/strict");
const ROOT=process.cwd();
const PAGE="ezero_trusted_friends_staging_20261106.html";
const DIST="dist_ezero_secure_app_two_phone_staging";
const ASSETS=[
 "js/ezero_friend_blocklist_v0_1.js",
 "js/ezero_contact_first_call_dock_v0_1.js",
 "js/ezero_trusted_friends_controls_candidate_v0_1.js"
];
function digest(file){return "sha256-"+crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");}
function scriptVersion(html,asset){
 const escaped=asset.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
 const re=new RegExp("<script\\b[^>]*src=[\"'](?:\\./)?"+escaped+"\\?([^\"']+)[\"']");
 const match=html.match(re);
 assert.ok(match,"HTML must reference "+asset+" with an explicit cache version");
 return new URLSearchParams(match[1]).get("v");
}
function verify(label,pageFile,assetRoot){
 const html=fs.readFileSync(pageFile,"utf8");
 for(const asset of ASSETS){
  const expected=digest(path.join(assetRoot,asset));
  const actual=scriptVersion(html,asset);
  assert.equal(actual,expected,label+": "+asset+" must use its exact content SHA-256 cache key");
  console.log("PASS "+label+" content-hash cache key "+asset);
 }
}
verify("source HTML",path.join(ROOT,PAGE),ROOT);
verify("built HTML",path.join(ROOT,DIST,PAGE),path.join(ROOT,DIST));
console.log("CACHE VERSION CONTRACT PASSED");

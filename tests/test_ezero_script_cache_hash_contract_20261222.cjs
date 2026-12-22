#!/usr/bin/env node
/* Test-only cache contract for the three saved-friend access scripts.
 * Verifies exact bytes -> URL hash independently in source and built output.
 * This checks URL identity, not CDN response headers or real-phone cache behavior.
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
function digest(file){
 return "sha256-"+crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}
function scriptTags(html,asset){
 return [...html.matchAll(/<script\b[^>]*>/g)]
  .map(match=>match[0])
  .filter(tag=>tag.includes('src="./'+asset) || tag.includes('src="'+asset));
}
function verify(label,pageFile,assetRoot){
 const html=fs.readFileSync(pageFile,"utf8");
 for(const asset of ASSETS){
  const tags=scriptTags(html,asset);
  assert.equal(tags.length,1,label+": exactly one script reference for "+asset);
  const query=tags[0].match(/src=["'][^?"']+\?([^"']+)["']/);
  assert.ok(query,label+": cache query is required for "+asset);
  const params=new URLSearchParams(query[1]);
  assert.deepEqual([...params.keys()],["v"],label+": only one v query parameter is allowed for "+asset);
  const expected=digest(path.join(assetRoot,asset));
  assert.equal(params.get("v"),expected,label+": exact content SHA-256 required for "+asset);
  console.log("PASS "+label+" content-hash cache key "+asset);
 }
}
for(const asset of ASSETS){
 const source=fs.readFileSync(path.join(ROOT,asset));
 const built=fs.readFileSync(path.join(ROOT,DIST,asset));
 assert.ok(source.equals(built),"built asset bytes must match source bytes: "+asset);
}
verify("source HTML",path.join(ROOT,PAGE),ROOT);
verify("built HTML",path.join(ROOT,DIST,PAGE),path.join(ROOT,DIST));
console.log("CACHE VERSION CONTRACT PASSED");

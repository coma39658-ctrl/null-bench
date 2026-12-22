#!/usr/bin/env node
/* Test-only safety gate: prove whether local storage can distinguish
 * an original a05 profile from a newer profile whose blocklist was lost.
 * Two disposable browser profiles receive byte-identical remaining storage.
 * No production source is modified; no real user profile or phone is used.
 */
const http=require("node:http");
const path=require("node:path");
const assert=require("node:assert/strict");
const {chromium}=require("playwright");
const BLOCKLIST=path.join(process.cwd(),"js/ezero_friend_blocklist_v0_1.js");
const FRIENDS_KEY="ezero_secure_connect_staging_fingerprints_v0_1";
const BLOCKS_KEY="ezero_secure_connect_blocked_peer_fingerprints_v0_1";
const INIT_KEY="ezero_secure_connect_blocklist_initialized_v1";
const FP="d".repeat(64);
const html="<!doctype html><html><head><meta charset=utf-8></head><body>isolated migration provenance fixture</body></html>";
const server=http.createServer((_req,res)=>{res.writeHead(200,{"content-type":"text/html","cache-control":"no-store"});res.end(html);});
const failures=[];
function check(name,fn){try{fn();console.log("PASS "+name);}catch(error){failures.push(name+": "+error.message);console.error("FAIL "+name+": "+error.message);}}
async function profile(browser,label){
 const context=await browser.newContext({viewport:{width:360,height:800},isMobile:true,hasTouch:true});
 const page=await context.newPage();
 await page.goto("http://127.0.0.1:41742/");
 // Both scenarios deliberately have identical surviving data. In the legacy
 // case the blocklist feature never existed. In the modern-loss case it did,
 // but browser/site data loss removed the blocklist key and its marker.
 await page.evaluate(({key,fp})=>localStorage.setItem(key,JSON.stringify([{fp,name:"Saved friend"}])),{key:FRIENDS_KEY,fp:FP});
 await page.addScriptTag({path:BLOCKLIST});
 const state=await page.evaluate(({friends,blocks,marker})=>({
  friends:localStorage.getItem(friends),
  blocks:localStorage.getItem(blocks),
  marker:localStorage.getItem(marker),
  migrationOffered:window.EZERO_FRIEND_ACCESS.needsLegacyA05Migration()
 }),{friends:FRIENDS_KEY,blocks:BLOCKS_KEY,marker:INIT_KEY});
 return {context,page,label,state};
}
(async()=>{
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(41742,"127.0.0.1",resolve);});
 let browser;const contexts=[];
 try{
  browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
  const legacy=await profile(browser,"original-a05");contexts.push(legacy.context);
  const modern=await profile(browser,"modern-blocklist-lost");contexts.push(modern.context);
  check("legacy and modern-loss profiles have byte-identical surviving localStorage",()=>{
   assert.deepEqual(legacy.state,modern.state);
   assert.equal(legacy.state.blocks,null);
   assert.equal(legacy.state.marker,null);
   assert.equal(legacy.state.migrationOffered,true);
  });
  const legacyResult=await legacy.page.evaluate(()=>window.EZERO_FRIEND_ACCESS.migrateLegacyA05(true));
  const modernResult=await modern.page.evaluate(()=>window.EZERO_FRIEND_ACCESS.migrateLegacyA05(true));
  check("original a05 migration can proceed only for a verified legacy profile",()=>{
   assert.equal(legacyResult,true,"the genuine a05 migration candidate should be accepted");
   assert.equal(modernResult,false,"a newer profile with lost blocklist must be refused");
  });
  const modernAfter=await modern.page.evaluate(({blocks,marker})=>({
   blocks:localStorage.getItem(blocks),marker:localStorage.getItem(marker)
  }),{blocks:BLOCKS_KEY,marker:INIT_KEY});
  check("ambiguous modern profile must remain fail-closed without creating an empty blocklist",()=>{
   assert.deepEqual(modernAfter,{blocks:null,marker:null});
  });
  console.log("OBSERVATION: browser-local state alone cannot distinguish the two identical surviving profiles.");
  console.log("OBSERVATION: a trusted provenance signal or recoverable blocklist backup is required before migration can be safely enabled.");
  console.log("PASS disposable Chromium profiles and local in-memory HTTP fixture only; no phone, network, Worker, Render, Cloudflare or user profile touched");
 }finally{
  for(const context of contexts)await context.close().catch(()=>{});
  if(browser)await browser.close().catch(()=>{});
  await new Promise(resolve=>server.close(resolve));
 }
 if(failures.length){console.error("MIGRATION PROVENANCE GATE FAILED:");for(const f of failures)console.error(" - "+f);process.exitCode=1;}
 else console.log("MIGRATION PROVENANCE GATE PASSED");
})().catch(error=>{console.error("MIGRATION PROVENANCE TEST CRASHED:",error);process.exitCode=1;});

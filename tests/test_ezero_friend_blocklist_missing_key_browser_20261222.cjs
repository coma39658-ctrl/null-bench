#!/usr/bin/env node
/* Missing-key regression gate for E-ZERO local blocklist.
 * Uses a disposable Chromium profile and the real blocklist module.
 * No phone, cloud signaling, Worker, Render, Cloudflare or user profile is used.
 *
 * Covers explicit first-install initialization, legacy-key migration, and
 * fail-closed behavior when an initialized blocklist key disappears.
 */
const http=require("node:http");
const path=require("node:path");
const assert=require("node:assert/strict");
const {chromium}=require("playwright");
const BLOCKLIST=path.join(process.cwd(),"js/ezero_friend_blocklist_v0_1.js");
const FRIENDS_KEY="ezero_secure_connect_staging_identity_contacts_v0_1";
const BLOCKS_KEY="ezero_secure_connect_blocked_peer_fingerprints_v0_1";
const FP="b".repeat(64);
const html="<!doctype html><html><head><meta charset=utf-8></head><body><p>isolated blocklist fixture</p></body></html>";
const server=http.createServer((_req,res)=>{
 res.writeHead(200,{"content-type":"text/html; charset=utf-8","cache-control":"no-store"});
 res.end(html);
});
(async()=>{
 await new Promise((resolve,reject)=>{
  server.once("error",reject);
  server.listen(41740,"127.0.0.1",resolve);
 });
 let browser;
 let context;
 const extraContexts=[];
 try{
  browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
  context=await browser.newContext({viewport:{width:360,height:800},isMobile:true,hasTouch:true});
  // A truly fresh profile must be explicitly initialized, not silently
  // interpreted as an empty authorization list during a read.
  const fresh=await browser.newContext({viewport:{width:360,height:800},isMobile:true,hasTouch:true});
  extraContexts.push(fresh);
  const freshPage=await fresh.newPage();
  await freshPage.goto("http://127.0.0.1:41740/");
  await freshPage.addScriptTag({path:BLOCKLIST});
  assert.equal(await freshPage.evaluate(()=>localStorage.getItem("ezero_secure_connect_blocklist_initialized_v1")),"1",
    "fresh profile boot must initialize the blocklist marker");
  assert.equal(await freshPage.evaluate(fp=>window.EZERO_FRIEND_ACCESS.isBlocked(fp),FP),false,
    "fresh profile boot must create a verified empty list before authorization reads");
  console.log("PASS fresh profile boot initializes an empty blocklist before authorization");

  // Existing contacts with no blocklist key must never be mistaken for first install.
  const damaged=await browser.newContext({viewport:{width:360,height:800},isMobile:true,hasTouch:true});
  extraContexts.push(damaged);
  const damagedPage=await damaged.newPage();
  await damagedPage.goto("http://127.0.0.1:41740/");
  await damagedPage.evaluate(({friendsKey,fp})=>{
   localStorage.setItem(friendsKey,JSON.stringify([{fp,name:"Existing saved friend"}]));
  },{friendsKey:FRIENDS_KEY,fp:FP});
  await damagedPage.addScriptTag({path:BLOCKLIST});
  assert.equal(await damagedPage.evaluate(()=>window.EZERO_FRIEND_ACCESS.initialize()),false,
   "profile with saved contacts and missing blocklist must not initialize as fresh");
  let damagedRead;
  try{damagedRead=await damagedPage.evaluate(fp=>window.EZERO_FRIEND_ACCESS.isBlocked(fp),FP);}
  catch(error){damagedRead={name:error.name,message:error.message};}
  assert.deepEqual(damagedRead,{name:"BlocklistUnavailableError",message:"BLOCKLIST_UNAVAILABLE"},
   "existing contacts without blocklist must fail closed");
  console.log("PASS saved contacts without a blocklist cannot be treated as first install");

  const page=await context.newPage();
  const pageErrors=[];
  page.on("pageerror",error=>pageErrors.push(String(error)));
  await page.goto("http://127.0.0.1:41740/");
  await page.evaluate(({friendsKey,blocksKey,fp})=>{
   // Simulate a previously initialized profile with an existing saved friend
   // and a block record. The block operation may remove its contact row, so
   // restore the independent saved-friend row to model a surviving contacts DB.
   localStorage.setItem(friendsKey,JSON.stringify([{fp,name:"Previously saved friend"}]));
   localStorage.setItem(blocksKey,JSON.stringify([fp]));
   localStorage.setItem(friendsKey,JSON.stringify([{fp,name:"Previously saved friend"}]));
   window.__testKeys={friendsKey,blocksKey,fp};
  },{friendsKey:FRIENDS_KEY,blocksKey:BLOCKS_KEY,fp:FP});
  await page.addScriptTag({path:BLOCKLIST});

  // Legacy profile: a valid existing key migrates by adding the marker while
  // preserving the existing blocked fingerprint.
  const initial=await page.evaluate(fp=>window.EZERO_FRIEND_ACCESS.isBlocked(fp),FP);
  assert.equal(initial,true,"control: pre-existing block record must be recognized");
  assert.equal(await page.evaluate(()=>localStorage.getItem("ezero_secure_connect_blocklist_initialized_v1")),"1",
    "legacy valid blocklist must be migrated by writing the initialization marker");

  // Simulate loss/deletion of only the blocklist key while contacts survive.
  await page.evaluate(({friendsKey,blocksKey})=>{
   localStorage.removeItem(blocksKey);
   if(!localStorage.getItem(friendsKey))throw new Error("fixture error: saved contacts disappeared");
  },{friendsKey:FRIENDS_KEY,blocksKey:BLOCKS_KEY});

  let observed;
  try{
   observed=await page.evaluate(fp=>window.EZERO_FRIEND_ACCESS.isBlocked(fp),FP);
  }catch(error){
   observed={name:error.name,message:error.message};
  }
  assert.deepEqual(observed,{name:"BlocklistUnavailableError",message:"BLOCKLIST_UNAVAILABLE"},
    "FAIL-CLOSED REQUIRED: missing blocklist key after profile initialization must be unavailable, not an empty list");
  assert.equal(await page.evaluate(()=>window.EZERO_FRIEND_ACCESS.initialize()),false,
    "missing-key recovery must not silently initialize over an existing contacts store");

  assert.equal(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).length,FRIENDS_KEY),1,
    "saved friend record must remain present during the missing-key test");
  assert.deepEqual(pageErrors,[],"browser page must have no uncaught JavaScript errors");
  console.log("PASS missing-key-after-initialization is rejected as BLOCKLIST_UNAVAILABLE");
  console.log("PASS explicit initialization refuses to overwrite an existing contacts store");
 }finally{
  for(const item of extraContexts)await item.close().catch(()=>{});
  if(context)await context.close().catch(()=>{});
  if(browser)await browser.close().catch(()=>{});
  await new Promise(resolve=>server.close(resolve));
 }
})().catch(error=>{
 console.error("MISSING-KEY REGRESSION GATE FAILED:",error);
 process.exitCode=1;
});

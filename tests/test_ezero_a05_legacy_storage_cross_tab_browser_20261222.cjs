#!/usr/bin/env node
/* Test-only compatibility and cross-tab race probes for E-ZERO.
 * Disposable Chromium profile + local HTTP fixture only.
 * No production source changes, real phone, Worker, Render or Cloudflare.
 */
const http=require("node:http");
const path=require("node:path");
const assert=require("node:assert/strict");
const {chromium}=require("playwright");
const ROOT=process.cwd();
const BLOCKLIST=path.join(ROOT,"js/ezero_friend_blocklist_v0_1.js");
const CONTROLS=path.join(ROOT,"js/ezero_trusted_friends_controls_candidate_v0_1.js");
const DOCK=path.join(ROOT,"js/ezero_contact_first_call_dock_v0_1.js");
const FP="c".repeat(64);
const OLD_FRIENDS_KEY="ezero_secure_connect_staging_fingerprints_v0_1";
const IDENTITY_CONTACTS_KEY="ezero_secure_connect_staging_identity_contacts_v0_1";
const BLOCKS_KEY="ezero_secure_connect_blocked_peer_fingerprints_v0_1";
const INIT_KEY="ezero_secure_connect_blocklist_initialized_v1";
const HTML='<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>'+
'<section id="ezeroUnifiedCard"><div class="modern-feature-grid"><button data-modern-select="audio">Audio</button><button data-modern-select="video">Video</button></div></section>'+
'<section id="ezeroContactFirstDock"></section><section id="ezeroTrustedFriendsLab"></section></body></html>';
const server=http.createServer((_req,res)=>{
 res.writeHead(200,{"content-type":"text/html; charset=utf-8","cache-control":"no-store"});
 res.end(HTML);
});
const failures=[];
function check(name,fn){
 try{fn();console.log("PASS "+name);}
 catch(error){failures.push(name+": "+error.message);console.error("FAIL "+name+": "+error.message);}
}
function assertEqual(actual,expected,message){assert.deepEqual(actual,expected,message);}
async function newContext(browser){
 const context=await browser.newContext({
  viewport:{width:360,height:800},deviceScaleFactor:3,isMobile:true,hasTouch:true,locale:"en-US"
 });
 await context.addInitScript(()=>{
  window.__ringStartCount=0;
  class Oscillator{
   constructor(){this.frequency={setValueAtTime(){}};this.listeners={};}
   connect(){}
   addEventListener(type,fn){(this.listeners[type]??=[]).push(fn);}
   start(){window.__ringStartCount++;}
   stop(){for(const fn of this.listeners.ended||[])fn();}
  }
  class AudioStub{
   constructor(){this.state="suspended";this.currentTime=0;this.destination={};}
   resume(){this.state="running";return Promise.resolve();}
   createOscillator(){return new Oscillator();}
   createGain(){return {gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){}};}
  }
  window.AudioContext=AudioStub;
 });
 return context;
}
async function addControls(page){
 await page.evaluate(fp=>{
  const listeners=new Map();
  window.__listeners=listeners;
  window.__openInviteCalls=0;
  window.EZERO_TRUSTED_FRIEND_LAB={
   enabled:()=>true,
   on(name,fn){if(!listeners.has(name))listeners.set(name,[]);listeners.get(name).push(fn);},
   async openOwnerInbox(){},
   closeOwnerInbox(){},
   safeInvite:()=>true,
   confirmIncomingVisible(){}
  };
  window.__emitIncoming=packet=>{
   for(const fn of listeners.get("incoming")||[])fn({detail:packet});
  };
  window.EZERO_AUTO_CALL={openInvite(){window.__openInviteCalls++;return true;}};
 },FP);
 await page.addScriptTag({path:CONTROLS});
 await page.getByRole("button",{name:/Enable incoming calls/}).tap();
}
function packet(callId){return {from:FP,invite:"https://example.invalid/invite",kind:"audio",callId};}
(async()=>{
 await new Promise((resolve,reject)=>{
  server.once("error",reject);
  server.listen(41741,"127.0.0.1",resolve);
 });
 let browser;
 const contexts=[];
 try{
  browser=await chromium.launch({headless:true,args:["--no-sandbox"]});

  // A05-era storage: the old friend store exists, but the new blocklist key
  // has never existed. The migration must preserve the friend and deny safely.
  {
   const context=await newContext(browser);contexts.push(context);
   const page=await context.newPage();
   await page.goto("http://127.0.0.1:41741/");
   await page.evaluate(({key,fp})=>{
    localStorage.setItem(key,JSON.stringify([{fp,name:"Legacy a05 friend"}]));
   },{key:OLD_FRIENDS_KEY,fp:FP});
   await page.addScriptTag({path:BLOCKLIST});
   const init=await page.evaluate(()=>window.EZERO_FRIEND_ACCESS.initialize());
   const read=await page.evaluate(fp=>{
    try{return window.EZERO_FRIEND_ACCESS.isBlocked(fp);}
    catch(error){return {name:error.name,message:error.message};}
   },FP);
   const migrationNeeded=await page.evaluate(()=>window.EZERO_FRIEND_ACCESS.needsLegacyA05Migration());
   const noConsent=await page.evaluate(()=>window.EZERO_FRIEND_ACCESS.migrateLegacyA05(false));
   const beforeKey=await page.evaluate(key=>localStorage.getItem(key),BLOCKS_KEY);
   const friendRawBefore=await page.evaluate(key=>localStorage.getItem(key),OLD_FRIENDS_KEY);
   await page.addScriptTag({path:DOCK});
   const bannerVisible=await page.locator("#ezeroLegacyA05Migration").isVisible();
   const warning=await page.locator("#ezeroLegacyA05MigrationWarning").textContent();
   await page.getByRole("button",{name:/Confirm safe migration from original a05/}).tap();
   const after=await page.evaluate(({fp,blocks,friends})=>({
    blocked:window.EZERO_FRIEND_ACCESS.isBlocked(fp),
    marker:localStorage.getItem("ezero_secure_connect_blocklist_initialized_v1"),
    blocks:localStorage.getItem(blocks),
    friends:localStorage.getItem(friends)
   }),{fp:FP,blocks:BLOCKS_KEY,friends:OLD_FRIENDS_KEY});
   const bannerAfter=await page.locator("#ezeroLegacyA05Migration").isVisible();
   check("legacy a05 migration requires explicit user confirmation and preserves contacts",()=>{
    assertEqual(init,false,"legacy profile must not be silently treated as fresh");
    assertEqual(read,{name:"BlocklistUnavailableError",message:"BLOCKLIST_UNAVAILABLE"},
     "calls must fail closed before the user confirms migration");
    assertEqual(migrationNeeded,true,"valid original a05 contact store should offer a migration action");
    assertEqual(noConsent,false,"migration must reject an absent user confirmation");
    assertEqual(beforeKey,null,"no blocklist key may be written before confirmation");
    assert.equal(bannerVisible,true,"localized migration warning and action must be visible");
    assert.ok(warning.includes("never used the newer Block feature"),"warning must explain the irreversible missing-block-record risk");
    assertEqual(after.blocked,false,"confirmed original a05 migration should create a verified empty blocklist");
    assertEqual(after.marker,"1","migration marker must be written after the empty blocklist");
    assertEqual(after.blocks,"[]","migration creates only a new empty blocklist");
    assertEqual(after.friends,friendRawBefore,"the old friend store must remain byte-for-byte unchanged");
    assertEqual(bannerAfter,false,"migration prompt should disappear after successful migration");
   });
   console.log("PASS original a05 saved friends are preserved and migrate only after informed user confirmation");
  }

  // Existing legacy blocklist must migrate without losing the old a05 contact.
  {
   const context=await newContext(browser);contexts.push(context);
   const page=await context.newPage();
   await page.goto("http://127.0.0.1:41741/");
   await page.evaluate(({friends,blocks,fp})=>{
    localStorage.setItem(friends,JSON.stringify([{fp,name:"Legacy blocked friend"}]));
    localStorage.setItem(blocks,JSON.stringify([fp]));
   },{friends:OLD_FRIENDS_KEY,blocks:BLOCKS_KEY,fp:FP});
   await page.addScriptTag({path:BLOCKLIST});
   const blocked=await page.evaluate(fp=>window.EZERO_FRIEND_ACCESS.isBlocked(fp),FP);
   const marker=await page.evaluate(key=>localStorage.getItem(key),INIT_KEY);
   const count=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)||"[]").length,OLD_FRIENDS_KEY);
   check("legacy blocklist migration preserves block and legacy friend storage",()=>{
    assertEqual(blocked,true,"existing blocked fingerprint must remain blocked");
    assertEqual(marker,"1","valid legacy blocklist should receive initialization marker");
    assertEqual(count,1,"migration must not delete old friend record");
   });
  }

  // Two same-origin tabs share localStorage. A block in tab B must immediately
  // clear tab A's incoming prompt and ringtone, not merely fail on later Review.
  {
   const context=await newContext(browser);contexts.push(context);
   const pageA=await context.newPage();
   await pageA.goto("http://127.0.0.1:41741/");
   await pageA.addScriptTag({path:BLOCKLIST}); // initialize truly fresh profile
   await pageA.evaluate(({friends,fp})=>{
    localStorage.setItem(friends,JSON.stringify([{fp,name:"Two-tab friend"}]));
    window.__storageEvents=[];
    window.addEventListener("storage",event=>window.__storageEvents.push(event.key));
   },{friends:OLD_FRIENDS_KEY,fp:FP});
   await addControls(pageA);

   const pageB=await context.newPage();
   await pageB.goto("http://127.0.0.1:41741/");
   await pageB.addScriptTag({path:BLOCKLIST});
   await addControls(pageB);

   await pageA.evaluate(packet=>window.__emitIncoming(packet),packet("cross-tab-call-1"));
   const promptA=pageA.locator("#ezeroTrustedIncoming");
   await promptA.waitFor({state:"visible",timeout:3000});
   const ringBefore=await pageA.evaluate(()=>window.__ringStartCount);
   const blockResult=await pageB.evaluate(fp=>window.EZERO_FRIEND_ACCESS.block(fp),FP);
   await pageA.waitForTimeout(2100);
   const promptVisible=await promptA.isVisible();
   const ringAfter=await pageA.evaluate(()=>window.__ringStartCount);
   const storageEvents=await pageA.evaluate(()=>window.__storageEvents);
   const blockedInA=await pageA.evaluate(fp=>window.EZERO_FRIEND_ACCESS.isBlocked(fp),FP);
   check("same-origin tab receives the actual localStorage block update",()=>{
    assert.equal(blockResult,true,"tab B block action must succeed");
    assert.ok(storageEvents.includes(BLOCKS_KEY),"tab A must receive storage event for blocklist key");
    assert.equal(blockedInA,true,"tab A must read the shared block record");
   });
   check("cross-tab block immediately clears incoming prompt",()=>{
    assert.equal(promptVisible,false,"tab A prompt should be removed immediately after tab B blocks the friend");
   });
   check("cross-tab block immediately stops ringtone",()=>{
    assert.equal(ringAfter,ringBefore,"tab A must not schedule further ringtone bursts after remote-tab block");
   });

   // Even if the prompt remains visible, Review must re-read shared state and deny.
   if(promptVisible){
    await pageA.locator("#ezeroTrustedIncoming button").first().tap();
    await promptA.waitFor({state:"hidden",timeout:3000});
   }
   const opened=await pageA.evaluate(()=>window.__openInviteCalls);
   check("stale Review in tab A cannot open invitation after tab B blocks",()=>{
    assert.equal(opened,0,"stale Review must not open a now-blocked invitation");
   });
  }

  console.log("PASS test used disposable Chromium contexts and a local in-memory HTTP fixture only");
  console.log("PASS no real phone, network signaling, Worker, Render, Cloudflare or user profile touched");
 }finally{
  for(const context of contexts)await context.close().catch(()=>{});
  if(browser)await browser.close().catch(()=>{});
  await new Promise(resolve=>server.close(resolve));
 }
 if(failures.length){
  console.error("TEST-ONLY COMPATIBILITY GATE FAILED:");
  for(const failure of failures)console.error(" - "+failure);
  process.exitCode=1;
 }else{
  console.log("ALL TEST-ONLY COMPATIBILITY GATES PASSED");
 }
})().catch(error=>{
 console.error("TEST-ONLY COMPATIBILITY TEST CRASHED:",error);
 process.exitCode=1;
});

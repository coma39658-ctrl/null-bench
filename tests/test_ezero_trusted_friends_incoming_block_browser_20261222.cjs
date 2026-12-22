#!/usr/bin/env node
/* Real Chromium DOM/event test with isolated, non-persistent browser contexts.
 * Only local test fixtures and in-memory browser profiles are used.
 * Transport and audio output are stubbed; no cloud or phone is contacted.
 */
const http=require("node:http");
const path=require("node:path");
const assert=require("node:assert/strict");
const {chromium}=require("playwright");
const ROOT=process.cwd();
const BLOCKLIST=path.join(ROOT,"js/ezero_friend_blocklist_v0_1.js");
const CONTROLS=path.join(ROOT,"js/ezero_trusted_friends_controls_candidate_v0_1.js");
const FP="a".repeat(64);
const FRIENDS_KEY="ezero_secure_connect_staging_fingerprints_v0_1";
const BLOCKS_KEY="ezero_secure_connect_blocked_peer_fingerprints_v0_1";
const html='<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>'+
'<section id="ezeroTrustedFriendsLab"><h2 id="ezeroTrustedTitle"></h2><p id="ezeroTrustedHelp"></p>'+
'<button id="ezeroTrustedEnable" type="button"></button><div id="ezeroTrustedList"></div>'+
'<div id="ezeroTrustedIncoming" hidden></div><p id="ezeroTrustedStatus" role="status" aria-live="polite"></p>'+
'</section></body></html>';
const server=http.createServer((_req,res)=>{
 res.writeHead(200,{"content-type":"text/html; charset=utf-8","cache-control":"no-store"});
 res.end(html);
});
function check(condition,message){assert.ok(condition,message);}
async function seedPage(browser,locale="en-US"){
 const context=await browser.newContext({
  viewport:{width:360,height:800},deviceScaleFactor:3,isMobile:true,hasTouch:true,locale
 });
 await context.addInitScript(()=>{
  // Deterministic audio surface: Chromium still runs real DOM events/timers,
  // while the test records whether ringtone bursts are scheduled.
  window.__ringStartCount=0;
  class TestOscillator{
   constructor(){this.frequency={setValueAtTime(){}};this.listeners={};}
   connect(){}
   addEventListener(type,fn){(this.listeners[type]??=[]).push(fn);}
   start(){window.__ringStartCount++;}
   stop(){for(const fn of this.listeners.ended||[])fn();}
  }
  class TestAudioContext{
   constructor(){this.state="suspended";this.currentTime=0;this.destination={};}
   resume(){this.state="running";return Promise.resolve();}
   createOscillator(){return new TestOscillator();}
   createGain(){return {gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){}};}
  }
  window.AudioContext=TestAudioContext;
 });
 const page=await context.newPage();
 const pageErrors=[];
 page.on("pageerror",error=>pageErrors.push(String(error)));
 await page.goto("http://127.0.0.1:41739/");
 // Initialize the fresh profile's blocklist before any saved friend exists.
 // This mirrors the real first-install order and keeps missing-key protection intact.
 await page.addScriptTag({path:BLOCKLIST});
 await page.evaluate(({friendsKey})=>{
  localStorage.setItem(friendsKey,JSON.stringify([{fp:"a".repeat(64),name:"Test Friend"}]));
  const listeners=new Map();
  window.__labListeners=listeners;
  window.__openInviteCalls=0;
  window.__confirmVisibleCalls=0;
  window.EZERO_TRUSTED_FRIEND_LAB={
   enabled:()=>true,
   on(name,fn){if(!listeners.has(name))listeners.set(name,[]);listeners.get(name).push(fn);},
   async openOwnerInbox(){},
   closeOwnerInbox(){},
   safeInvite:()=>true,
   confirmIncomingVisible(){window.__confirmVisibleCalls++;}
  };
  window.__emitIncoming=packet=>{
   for(const fn of listeners.get("incoming")||[])fn({detail:packet});
  };
  window.EZERO_AUTO_CALL={openInvite(){window.__openInviteCalls++;return true;}};
 },{friendsKey:FRIENDS_KEY});
 await page.addScriptTag({path:CONTROLS});
 await page.getByRole("button",{name:/Enable incoming calls/}).tap();
 await page.getByText(/Page is open and ready/).waitFor({state:"visible",timeout:3000});
 return {context,page,pageErrors};
}
function incoming(callId){return {from:FP,invite:"https://example.invalid/invite",kind:"audio",callId};}
(async()=>{
 await new Promise((resolve,reject)=>{
  server.once("error",reject);
  server.listen(41739,"127.0.0.1",resolve);
 });
 let browser;
 const contexts=[];
 try{
  browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
  const a=await seedPage(browser,"en-US");contexts.push(a.context);
  const b=await seedPage(browser,"ur-SA");contexts.push(b.context);

  // A: invite appears, then block through the actual blocklist module.
  await a.page.evaluate(packet=>window.__emitIncoming(packet),incoming("browser-call-a1"));
  const aPrompt=a.page.locator("#ezeroTrustedIncoming");
  await aPrompt.waitFor({state:"visible"});
  const staleReview=await a.page.locator("#ezeroTrustedIncoming button").first().elementHandle();
  const startsBefore=await a.page.evaluate(()=>window.__ringStartCount);
  check(startsBefore>=2,"visible incoming invitation must start a ringtone burst");
  const blocked=await a.page.evaluate(fp=>window.EZERO_FRIEND_ACCESS.block(fp),FP);
  check(blocked===true,"actual blocklist API must successfully block the selected friend");
  await aPrompt.waitFor({state:"hidden"});
  await a.page.evaluate(button=>button.click(),staleReview);
  check(await a.page.evaluate(()=>window.__openInviteCalls)===0,
    "stale Review handler must not open the invitation after block");
  check(await a.page.evaluate(fp=>window.EZERO_FRIEND_ACCESS.isBlocked(fp),FP)===true,
    "browser context A must retain the block record");
  await a.page.waitForTimeout(1950);
  check(await a.page.evaluate(()=>window.__ringStartCount)===startsBefore,
    "block event must stop future ringtone bursts");

  // B is an independent browser profile: A's block and contact deletion must
  // not leak into B's localStorage.
  check(await b.page.evaluate(fp=>window.EZERO_FRIEND_ACCESS.isBlocked(fp),FP)===false,
    "browser context B must not inherit A's block");
  check(await b.page.evaluate(key=>JSON.parse(localStorage.getItem(key)||"[]").length,FRIENDS_KEY)===1,
    "browser context B must retain its own saved friend");

  // B: simulate a blocklist update just before the user taps Review.
  await b.page.evaluate(packet=>window.__emitIncoming(packet),incoming("browser-call-b1"));
  const bPrompt=b.page.locator("#ezeroTrustedIncoming");
  await bPrompt.waitFor({state:"visible"});
  await b.page.evaluate(({key,fp})=>localStorage.setItem(key,JSON.stringify([fp])),{key:BLOCKS_KEY,fp:FP});
  await b.page.locator("#ezeroTrustedIncoming button").first().tap();
  await bPrompt.waitFor({state:"hidden"});
  check(await b.page.evaluate(()=>window.__openInviteCalls)===0,
    "Review tap must re-check blocklist and deny the newly blocked friend");

  // Unknown blocklist state and removed friend both fail closed.
  await b.page.evaluate(()=>{
   window.EZERO_FRIEND_ACCESS.isBlocked=()=>undefined;
   window.__emitIncoming({from:"a".repeat(64),invite:"https://example.invalid/invite",kind:"audio",callId:"unknown"});
  });
  check(await bPrompt.isHidden(),"unknown blocklist result must not render an incoming prompt");
  await b.page.evaluate(()=>{
   window.EZERO_FRIEND_ACCESS.isBlocked=()=>false;
   localStorage.setItem("ezero_secure_connect_blocked_peer_fingerprints_v0_1","[]");
   window.__emitIncoming({from:"a".repeat(64),invite:"https://example.invalid/invite",kind:"audio",callId:"removed"});
   localStorage.setItem("ezero_secure_connect_staging_fingerprints_v0_1","[]");
  });
  await bPrompt.waitFor({state:"visible"});
  await b.page.locator("#ezeroTrustedIncoming button").first().tap();
  await bPrompt.waitFor({state:"hidden"});
  check(await b.page.evaluate(()=>window.__openInviteCalls)===0,
    "Review must reject a sender removed from the saved-friend list");

  for(const item of [a,b]){
   check(item.pageErrors.length===0,"browser page must have no uncaught JavaScript errors: "+item.pageErrors.join("; "));
  }
  console.log("PASS Chromium mobile viewport/touch context: enable and incoming prompt");
  console.log("PASS actual blocklist API dispatch clears prompt and prevents stale Review");
  console.log("PASS ringtone timer stops after block (deterministic audio stub)");
  console.log("PASS two independent BrowserContexts keep block/friend storage isolated");
  console.log("PASS Review tap denies blocklist race and removed friend");
  console.log("PASS unknown blocklist result fails closed");
  console.log("PASS no real phone profile, network signaling, Worker, Render or Cloudflare touched");
 } finally {
  for(const context of contexts){try{await context.close();}catch(_){}}
  if(browser)await browser.close();
  await new Promise(resolve=>server.close(resolve));
 }
})().catch(error=>{console.error(error);process.exitCode=1;});

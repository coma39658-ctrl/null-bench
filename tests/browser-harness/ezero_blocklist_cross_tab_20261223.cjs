#!/usr/bin/env node
"use strict";
/*
 * Isolated real-browser regression test for the local blocklist and incoming
 * prompt lifecycle. Uses disposable Chromium contexts and a loopback HTTP
 * fixture only; no Worker, Render, signaling network, phone, or user data.
 */
const assert=require("node:assert/strict");
const fs=require("node:fs");
const http=require("node:http");
const path=require("node:path");
const {chromium}=require("playwright");
const ROOT=process.cwd();
const FRIENDS_KEY="ezero_secure_connect_staging_fingerprints_v0_1";
const BLOCK_KEY="ezero_secure_connect_blocked_peer_fingerprints_v0_1";
const A="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const B="bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const C="cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const fixture=`<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body>
<div id="ezeroTrustedFriendsLab"></div>
<script>
(()=>{
 const handlers=new Map();
 window.__openedInvites=0;
 window.__confirmedVisible=0;
 window.EZERO_TRUSTED_FRIEND_LAB={
   enabled:()=>true,
   on:(name,fn)=>{if(!handlers.has(name))handlers.set(name,[]);handlers.get(name).push(fn);},
   safeInvite:()=>true,
   confirmIncomingVisible:()=>{window.__confirmedVisible++;},
   openOwnerInbox:async()=>true,
   closeOwnerInbox:()=>{},
   setFriendTrust:async()=>true,
   callSavedFriend:async()=>true
 };
 window.__emitIncoming=packet=>(handlers.get("incoming")||[]).forEach(fn=>fn({detail:packet}));
 window.EZERO_AUTO_CALL={openInvite:()=>{window.__openedInvites++;return true;}};
 class FakeAudioContext{
   constructor(){this.state="suspended";this.currentTime=0;this.destination={};}
   resume(){this.state="running";return Promise.resolve();}
   createOscillator(){
     return {type:"",frequency:{setValueAtTime(){}},connect(){},addEventListener(){},start(){},stop(){}};
   }
   createGain(){return {gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){}};}
   close(){this.state="closed";return Promise.resolve();}
 }
 window.AudioContext=FakeAudioContext;
 const nativeSetInterval=window.setInterval.bind(window),nativeClearInterval=window.clearInterval.bind(window);
 const nativeSetTimeout=window.setTimeout.bind(window),nativeClearTimeout=window.clearTimeout.bind(window);
 const intervals=new Set(),timeouts=new Set();
 window.setInterval=(fn,ms,...args)=>{const id=nativeSetInterval(fn,ms,...args);intervals.add(id);return id;};
 window.clearInterval=id=>{intervals.delete(id);return nativeClearInterval(id);};
 window.setTimeout=(fn,ms,...args)=>{const id=nativeSetTimeout(fn,ms,...args);if(ms===30000)timeouts.add(id);return id;};
 window.clearTimeout=id=>{timeouts.delete(id);return nativeClearTimeout(id);};
 Object.defineProperties(window,{
   __activeIntervals:{get:()=>intervals.size},
   __activeRingTimeouts:{get:()=>timeouts.size}
 });
})();
</script>
<script src="/js/ezero_friend_blocklist_v0_1.js"></script>
<script src="/js/ezero_trusted_friends_controls_candidate_v0_1.js"></script>
</body></html>`;
function mime(file){return file.endsWith(".js")?"text/javascript; charset=utf-8":"text/html; charset=utf-8";}
const server=http.createServer((req,res)=>{
 const pathname=new URL(req.url,"http://127.0.0.1").pathname;
 if(pathname==="/fixture.html"){res.writeHead(200,{"content-type":mime(pathname)});return res.end(fixture);}
 const file=path.resolve(ROOT,"."+decodeURIComponent(pathname));
 if(!file.startsWith(ROOT+path.sep)){res.writeHead(403);return res.end("forbidden");}
 fs.readFile(file,(err,data)=>{
   if(err){res.writeHead(404);return res.end("not found");}
   res.writeHead(200,{"content-type":mime(file),"cache-control":"no-store"});res.end(data);
 });
});
function friend(fp,name){return {fp,name,spki:""};}
async function openFixture(context,url){
 const page=await context.newPage();
 await page.goto(url+"/fixture.html");
 return page;
}
async function enable(page){
 await page.locator("#ezeroTrustedEnable").click();
 await page.waitForFunction(()=>document.querySelector("#ezeroTrustedStatus")?.textContent.includes("ready"));
}
async function seed(page,people){
 await page.evaluate(({key,block,people})=>{
   localStorage.setItem(key,JSON.stringify(people));
   localStorage.setItem(block,"[]");
 },{key:FRIENDS_KEY,block:BLOCK_KEY,people});
}
async function receive(page,fp,callId){
 await page.evaluate(({fp,callId})=>window.__emitIncoming({
   from:fp,name:"Test friend",callId,invite:"https://example.invalid/call?mode=audio#room",
   kind:"audio"
 }),{fp,callId});
 await page.waitForFunction(()=>!document.querySelector("#ezeroTrustedIncoming").hidden);
 await page.waitForFunction(()=>window.__activeIntervals===1&&window.__activeRingTimeouts===1);
}
async function main(){
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 const address=server.address(),url="http://127.0.0.1:"+address.port;
 let browser,checks=0;
 async function check(name,fn){await fn();checks++;console.log("PASS",name);}
 try{
   browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
   await check("corrupt blocklist denies access and preserves original bytes",async()=>{
     const context=await browser.newContext(),page=await openFixture(context,url);
     await seed(page,[friend(A,"Alice")]);
     const result=await page.evaluate(({key,fp})=>{
       localStorage.setItem(key,"{not-json");
       const before=localStorage.getItem(key),api=window.EZERO_FRIEND_ACCESS;
       return {status:api.accessStatus(fp),blocked:api.isBlocked(fp),block:api.block(fp),
         unblock:api.unblock(fp),list:api.listBlocked(),after:localStorage.getItem(key),before};
     },{key:BLOCK_KEY,fp:A});
     assert.equal(result.status,"corrupt");assert.equal(result.blocked,true);
     assert.equal(result.block,false);assert.equal(result.unblock,false);
     assert.equal(result.list,null);assert.equal(result.after,result.before);
     await context.close();
   });
   await check("storage read exception denies access without mutation",async()=>{
     const context=await browser.newContext(),page=await openFixture(context,url);
     await seed(page,[friend(A,"Alice")]);
     const result=await page.evaluate(({key,fp})=>{
       const native=Storage.prototype.getItem;
       Storage.prototype.getItem=function(k){if(k===key)throw new DOMException("denied","SecurityError");return native.call(this,k);};
       const api=window.EZERO_FRIEND_ACCESS;
       return {status:api.accessStatus(fp),block:api.block(fp),unblock:api.unblock(fp),list:api.listBlocked()};
     },{key:BLOCK_KEY,fp:A});
     assert.equal(result.status,"unavailable");assert.equal(result.block,false);
     assert.equal(result.unblock,false);assert.equal(result.list,null);
     await context.close();
   });
   await check("storage write exception reports failure and preserves prior blocklist",async()=>{
     const context=await browser.newContext(),page=await openFixture(context,url);
     await seed(page,[friend(A,"Alice")]);
     const result=await page.evaluate(({key,fp})=>{
       const before=localStorage.getItem(key),native=Storage.prototype.setItem;
       Storage.prototype.setItem=function(k,v){if(k===key||k.startsWith(key+":"))throw new DOMException("full","QuotaExceededError");return native.call(this,k,v);};
       const ok=window.EZERO_FRIEND_ACCESS.block(fp);
       return {ok,before,after:localStorage.getItem(key)};
     },{key:BLOCK_KEY,fp:A});
     assert.equal(result.ok,false);assert.equal(result.after,result.before);
     await context.close();
   });
   await check("missing blocklist API rejects incoming prompt",async()=>{
     const context=await browser.newContext(),page=await openFixture(context,url);
     await seed(page,[friend(A,"Alice")]);await enable(page);
     await page.evaluate(()=>{delete window.EZERO_FRIEND_ACCESS;window.__emitIncoming({
       from:"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
       name:"Alice",callId:"missing-api",invite:"https://example.invalid/call?mode=audio#room",kind:"audio"
     });});
     await page.waitForTimeout(100);
     assert.equal(await page.locator("#ezeroTrustedIncoming").isHidden(),true);
     assert.equal(await page.evaluate(()=>window.__activeIntervals),0);
     await context.close();
   });
   await check("same-tab block clears prompt and both ringtone timers",async()=>{
     const context=await browser.newContext(),page=await openFixture(context,url);
     await seed(page,[friend(A,"Alice"),friend(B,"Bob")]);await enable(page);
     await receive(page,A,"same-tab");
     const ok=await page.evaluate(fp=>window.EZERO_FRIEND_ACCESS.block(fp),A);
     assert.equal(ok,true);
     await page.waitForFunction(()=>document.querySelector("#ezeroTrustedIncoming").hidden&&
       window.__activeIntervals===0&&window.__activeRingTimeouts===0);
     const remaining=await page.evaluate(()=>JSON.parse(localStorage.getItem("ezero_secure_connect_staging_fingerprints_v0_1")));
     assert.deepEqual(remaining.map(x=>x.fp),[B]);
     await context.close();
   });
   await check("three same-origin tabs revoke prompt and ringtone after another tab blocks",async()=>{
     const context=await browser.newContext();
     const a=await openFixture(context,url),b=await openFixture(context,url),c=await openFixture(context,url);
     await seed(a,[friend(A,"Alice"),friend(B,"Bob")]);
     await enable(a);await enable(c);
     await receive(a,A,"tab-a");await receive(c,A,"tab-c");
     const staleReview=await a.locator("#ezeroTrustedIncoming button").first().evaluateHandle(el=>el);
     const ok=await b.evaluate(fp=>window.EZERO_FRIEND_ACCESS.block(fp),A);
     assert.equal(ok,true);
     for(const page of [a,c]){
       await page.waitForFunction(()=>document.querySelector("#ezeroTrustedIncoming").hidden&&
         window.__activeIntervals===0&&window.__activeRingTimeouts===0);
     }
     await staleReview.evaluate(el=>el.click());
     assert.equal(await a.evaluate(()=>window.__openedInvites),0);
     const unblocked=await b.evaluate(fp=>window.EZERO_FRIEND_ACCESS.unblock(fp),A);
     assert.equal(unblocked,true);
     assert.equal(await a.locator("#ezeroTrustedIncoming").isHidden(),true);
     await context.close();
   });
   await check("simultaneous blocks for different friends do not overwrite each other",async()=>{
     const context=await browser.newContext(),a=await openFixture(context,url),b=await openFixture(context,url);
     await seed(a,[friend(A,"Alice"),friend(B,"Bob")]);
     const results=await Promise.all([
       a.evaluate(fp=>window.EZERO_FRIEND_ACCESS.block(fp),A),
       b.evaluate(fp=>window.EZERO_FRIEND_ACCESS.block(fp),B)
     ]);
     assert.deepEqual(results,[true,true]);
     const blocked=await a.evaluate(()=>window.EZERO_FRIEND_ACCESS.listBlocked().sort());
     assert.deepEqual(blocked,[A,B].sort());
     await context.close();
   });
   await check("blocking a different friend does not clear an unrelated incoming prompt",async()=>{
     const context=await browser.newContext(),a=await openFixture(context,url),b=await openFixture(context,url);
     await seed(a,[friend(A,"Alice"),friend(B,"Bob")]);await enable(a);
     await receive(a,A,"other-friend");
     const ok=await b.evaluate(fp=>window.EZERO_FRIEND_ACCESS.block(fp),B);
     assert.equal(ok,true);
     await a.waitForTimeout(100);
     assert.equal(await a.locator("#ezeroTrustedIncoming").isVisible(),true);
     assert.equal(await a.evaluate(()=>window.__activeIntervals),1);
     await context.close();
   });
   console.log("RESULT",checks+" browser regression checks passed");
 }finally{
   if(browser)await browser.close();
   await new Promise(resolve=>server.close(resolve));
 }
}
main().catch(error=>{console.error(error);process.exitCode=1;});

#!/usr/bin/env node
/* PR306 isolated browser regression tests.
 * Disposable Chromium context + loopback HTTP fixture only.
 * No real phone, WebRTC signaling, Worker, Render or production profile.
 */
const http=require("node:http");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {chromium}=require("./browser-harness/node_modules/playwright");
const ROOT=process.cwd();
const BLOCKLIST=ROOT+"/js/ezero_friend_blocklist_v0_1.js";
const FRIEND_STORE=ROOT+"/js/ezero_saved_friend_storage_lock_v1.js";
const CONTROLS=ROOT+"/js/ezero_trusted_friends_controls_candidate_v0_1.js";
const FRIENDS_KEY="ezero_secure_connect_staging_fingerprints_v0_1";
const BLOCKS_KEY="ezero_secure_connect_blocked_peer_fingerprints_v0_1";
const INIT_KEY="ezero_secure_connect_blocklist_initialized_v1";
const FP_A="a".repeat(64),FP_B="b".repeat(64);
const failures=[];
const html='<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><section id="ezeroTrustedFriendsLab"></section></body></html>';
const server=http.createServer((_req,res)=>{
 res.writeHead(200,{"content-type":"text/html; charset=utf-8","cache-control":"no-store"});
 res.end(html);
});
function check(name,fn){
 try{fn();console.log("PASS "+name);}
 catch(error){failures.push(name+": "+error.message);console.error("FAIL "+name+": "+error.message);}
}
async function seed(page,friends){
 await page.goto("http://127.0.0.1:41741/");
 await page.evaluate(({key,value})=>localStorage.setItem(key,JSON.stringify(value)),
  {key:FRIENDS_KEY,value:friends});
 await page.addScriptTag({path:FRIEND_STORE});
 await page.addScriptTag({path:BLOCKLIST});
 await page.evaluate(()=>window.EZERO_FRIEND_ACCESS.ready());
}
async function installControls(page,{suppressStorage=false}={}){
 await page.evaluate(({fp,suppress})=>{
  const listeners=new Map();
  window.__openInviteCalls=0;
  window.EZERO_TRUSTED_FRIEND_LAB={
   enabled:()=>true,
   on(name,fn){if(!listeners.has(name))listeners.set(name,[]);listeners.get(name).push(fn);},
   async openOwnerInbox(){return true;},
   closeOwnerInbox(){},
   safeInvite:()=>true,
   confirmIncomingVisible(){return true;}
  };
  window.__emitIncoming=packet=>{
   for(const fn of listeners.get("incoming")||[])fn({detail:packet});
  };
  window.EZERO_AUTO_CALL={openInvite(){window.__openInviteCalls++;return true;}};
  if(suppress){
   const nativeAdd=window.addEventListener.bind(window);
   window.addEventListener=(type,fn,options)=>{
    if(type==="storage"){window.__suppressedStorageListener=fn;return;}
    return nativeAdd(type,fn,options);
   };
  }
  window.__testFriendFingerprint=fp;
 },{fp:FP_A,suppress:suppressStorage});
 await page.addScriptTag({path:CONTROLS});
 await page.getByRole("button",{name:"Enable incoming calls"}).click();
}
async function emitIncoming(page,callId){
 await page.evaluate(callId=>{
  window.__emitIncoming({from:window.__testFriendFingerprint,
   invite:"https://example.invalid/ezero?mode=audio#room=abcdefghijklmnopqrstuvwxyz012345.abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMN",
   kind:"audio",callId});
 },callId);
}
function audioStub(){
 return `(()=>{
  window.__ringStartCount=0;
  window.__intervalsStarted=[];window.__intervalsCleared=[];
  window.__timeoutsStarted=[];window.__timeoutsCleared=[];
  const nativeSetInterval=window.setInterval.bind(window);
  const nativeClearInterval=window.clearInterval.bind(window);
  const nativeSetTimeout=window.setTimeout.bind(window);
  const nativeClearTimeout=window.clearTimeout.bind(window);
  window.setInterval=(fn,ms,...args)=>{
   const id=nativeSetInterval(fn,ms,...args);window.__intervalsStarted.push(id);return id;
  };
  window.clearInterval=id=>{
   if(window.__intervalsStarted.includes(id))window.__intervalsCleared.push(id);
   return nativeClearInterval(id);
  };
  window.setTimeout=(fn,ms,...args)=>{
   const id=nativeSetTimeout(fn,ms,...args);window.__timeoutsStarted.push(id);return id;
  };
  window.clearTimeout=id=>{
   if(window.__timeoutsStarted.includes(id))window.__timeoutsCleared.push(id);
   return nativeClearTimeout(id);
  };
  class Oscillator{
   constructor(){this.frequency={setValueAtTime(){}};}
   connect(){} addEventListener(){}
   start(){window.__ringStartCount++;}
   stop(){}
  }
  class AudioStub{
   constructor(){this.state="suspended";this.currentTime=0;this.destination={};}
   resume(){this.state="running";return Promise.resolve();}
   createOscillator(){return new Oscillator();}
   createGain(){return {gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){}};}
  }
  window.AudioContext=AudioStub;
 })();`;
}
(async()=>{
 await new Promise((resolve,reject)=>{
  server.once("error",reject);server.listen(41741,"127.0.0.1",resolve);
 });
 let browser;
 const contexts=[];
 try{
  browser=await chromium.launch({headless:true,args:["--no-sandbox"]});

  // Legacy a05 migration adds only blocklist metadata and preserves contacts.
  {
   const context=await browser.newContext();contexts.push(context);
   const page=await context.newPage();
   await page.addInitScript(audioStub());
   await seed(page,[{fp:FP_A,name:"Legacy friend",spki:"A".repeat(64)}]);
   const result=await page.evaluate(({friends,blocks,marker,fp})=>({
    status:window.EZERO_FRIEND_ACCESS.getStatus(),
    access:window.EZERO_FRIEND_ACCESS.access(fp),
    marker:localStorage.getItem(marker),
    blocklist:localStorage.getItem(blocks),
    friends:localStorage.getItem(friends)
   }),{friends:FRIENDS_KEY,blocks:BLOCKS_KEY,marker:INIT_KEY,fp:FP_A});
   check("safe a05 migration preserves the complete saved-friend record",()=>{
    assert.equal(result.status,"VALID");
    assert.equal(result.access,"ALLOWED");
    assert.equal(result.marker,"1");
    assert.equal(result.blocklist,"[]");
    assert.deepEqual(JSON.parse(result.friends),[{fp:FP_A,name:"Legacy friend",spki:"A".repeat(64)}]);
   });
  }

  // Corrupt legacy friend storage must not be silently migrated or overwritten.
  {
   const context=await browser.newContext();contexts.push(context);
   const page=await context.newPage();
   await page.goto("http://127.0.0.1:41741/");
   await page.evaluate(key=>localStorage.setItem(key,"{broken"),FRIENDS_KEY);
   await page.addScriptTag({path:FRIEND_STORE});
   await page.addScriptTag({path:BLOCKLIST});
   await page.evaluate(()=>window.EZERO_FRIEND_ACCESS.ready());
   const result=await page.evaluate(({friends,blocks,marker,fp})=>({
    status:window.EZERO_FRIEND_ACCESS.getStatus(),
    access:window.EZERO_FRIEND_ACCESS.access(fp),
    friends:localStorage.getItem(friends),
    blocklist:localStorage.getItem(blocks),
    marker:localStorage.getItem(marker)
   }),{friends:FRIENDS_KEY,blocks:BLOCKS_KEY,marker:INIT_KEY,fp:FP_A});
   check("corrupt legacy friend storage fails closed without rewriting data",()=>{
    assert.equal(result.status,"UNAVAILABLE");
    assert.equal(result.access,"UNAVAILABLE");
    assert.equal(result.friends,"{broken");
    assert.equal(result.blocklist,null);
    assert.equal(result.marker,null);
   });
  }

  // Corrupt blocklist JSON cannot be interpreted as empty or overwritten.
  {
   const context=await browser.newContext();contexts.push(context);
   const page=await context.newPage();
   await seed(page,[{fp:FP_A,name:"Friend A"}]);
   await page.evaluate(key=>localStorage.setItem(key,"{bad-json"),BLOCKS_KEY);
   const result=await page.evaluate(async ({key,fp})=>{
    const before=localStorage.getItem(key);
    const access=window.EZERO_FRIEND_ACCESS.access(fp);
    const block=await window.EZERO_FRIEND_ACCESS.block(fp);
    const unblock=await window.EZERO_FRIEND_ACCESS.unblock(fp);
    return {before,after:localStorage.getItem(key),access,block,unblock,
      list:window.EZERO_FRIEND_ACCESS.listBlocked()};
   },{key:BLOCKS_KEY,fp:FP_A});
   check("corrupt blocklist denies calls and block/unblock never overwrite it",()=>{
    assert.equal(result.access,"UNAVAILABLE");
    assert.equal(result.block,false);
    assert.equal(result.unblock,false);
    assert.equal(result.before,result.after);
    assert.equal(result.list,null);
   });
  }

  // A Storage getter failure must deny access and mutations.
  {
   const context=await browser.newContext();contexts.push(context);
   const page=await context.newPage();
   await seed(page,[{fp:FP_A,name:"Friend A"}]);
   const result=await page.evaluate(async fp=>{
    Object.defineProperty(window,"localStorage",{configurable:true,get(){
      throw new DOMException("storage disabled","SecurityError");
    }});
    return {access:window.EZERO_FRIEND_ACCESS.access(fp),
      block:await window.EZERO_FRIEND_ACCESS.block(fp),
      unblock:await window.EZERO_FRIEND_ACCESS.unblock(fp),
      status:window.EZERO_FRIEND_ACCESS.getStatus()};
   },FP_A);
   check("unavailable localStorage fails closed",()=>{
    assert.equal(result.access,"UNAVAILABLE");
    assert.equal(result.block,false);
    assert.equal(result.unblock,false);
    assert.equal(result.status,"UNAVAILABLE");
   });
  }

  // A write exception must not be reported as a successful block.
  {
   const context=await browser.newContext();contexts.push(context);
   const page=await context.newPage();
   await seed(page,[{fp:FP_A,name:"Friend A"}]);
   await page.evaluate(()=>{window.EZERO_FRIEND_ACCESS=undefined;});
   await page.addScriptTag({path:ROOT+"/js/ezero_trusted_friend_foreground_client_candidate_v0_1.js"});
   const apiMissing=await page.evaluate(fp=>
    window.EZERO_TRUSTED_FRIEND_LAB.callSavedFriend(fp,"audio","unused")
      .then(()=>false).catch(error=>error.message),FP_A);
   check("foreground client denies saved-friend call when Blocklist API is missing",()=>{
    assert.equal(apiMissing,"FRIEND_NOT_VERIFIED_LOCALLY");
   });
   await page.addScriptTag({path:BLOCKLIST});
   await page.evaluate(()=>window.EZERO_FRIEND_ACCESS.ready());
   const result=await page.evaluate(async ({key,fp})=>{
    const nativeStore=window.localStorage;
    const before=nativeStore.getItem(key);
    // Replace the Window getter with a fault-injected Storage proxy so every
    // subsequent module lookup observes the same throwing setItem operation.
    Object.defineProperty(window,"localStorage",{configurable:true,get(){
      return new Proxy(nativeStore,{get(target,property){
        if(property==="setItem")return ()=>{throw new DOMException("quota","QuotaExceededError");};
        const value=Reflect.get(target,property,target);
        return typeof value==="function"?value.bind(target):value;
      }});
    }});
    const blocked=await window.EZERO_FRIEND_ACCESS.block(fp);
    const accessAfterBlock=window.EZERO_FRIEND_ACCESS.access(fp);
    const unblocked=await window.EZERO_FRIEND_ACCESS.unblock(fp);
    return {before,after:nativeStore.getItem(key),blocked,accessAfterBlock,
      unblocked,access:window.EZERO_FRIEND_ACCESS.access(fp)};
   },{key:BLOCKS_KEY,fp:FP_A});
   check("block write failure is surfaced and leaves blocklist unchanged",()=>{
    assert.equal(result.blocked,false);
    assert.equal(result.accessAfterBlock,"UNAVAILABLE");
    assert.equal(result.unblocked,false);
    assert.equal(result.access,"UNAVAILABLE");
    assert.equal(result.before,result.after);
   });
  }

  // Per-friend isolation: block one, preserve the other, and keep the block
  // effective if the blocked fingerprint is re-added to the local friend list.
  {
   const context=await browser.newContext();contexts.push(context);
   const page=await context.newPage();
   await seed(page,[{fp:FP_A,name:"Friend A"},{fp:FP_B,name:"Friend B"}]);
   const result=await page.evaluate(async ({friends,a,b})=>{
    const blocked=await window.EZERO_FRIEND_ACCESS.block(a);
    const afterBlock=JSON.parse(localStorage.getItem(friends));
    const accessB=window.EZERO_FRIEND_ACCESS.access(b);
    localStorage.setItem(friends,JSON.stringify([...afterBlock,{fp:a,name:"Friend A again"}]));
    const readdedAccess=window.EZERO_FRIEND_ACCESS.access(a);
    const unblocked=await window.EZERO_FRIEND_ACCESS.unblock(a);
    return {blocked,afterBlock,accessB,readdedAccess,unblocked,
      finalA:window.EZERO_FRIEND_ACCESS.access(a),finalB:window.EZERO_FRIEND_ACCESS.access(b)};
   },{friends:FRIENDS_KEY,a:FP_A,b:FP_B});
   check("blocking one friend leaves another intact and survives re-add until Unblock",()=>{
    assert.equal(result.blocked,true);
    assert.deepEqual(result.afterBlock,[{fp:FP_B,name:"Friend B"}]);
    assert.equal(result.accessB,"ALLOWED");
    assert.equal(result.readdedAccess,"BLOCKED");
    assert.equal(result.unblocked,true);
    assert.equal(result.finalA,"ALLOWED");
    assert.equal(result.finalB,"ALLOWED");
   });
  }

  // Concurrent two-tab operations: race probe only. The calls are issued together
  // from separate pages; this is not a formal proof that every scheduler interleaving
  // has been exercised.
  {
   const context=await browser.newContext();contexts.push(context);
   const pageA=await context.newPage();
   await seed(pageA,[{fp:FP_A,name:"Concurrent A"},{fp:FP_B,name:"Concurrent B"}]);
   const pageB=await context.newPage();
   await pageB.goto("http://127.0.0.1:41741/");
   await pageB.addScriptTag({path:FRIEND_STORE});
   await pageB.addScriptTag({path:BLOCKLIST});
   await pageB.evaluate(()=>window.EZERO_FRIEND_ACCESS.ready());
   // Diagnostic-only instrumentation: record actual Web Lock grant/release and
   // blocklist writes in each tab without changing the lock callback semantics.
   async function traceTab(page,label){
    await page.evaluate(label=>{
     window.__blockTrace=[];
     const locks=navigator.locks;
     const nativeRequest=locks.request.bind(locks);
     Object.defineProperty(locks,"request",{configurable:true,value:function(name,options,callback){
      window.__blockTrace.push({event:"queued",tab:label,name});
      return nativeRequest(name,options,async lock=>{
       window.__blockTrace.push({event:"acquired",tab:label,name});
       try{return await callback(lock);}
       finally{window.__blockTrace.push({event:"released",tab:label,name});}
      });
     }});
     const nativeStorage=window.localStorage;
     Object.defineProperty(window,"localStorage",{configurable:true,get(){
      return new Proxy(nativeStorage,{get(target,property){
       if(property==="setItem")return (key,value)=>{
        if(key==="ezero_secure_connect_blocked_peer_fingerprints_v0_1")
         window.__blockTrace.push({event:"blocklist-write",tab:label,value});
        return target.setItem(key,value);
       };
       const value=Reflect.get(target,property,target);
       return typeof value==="function"?value.bind(target):value;
      }});
     }});
    },label);
   }
   await traceTab(pageA,"A");
   await traceTab(pageB,"B");
   let allPreserved=true;
   let firstFailure=null;
   for(let i=0;i<40;i++){
    await pageA.evaluate(({friends,blocks,a,b})=>{
     localStorage.setItem(friends,JSON.stringify([{fp:a,name:"Concurrent A"},{fp:b,name:"Concurrent B"}]));
     localStorage.setItem(blocks,"[]");
    },{friends:FRIENDS_KEY,blocks:BLOCKS_KEY,a:FP_A,b:FP_B});
    const outcomes=await Promise.all([
     pageA.evaluate(fp=>window.EZERO_FRIEND_ACCESS.block(fp),FP_A),
     pageB.evaluate(fp=>window.EZERO_FRIEND_ACCESS.block(fp),FP_B)
    ]);
    const finalList=await pageA.evaluate(key=>JSON.parse(localStorage.getItem(key)),BLOCKS_KEY);
    if(!outcomes.every(Boolean)||!finalList.includes(FP_A)||!finalList.includes(FP_B)){
     allPreserved=false;
     const traces=await Promise.all([
      pageA.evaluate(()=>window.__blockTrace),
      pageB.evaluate(()=>window.__blockTrace)
     ]);
     firstFailure={iteration:i+1,outcomes,finalList,traces};
     break;
    }
   }
   check("40 simultaneous two-tab Block attempts preserve both fingerprints",()=>{
    assert.equal(allPreserved,true,JSON.stringify(firstFailure));
   });
  }

  // Real same-origin storage event: tab B blocks while tab A has a live prompt.
  {
   const context=await browser.newContext();
   contexts.push(context);
   const pageA=await context.newPage();
   await pageA.addInitScript(audioStub());
   await seed(pageA,[{fp:FP_A,name:"Two-tab friend"}]);
   await installControls(pageA);
   await pageA.evaluate(()=>{
    window.__storageKeys=[];
    window.addEventListener("storage",event=>window.__storageKeys.push(event.key));
   });
   await pageA.bringToFront();
   await emitIncoming(pageA,"call-cross-tab-001");
   const prompt=pageA.locator("#ezeroTrustedIncoming");
   await prompt.waitFor({state:"visible",timeout:3000});
   const oldReviewStored=await pageA.evaluate(()=>{
    window.__oldReview=document.querySelector("#ezeroTrustedIncoming button");
    return {
    ringCount:window.__ringStartCount,
    intervalsStarted:window.__intervalsStarted.length,
    intervalsCleared:window.__intervalsCleared.length,
    timeoutsStarted:window.__timeoutsStarted.length,
    timeoutsCleared:window.__timeoutsCleared.length
   };
   });

   const pageB=await context.newPage();
   await pageB.goto("http://127.0.0.1:41741/");
   await pageB.addScriptTag({path:FRIEND_STORE});
   await pageB.addScriptTag({path:BLOCKLIST});
   await pageB.evaluate(()=>window.EZERO_FRIEND_ACCESS.ready());
   await pageB.bringToFront();
   await pageB.evaluate(()=>localStorage.setItem("unrelated-test-key","1"));
   await pageA.waitForTimeout(100);
   const unrelatedDidNotClear=await prompt.isVisible();
   const blockResult=await pageB.evaluate(fp=>window.EZERO_FRIEND_ACCESS.block(fp),FP_A);
   await prompt.waitFor({state:"hidden",timeout:3000});
   const after=await pageA.evaluate(()=>({
    visible:!document.getElementById("ezeroTrustedIncoming").hidden,
    ringCount:window.__ringStartCount,
    intervalsStarted:window.__intervalsStarted.length,
    intervalsCleared:window.__intervalsCleared.length,
    timeoutsStarted:window.__timeoutsStarted.length,
    timeoutsCleared:window.__timeoutsCleared.length,
    storageKeys:window.__storageKeys,
    opened:window.__openInviteCalls
   }));
   const migration=await pageA.evaluate(key=>localStorage.getItem(key),INIT_KEY);
   check("unrelated localStorage changes do not clear an incoming prompt",()=>{
    assert.equal(unrelatedDidNotClear,true);
   });
   check("native storage event synchronizes the other same-origin tab",()=>{
    assert.equal(blockResult,true);
    assert.ok(after.storageKeys.includes(BLOCKS_KEY));
    assert.equal(migration,"1");
   });
   check("cross-tab Block immediately clears the existing incoming prompt",()=>{
    assert.equal(after.visible,false);
   });
   check("cross-tab Block stops both ringtone interval and safety timeout",()=>{
    assert.ok(oldReviewStored.intervalsStarted>0);
    assert.ok(oldReviewStored.timeoutsStarted>0);
    assert.equal(after.intervalsCleared,after.intervalsStarted);
    assert.equal(after.timeoutsCleared,after.timeoutsStarted);
   });
   await pageB.evaluate(fp=>window.EZERO_FRIEND_ACCESS.unblock(fp),FP_A);
   await pageA.waitForTimeout(100);
   const stillHidden=await prompt.isHidden();
   check("Unblock does not resurrect the old incoming prompt",()=>assert.equal(stillHidden,true));
  }

  // If a storage notification is missed or delayed, Review itself must recheck
  // the latest block state before opening the invitation.
  {
   const context=await browser.newContext();contexts.push(context);
   const pageA=await context.newPage();
   await pageA.addInitScript(audioStub());
   await seed(pageA,[{fp:FP_A,name:"Review race friend"}]);
   await installControls(pageA,{suppressStorage:true});
   await pageA.bringToFront();
   await emitIncoming(pageA,"call-review-race-001");
   const prompt=pageA.locator("#ezeroTrustedIncoming");
   await prompt.waitFor({state:"visible",timeout:3000});
   await pageA.evaluate(()=>{window.__oldReview=document.querySelector("#ezeroTrustedIncoming button");});
   const pageB=await context.newPage();
   await pageB.goto("http://127.0.0.1:41741/");
   await pageB.addScriptTag({path:FRIEND_STORE});
   await pageB.addScriptTag({path:BLOCKLIST});
   await pageB.evaluate(()=>window.EZERO_FRIEND_ACCESS.ready());
   await pageB.evaluate(fp=>window.EZERO_FRIEND_ACCESS.block(fp),FP_A);
   await pageA.evaluate(()=>window.__oldReview.click());
   const result=await pageA.evaluate(()=>({
    visible:!document.getElementById("ezeroTrustedIncoming").hidden,
    opened:window.__openInviteCalls
   }));
   check("stale Review rechecks Blocklist even when storage notification is absent",()=>{
    assert.equal(result.visible,false);
    assert.equal(result.opened,0);
   });
  }

  // Every known saved-friend writer must delegate to the shared coordinator.
  {
   const sources=[
    ["js/ezero_saved_friend_stage_people_v0_1.js","localStorage.setItem(CONTACTS"],
    ["js/ezero_permanent_identity_qr_staging_20261118.js","localStorage.setItem(contactKey"],
    ["js/ezero_profile_first_verified_friends_v0_1.js","localStorage.setItem(FRIENDS"],
    ["js/ezero_contact_first_call_dock_v0_1.js","localStorage.setItem(KEY"]
   ];
   const htmlSource=fs.readFileSync(ROOT+"/ezero_trusted_friends_staging_20261106.html","utf8");
   const lockAt=htmlSource.indexOf("ezero_saved_friend_storage_lock_v1.js");
   const ordered=["ezero_profile_first_verified_friends_v0_1.js","ezero_saved_friend_stage_people_v0_1.js","ezero_friend_blocklist_v0_1.js","ezero_permanent_identity_qr_staging_20261118.js","ezero_contact_first_call_dock_v0_1.js"];
   check("all saved-friend writers use the shared coordinator and it loads first",()=>{
    for(const [path,marker] of sources)
     assert.equal(fs.readFileSync(ROOT+"/"+path,"utf8").includes(marker),false,path+" bypasses coordinator");
    for(const path of ordered)assert.ok(lockAt>=0&&lockAt<htmlSource.indexOf(path),path+" loads before coordinator");
   });
  }

  // Two independent tabs adding different friends must serialize and preserve both.
  {
   const context=await browser.newContext();contexts.push(context);
   const pageA=await context.newPage();
   await seed(pageA,[]);
   const pageB=await context.newPage();
   await pageB.goto("http://127.0.0.1:41741/");
   await pageB.addScriptTag({path:FRIEND_STORE});
   const outcomes=await Promise.all([
    pageA.evaluate(fp=>window.EZERO_FRIEND_STORE.update(rows=>[{fp,name:"Added by A"},...rows]),FP_A),
    pageB.evaluate(fp=>window.EZERO_FRIEND_STORE.update(rows=>[{fp,name:"Added by B"},...rows]),FP_B)
   ]);
   const records=await pageA.evaluate(key=>JSON.parse(localStorage.getItem(key)||"[]"),FRIENDS_KEY);
   check("parallel two-tab friend additions preserve both saved records",()=>{
    assert.ok(outcomes.every(x=>x.ok));
    assert.deepEqual(records.map(x=>x.fp).sort(),[FP_A,FP_B].sort());
   });
  }


  // Integration race: invoke the real permanent-QR save API and Block from
  // separate tabs while controlling lock queue order. In both orders, once
  // Block resolves the fingerprint must be blocked and absent from friends.
  {
   async function setupQrRacePage(page){
    await page.goto("http://127.0.0.1:41741/");
    await page.evaluate(()=>{
     document.body.innerHTML='<section id="ezeroUnifiedCard"><div class="ezero-simple-home"></div></section>';
     window.EZERO_DEVICE_IDENTITY_STORE={async read(){return {fingerprint:"c".repeat(64)};}};
     window.EZERO_DEVICE_IDENTITY_CONTROL={};
    });
    await page.addScriptTag({path:FRIEND_STORE});
    await page.addScriptTag({path:BLOCKLIST});
    await page.evaluate(()=>window.EZERO_FRIEND_ACCESS.ready());
    await page.addScriptTag({path:ROOT+"/js/ezero_permanent_identity_qr_staging_20261118.js"});
    return await page.evaluate(async()=>{
     const pair=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
     const spki=new Uint8Array(await crypto.subtle.exportKey("spki",pair.publicKey));
     const b64url=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
     const key=b64url(spki);
     const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",spki)),x=>x.toString(16).padStart(2,"0")).join("");
     const canonical=["EZERO-PERMANENT-IDENTITY-1","https://coma39658-ctrl.github.io",key,fingerprint].join("\n");
     const signature=await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},pair.privateKey,new TextEncoder().encode(canonical));
     return {fingerprint,token:"EZERO2."+key+"."+fingerprint+"."+b64url(new Uint8Array(signature))};
    });
   }
   async function waitForPending(page,count){
    await page.waitForFunction(async expected=>{
     const state=await navigator.locks.query();
     return state.pending.filter(lock=>lock.name==="ezero-secure-connect-saved-friends-v1").length>=expected;
    },count,{timeout:3000});
   }
   async function runOrder(qrFirst){
    const context=await browser.newContext();contexts.push(context);
    const qrPage=await context.newPage();
    await seed(qrPage,[]);
    // Recreate the actual QR module on a page with its required UI root.
    const identity=await setupQrRacePage(qrPage);
    const blockPage=await context.newPage();
    await blockPage.goto("http://127.0.0.1:41741/");
    await blockPage.addScriptTag({path:FRIEND_STORE});
    await blockPage.addScriptTag({path:BLOCKLIST});
    await blockPage.evaluate(()=>window.EZERO_FRIEND_ACCESS.ready());
    const holdPage=qrFirst?qrPage:blockPage;
    await holdPage.evaluate(()=>{
     window.__releaseLock=null;
     window.__lockHeld=new Promise(resolve=>{window.__releaseLock=resolve;});
     window.__holdResult=window.EZERO_FRIEND_STORE.withLock(()=>window.__lockHeld);
    });
    await holdPage.waitForFunction(()=>typeof window.__releaseLock==="function");
    await holdPage.waitForFunction(async()=>{
     const state=await navigator.locks.query();
     return state.held.some(lock=>lock.name==="ezero-secure-connect-saved-friends-v1");
    });
    let qrPromise,blockPromise;
    const startQr=()=>qrPage.evaluate(({token,fp})=>
     window.EZERO_PERMANENT_IDENTITY_QR.saveFriend(token,"QR Race Friend"),{token:identity.token,fp:identity.fingerprint})
      .then(value=>({ok:true,value}),error=>({ok:false,error:error.message}));
    const startBlock=()=>blockPage.evaluate(fp=>window.EZERO_FRIEND_ACCESS.block(fp),identity.fingerprint);
    if(qrFirst){qrPromise=startQr();await waitForPending(holdPage,1);blockPromise=startBlock();}
    else{blockPromise=startBlock();await waitForPending(holdPage,1);qrPromise=startQr();}
    // Wait until both contenders are queued behind the held exclusive lock.
    await waitForPending(holdPage,2);
    await holdPage.evaluate(()=>window.__releaseLock());
    await holdPage.evaluate(()=>window.__holdResult);
    const [qrResult,blockResult]=await Promise.all([qrPromise,blockPromise]);
    const final=await qrPage.evaluate(({friends,blocks,fp})=>({
     friends:JSON.parse(localStorage.getItem(friends)||"[]"),
     blocks:JSON.parse(localStorage.getItem(blocks)||"[]"),
     access:window.EZERO_FRIEND_ACCESS.access(fp)
    }),{friends:FRIENDS_KEY,blocks:BLOCKS_KEY,fp:identity.fingerprint});
    return {qrFirst,qrResult,blockResult,final,fp:identity.fingerprint};
   }
   // The first queued mutation changes per iteration; both lock orderings
   // must converge to the same safe terminal state.
   const blockFirst=await runOrder(false);
   const qrFirst=await runOrder(true);
   check("real QR Save racing Block is safe in either Web Lock queue order",()=>{
    for(const result of [blockFirst,qrFirst]){
     assert.equal(result.blockResult,true,JSON.stringify(result));
     assert.equal(result.final.access,"BLOCKED",JSON.stringify(result));
     assert.ok(result.final.blocks.includes(result.fp),JSON.stringify(result));
     assert.equal(result.final.friends.some(row=>row.fp===result.fp),false,JSON.stringify(result));
    }
    assert.equal(blockFirst.qrResult.ok,false,JSON.stringify(blockFirst));
    assert.equal(qrFirst.qrResult.ok,true,JSON.stringify(qrFirst));
   });
  }

  // No Web Locks means no saved-friend or blocklist mutation fallback.
  {
   const context=await browser.newContext();contexts.push(context);
   const page=await context.newPage();
   await seed(page,[{fp:FP_A,name:"Lock required"}]);
   const result=await page.evaluate(async ({fp,key})=>{
    const before=localStorage.getItem(key);
    Object.defineProperty(navigator,"locks",{configurable:true,value:undefined});
    const friend=await window.EZERO_FRIEND_STORE.update(rows=>rows.filter(x=>x.fp!==fp));
    const blocked=await window.EZERO_FRIEND_ACCESS.block(fp);
    return {before,after:localStorage.getItem(key),friendOk:friend.ok,blocked,access:window.EZERO_FRIEND_ACCESS.access(fp)};
   },{fp:FP_A,key:FRIENDS_KEY});
   check("missing Web Locks fails closed without overwriting friend or blocklist state",()=>{
    assert.equal(result.friendOk,false);
    assert.equal(result.blocked,false);
    assert.equal(result.access,"UNAVAILABLE");
    assert.equal(result.before,result.after);
   });
  }



  // Cleanup failure after the deny-list write: Block must not report complete
  // success when the saved-friend record could not be removed. The durable
  // deny-list remains authoritative and continues to deny calls.
  {
   const context=await browser.newContext();contexts.push(context);
   const page=await context.newPage();
   await seed(page,[{fp:FP_A,name:"Cleanup failure friend"}]);
   const result=await page.evaluate(async ({friends,blocks,fp})=>{
    const nativeStore=window.localStorage;
    Object.defineProperty(window,"localStorage",{configurable:true,get(){
     return new Proxy(nativeStore,{get(target,property){
      if(property==="setItem")return (key,value)=>{
       if(key===friends)throw new DOMException("friend cleanup quota","QuotaExceededError");
       return target.setItem(key,value);
      };
      const value=Reflect.get(target,property,target);
      return typeof value==="function"?value.bind(target):value;
     }});
    }});
    const blocked=await window.EZERO_FRIEND_ACCESS.block(fp);
    return {
     blocked,
     access:window.EZERO_FRIEND_ACCESS.access(fp),
     blocklist:JSON.parse(nativeStore.getItem(blocks)),
     friends:JSON.parse(nativeStore.getItem(friends))
    };
   },{friends:FRIENDS_KEY,blocks:BLOCKS_KEY,fp:FP_A});
   check("friend cleanup failure is not reported as complete Block success",()=>{
    assert.equal(result.blocked,false,JSON.stringify(result));
    assert.equal(result.access,"BLOCKED",JSON.stringify(result));
    assert.ok(result.blocklist.includes(FP_A),JSON.stringify(result));
    assert.ok(result.friends.some(row=>row.fp===FP_A),JSON.stringify(result));
   });
  }

  // The UI must distinguish a durable Block from incomplete local-row cleanup.
  {
   const context=await browser.newContext();contexts.push(context);
   const page=await context.newPage();
   await page.goto("http://127.0.0.1:41741/");
   await page.evaluate(({friends,fp})=>{
    document.documentElement.lang="en";
    document.body.innerHTML='<section id="ezeroUnifiedCard"><div class="modern-feature-grid"><button data-modern-select="audio">Audio</button><button data-modern-select="video">Video</button></div></section><section id="ezeroContactFirstDock"></section><section id="ezeroAutoPilot" hidden></section>';
    localStorage.setItem(friends,JSON.stringify([{fp,name:"UI cleanup friend"}]));
   },{friends:FRIENDS_KEY,fp:FP_A});
   await page.addScriptTag({path:FRIEND_STORE});
   await page.addScriptTag({path:BLOCKLIST});
   await page.evaluate(()=>window.EZERO_FRIEND_ACCESS.ready());
   await page.evaluate(friends=>{
    const nativeStore=window.localStorage;
    Object.defineProperty(window,"localStorage",{configurable:true,get(){
     return new Proxy(nativeStore,{get(target,property){
      if(property==="setItem")return (key,value)=>{
       if(key===friends)throw new DOMException("friend cleanup quota","QuotaExceededError");
       return target.setItem(key,value);
      };
      const value=Reflect.get(target,property,target);
      return typeof value==="function"?value.bind(target):value;
     }});
    }});
   },FRIENDS_KEY);
   await page.addScriptTag({path:ROOT+"/js/ezero_contact_first_call_dock_v0_1.js"});
   await page.locator("#ezeroFriendListToggle").click();
   await page.locator("#ezeroFriendSideList button").filter({hasText:"UI cleanup friend"}).click();
   await page.locator("#ezeroBlockSelectedFriend").click();
   await page.waitForFunction(()=>document.getElementById("ezeroContactFirstStatus")?.textContent.includes("Friend blocked"));
   const result=await page.evaluate(({friends,fp})=>({
    status:document.getElementById("ezeroContactFirstStatus").textContent,
    selectedName:document.getElementById("ezeroSelectedFriendName").textContent,
    friendOptions:document.querySelectorAll("#ezeroFriendSideList [data-friend-fp]").length,
    blockedRows:document.querySelectorAll("#ezeroBlockedIdentities .ezero-blocked-row").length,
    access:window.EZERO_FRIEND_ACCESS.access(fp),
    savedFriends:JSON.parse(localStorage.getItem(friends)||"[]")
   }),{friends:FRIENDS_KEY,fp:FP_A});
   check("UI explains durable Block when local friend cleanup fails",()=>{
    assert.equal(result.status,"Friend blocked, but local saved-record cleanup is incomplete.");
    assert.equal(result.access,"BLOCKED");
    assert.equal(result.selectedName,"No friend selected");
    assert.equal(result.friendOptions,0);
    assert.equal(result.blockedRows,1);
    assert.ok(result.savedFriends.some(row=>row.fp===FP_A));
   });
  }

  // Deterministic same-fingerprint Block/Unblock race. Hold the shared lock,
  // queue both mutations in a known order from another tab, then release it.
  // The final durable state must match the serialized order.
  {
   async function runBlockUnblockOrder(order){
    const context=await browser.newContext();contexts.push(context);
    const holder=await context.newPage();
    await seed(holder,[{fp:FP_A,name:"Block-Unblock race friend"}]);
    if(order[0]==="unblock"){
     const preblocked=await holder.evaluate(fp=>window.EZERO_FRIEND_ACCESS.block(fp),FP_A);
     if(preblocked!==true)throw new Error("Could not seed initial blocked state");
     await holder.evaluate(({friends,fp})=>{
      localStorage.setItem(friends,JSON.stringify([{fp,name:"Block-Unblock race friend"}]));
     },{friends:FRIENDS_KEY,fp:FP_A});
    }
    const contender=await context.newPage();
    await contender.goto("http://127.0.0.1:41741/");
    await contender.addScriptTag({path:FRIEND_STORE});
    await contender.addScriptTag({path:BLOCKLIST});
    await contender.evaluate(()=>window.EZERO_FRIEND_ACCESS.ready());
    await holder.evaluate(()=>{
     window.__releaseRaceLock=null;
     window.__raceLockDone=new Promise(resolve=>{window.__releaseRaceLock=resolve;});
     window.__raceLockResult=window.EZERO_FRIEND_STORE.withLock(()=>window.__raceLockDone);
    });
    await holder.waitForFunction(async()=>{
     const state=await navigator.locks.query();
     return state.held.some(lock=>lock.name==="ezero-secure-connect-saved-friends-v1");
    });
    const pending=async expected=>contender.waitForFunction(async count=>{
     const state=await navigator.locks.query();
     return state.pending.filter(lock=>lock.name==="ezero-secure-connect-saved-friends-v1").length>=count;
    },expected,{timeout:3000});
    const results={};
    const start=action=>contender.evaluate(async ({action,fp})=>
     window.EZERO_FRIEND_ACCESS[action](fp),{action,fp:FP_A});
    const first=start(order[0]);
    await pending(1);
    const second=start(order[1]);
    await pending(2);
    await holder.evaluate(()=>window.__releaseRaceLock());
    await holder.evaluate(()=>window.__raceLockResult);
    results[order[0]]=await first;
    results[order[1]]=await second;
    const final=await contender.evaluate(({friends,blocks,fp})=>({
     status:window.EZERO_FRIEND_ACCESS.getStatus(),
     access:window.EZERO_FRIEND_ACCESS.access(fp),
     blocks:JSON.parse(localStorage.getItem(blocks)),
     friends:JSON.parse(localStorage.getItem(friends))
    }),{friends:FRIENDS_KEY,blocks:BLOCKS_KEY,fp:FP_A});
    return {order,results,final};
   }
   const blockThenUnblock=await runBlockUnblockOrder(["block","unblock"]);
   const unblockThenBlock=await runBlockUnblockOrder(["unblock","block"]);
   check("same-fingerprint Block then Unblock race serializes to ALLOWED",()=>{
    assert.equal(blockThenUnblock.results.block,true,JSON.stringify(blockThenUnblock));
    assert.equal(blockThenUnblock.results.unblock,true,JSON.stringify(blockThenUnblock));
    assert.equal(blockThenUnblock.final.status,"VALID");
    assert.equal(blockThenUnblock.final.access,"ALLOWED");
    assert.equal(blockThenUnblock.final.blocks.includes(FP_A),false);
    assert.equal(blockThenUnblock.final.friends.some(row=>row.fp===FP_A),false);
   });
   check("same-fingerprint Unblock then Block race serializes to BLOCKED",()=>{
    assert.equal(unblockThenBlock.results.unblock,true,JSON.stringify(unblockThenBlock));
    assert.equal(unblockThenBlock.results.block,true,JSON.stringify(unblockThenBlock));
    assert.equal(unblockThenBlock.final.status,"VALID");
    assert.equal(unblockThenBlock.final.access,"BLOCKED");
    assert.equal(unblockThenBlock.final.blocks.includes(FP_A),true);
    assert.equal(unblockThenBlock.final.friends.some(row=>row.fp===FP_A),false);
   });
  }

  console.log("PASS browser tests used disposable Chromium profiles and loopback HTTP only");
  console.log("PASS no real phone, WebRTC signaling, Worker, Render, Cloudflare or production profile touched");
 }finally{
  for(const context of contexts)await context.close().catch(()=>{});
  if(browser)await browser.close().catch(()=>{});
  await new Promise(resolve=>server.close(resolve));
 }
 if(failures.length){
  console.error("PR306 BLOCKLIST BROWSER GATE FAILED:");
  for(const failure of failures)console.error(" - "+failure);
  process.exitCode=1;
 }else console.log("ALL PR306 BLOCKLIST BROWSER GATES PASSED");
})().catch(error=>{
 console.error("PR306 BLOCKLIST BROWSER TEST CRASHED:",error);
 process.exitCode=1;
});

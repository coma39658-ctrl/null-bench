#!/usr/bin/env node
/* Isolated DOM/event runtime simulation for incoming saved-friend block races.
 * No browser profile, phone storage, network, Render or Cloudflare is used.
 */
const fs=require("node:fs");
const vm=require("node:vm");
const assert=require("node:assert/strict");
const source=fs.readFileSync("js/ezero_trusted_friends_controls_candidate_v0_1.js","utf8");
const FP="a".repeat(64);
const FRIENDS_KEY="ezero_secure_connect_staging_fingerprints_v0_1";
class Element {
  constructor(tag="div"){this.tagName=tag;this.children=[];this.listeners={};this.hidden=false;this.dataset={};this.attributes={};this.textContent="";this.id="";}
  append(...nodes){for(const node of nodes){this.children.push(node);if(node.id)document.nodes.set(node.id,node);}}
  replaceChildren(...nodes){this.children=[];this.append(...nodes);}
  addEventListener(type,fn){(this.listeners[type]??=[]).push(fn);}
  setAttribute(k,v){this.attributes[k]=v;}
  async click(){let result;for(const fn of this.listeners.click||[])result=fn({type:"click",target:this});return result;}
}
const document={
 nodes:new Map(),listeners:{},hidden:false,documentElement:{lang:"en"},
 getElementById(id){return this.nodes.get(id)||null;},
 createElement(tag){return new Element(tag);},
 addEventListener(type,fn){(this.listeners[type]??=[]).push(fn);},
 dispatchEvent(event){for(const fn of this.listeners[event.type]||[])fn(event);return true;},
 querySelector(){return null;}
};
const root=new Element("section");root.id="ezeroTrustedFriendsLab";document.nodes.set(root.id,root);
class FakeOscillator {
 constructor(){this.frequency={setValueAtTime(){}};this.listeners={};}
 connect(){} start(){} stop(){for(const fn of this.listeners.ended||[])fn();}
 addEventListener(type,fn){(this.listeners[type]??=[]).push(fn);}
}
class FakeAudioContext {
 constructor(){this.state="suspended";this.currentTime=0;this.destination={};}
 resume(){this.state="running";return Promise.resolve();}
 createOscillator(){return new FakeOscillator();}
 createGain(){return {gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){}};}
}
let blocked=false,blockResult=false,openInviteCalls=0,confirmCalls=0,intervals=new Set(),nextTimer=1;
const handlers={};
const storage={
 [FRIENDS_KEY]:JSON.stringify([{fp:FP,name:"Test Friend"}])
};
const localStorage={
 getItem(k){return Object.prototype.hasOwnProperty.call(storage,k)?storage[k]:null;},
 setItem(k,v){storage[k]=String(v);}
};
const window={
 AudioContext:FakeAudioContext,
 EZERO_FRIEND_ACCESS:{isBlocked(){return blockResult?true:blocked;}},
 EZERO_TRUSTED_FRIEND_LAB:{
  enabled(){return true;},
  on(name,fn){(handlers[name]??=[]).push(fn);},
  async openOwnerInbox(){},
  closeOwnerInbox(){},
  safeInvite(){return true;},
  confirmIncomingVisible(){confirmCalls++;}
 },
 EZERO_AUTO_CALL:{openInvite(){openInviteCalls++;return true;}},
 addEventListener(){}
};
const context={
 window,document,localStorage,
 CustomEvent:class{constructor(type,init={}){this.type=type;this.detail=init.detail;}},
 setInterval(fn){const id=nextTimer++;intervals.add(id);return id;},
 clearInterval(id){intervals.delete(id);},
 setTimeout(){return nextTimer++;},
 clearTimeout(){},
 Promise,console
};
vm.runInNewContext(source,context,{filename:"ezero_trusted_friends_controls_candidate_v0_1.js"});
const get=(id)=>{const el=document.getElementById(id);assert.ok(el,"missing element "+id);return el;};
const emit=(name,detail)=>{for(const fn of handlers[name]||[])fn({detail});};
const incoming=(callId)=>emit("incoming",{from:FP,invite:"https://example.invalid/invite",kind:"audio",callId});
(async()=>{
 await get("ezeroTrustedEnable").click();
 assert.equal(get("ezeroTrustedStatus").dataset.status,"info","owner inbox must become active in the isolated harness");

 // Case 1: Block event arrives after prompt is rendered.
 blocked=false;blockResult=false;incoming("call-1");
 const prompt=get("ezeroTrustedIncoming");
 assert.equal(prompt.hidden,false,"verified saved-friend invitation should be visible");
 assert.equal(intervals.size,1,"foreground ringtone interval should start for visible invitation");
 const staleReview=prompt.children[1];
 blocked=true;
 document.dispatchEvent(new context.CustomEvent("ezero:friend-access-updated",{detail:{fp:FP,action:"blocked"}}));
 assert.equal(prompt.hidden,true,"block event must immediately clear the incoming prompt");
 assert.equal(intervals.size,0,"block event must stop the ringtone interval");
 await staleReview.click();
 assert.equal(openInviteCalls,0,"stale Review button must not open a blocked invitation");

 // Case 2: Blocklist changes immediately before Review, without a delivered event.
 blocked=false;incoming("call-2");
 const raceReview=prompt.children[1];
 blocked=true;
 await raceReview.click();
 assert.equal(prompt.hidden,true,"Review-time block recheck must clear a newly blocked prompt");
 assert.equal(openInviteCalls,0,"Review-time block recheck must deny the invite");

 // Case 3: Unknown blocklist state must never display or ring an incoming invitation.
 blocked=false;blockResult=true;
 window.EZERO_FRIEND_ACCESS.isBlocked=()=>undefined;
 incoming("call-3");
 assert.equal(prompt.hidden,true,"unknown blocklist result must deny incoming prompt");
 assert.equal(intervals.size,0,"unknown blocklist result must not start ringtone");

 // Case 4: Friend removed after prompt but before Review.
 window.EZERO_FRIEND_ACCESS.isBlocked=()=>false;
 incoming("call-4");
 const removedReview=prompt.children[1];
 storage[FRIENDS_KEY]="[]";
 await removedReview.click();
 assert.equal(prompt.hidden,true,"Review must re-check saved-friend membership");
 assert.equal(openInviteCalls,0,"removed friend must not open an invitation");

 console.log("PASS block event immediately clears prompt and ringtone");
 console.log("PASS stale Review handler cannot open blocked invitation");
 console.log("PASS Review-time blocklist race is denied");
 console.log("PASS unknown blocklist state denies incoming invitation");
 console.log("PASS removed friend cannot use a previously displayed invitation");
 console.log("PASS no real browser profile, phone data, network, or cloud service touched");
})().catch(error=>{console.error(error);process.exitCode=1;});

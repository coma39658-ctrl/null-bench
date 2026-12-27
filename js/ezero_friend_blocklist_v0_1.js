/* E-ZERO local block/delete controls.
 * Blocklist and saved-friend writes share one same-origin Web Lock.
 * If the lock is unavailable, mutations fail closed; no unsafe fallback.
 * Device-local only. Existing friend records are not rewritten during migration.
 */
(()=>{"use strict";
const KEY="ezero_secure_connect_blocked_peer_fingerprints_v0_1";
const FRIENDS="ezero_secure_connect_staging_fingerprints_v0_1";
const INIT_KEY="ezero_secure_connect_blocklist_initialized_v1";
const FP=/^[a-f0-9]{64}$/;
const LIMIT=100;
const friendStore=window.EZERO_FRIEND_STORE;
let initialized=false;
const sessionDenied=new Set();
function storage(){
 try{
  const store=window.localStorage;
  return store&&typeof store.getItem==="function"&&
   typeof store.setItem==="function"?store:null;
 }catch(_){return null;}
}
function validList(value){
 return Array.isArray(value)&&value.length<=LIMIT&&
  value.every(x=>typeof x==="string"&&FP.test(x))&&
  new Set(value).size===value.length;
}
function validFriends(value){
 if(!Array.isArray(value)||value.length>50)return false;
 const seen=new Set();
 return value.every(x=>{
  if(!x||typeof x!=="object"||Array.isArray(x)||!FP.test(x.fp)||
     typeof x.name!=="string"||!x.name.trim()||x.name.length>40||
     seen.has(x.fp))return false;
  if(x.spki!==undefined&&(typeof x.spki!=="string"||
     !/^[A-Za-z0-9_-]{50,240}$/.test(x.spki)))return false;
  seen.add(x.fp);return true;
 });
}
function readState(){
 if(!initialized)return {status:"UNAVAILABLE",list:[]};
 const store=storage();
 if(!store)return {status:"UNAVAILABLE",list:[]};
 let raw,marker;
 try{raw=store.getItem(KEY);marker=store.getItem(INIT_KEY);}
 catch(_){return {status:"UNAVAILABLE",list:[]};}
 if(marker!=="1")return {status:"UNAVAILABLE",list:[]};
 if(raw===null)return {status:"CORRUPT",list:[]};
 let value;
 try{value=JSON.parse(raw);}catch(_){return {status:"CORRUPT",list:[]};}
 if(!validList(value))return {status:"CORRUPT",list:[]};
 return {status:"VALID",list:value.slice()};
}
async function initialize(){
 if(!friendStore?.withLock)return false;
 const result=await friendStore.withLock(()=>{
  const store=storage();if(!store)return false;
  let marker,raw;
  try{marker=store.getItem(INIT_KEY);raw=store.getItem(KEY);}
  catch(_){return false;}
  if(marker==="1"){
   if(raw===null)return false;
   try{return validList(JSON.parse(raw));}catch(_){return false;}
  }
  if(marker!==null)return false;
  if(raw!==null){
   let existing;
   try{existing=JSON.parse(raw);}catch(_){return false;}
   if(!validList(existing))return false;
  }else{
   let friendsRaw,friends=[];
   try{friendsRaw=store.getItem(FRIENDS);}catch(_){return false;}
   if(friendsRaw!==null){
    try{friends=JSON.parse(friendsRaw);}catch(_){return false;}
    if(!validFriends(friends))return false;
   }
   try{store.setItem(KEY,"[]");}catch(_){return false;}
  }
  try{store.setItem(INIT_KEY,"1");}catch(_){return false;}
  try{return store.getItem(INIT_KEY)==="1"&&validList(JSON.parse(store.getItem(KEY)));}catch(_){return false;}
 });
 initialized=result.ok&&result.value===true;
 return initialized;
}
let ready=initialize();
function emit(fp,action){
 document.dispatchEvent(new CustomEvent("ezero:friend-access-updated",{detail:{fp,action}}));
}
function access(fp){
 if(!FP.test(fp)||sessionDenied.has(fp))return "UNAVAILABLE";
 const state=readState();
 if(state.status!=="VALID")return "UNAVAILABLE";
 return state.list.includes(fp)?"BLOCKED":"ALLOWED";
}
function isBlocked(fp){return access(fp)!=="ALLOWED";}
function read(){const state=readState();return state.status==="VALID"?state.list:null;}
function writeBlocklist(store,next){
 try{
  const encoded=JSON.stringify(next);
  store.setItem(KEY,encoded);
  const raw=store.getItem(KEY),check=raw===null?null:JSON.parse(raw);
  return raw===encoded&&validList(check)&&JSON.stringify(check)===encoded;
 }catch(_){return false;}
}
function removeLocalUnlocked(fp){
 const store=storage();if(!store)return false;
 try{
  const raw=store.getItem(FRIENDS);
  const source=raw===null?[]:JSON.parse(raw);
  if(!validFriends(source))return false;
  const next=source.filter(x=>x.fp!==fp);
  const encoded=JSON.stringify(next);
  store.setItem(FRIENDS,encoded);
  if(store.getItem(FRIENDS)!==encoded)return false;
  document.dispatchEvent(new CustomEvent("ezero:friend-local-removed",{detail:{fp}}));
  return true;
 }catch(_){return false;}
}
async function block(fp){
 if(!FP.test(fp))return false;
 if(await ready!==true||!friendStore?.withLock){
  sessionDenied.add(fp);emit(fp,"block-unavailable");return false;
 }
 const result=await friendStore.withLock(()=>{
  const store=storage();if(!store||readState().status!=="VALID")return false;
  const state=readState();if(state.status!=="VALID")return false;
  if(!state.list.includes(fp)){
   if(state.list.length>=LIMIT)return false;
   if(!writeBlocklist(store,[fp,...state.list]))return false;
  }
  // A durable deny-list write remains authoritative even when local
  // friend cleanup fails. Report the partial failure without weakening access.
  const cleanupOk=removeLocalUnlocked(fp);
  return {durableBlocked:true,cleanupOk};
 });
 if(!result.ok||!result.value||result.value.durableBlocked!==true){
  // No verified durable Block: deny this peer for the rest of this page session.
  sessionDenied.add(fp);emit(fp,"block-unavailable");return false;
 }
 sessionDenied.delete(fp);
 try{
  const peer=window.EZERO_PEER_PROFILE_TRANSPORT;
  if(peer?.connected()===true&&peer.peerFingerprint()===fp)
   document.getElementById("hangup")?.click();
 }catch(_){}
 // Reconcile the UI even when cleanup failed: the durable deny-list is active.
 emit(fp,result.value.cleanupOk===true?"blocked":"blocked-cleanup-failed");
 return result.value.cleanupOk===true;
}
async function unblock(fp){
 // A failed persistent Block creates a session-only deny. Do not let an
 // Unblock with no durable record erase that fail-closed state; retry Block
 // after storage recovers or reload the page to clear the temporary deny.
 if(!FP.test(fp)||sessionDenied.has(fp)||
    await ready!==true||!friendStore?.withLock)return false;
 const result=await friendStore.withLock(()=>{
  const store=storage();if(!store)return false;
  const state=readState();if(state.status!=="VALID")return false;
  if(state.list.includes(fp)){
   const next=state.list.filter(x=>x!==fp);
   if(!writeBlocklist(store,next))return false;
  }
  return true;
 });
 if(!result.ok||result.value!==true)return false;
 sessionDenied.delete(fp);
 emit(fp,"unblocked");return true;
}
async function remove(fp){
 if(!FP.test(fp)||await ready!==true||!friendStore?.update)return false;
 const result=await friendStore.update(current=>current.filter(x=>x.fp!==fp));
 if(!result.ok)return false;
 emit(fp,"removed");return true;
}
window.EZERO_FRIEND_ACCESS=Object.freeze({
 access,isBlocked,block,unblock,remove,listBlocked:read,
 initialize:async()=>{initialized=false;ready=initialize();return await ready;},
 ready:()=>ready,
 getStatus:()=>readState().status
});
})();
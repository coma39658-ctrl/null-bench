/* E-ZERO local block/delete controls (bounded browser-origin deny list).
 * Corrupt or unavailable storage is never treated as an empty allow-list.
 * Per-fingerprint keys avoid lost updates when separate tabs block different peers.
 * A block is unilateral and local to this browser origin; it is not server-wide.
 */
(()=>{"use strict";
const KEY="ezero_secure_connect_blocked_peer_fingerprints_v0_1";
const ENTRY_PREFIX=KEY+":";
const FRIENDS="ezero_secure_connect_staging_fingerprints_v0_1";
const FP=/^[a-f0-9]{64}$/;
const LIMIT=100;
function readState(){
 let raw;
 try{raw=localStorage.getItem(KEY);}
 catch(_){return {status:"unavailable",legacy:null,overrides:null};}
 let legacy=[];
 if(raw!==null){
   try{legacy=JSON.parse(raw);}
   catch(_){return {status:"corrupt",legacy:null,overrides:null};}
   if(!Array.isArray(legacy)||legacy.length>LIMIT)
     return {status:"corrupt",legacy:null,overrides:null};
   const seen=new Set();
   for(const fp of legacy){
     if(typeof fp!=="string"||!FP.test(fp)||seen.has(fp))
       return {status:"corrupt",legacy:null,overrides:null};
     seen.add(fp);
   }
 }
 const overrides=new Map();
 try{
   for(let i=0;i<localStorage.length;i++){
     const key=localStorage.key(i);
     if(typeof key!=="string"||!key.startsWith(ENTRY_PREFIX))continue;
     const fp=key.slice(ENTRY_PREFIX.length);
     const value=localStorage.getItem(key);
     if(!FP.test(fp)||(value!=="blocked"&&value!=="unblocked"))
       return {status:"corrupt",legacy:null,overrides:null};
     overrides.set(fp,value);
   }
 }catch(_){return {status:"unavailable",legacy:null,overrides:null};}
 return {status:"valid",legacy,overrides};
}
function stateFor(state,fp){
 if(state.status!=="valid")return "unavailable";
 if(state.overrides.has(fp))return state.overrides.get(fp)==="blocked"?"blocked":"allowed";
 return state.legacy.includes(fp)?"blocked":"allowed";
}
function accessStatus(fp){
 if(!FP.test(fp))return "unavailable";
 return stateFor(readState(),fp);
}
function writeEntry(fp,value){
 try{
   localStorage.setItem(ENTRY_PREFIX+fp,value);
   const check=readState();
   return check.status==="valid"&&stateFor(check,fp)===(value==="blocked"?"blocked":"allowed");
 }catch(_){return false;}
}
function emit(fp,action){
 document.dispatchEvent(new CustomEvent("ezero:friend-access-updated",{
   detail:{fp,action}
 }));
}
function removeLocal(fp){
 if(!FP.test(fp))return false;
 try{
   const raw=localStorage.getItem(FRIENDS);
   const source=raw===null?[]:JSON.parse(raw);
   if(!Array.isArray(source))return false;
   const next=source.filter(x=>x?.fp!==fp);
   localStorage.setItem(FRIENDS,JSON.stringify(next));
   document.dispatchEvent(new CustomEvent("ezero:friend-local-removed",{
     detail:{fp}
   }));
   return true;
 }catch(_){return false;}
}
function block(fp){
 if(!FP.test(fp))return false;
 const state=readState();
 if(state.status!=="valid")return false;
 const current=stateFor(state,fp);
 if(current!=="blocked"){
   const blocked=new Set(state.legacy);
   for(const [key,value] of state.overrides){if(value==="blocked")blocked.add(key);else blocked.delete(key);}
   if(blocked.size>=LIMIT)return false;
   if(!writeEntry(fp,"blocked"))return false;
 }
 // The deny-list write is authoritative even if separate friend cleanup fails.
 removeLocal(fp);
 const peer=window.EZERO_PEER_PROFILE_TRANSPORT;
 if(peer?.connected()===true&&peer.peerFingerprint()===fp)
   document.getElementById("hangup")?.click();
 emit(fp,"blocked");
 return true;
}
function unblock(fp){
 if(!FP.test(fp))return false;
 const state=readState();
 if(state.status!=="valid")return false;
 if(stateFor(state,fp)==="blocked"){
   if(state.overrides.get(fp)==="blocked"&&!state.legacy.includes(fp)){
     try{
       localStorage.removeItem(ENTRY_PREFIX+fp);
       const check=readState();
       if(check.status!=="valid"||stateFor(check,fp)!=="allowed")return false;
     }catch(_){return false;}
   }else if(!writeEntry(fp,"unblocked"))return false;
 }
 emit(fp,"unblocked");
 return true;
}
function remove(fp){
 if(!FP.test(fp)||!removeLocal(fp))return false;
 emit(fp,"removed");
 return true;
}
function listBlocked(){
 const state=readState();
 if(state.status!=="valid")return null;
 const blocked=new Set(state.legacy);
 for(const [fp,value] of state.overrides){if(value==="blocked")blocked.add(fp);else blocked.delete(fp);}
 return [...blocked];
}
window.EZERO_FRIEND_ACCESS=Object.freeze({
 accessStatus,readStatus:()=>readState().status,
 isBlocked:fp=>accessStatus(fp)!=="allowed",
 block,unblock,remove,listBlocked
});
})();
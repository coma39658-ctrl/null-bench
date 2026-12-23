/* E-ZERO local block/delete controls (bounded browser-origin deny list).
 * Corrupt or unavailable storage is never treated as an empty allow-list.
 * A block is unilateral and local to this browser origin; it is not server-wide.
 */
(()=>{"use strict";
const KEY="ezero_secure_connect_blocked_peer_fingerprints_v0_1";
const FRIENDS="ezero_secure_connect_staging_fingerprints_v0_1";
const FP=/^[a-f0-9]{64}$/;
const LIMIT=100;
function readState(){
 let raw;
 try{raw=localStorage.getItem(KEY);}
 catch(_){return {status:"unavailable",list:null};}
 if(raw===null)return {status:"valid",list:[]};
 let value;
 try{value=JSON.parse(raw);}
 catch(_){return {status:"corrupt",list:null};}
 if(!Array.isArray(value)||value.length>LIMIT)return {status:"corrupt",list:null};
 const seen=new Set();
 for(const fp of value){
   if(typeof fp!=="string"||!FP.test(fp)||seen.has(fp))
     return {status:"corrupt",list:null};
   seen.add(fp);
 }
 return {status:"valid",list:value.slice()};
}
function accessStatus(fp){
 if(!FP.test(fp))return "unavailable";
 const state=readState();
 if(state.status!=="valid")return "unavailable";
 return state.list.includes(fp)?"blocked":"allowed";
}
function writeList(next){
 try{
   const encoded=JSON.stringify(next);
   localStorage.setItem(KEY,encoded);
   const check=readState();
   return check.status==="valid"&&JSON.stringify(check.list)===encoded;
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
 if(!state.list.includes(fp)){
   if(state.list.length>=LIMIT)return false;
   if(!writeList([fp,...state.list]))return false;
 }
 // The deny-list write is authoritative even if the separate friend cleanup fails.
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
 if(state.list.includes(fp)&&!writeList(state.list.filter(x=>x!==fp)))return false;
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
 return state.status==="valid"?state.list:null;
}
window.EZERO_FRIEND_ACCESS=Object.freeze({
 accessStatus,readStatus:()=>readState().status,
 isBlocked:fp=>accessStatus(fp)!=="allowed",
 block,unblock,remove,listBlocked
});
})();
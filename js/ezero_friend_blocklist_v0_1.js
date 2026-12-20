/* E-ZERO local block/delete controls (bounded browser-origin deny list).
 * A block is unilateral, revocable and effective across saved-contact calls,
 * received saved-friend invitations and verified signed QR signaling.
 * Storage uncertainty is DENY, never an implicit empty allow-list.
 * Neither deleting nor blocking claims to delete data on the other device.
 */
(()=>{"use strict";
const KEY="ezero_secure_connect_blocked_peer_fingerprints_v0_1";
const FRIENDS="ezero_secure_connect_staging_fingerprints_v0_1";
const FP=/^[a-f0-9]{64}$/;
const LIMIT=100;
function readState(){
 let raw;
 try{raw=localStorage.getItem(KEY);}catch(_){return{ok:false,list:[]};}
 if(raw===null)return{ok:true,list:[]};
 try{
   const parsed=JSON.parse(raw);
   if(!Array.isArray(parsed)||parsed.length>LIMIT||
      !parsed.every(x=>typeof x==="string"&&FP.test(x)))
     return{ok:false,list:[]};
   return{ok:true,list:[...new Set(parsed)]};
 }catch(_){return{ok:false,list:[]};}
}
function emit(fp,action){
 document.dispatchEvent(new CustomEvent("ezero:friend-access-updated",{
   detail:{fp,action}
 }));
}
function isBlocked(fp){
 if(!FP.test(fp))return true;
 const state=readState();
 return !state.ok||state.list.includes(fp);
}
function writeList(list){
 try{
   localStorage.setItem(KEY,JSON.stringify(list));
   const check=readState();
   return check.ok&&check.list.length===list.length&&
     list.every(fp=>check.list.includes(fp));
 }catch(_){return false;}
}
function removeLocal(fp){
 if(!FP.test(fp))return false;
 try{
   const raw=localStorage.getItem(FRIENDS);
   if(raw===null)return true;
   const source=JSON.parse(raw);
   if(!Array.isArray(source))return false;
   const next=source.filter(x=>x?.fp!==fp);
   localStorage.setItem(FRIENDS,JSON.stringify(next));
   // Confirm the write actually reached storage before reporting cleanup success.
   const checkRaw=localStorage.getItem(FRIENDS);
   const check=JSON.parse(checkRaw);
   return Array.isArray(check)&&!check.some(x=>x?.fp===fp);
 }catch(_){return false;}
}
function block(fp){
 if(!FP.test(fp))return false;
 const state=readState();
 if(!state.ok)return false;
 if(!state.list.includes(fp)){
   if(state.list.length>=LIMIT)return false;
   if(!writeList([fp,...state.list]))return false;
 }
 const friendRemoved=removeLocal(fp);
 try{
   const peer=window.EZERO_PEER_PROFILE_TRANSPORT;
   if(peer?.connected()===true&&peer.peerFingerprint()===fp)
     document.getElementById("hangup")?.click();
 }catch(_){}
 // The deny-list is already active even if friend-record cleanup failed.
 // Notify the UI so the blocked contact is immediately removed from selection.
 emit(fp,friendRemoved?"blocked":"blocked-cleanup-failed");
 return friendRemoved;
}
function unblock(fp){
 if(!FP.test(fp))return false;
 const state=readState();
 if(!state.ok)return false;
 const next=state.list.filter(x=>x!==fp);
 if(!writeList(next))return false;
 emit(fp,"unblocked");
 return true;
}
function remove(fp){
 if(!FP.test(fp))return false;
 if(!removeLocal(fp))return false;
 emit(fp,"removed");return true;
}
window.EZERO_FRIEND_ACCESS=Object.freeze({
 isBlocked,block,unblock,remove,
 listBlocked(){const state=readState();return state.ok?state.list.slice():null;}
});
})();
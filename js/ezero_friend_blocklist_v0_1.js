/* E-ZERO local block/delete controls (bounded browser-origin deny list).
 * A block is unilateral, revocable and effective across saved-contact calls,
 * received saved-friend invitations and verified signed QR signaling.
 * Neither deleting nor blocking claims to delete data on the other device.
 */
(()=>{"use strict";
const KEY="ezero_secure_connect_blocked_peer_fingerprints_v0_1";
const FRIENDS="ezero_secure_connect_staging_fingerprints_v0_1";
const FP=/^[a-f0-9]{64}$/;
const LIMIT=100;
function read(){
 const raw=localStorage.getItem(KEY);
 if(raw===null)return[];
 const a=JSON.parse(raw);
 if(!Array.isArray(a)||a.length>LIMIT||a.some(x=>typeof x!=="string"||!FP.test(x)))
   throw Error("BLOCKLIST_STORE_INVALID");
 return [...new Set(a)];
}
function emit(fp,action){
 document.dispatchEvent(new CustomEvent("ezero:friend-access-updated",{
   detail:{fp,action}
 }));
}
function isBlocked(fp){
 if(!FP.test(fp))return true;
 try{return read().includes(fp);}catch(_){return true;}
}
function removeLocal(fp){
 if(!FP.test(fp))return false;
 try{
   const source=JSON.parse(localStorage.getItem(FRIENDS)||"[]");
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
 try{
   const list=read();
   if(!list.includes(fp)){
     if(list.length>=LIMIT)return false;
     localStorage.setItem(KEY,JSON.stringify([fp,...list]));
   }
   // Keep the saved record so this friend can be unblocked later.
   // All call and invite gates consult this independent deny list.
   const peer=window.EZERO_PEER_PROFILE_TRANSPORT;
   if(peer?.connected()===true&&peer.peerFingerprint()===fp)
     document.getElementById("hangup")?.click();
   emit(fp,"blocked");
   return true;
 }catch(_){return false;}
}
function unblock(fp){
 if(!FP.test(fp))return false;
 try{
   localStorage.setItem(KEY,JSON.stringify(read().filter(x=>x!==fp)));
   emit(fp,"unblocked");
   return true;
 }catch(_){return false;}
}
function remove(fp){
 if(!FP.test(fp))return false;
 if(!removeLocal(fp))return false;
 emit(fp,"removed");return true;
}
function listBlocked(){try{return read();}catch(_){return[];}}
window.EZERO_FRIEND_ACCESS=Object.freeze({
 isBlocked,block,unblock,remove,listBlocked
});
})();
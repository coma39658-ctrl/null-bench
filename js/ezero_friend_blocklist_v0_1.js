/* E-ZERO local block/delete controls (bounded browser-origin deny list).
 * Corrupt or unavailable deny-list storage fails closed: calls are denied.
 * Blocking is unilateral and revocable; it does not erase data on another device.
 */
(()=>{"use strict";
const KEY="ezero_secure_connect_blocked_peer_fingerprints_v0_1";
const FRIENDS="ezero_secure_connect_staging_fingerprints_v0_1";
const FP=/^[a-f0-9]{64}$/;
const LIMIT=100;
function readStrict(){
 const raw=localStorage.getItem(KEY);
 if(raw===null)return[];
 const value=JSON.parse(raw);
 if(!Array.isArray(value)||value.length>LIMIT||
    value.some(x=>typeof x!=="string"||!FP.test(x)))
   throw Error("BLOCKLIST_INVALID");
 return [...new Set(value)];
}
function emit(fp,action){
 document.dispatchEvent(new CustomEvent("ezero:friend-access-updated",{detail:{fp,action}}));
}
function isBlocked(fp){
 if(!FP.test(fp))return true;
 try{return readStrict().includes(fp);}catch(_){return true;}
}
function listBlocked(){
 try{return readStrict();}catch(_){return null;}
}
function removeLocal(fp){
 if(!FP.test(fp))return false;
 try{
  const raw=localStorage.getItem(FRIENDS);
  if(raw===null)return false;
  const source=JSON.parse(raw);
  if(!Array.isArray(source))return false;
  const next=source.filter(x=>!x||x.fp!==fp);
  localStorage.setItem(FRIENDS,JSON.stringify(next));
  const check=JSON.parse(localStorage.getItem(FRIENDS)||"null");
  return Array.isArray(check)&&!check.some(x=>x&&x.fp===fp)&&check.length===next.length;
 }catch(_){return false;}
}
function block(fp){
 if(!FP.test(fp))return false;
 try{
  const list=readStrict();
  if(!list.includes(fp)){
   if(list.length>=LIMIT)return false;
   localStorage.setItem(KEY,JSON.stringify([fp,...list]));
  }
  if(!readStrict().includes(fp))return false;
  // The deny-list entry is authoritative even if contact cleanup fails.
  removeLocal(fp);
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
  const next=readStrict().filter(x=>x!==fp);
  localStorage.setItem(KEY,JSON.stringify(next));
  if(readStrict().includes(fp))return false;
  emit(fp,"unblocked");
  return true;
 }catch(_){return false;}
}
function remove(fp){
 if(!FP.test(fp)||!removeLocal(fp))return false;
 emit(fp,"removed");return true;
}
window.EZERO_FRIEND_ACCESS=Object.freeze({isBlocked,block,unblock,remove,listBlocked});
})();
/* E-ZERO local block/delete controls (bounded browser-origin deny list).
 * A block is unilateral, revocable and effective across saved-contact calls,
 * received saved-friend invitations and verified signed QR signaling.
 * Neither deleting nor blocking claims to delete data on the other device.
 */
(()=>{"use strict";
const KEY="ezero_secure_connect_blocked_peer_fingerprints_v0_1";
const FRIENDS="ezero_secure_connect_staging_fingerprints_v0_1";
const FRIENDS_KEYS=["ezero_secure_connect_staging_identity_contacts_v0_1",FRIENDS];
const INIT="ezero_secure_connect_blocklist_initialized_v1";
const VERSION="1";
const FP=/^[a-f0-9]{64}$/;
const LIMIT=100;
function unavailable(cause){
 const error=new Error("BLOCKLIST_UNAVAILABLE");
 error.name="BlocklistUnavailableError";
 if(cause!==undefined)error.cause=cause;
 return error;
}
function parse(raw){
 let a;
 try{a=JSON.parse(raw);}catch(error){throw unavailable(error);}
 if(!Array.isArray(a)||a.length>LIMIT||
    a.some(x=>typeof x!=="string"||!FP.test(x)))
   throw unavailable();
 return [...new Set(a)];
}
function writeAndVerify(key,value){
 localStorage.setItem(key,value);
 if(localStorage.getItem(key)!==value)throw unavailable();
}
function legacyA05Contacts(){
 try{
   const raw=localStorage.getItem(FRIENDS);
   if(raw===null)return null;
   const rows=JSON.parse(raw);
   if(!Array.isArray(rows)||rows.length<1||rows.length>50)return null;
   const seen=new Set();
   for(const row of rows){
     if(!row||!FP.test(row.fp)||typeof row.name!=="string"||
        !row.name.trim()||row.name.length>40||seen.has(row.fp))return null;
     seen.add(row.fp);
   }
   return raw;
 }catch(_){return null;}
}
function needsLegacyA05Migration(){
 try{
   if(localStorage.getItem(INIT)!==null||localStorage.getItem(KEY)!==null)return false;
   return legacyA05Contacts()!==null;
 }catch(_){return false;}
}
function migrateLegacyA05(confirmed){
 // This is a user-confirmed one-time migration for the original a05 profile,
 // which predates the blocklist feature. Never infer consent from missing data.
 if(confirmed!==true||!needsLegacyA05Migration())return false;
 try{
   const contactsBefore=localStorage.getItem(FRIENDS);
   writeAndVerify(KEY,"[]");
   writeAndVerify(INIT,VERSION);
   if(localStorage.getItem(FRIENDS)!==contactsBefore)throw unavailable();
   if(read().length!==0)throw unavailable();
   emit("", "initialized");
   return true;
 }catch(_){return false;}
}
function initialize(){
 // Explicit first-install action only. Never auto-initialize a missing key
 // during an authorization check, because that could erase prior block state.
 try{
   const marker=localStorage.getItem(INIT);
   const raw=localStorage.getItem(KEY);
   if(marker===VERSION){
     if(raw===null)throw unavailable();
     parse(raw);
     return true;
   }
   if(marker!==null)throw unavailable();
   if(raw!==null){
     // Legacy profile: preserve and validate the existing block records first.
     parse(raw);
     writeAndVerify(INIT,VERSION);
     return true;
   }
   // Do not initialize over any existing contacts database: that could erase
   // the only remaining evidence of a previously used profile/blocklist.
   if(FRIENDS_KEYS.some(key=>localStorage.getItem(key)!==null))throw unavailable();
   // First install: explicit caller authorizes an empty initial deny list.
   writeAndVerify(KEY,"[]");
   writeAndVerify(INIT,VERSION);
   return true;
 }catch(error){
   return false;
 }
}
function read(){
 try{
   const marker=localStorage.getItem(INIT);
   const raw=localStorage.getItem(KEY);
   if(marker===VERSION){
     if(raw===null)throw unavailable();
     return parse(raw);
   }
   if(marker!==null)throw unavailable();
   if(raw===null)throw unavailable();
   // Backward-compatible migration: a valid legacy key is retained as-is.
   const list=parse(raw);
   writeAndVerify(INIT,VERSION);
   return list;
 }catch(error){
   if(error?.message==="BLOCKLIST_UNAVAILABLE")throw error;
   throw unavailable(error);
 }
}
function emit(fp,action){
 document.dispatchEvent(new CustomEvent("ezero:friend-access-updated",{
   detail:{fp,action}
 }));
}
function isBlocked(fp){
 if(!FP.test(fp))return false;
 return read().includes(fp);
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
     writeAndVerify(KEY,JSON.stringify([fp,...list]));
   }
   // A block takes effect even if the separate local friend removal fails.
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
   writeAndVerify(KEY,JSON.stringify(read().filter(x=>x!==fp)));
   emit(fp,"unblocked");
   return true;
 }catch(_){return false;}
}
function remove(fp){
 if(!FP.test(fp))return false;
 if(!removeLocal(fp))return false;
 emit(fp,"removed");return true;
}
window.EZERO_FRIEND_ACCESS=Object.freeze({
 initialize,needsLegacyA05Migration,migrateLegacyA05,isBlocked,block,unblock,remove,listBlocked:read
});
// Boot-time initialization is safe only for a truly fresh profile (no
// contacts store) or migration from an existing valid legacy blocklist.
// If contacts exist but the blocklist is missing, initialize() refuses and
// every later authorization read remains fail-closed.
initialize();
})();
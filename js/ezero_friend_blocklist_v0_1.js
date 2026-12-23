/* E-ZERO local block/delete controls (bounded browser-origin deny list).
 * Storage is treated as untrusted input. Unknown/corrupt state denies calls and
 * is never rewritten as an empty list. This is device-local, not server-wide.
 */
(()=>{"use strict";
const KEY="ezero_secure_connect_blocked_peer_fingerprints_v0_1";
const FRIENDS="ezero_secure_connect_staging_fingerprints_v0_1";
const FP=/^[a-f0-9]{64}$/;
const LIMIT=100;
function storage(){
  try{
    const store=window.localStorage;
    return store&&typeof store.getItem==="function"&&
      typeof store.setItem==="function"?store:null;
  }catch(_){return null;}
}
function readState(){
  const store=storage();
  if(!store)return {status:"UNAVAILABLE",list:[]};
  let raw;
  try{raw=store.getItem(KEY);}
  catch(_){return {status:"UNAVAILABLE",list:[]};}
  if(raw===null)return {status:"VALID",list:[]};
  let value;
  try{value=JSON.parse(raw);}
  catch(_){return {status:"CORRUPT",list:[]};}
  if(!Array.isArray(value)||value.length>LIMIT||
     value.some(x=>typeof x!=="string"||!FP.test(x))||
     new Set(value).size!==value.length)
    return {status:"CORRUPT",list:[]};
  return {status:"VALID",list:value.slice()};
}
function emit(fp,action){
  document.dispatchEvent(new CustomEvent("ezero:friend-access-updated",{
    detail:{fp,action}
  }));
}
function access(fp){
  if(!FP.test(fp))return "UNAVAILABLE";
  const state=readState();
  if(state.status!=="VALID")return "UNAVAILABLE";
  return state.list.includes(fp)?"BLOCKED":"ALLOWED";
}
function isBlocked(fp){return access(fp)!=="ALLOWED";}
function removeLocal(fp){
  if(!FP.test(fp))return false;
  const store=storage();
  if(!store)return false;
  try{
    const raw=store.getItem(FRIENDS);
    const source=raw===null?[]:JSON.parse(raw);
    if(!Array.isArray(source))return false;
    const next=source.filter(x=>x?.fp!==fp);
    store.setItem(FRIENDS,JSON.stringify(next));
    document.dispatchEvent(new CustomEvent("ezero:friend-local-removed",{
      detail:{fp}
    }));
    return true;
  }catch(_){return false;}
}
function writeAndVerify(next,expectedBlocked){
  const store=storage();
  if(!store)return false;
  try{
    store.setItem(KEY,JSON.stringify(next));
    const check=readState();
    return check.status==="VALID"&&
      check.list.length===next.length&&
      check.list.every((fp,index)=>fp===next[index])&&
      check.list.includes(expectedBlocked)===
        (expectedBlocked!==null);
  }catch(_){return false;}
}
function block(fp){
  if(!FP.test(fp))return false;
  const state=readState();
  if(state.status!=="VALID")return false;
  if(!state.list.includes(fp)){
    if(state.list.length>=LIMIT)return false;
    if(!writeAndVerify([fp,...state.list],fp))return false;
  }
  // A block remains effective even if separate friend cleanup fails.
  removeLocal(fp);
  const peer=window.EZERO_PEER_PROFILE_TRANSPORT;
  try{
    if(peer?.connected()===true&&peer.peerFingerprint()===fp)
      document.getElementById("hangup")?.click();
  }catch(_){}
  emit(fp,"blocked");
  return true;
}
function unblock(fp){
  if(!FP.test(fp))return false;
  const state=readState();
  if(state.status!=="VALID")return false;
  if(state.list.includes(fp)){
    const next=state.list.filter(x=>x!==fp);
    if(!writeAndVerify(next,null))return false;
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
  return state.status==="VALID"?state.list:null;
}
window.EZERO_FRIEND_ACCESS=Object.freeze({
  access,isBlocked,block,unblock,remove,listBlocked,
  getStatus:()=>readState().status
});
})();
/* E-ZERO shared saved-friend storage coordinator.
 * Every writer of the saved-friend localStorage key must use this API.
 * Web Locks are required: no unsafe read/modify/write fallback is permitted.
 * Device-local only; this is not a server-wide lock or transaction.
 */
(()=>{"use strict";
const KEY="ezero_secure_connect_staging_fingerprints_v0_1";
const LOCK="ezero-secure-connect-saved-friends-v1";
const FP=/^[a-f0-9]{64}$/;
const LIMIT=50;
function validRecords(value){
 if(!Array.isArray(value)||value.length>LIMIT)return false;
 const seen=new Set();
 for(const row of value){
  if(!row||typeof row!=="object"||Array.isArray(row)||
     !FP.test(row.fp)||typeof row.name!=="string"||
     !row.name.trim()||row.name.length>40||seen.has(row.fp))return false;
  if(row.spki!==undefined&&
     (typeof row.spki!=="string"||!/^[A-Za-z0-9_-]{50,240}$/.test(row.spki)))return false;
  seen.add(row.fp);
 }
 return true;
}
function readUnlocked(){
 let raw;
 try{raw=localStorage.getItem(KEY);}catch(_){throw Error("FRIEND_STORE_UNAVAILABLE");}
 if(raw===null)return[];
 let value;
 try{value=JSON.parse(raw);}catch(_){throw Error("BAD_FRIEND_STORE");}
 if(!validRecords(value))throw Error("BAD_FRIEND_STORE");
 return value;
}
async function withLock(task){
 if(typeof task!=="function")return {ok:false,error:"INVALID_TASK"};
 try{
  const manager=navigator.locks;
  if(!manager||typeof manager.request!=="function"||!isSecureContext)
   return {ok:false,error:"CROSS_TAB_LOCK_UNAVAILABLE"};
  const value=await manager.request(LOCK,{mode:"exclusive"},async lock=>{
   if(!lock)throw Error("CROSS_TAB_LOCK_UNAVAILABLE");
   return await task();
  });
  return {ok:true,value};
 }catch(error){return {ok:false,error:error?.message||"CROSS_TAB_LOCK_FAILED"};}
}
async function update(mutator){
 if(typeof mutator!=="function")return {ok:false,error:"INVALID_MUTATOR"};
 const result=await withLock(async()=>{
  const current=readUnlocked();
  const proposed=await mutator(current.map(row=>({...row})));
  if(!validRecords(proposed))throw Error("INVALID_FRIEND_UPDATE");
  const encoded=JSON.stringify(proposed);
  try{localStorage.setItem(KEY,encoded);}catch(_){throw Error("FRIEND_STORE_WRITE_FAILED");}
  let raw,checked;
  try{raw=localStorage.getItem(KEY);checked=raw===null?null:JSON.parse(raw);}
  catch(_){throw Error("FRIEND_STORE_READBACK_FAILED");}
  if(raw!==encoded||!validRecords(checked)||JSON.stringify(checked)!==encoded)
   throw Error("FRIEND_STORE_READBACK_FAILED");
  return checked;
 });
 return result.ok?{...result,records:result.value}:result;
}
function read(){
 try{return {ok:true,records:readUnlocked()};}
 catch(error){return {ok:false,error:error?.message||"FRIEND_STORE_UNAVAILABLE"};}
}
window.EZERO_FRIEND_STORE=Object.freeze({withLock,update,read,lockName:LOCK});
})();
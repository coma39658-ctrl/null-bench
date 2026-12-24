/* E-ZERO shared saved-friend storage coordinator.
 * Every writer of saved-friend storage must use this API.
 * Web Locks are required: no unsafe read/modify/write fallback is permitted.
 * Device-local only; this is not a server-wide lock or transaction.
 */
(()=>{"use strict";
const KEY="ezero_secure_connect_staging_fingerprints_v0_1";
const LEGACY_KEY="ezero_secure_connect_staging_identity_contacts_v0_1";
const LOCK="ezero-secure-connect-saved-friends-v1";
const FP=/^[a-f0-9]{64}$/;
const LIMIT=50;
const FRIEND_KEYS=Object.freeze([KEY,LEGACY_KEY]);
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
function writeAndVerify(records){
 const encoded=JSON.stringify(records);
 try{localStorage.setItem(KEY,encoded);}catch(_){throw Error("FRIEND_STORE_WRITE_FAILED");}
 let raw,checked;
 try{raw=localStorage.getItem(KEY);checked=raw===null?null:JSON.parse(raw);}
 catch(_){throw Error("FRIEND_STORE_READBACK_FAILED");}
 if(raw!==encoded||!validRecords(checked)||JSON.stringify(checked)!==encoded)
  throw Error("FRIEND_STORE_READBACK_FAILED");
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
  writeAndVerify(proposed);
  return proposed;
 });
 return result.ok?{...result,records:result.value}:result;
}
async function migrateLegacy(){
 const result=await withLock(async()=>{
  const current=readUnlocked();
  let raw;
  try{raw=localStorage.getItem(LEGACY_KEY);}catch(_){throw Error("LEGACY_FRIEND_STORE_UNAVAILABLE");}
  if(raw===null)return {migrated:0,records:current};
  let legacy;
  try{legacy=JSON.parse(raw);}catch(_){throw Error("BAD_LEGACY_FRIEND_STORE");}
  if(!Array.isArray(legacy)||legacy.length>LIMIT)throw Error("BAD_LEGACY_FRIEND_STORE");
  const seen=new Set();
  const clean=[];
  for(const row of legacy){
   if(!row||typeof row!=="object"||Array.isArray(row)||
      !FP.test(row.fp)||typeof row.name!=="string"||
      !row.name.trim()||row.name.trim().length>40||seen.has(row.fp))
    throw Error("BAD_LEGACY_FRIEND_STORE");
   seen.add(row.fp);
   clean.push({fp:row.fp,name:row.name.trim().replace(/\\s+/g," ")});
  }
  const merged=current.slice();
  const existing=new Set(current.map(row=>row.fp));
  for(const row of clean)if(!existing.has(row.fp))merged.push(row);
  if(merged.length>LIMIT)throw Error("FRIEND_STORE_MIGRATION_LIMIT");
  if(clean.length)writeAndVerify(merged);
  else writeAndVerify(current);
  try{localStorage.removeItem(LEGACY_KEY);}catch(_){throw Error("LEGACY_FRIEND_STORE_CLEANUP_FAILED");}
  try{if(localStorage.getItem(LEGACY_KEY)!==null)throw Error("LEGACY_FRIEND_STORE_CLEANUP_FAILED");}
  catch(_){throw Error("LEGACY_FRIEND_STORE_CLEANUP_FAILED");}
  return {migrated:clean.length,records:merged};
 });
 return result.ok?{...result,...result.value}:result;
}
async function reset(){
 const result=await withLock(async()=>{
  let before;
  try{before=FRIEND_KEYS.map(key=>[key,localStorage.getItem(key)]);}
  catch(_){return {ok:false,error:"FRIEND_STORE_READ_FAILED",rollbackOk:true};}
  try{
   for(const key of FRIEND_KEYS)localStorage.removeItem(key);
   for(const key of FRIEND_KEYS)if(localStorage.getItem(key)!==null)throw Error("RESET_VERIFY_FAILED");
   return {ok:true,rollbackOk:true};
  }catch(_){
   let rollbackOk=true;
   for(const [key,value] of before){
    try{
     if(value===null)localStorage.removeItem(key);
     else localStorage.setItem(key,value);
     if(localStorage.getItem(key)!==value)rollbackOk=false;
    }catch(__){rollbackOk=false;}
   }
   return {ok:false,error:"RESET_REMOVE_OR_VERIFY_FAILED",rollbackOk};
  }
 });
 return result.ok?result.value:result;
}
function read(){
 try{return {ok:true,records:readUnlocked()};}
 catch(error){return {ok:false,error:error?.message||"FRIEND_STORE_UNAVAILABLE"};}
}
window.EZERO_FRIEND_STORE=Object.freeze({withLock,update,read,migrateLegacy,reset,keys:FRIEND_KEYS,lockName:LOCK});
})();
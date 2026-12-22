#!/usr/bin/env node
/* Isolated unit tests for fail-closed saved-friend blocklist storage. */
const fs=require("node:fs");
const vm=require("node:vm");
const assert=require("node:assert/strict");
const source=fs.readFileSync("js/ezero_friend_blocklist_v0_1.js","utf8");
const FP="a".repeat(64), OTHER="b".repeat(64);
function makeStorage(initial={},options={}){
 const data={...initial};
 return {
  data,
  getItem(key){
   if(options.getThrows)throw Object.assign(new Error("blocked"),{name:"SecurityError"});
   return Object.prototype.hasOwnProperty.call(data,key)?data[key]:null;
  },
  setItem(key,value){
   if(options.setThrows)throw Object.assign(new Error("quota"),{name:"QuotaExceededError"});
   data[key]=String(value);
  }
 };
}
function load(storage){
 const window={};
 const document={dispatchEvent(){},getElementById(){return null;}};
 const context={window,document,localStorage:storage,
  CustomEvent:class{constructor(type,init){this.type=type;this.detail=init?.detail;}}};
 vm.runInNewContext(source,context,{filename:"ezero_friend_blocklist_v0_1.js"});
 return window.EZERO_FRIEND_ACCESS;
}
function unavailable(fn){
 assert.throws(fn,error=>error?.message==="BLOCKLIST_UNAVAILABLE"&&
  error?.name==="BlocklistUnavailableError");
}
const KEY="ezero_secure_connect_blocked_peer_fingerprints_v0_1";
{
 const api=load(makeStorage());
 assert.equal(api.isBlocked(FP),false,"valid empty storage permits only non-blocked status");
 assert.deepEqual(Array.from(api.listBlocked()),[]);
}
{
 const api=load(makeStorage({[KEY]:JSON.stringify([FP])}));
 assert.equal(api.isBlocked(FP),true);
 assert.equal(api.isBlocked(OTHER),false);
 assert.deepEqual(Array.from(api.listBlocked()),[FP]);
}
{
 const api=load(makeStorage({}, {getThrows:true}));
 unavailable(()=>api.isBlocked(FP));
 unavailable(()=>api.listBlocked());
 assert.equal(api.block(FP),false,"block write must not report success when storage cannot be read");
 assert.equal(api.unblock(FP),false,"unblock must not report success when storage cannot be read");
}
for(const raw of ["{broken","null","{}",
 JSON.stringify([FP,17]),JSON.stringify([FP,"not-a-fingerprint"]),
 JSON.stringify(Array.from({length:101},(_,i)=>i.toString(16).padStart(64,"0")))]){
 const api=load(makeStorage({[KEY]:raw}));
 unavailable(()=>api.isBlocked(FP));
 unavailable(()=>api.listBlocked());
 assert.equal(api.block(OTHER),false,"corrupt/oversized list must prevent a new block operation being reported successful");
 assert.equal(api.unblock(FP),false,"corrupt/oversized list must prevent unblock");
}
{
 const storage=makeStorage({[KEY]:JSON.stringify([FP])},{setThrows:true});
 const api=load(storage);
 assert.equal(api.unblock(FP),false,"quota failure must not report unblock success");
 assert.equal(storage.data[KEY],JSON.stringify([FP]),"failed write must preserve the existing block record");
}
{
 const storage=makeStorage({}, {setThrows:true});
 const api=load(storage);
 assert.equal(api.block(FP),false,"quota failure must not report block success");
 assert.equal(storage.data[KEY],undefined,"failed block write must not create a false record");
}
{
 const storage=makeStorage({
  [KEY]:JSON.stringify([FP]),
  ezero_secure_connect_staging_fingerprints_v0_1:JSON.stringify([{fp:FP,name:"A"},{fp:OTHER,name:"B"}])
 });
 const api=load(storage);
 assert.equal(api.block(FP),true,"existing block remains idempotently successful");
 assert.equal(api.isBlocked(FP),true,"block remains effective");
 const friends=JSON.parse(storage.data.ezero_secure_connect_staging_fingerprints_v0_1);
 assert.deepEqual(friends.map(x=>x.fp),[OTHER],"blocking one friend must not remove another friend");
}
{
 const storage=makeStorage({[KEY]:JSON.stringify([FP])});
 const api=load(storage);
 assert.equal(api.unblock(FP),true);
 assert.equal(api.isBlocked(FP),false);
}
{
 const storage=makeStorage({
  [KEY]:JSON.stringify([FP]),
  ezero_secure_connect_staging_fingerprints_v0_1:JSON.stringify([{fp:FP,name:"A"}])
 });
 const api=load(storage);
 assert.equal(api.remove(FP),true,"deleting a friend should remove only the friend record");
 assert.equal(api.isBlocked(FP),true,"deleting a contact must not erase its independent block record");
}
const dock=fs.readFileSync("js/ezero_contact_first_call_dock_v0_1.js","utf8");
assert.match(dock,/blockedUnavailable:/,"dock must have localized unavailable text");
assert.match(dock,/catch\(_\)\{const unavailable=/,"dock must not render a failed read as an empty blocklist");
assert.match(dock,/typeof access\.listBlocked!=="function"/,"missing blocklist API must be shown as unavailable");
const controls=fs.readFileSync("js/ezero_trusted_friends_controls_candidate_v0_1.js","utf8");
assert.match(controls,/function friendBlockState\(fp\)/,"saved-friend controls must use a tri-state blocklist decision");
assert.match(controls,/blockState!=="allowed"/,"outgoing calls and incoming ringing must deny blocked or unknown states");
const engine=fs.readFileSync("js/ezero_saved_friend_stage_engine_v0_1.js","utf8");
assert.equal((engine.match(/typeof friendAccess\.isBlocked!=="function"/g)||[]).length,2,"both signed and legacy incoming-call paths must deny when blocklist API is missing");
const qr=fs.readFileSync("js/ezero_permanent_identity_qr_staging_20261118.js","utf8");
assert.match(qr,/"BLOCKLIST_UNAVAILABLE"/,"QR save must surface blocklist storage failure");
assert.match(qr,/typeof friendAccess\.isBlocked!=="function"/,"missing blocklist API must prevent QR friend save");
assert.match(qr,/blocked!==false/,"QR save must deny non-boolean blocklist results");
const strictEngine=fs.readFileSync("js/ezero_saved_friend_stage_engine_v0_1.js","utf8");
assert.equal((strictEngine.match(/blocked!==false/g)||[]).length,2,"both signed and legacy incoming signal paths must allow only strict false");
assert.match(controls,/ezero:friend-access-updated/,"a block event must cancel an already displayed incoming prompt");
assert.match(controls,/friendBlockState\(selected\.from\)!=="allowed"/,"Review must re-check block state at click time");
assert.match(controls,/!contacts\(\)\.some\(x=>x\.fp===selected\.from\)/,"Review must re-check that the sender remains a saved friend");
console.log("PASS valid empty and populated blocklist");
console.log("PASS storage read exceptions fail closed");
console.log("PASS corrupt, malformed and oversized blocklists fail closed");
console.log("PASS write/quota failures do not report false success or erase blocks");
console.log("PASS per-friend block and delete isolation");
console.log("PASS dock and QR error handling contract");

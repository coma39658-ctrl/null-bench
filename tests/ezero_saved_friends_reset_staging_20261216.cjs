"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");

const resetSource=fs.readFileSync("js/ezero_saved_friends_reset_staging_v0_1.js","utf8");
const storeSource=fs.readFileSync("js/ezero_saved_friend_storage_lock_v1.js","utf8");
const html=fs.readFileSync("ezero_trusted_friends_staging_20261106.html","utf8");
const qr=fs.readFileSync("js/ezero_permanent_identity_qr_staging_20261118.js","utf8");
const legacyModule=fs.readFileSync("js/ezero_secure_connect_contacts_staging_v0_1.js","utf8");
const FRIENDS="ezero_secure_connect_staging_fingerprints_v0_1";
const LEGACY="ezero_secure_connect_staging_identity_contacts_v0_1";
const BLOCK="ezero_secure_connect_blocked_peer_fingerprints_v0_1";
const protectedKeys=[
  "ezero_secure_connect_staging_local_profile_v0_1",
  "ezero_staging_local_completed_call_history_v0_1",
  "ezero_staging_local_call_history_consent_v0_1",
  BLOCK,
  "ezero_unrelated_application_setting_v1"
];

class MemoryStorage{
  constructor(){this.data=new Map();this.failRemoveKey=null;this.failRead=false;}
  getItem(key){
    if(this.failRead)throw Error("STORAGE_READ_BLOCKED");
    return this.data.has(key)?this.data.get(key):null;
  }
  setItem(key,value){this.data.set(key,String(value));}
  removeItem(key){
    if(key===this.failRemoveKey)throw Error("STORAGE_REMOVE_BLOCKED");
    this.data.delete(key);
  }
}
function makeLocks(){
  let tail=Promise.resolve();
  return {request(_name,_options,callback){
    const run=tail.then(()=>callback({name:_name,mode:_options.mode}));
    tail=run.catch(()=>{});
    return run;
  }};
}
function load(storage,confirmed=true){
  const handlers={};
  const button={textContent:"",disabled:false,addEventListener:(name,fn)=>{handlers[name]=fn;}};
  const status={textContent:""};
  const language={addEventListener(){}};
  const document={
    documentElement:{lang:"ur"},
    getElementById(id){
      return id==="resetSavedFriends"?button:
        id==="resetSavedFriendsStatus"?status:
        id==="language"?language:null;
    }
  };
  let reloads=0;
  const window={
    localStorage:storage,
    confirm:()=>confirmed,
    location:{reload(){reloads++;}},
    addEventListener(){}
  };
  const context={
    window,document,localStorage:storage,navigator:{locks:makeLocks()},
    isSecureContext:true,console
  };
  vm.runInNewContext(storeSource,context,{filename:"ezero_saved_friend_storage_lock_v1.js"});
  vm.runInNewContext(resetSource,context,{filename:"ezero_saved_friends_reset_staging_v0_1.js"});
  return {
    api:window.EZERO_SAVED_FRIENDS_RESET,button,status,
    async click(){return await handlers.click();},
    reloads:()=>reloads
  };
}
function seed(storage){
  storage.setItem(FRIENDS,JSON.stringify([{fp:"a".repeat(64),name:"دوست",spki:"keep"}]));
  storage.setItem(LEGACY,JSON.stringify([{fp:"b".repeat(64),name:"پرانا دوست"}]));
  for(const key of protectedKeys)storage.setItem(key,"preserve:"+key);
}

(async()=>{
  {
    const storage=new MemoryStorage();seed(storage);
    const app=load(storage);
    const result=await app.api.reset();
    assert.equal(result.ok,true,"Reset succeeds under the shared Web Lock");
    assert.equal(storage.getItem(FRIENDS),null,"Canonical saved-friend list is removed");
    assert.equal(storage.getItem(LEGACY),null,"Legacy named-friend list is removed");
    for(const key of protectedKeys)
      assert.equal(storage.getItem(key),"preserve:"+key,key+" is preserved");
    assert.equal(storeSource.includes("ezero_secure_connect_device_identity_staging_v0_1"),false,
      "Permanent device identity store is outside reset scope");
  }

  {
    const storage=new MemoryStorage();seed(storage);
    const before=[storage.getItem(FRIENDS),storage.getItem(LEGACY)];
    storage.failRemoveKey=LEGACY;
    const result=await load(storage).api.reset();
    assert.equal(result.ok,false,"Partial storage failure is reported");
    assert.equal(result.rollbackOk,true,"Partial failure restores the original friend stores");
    assert.deepEqual([storage.getItem(FRIENDS),storage.getItem(LEGACY)],before,
      "Failed reset leaves both friend lists unchanged");
  }

  {
    const storage=new MemoryStorage();seed(storage);
    const before=[storage.getItem(FRIENDS),storage.getItem(LEGACY)];
    storage.failRead=true;
    const result=await load(storage).api.reset();
    assert.equal(result.ok,false,"Blocked storage read fails closed");
    storage.failRead=false;
    assert.deepEqual([storage.getItem(FRIENDS),storage.getItem(LEGACY)],before,
      "Read failure causes no mutation");
  }

  {
    const storage=new MemoryStorage();seed(storage);
    const app=load(storage,true);
    await app.click();
    assert.equal(storage.getItem(FRIENDS),null,"In-app button clears canonical saved friends");
    assert.equal(storage.getItem(LEGACY),null,"In-app button clears migrated legacy contacts");
    assert.equal(app.reloads(),1,"Successful reset reloads the page to refresh all in-memory friend views");
  }

  {
    const storage=new MemoryStorage();seed(storage);
    const app=load(storage,false);
    await app.click();
    assert.notEqual(storage.getItem(FRIENDS),null,"Cancel preserves canonical saved friends");
    assert.notEqual(storage.getItem(LEGACY),null,"Cancel preserves legacy saved contacts");
    assert.equal(app.reloads(),0,"Cancel does not reload");
  }

  const lockAt=html.indexOf("ezero_saved_friend_storage_lock_v1.js");
  const contactsAt=html.indexOf("ezero_secure_connect_contacts_staging_v0_1.js");
  const resetAt=html.indexOf("ezero_saved_friends_reset_staging_v0_1.js");
  const dockAt=html.indexOf('id="ezeroContactFirstDock"');
  const resetControlAt=html.indexOf('id="resetSavedFriends"');
  const contactsCardAt=html.indexOf('<section class="card contacts-card"');
  assert.ok(lockAt>=0&&contactsAt>lockAt&&resetAt>lockAt,
    "The shared coordinator loads before Contacts and Reset");
  assert.ok(dockAt>=0&&resetControlAt>dockAt&&resetControlAt<contactsCardAt&&
    html.includes('id="resetSavedFriendsStatus"'),
    "The reset control is placed in the visible friend picker");
  assert.ok(qr.includes("friendStore.update(")&&
    !qr.includes("const contactKey="),
    "The signed permanent-QR save flow writes fresh friends through the shared locked store");
  assert.ok(legacyModule.includes("friendStore.migrateLegacy()")&&
    legacyModule.includes("friendStore.update(")&&
    !/localStorage\.(?:setItem|removeItem)/.test(legacyModule),
    "Legacy Contacts migrate and mutate only through the shared coordinator");

  console.log("EZERO_SAVED_FRIENDS_RESET_SCOPE_ROLLBACK_IDEMPOTENCE_UI: PASS");
})().catch(error=>{console.error(error);process.exitCode=1;});

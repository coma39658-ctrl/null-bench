const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");

const source=fs.readFileSync("js/ezero_saved_friends_reset_staging_v0_1.js","utf8");
const html=fs.readFileSync("ezero_trusted_friends_staging_20261106.html","utf8");
const qr=fs.readFileSync("js/ezero_permanent_identity_qr_staging_20261118.js","utf8");
const legacyModule=fs.readFileSync("js/ezero_secure_connect_contacts_staging_v0_1.js","utf8");
const FRIENDS="ezero_secure_connect_staging_fingerprints_v0_1";
const LEGACY="ezero_secure_connect_staging_identity_contacts_v0_1";
const protectedKeys=[
  "ezero_secure_connect_staging_local_profile_v0_1",
  "ezero_staging_local_completed_call_history_v0_1",
  "ezero_staging_local_call_history_consent_v0_1",
  "ezero_secure_connect_blocked_peer_fingerprints_v0_1",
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
  vm.runInNewContext(source,{window,document});
  return {api:window.EZERO_SAVED_FRIENDS_RESET,button,status,
    click(){handlers.click();},reloads:()=>reloads};
}
function seed(storage){
  storage.setItem(FRIENDS,JSON.stringify([{fp:"a".repeat(64),name:"دوست",spki:"keep"}]));
  storage.setItem(LEGACY,JSON.stringify([{fp:"b".repeat(64),name:"پرانا دوست"}]));
  for(const key of protectedKeys)storage.setItem(key,"preserve:"+key);
}

{
  const storage=new MemoryStorage();seed(storage);
  const app=load(storage);
  assert.deepEqual(Array.from(app.api.keys),[FRIENDS,LEGACY],
    "Only the two confirmed saved-friend stores are in scope");
  const result=app.api.reset(storage);
  assert.equal(result.ok,true,"Reset succeeds");
  assert.equal(storage.getItem(FRIENDS),null,"Call/friend fingerprint list is removed");
  assert.equal(storage.getItem(LEGACY),null,"Legacy named-friend list is removed");
  for(const key of protectedKeys)
    assert.equal(storage.getItem(key),"preserve:"+key,key+" is preserved");
  assert.equal(source.includes("indexedDB"),false,"Device Identity IndexedDB is never accessed");
  assert.equal(source.includes("ezero_secure_connect_device_identity_staging_v0_1"),false,
    "Permanent device identity store is outside reset scope");
  assert.equal(source.includes("ezero_staging_local_completed_call_history_v0_1"),false,
    "Call history is outside reset scope");
  assert.equal(source.includes("ezero_staging_local_call_history_consent_v0_1"),false,
    "Call-history consent is outside reset scope");
  assert.equal(source.includes("ezero_secure_connect_blocked_peer_fingerprints_v0_1"),false,
    "Block list is outside reset scope");
  assert.equal(app.api.reset(storage).ok,true,"Reset is idempotent");
}

{
  const storage=new MemoryStorage();seed(storage);
  const before=[storage.getItem(FRIENDS),storage.getItem(LEGACY)];
  storage.failRemoveKey=LEGACY;
  const result=load(storage).api.reset(storage);
  assert.equal(result.ok,false,"Partial storage failure is reported");
  assert.equal(result.rollbackOk,true,"Partial failure restores the original friend stores");
  assert.deepEqual([storage.getItem(FRIENDS),storage.getItem(LEGACY)],before,
    "Failed reset leaves both friend lists unchanged");
}

{
  const storage=new MemoryStorage();seed(storage);
  const before=[storage.getItem(FRIENDS),storage.getItem(LEGACY)];
  storage.failRead=true;
  const result=load(storage).api.reset(storage);
  assert.equal(result.ok,false,"Blocked storage read fails closed");
  storage.failRead=false;
  assert.deepEqual([storage.getItem(FRIENDS),storage.getItem(LEGACY)],before,
    "Read failure causes no mutation");
}

{
  const storage=new MemoryStorage();seed(storage);
  const app=load(storage,true);
  app.click();
  assert.equal(storage.getItem(FRIENDS),null,"In-app button clears saved friends");
  assert.equal(storage.getItem(LEGACY),null,"In-app button clears legacy saved contacts");
  assert.equal(app.reloads(),1,"Successful reset reloads the page to refresh all in-memory friend views");
}

{
  const storage=new MemoryStorage();seed(storage);
  const app=load(storage,false);
  app.click();
  assert.equal(storage.getItem(FRIENDS)!==null,true,"Cancel preserves saved friends");
  assert.equal(storage.getItem(LEGACY)!==null,true,"Cancel preserves legacy saved contacts");
  assert.equal(app.reloads(),0,"Cancel does not reload");
}

const dockAt=html.indexOf('id="ezeroContactFirstDock"');
const resetAt=html.indexOf('id="resetSavedFriends"');
const contactsCardAt=html.indexOf('<section class="card contacts-card"');
assert.ok(dockAt>=0&&resetAt>dockAt&&resetAt<contactsCardAt&&
  html.includes('id="resetSavedFriendsStatus"'),
  "The reset control is placed in the visible friend picker, not buried in advanced identity details");
assert.ok(html.includes("ezero_saved_friends_reset_staging_v0_1.js"),
  "The reset controller is loaded by the current app page");
assert.ok(qr.includes("friendStore.update(")&&
  qr.includes("const contactKey=")===false,
  "The signed permanent-QR save flow writes fresh friends through the shared locked store");
assert.ok(fs.readFileSync("js/ezero_saved_friend_storage_lock_v1.js","utf8")
  .includes('const KEY="ezero_secure_connect_staging_fingerprints_v0_1"'),
  "The shared locked store retains the existing saved-friends storage key");
assert.ok(legacyModule.includes('const STORAGE_KEY="ezero_secure_connect_staging_identity_contacts_v0_1"')&&
  legacyModule.includes("localStorage.setItem(STORAGE_KEY"),
  "The existing verified QR contact-save flow still writes to the cleared legacy store");

console.log("EZERO_SAVED_FRIENDS_RESET_SCOPE_ROLLBACK_IDEMPOTENCE_UI: PASS");

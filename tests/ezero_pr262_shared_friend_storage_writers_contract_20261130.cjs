const assert=require("node:assert/strict");
const fs=require("node:fs");
const profile=fs.readFileSync("js/ezero_profile_first_verified_friends_v0_1.js","utf8");
const dock=fs.readFileSync("js/ezero_contact_first_call_dock_v0_1.js","utf8");
const people=fs.readFileSync("js/ezero_saved_friend_stage_people_v0_1.js","utf8");
const qr=fs.readFileSync("js/ezero_permanent_identity_qr_staging_20261118.js","utf8");
const controls=fs.readFileSync("js/ezero_trusted_friends_controls_candidate_v0_1.js","utf8");
const engine=fs.readFileSync("js/ezero_saved_friend_stage_engine_v0_1.js","utf8");
const legacy=fs.readFileSync("js/ezero_secure_connect_contacts_staging_v0_1.js","utf8");
const friendStore=fs.readFileSync("js/ezero_saved_friend_storage_lock_v1.js","utf8");
function extractFunction(source,marker){
 const start=source.indexOf(marker);assert.ok(start>=0,"Expected function "+marker);
 const brace=source.indexOf("{",start);let depth=0,inString=null,escape=false;
 for(let i=brace;i<source.length;i++){
  const ch=source[i];
  if(inString){if(escape){escape=false;continue;}if(ch==="\\"){escape=true;continue;}if(ch===inString)inString=null;continue;}
  if(ch==='"'||ch==="'"||ch==="\x60"){inString=ch;continue;}
  if(ch==="{")depth++;
  if(ch==="}"&&--depth===0)return source.slice(start,i+1);
 }
 throw Error("Unclosed function "+marker);
}
const persist=extractFunction(profile,"async function persistFriend(fp,peer){");
assert.ok(persist.includes("friendStore.update(async items=>"),"Profile auto-save uses the shared serialized friend-store coordinator");
assert.ok(persist.includes('accessApi.access(fp)!=="ALLOWED"'),"Profile auto-save rechecks block status inside the serialized mutation");
assert.ok(persist.includes("...existing"),"Profile auto-save preserves existing peer metadata");
assert.ok(persist.includes("fingerprintForSpki(identitySpki)!==fp"),"Profile auto-save verifies the peer SPKI fingerprint");
assert.ok(!persist.includes("localStorage.setItem(FRIENDS"),"Profile auto-save must not bypass the shared coordinator");
assert.ok(engine.includes("peerSpki:s.pub")&&engine.includes("signatureVerified:true"),"Call engine passes the signed and verified SPKI into the friend-save event");
assert.ok(friendStore.includes("function readUnlocked()")&&friendStore.includes('throw Error("BAD_FRIEND_STORE")')&&friendStore.includes("const proposed=await mutator(current.map(row=>({...row})))"),"Coordinator validates the full friend store before mutation");
assert.ok(friendStore.indexOf("readUnlocked()")<friendStore.indexOf("localStorage.setItem(KEY,encoded)"),"Invalid records are rejected before shared-store writes");
const qrSave=extractFunction(qr,"async function saveFriend(token,name){");
assert.ok(qrSave.includes("friendStore.update("),"Permanent QR save uses shared coordinator");
assert.ok(qrSave.includes("...existing"),"Permanent QR save preserves existing metadata");
assert.ok(qrSave.includes("spki:verified.spki")&&qrSave.includes("identityVersion:2"),"Permanent QR save pins verified SPKI and identity version");
assert.ok(people.includes("friendStore.update(current=>"),"Connected-friend save uses shared coordinator");
assert.ok(people.includes("const updated={...(existing||{}),fp,name};"),"Connected-friend save preserves existing peer metadata");
assert.ok(people.includes('access?.(fp)!=="ALLOWED"'),"Connected-friend save rechecks block status inside mutation");
const nicknameSave=extractFunction(dock,'saveNickname.addEventListener("click"');
assert.ok(nicknameSave.includes("friendStore.update("),"Nickname updates use shared coordinator");
assert.ok(nicknameSave.includes("...x,name:nick,nickname:true"),"Nickname updates preserve peer identity and other records");
assert.ok(controls.includes('const FRIENDS_KEY="ezero_secure_connect_staging_fingerprints_v0_1"'),"Trusted-friend controls read the shared friend store");
assert.ok(!controls.includes("localStorage.setItem(FRIENDS_KEY"),"Trusted-friend controls remain read-only");
assert.ok(legacy.includes("friendStore.migrateLegacy()"),"Legacy contacts delegate migration to the canonical Friend Store");
assert.ok(legacy.includes("friendStore.update("),"Contacts Save/Delete use the canonical Friend Store");
assert.ok(!/localStorage\.(?:setItem|removeItem)/.test(legacy),"Legacy Contacts must not remain a direct storage writer");
assert.ok(friendStore.includes('const LEGACY_KEY="ezero_secure_connect_staging_identity_contacts_v0_1"'),"The canonical coordinator owns the legacy migration key");
console.log("EZERO_PR262_SHARED_FRIEND_STORAGE_WRITERS_CONTRACT: PASS");

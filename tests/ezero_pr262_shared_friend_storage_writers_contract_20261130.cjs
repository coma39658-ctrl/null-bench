const assert=require("node:assert/strict");
const fs=require("node:fs");

const profile=fs.readFileSync("js/ezero_profile_first_verified_friends_v0_1.js","utf8");
const dock=fs.readFileSync("js/ezero_contact_first_call_dock_v0_1.js","utf8");
const people=fs.readFileSync("js/ezero_saved_friend_stage_people_v0_1.js","utf8");
const qr=fs.readFileSync("js/ezero_permanent_identity_qr_staging_20261118.js","utf8");
const controls=fs.readFileSync("js/ezero_trusted_friends_controls_candidate_v0_1.js","utf8");
const engine=fs.readFileSync("js/ezero_saved_friend_stage_engine_v0_1.js","utf8");
const legacy=fs.readFileSync("js/ezero_secure_connect_contacts_staging_v0_1.js","utf8");

function extractFunction(source,marker){
  const start=source.indexOf(marker);
  assert.ok(start>=0,"Expected function "+marker);
  const brace=source.indexOf("{",start);
  let depth=0,inString=null,escape=false;
  for(let i=brace;i<source.length;i++){
    const ch=source[i];
    if(inString){
      if(escape){escape=false;continue;}
      if(ch==="\\"){escape=true;continue;}
      if(ch===inString)inString=null;
      continue;
    }
    if(ch==='"'||ch==="'"||ch==="\x60"){inString=ch;continue;}
    if(ch==="{")depth++;
    if(ch==="}"&&--depth===0)return source.slice(start,i+1);
  }
  throw Error("Unclosed function "+marker);
}

const persist=extractFunction(profile,"function persistFriend(fp,peer){");
assert.ok(persist.includes("localStorage.getItem(FRIENDS)")&&persist.includes("JSON.parse(raw)"),
  "Profile auto-save reads the current shared friend store before mutation");
assert.ok(!/items\s*=\s*v\.filter\(/.test(persist),
  "Profile auto-save must never silently discard invalid existing rows");
assert.ok(/throw Error\(["']BAD_FRIEND_STORE["']\)/.test(persist),
  "Profile auto-save must fail closed on malformed or inconsistent friend rows");
assert.ok(persist.includes("...existing"),
  "Profile auto-save must merge with the entire existing record, preserving unknown metadata");
assert.ok(persist.includes("async function persistFriend(fp,peer)")&&
  persist.includes("fingerprintForSpki(identitySpki)!==fp"),
  "Profile auto-save must verify the peer SPKI hashes to the signed fingerprint");
assert.ok(persist.includes("if(existing?.spki&&incomingSpki&&existing.spki!==incomingSpki)return false"),
  "A changed public key must never replace the key pinned to an existing friend fingerprint");
assert.ok(persist.includes("spki:identitySpki,identityVersion:existing?.identityVersion??2"),
  "New call-saved friends must persist the verified peer SPKI and identity version");
assert.ok(engine.includes("peerSpki:s.pub")&&engine.includes("signatureVerified:true"),
  "The call engine must pass the exact signed and verified SPKI into the friend-save event");
assert.ok(persist.indexOf("BAD_FRIEND_STORE")<persist.indexOf("localStorage.setItem(FRIENDS"),
  "Invalid records must be rejected before any shared-store write");

const qrSave=extractFunction(qr,"async function saveFriend(token,name){");
assert.ok(qrSave.includes("...existing"),
  "Permanent QR save must preserve existing peer metadata");
assert.ok(qrSave.includes("spki:verified.spki")&&qrSave.includes("identityVersion:2"),
  "Permanent QR save pins the verified peer SPKI and identity version");

assert.ok(people.includes("const updated={...(existing||{}),fp,name};"),
  "Connected-friend save must preserve existing peer metadata");
assert.ok(people.includes("try{items=readFriendRecords();}"),
  "Connected-friend save must validate the complete shared store before writing");

const nicknameSave=extractFunction(dock,'saveNickname.addEventListener("click"');
assert.ok(nicknameSave.includes("x.fp===selected?{...x,name:nick,nickname:true}:x"),
  "Local nickname updates must preserve all peer identity fields and other records");

assert.ok(controls.includes('const FRIENDS_KEY="ezero_secure_connect_staging_fingerprints_v0_1"'),
  "Trusted-friend controls read the same shared friend store");
assert.ok(!controls.includes("localStorage.setItem(FRIENDS_KEY"),
  "Trusted-friend controls must remain read-only for the shared friend store");

assert.ok(legacy.includes('const STORAGE_KEY="ezero_secure_connect_staging_identity_contacts_v0_1"'),
  "Legacy contacts module uses a separate storage key and must not be confused with trusted friends");

console.log("EZERO_PR262_SHARED_FRIEND_STORAGE_WRITERS_CONTRACT: PASS");

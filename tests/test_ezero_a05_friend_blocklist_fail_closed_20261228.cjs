"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
const root=path.resolve(__dirname,".."),read=p=>fs.readFileSync(path.join(root,p),"utf8"),fpA="a".repeat(64),fpB="b".repeat(64);
function harness(){const data=new Map(),sandbox={window:{},localStorage:{getItem:k=>data.has(k)?data.get(k):null,setItem:(k,v)=>data.set(k,String(v)),removeItem:k=>data.delete(k)},document:{dispatchEvent(){},getElementById:()=>null},CustomEvent:class{constructor(type,init){this.type=type;this.detail=init?.detail;}}};vm.runInNewContext(read("js/ezero_friend_blocklist_v0_1.js"),sandbox);return{api:sandbox.window.EZERO_FRIEND_ACCESS,data};}
test("missing/corrupt blocklist fails closed",()=>{const{api,data}=harness();assert.equal(api.isBlocked(fpA),false);data.set("ezero_secure_connect_blocked_peer_fingerprints_v0_1","{bad");assert.equal(api.isBlocked(fpA),true);assert.equal(api.block(fpA),false);assert.equal(api.unblock(fpA),false);assert.equal(api.isBlocked("invalid"),true);});
test("block retains friend record and only blocks the selected fingerprint",()=>{const{api,data}=harness(),key="ezero_secure_connect_staging_fingerprints_v0_1",records=[{fp:fpA,name:"A"},{fp:fpB,name:"B"}];data.set(key,JSON.stringify(records));assert.equal(api.block(fpA),true);assert.equal(api.isBlocked(fpA),true);assert.equal(api.isBlocked(fpB),false);assert.deepEqual(JSON.parse(data.get(key)),records);assert.equal(api.unblock(fpA),true);assert.equal(api.isBlocked(fpA),false);assert.deepEqual(JSON.parse(data.get(key)),records);});
test("delete removes only one friend and preserves that friend's block record",()=>{const{api,data}=harness(),key="ezero_secure_connect_staging_fingerprints_v0_1";data.set(key,JSON.stringify([{fp:fpA,name:"A"},{fp:fpB,name:"B"}]));assert.equal(api.block(fpA),true);assert.equal(api.remove(fpA),true);assert.equal(api.isBlocked(fpA),true);assert.deepEqual(JSON.parse(data.get(key)),[{fp:fpB,name:"B"}]);});
test("a05 loads blocklist before engine and applies fail-closed gates",()=>{const html=read("ezero_trusted_friends_staging_20261106.html");assert.ok(html.indexOf("ezero_friend_blocklist_v0_1.js")<html.indexOf("ezero_saved_friend_stage_engine_v0_1.js"));const engine=read("js/ezero_saved_friend_stage_engine_v0_1.js");assert.match(engine,/EZERO_FRIEND_ACCESS.*isBlocked\(verified\.from_fp\)!==false/s);assert.match(engine,/EZERO_FRIEND_ACCESS.*isBlocked\(s\.fp\)!==false/s);assert.doesNotMatch(engine,/EZERO_FRIEND_ACCESS\?\.isBlocked/);const fg=read("js/ezero_trusted_friend_foreground_client_candidate_v0_1.js");assert.match(fg,/if\(!access\|\|typeof access\.isBlocked!=="function"\)return \[\]/);assert.match(fg,/access\.isBlocked\(x\.fp\)===false/);});
test("friend UI has separate block, unblock and delete controls",()=>{const people=read("js/ezero_saved_friend_stage_people_v0_1.js");assert.match(people,/access\.block\(x\.fp\)/);assert.match(people,/access\.unblock\(x\.fp\)/);assert.match(people,/FRIEND_REMOVE_READBACK_FAILED/);assert.match(people,/confirmBlock/);assert.match(people,/confirmUnblock/);});

test("verified friend save removes the duplicate manual Save Friend step",()=>{
  const html=read("ezero_trusted_friends_staging_20261106.html");
  const people=read("js/ezero_saved_friend_stage_people_v0_1.js");
  const profile=read("js/ezero_profile_first_verified_friends_v0_1.js");
  assert.doesNotMatch(html,/ezeroFriendSavePanel|ezeroSaveConnectedFriend/);
  assert.doesNotMatch(people,/saveAfterConsent|ezeroSaveConnectedFriend|renderSavePanel/);
  assert.match(profile,/localStorage\.setItem\(FRIENDS,JSON\.stringify\(next\)\)/);
  assert.match(profile,/ezero:friend-local-saved.*automatic:true/);
});
test("verified friend save automatically opens inbox and persists per-friend trust",()=>{
  const html=read("ezero_trusted_friends_staging_20261106.html");
  const controls=read("js/ezero_trusted_friends_controls_candidate_v0_1.js");
  assert.ok(html.includes("ezero_trusted_inbox_stage_config_20261106.js"));
  assert.ok(html.includes("ezero_trusted_friend_foreground_client_candidate_v0_1.js"));
  assert.ok(html.includes("ezero_trusted_friends_controls_candidate_v0_1.js"));
  assert.match(controls,/document\.addEventListener\("ezero:friend-local-saved",e=>[\s\S]*queueSavedFriendTrust\(e\.detail\?\.fp\)/);
  assert.match(controls,/localStorage\.setItem\(RECEIVE_CONSENT_KEY,"1"\)/);
  assert.match(controls,/await api\.openOwnerInbox\(\)/);
  assert.match(controls,/await api\.setFriendTrust\(fp,true\)/);
  assert.match(controls,/queueExistingSavedFriends\(\);\s*void restoreConsentedInbox\(\)/);
  assert.match(controls,/TRUSTED_ACK_KEY/);
  assert.match(controls,/rememberTrustedAcknowledgement\(fp\)/);
  const inbox=read("js/ezero_trusted_friend_foreground_client_candidate_v0_1.js");
  assert.match(inbox,/if\(packet\.trusted===allowed\)finish\(null,true\)/);
});
test("incoming trusted call uses the existing single Accept/Reject prompt",()=>{
  const html=read("ezero_trusted_friends_staging_20261106.html");
  const controls=read("js/ezero_trusted_friends_controls_candidate_v0_1.js");
  assert.match(html,/id="ezeroAutoAccept"/);
  assert.match(html,/id="ezeroAutoDecline"/);
  assert.match(controls,/EZERO_AUTO_CALL\?\.openInvite\(packet\.invite\)/);
  assert.match(controls,/api\.confirmIncomingVisible\(packet\.from,packet\.callId\)/);
  assert.doesNotMatch(controls,/function paintIncoming|const enable=button|ezeroTrustedEnable/);
});

test("existing saved, unblocked friends are queued for automatic inbox trust",()=>{
  const controls=read("js/ezero_trusted_friends_controls_candidate_v0_1.js");
  assert.match(controls,/async function queueExistingSavedFriends\(\)/);
  assert.match(controls,/const existing=contacts\(\)/);
  assert.match(controls,/for\(const item of existing\)if\(await verifiedInboxFriend\(item\.fp\)\)verified\.push\(item\)/);
  assert.match(controls,/item\.identityVersion!==2/);
});
test("automatic inbox remains bound to its dedicated staging Origin",()=>{
  const config=read("signaling/cloudflare/wrangler.trusted-pr261-staging-20261129.jsonc");
  assert.match(config,/"PUBLIC_ORIGIN": "https:\/\/ezero-connect-clean-preview-20261120\.onrender\.com"/);
  assert.doesNotMatch(config,/ezero-saved-friend-inbox-pr261-staging\.onrender\.com/);
});

test("permanent QR friend save automatically receives server trust result without Allow button",()=>{
  const html=read("ezero_trusted_friends_staging_20261106.html");
  const qr=read("js/ezero_permanent_identity_qr_staging_20261118.js");
  assert.doesNotMatch(qr,/ezeroAllowFriendCalls|allowCallsButton/);
  assert.match(qr,/ezero:friend-local-saved/);
  assert.match(qr,/ezero:friend-inbox-trust-status/);
  assert.match(qr,/trustPending/);
  assert.ok(html.indexOf("ezero_secure_connect_device_identity_v0_1.js")<
    html.indexOf("ezero_permanent_identity_qr_staging_20261118.js"));
});
test("permanent device identity control creates only once and preserves existing key",()=>{
  const identity=read("js/ezero_secure_connect_device_identity_v0_1.js");
  assert.match(identity,/async function saveAfterConsent\(\)/);
  assert.match(identity,/const existing=await store\.read\(\);\s*if\(existing\)return true/);
  assert.match(identity,/generateKey\([\s\S]*false,\["sign","verify"\]\)/);
  assert.match(identity,/await store\.save\(keys,spki,fingerprint\)/);
  assert.match(identity,/saved\.keys\.privateKey\.extractable!==false/);
  assert.match(identity,/EZERO_DEVICE_IDENTITY_CONTROL=Object\.freeze\(\{saveAfterConsent\}\)/);
});

test("block/unblock/delete synchronizes server trust with durable retry and fail-closed local rejection",()=>{
  const controls=read("js/ezero_trusted_friends_controls_candidate_v0_1.js");
  const inbox=read("js/ezero_trusted_friend_foreground_client_candidate_v0_1.js");
  assert.match(controls,/PENDING_REVOKE_KEY/);
  assert.match(controls,/let revocations=readPendingRevocations\(\)/);
  assert.match(controls,/if\(readPendingRevocations\(\)\.length\)return/);
  assert.match(controls,/await api\.setFriendTrust\(fp,false\)/);
  assert.match(controls,/if\(!forgetTrustedAcknowledgement\(fp\)\)return/);
  assert.match(controls,/ezero:friend-access-updated/);
  assert.match(controls,/packet\.action==="blocked"\|\|packet\.action==="removed"/);
  assert.match(controls,/packet\.action==="unblocked"/);
  assert.match(controls,/ezeroAutoDecline/);
  assert.match(inbox,/ezero:friend-access-updated/);
  assert.match(inbox,/state\.pendingReceipts\.delete\(callId\)/);
  assert.match(inbox,/if\(!friend\(from\)\)throw Error\("FRIEND_NOT_VERIFIED_LOCALLY"\)/);
});
test("Worker and Durable Object both enforce only the configured a05 Origin",()=>{
  const worker=read("signaling/cloudflare/src/trusted_inbox_pr261_staging_v1.js");
  const config=JSON.parse(read("signaling/cloudflare/wrangler.trusted-pr261-staging-20261129.jsonc"));
  const origin="https://ezero-connect-clean-preview-20261120.onrender.com";
  assert.equal(config.vars.PUBLIC_ORIGIN,origin);
  assert.match(worker,/originAllowed\(origin,env\?\.PUBLIC_ORIGIN\)/);
  assert.match(worker,/this\.allowedOrigin=typeof env\?\.PUBLIC_ORIGIN/);
  assert.match(worker,/originAllowed\(origin,this\.allowedOrigin\)/);
  assert.match(worker,/validInvite\(msg\.invite,msg\.kind,a\.origin,this\.allowedOrigin\)/);
  assert.doesNotMatch(worker,/ALLOWED_ORIGINS/);
});

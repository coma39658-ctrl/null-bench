const assert=require("node:assert/strict");
const fs=require("node:fs");
const html=fs.readFileSync("ezero_trusted_friends_staging_20261106.html","utf8");
const updater=fs.readFileSync("js/ezero_safe_update_pr262_staging_20261130.js","utf8");
const peer=fs.readFileSync("js/ezero_secure_connect_live_p2p_v0_1.js","utf8");
const signaling=fs.readFileSync("js/ezero_trusted_stage_signaling_v0_1.js","utf8");
const builder=fs.readFileSync("scripts/build_ezero_pr261_secure_app_render_staging_20261129.py","utf8");
assert.match(html,/id="ezeroSafeUpdateButton"/);
assert.match(html,/id="ezeroSafeUpdateStatus"/);
assert.match(html,/ezero_safe_update_pr262_staging_20261130\.js/);
assert.match(html,/ezero_safe_update_pr262_staging_20261130\.css/);
assert.match(builder,/ezero-build-id/);
assert.match(updater,/fetch\(location\.href,\{cache:"no-store"/);
assert.match(updater,/window\.EZERO_DEVICE_IDENTITY_STORE/);
assert.match(updater,/crypto\.subtle\.verify/);
assert.match(updater,/IDENTITY_FINGERPRINT_MISMATCH/);
assert.match(updater,/FRIEND_STORE_INVALID/);
assert.match(updater,/sessionStorage\.setItem/);
assert.match(updater,/sessionStorage\.removeItem/);
assert.doesNotMatch(updater,/localStorage\.setItem|localStorage\.removeItem|indexedDB\.deleteDatabase|store\.save\(/);
assert.match(updater,/EZERO_PEER_PROFILE_TRANSPORT/);
assert.match(updater,/peerTransport\.updateSafe\(\)===true/);
assert.match(updater,/callController\.updateSafe\(\)===true/);
assert.match(updater,/function callStateSafe\(\)/);
assert.ok((updater.match(/!callStateSafe\(\)/g)||[]).length>=2,
  "call state must be checked before fetch and again immediately before reload");
assert.match(peer,/updateSafe:\(\)=>peer===null&&channel===null&&busy===false/);
assert.match(signaling,/updateSafe:\(\)=>session===null && incoming===null && \$\("ezeroAutoIncoming"\)\?\.hidden===true/);
assert.match(updater,/targetBuildId===buildId\(\)/);
assert.match(updater,/pending\.friendDigest===now\.friendDigest/);
console.log("EZERO_SAFE_UPDATE_READ_ONLY_PRESERVATION_CONTRACT_PASS");
/* Exercise the actual updater guard against representative runtime states. */
const guardMatch=updater.match(/function callStateSafe\(\)\s*\{[\s\S]*?\n  \}/);
assert.ok(guardMatch,"callStateSafe implementation must remain inspectable");
const makeGuard=new Function("window","$","return ("+guardMatch[0]+")");
function guardFor(state={}){
  const peerTransport=state.peerMissing?undefined:{
    updateSafe:()=>state.peerSafe!==false,
    connected:()=>state.peerConnected===true
  };
  const callController=state.controllerMissing?undefined:{
    updateSafe:()=>state.controllerSafe!==false
  };
  const window={
    EZERO_PEER_PROFILE_TRANSPORT:peerTransport,
    EZERO_AUTO_CALL:callController,
    EZERO_VOICE_TRANSPORT:state.voiceConnected?{connected:()=>true}:undefined
  };
  const incoming={hidden:state.incomingHidden!==false};
  return makeGuard(window,()=>incoming)();
}
assert.equal(guardFor({}),true,"fully idle call stack may pass preflight");
assert.equal(guardFor({peerMissing:true}),false,"unknown/missing peer API must fail closed");
assert.equal(guardFor({controllerMissing:true}),false,"unknown/missing call API must fail closed");
assert.equal(guardFor({peerSafe:false}),false,"connecting/closing peer must block update");
assert.equal(guardFor({controllerSafe:false}),false,"pending invitation/session must block update");
assert.equal(guardFor({incomingHidden:false,controllerSafe:false}),false,"visible incoming request must block update");
assert.equal(guardFor({peerConnected:true}),false,"connected peer must block update");
assert.equal(guardFor({voiceConnected:true}),false,"connected voice transport must block update");
console.log("EZERO_SAFE_UPDATE_CALL_STATE_NEGATIVE_MATRIX_PASS");

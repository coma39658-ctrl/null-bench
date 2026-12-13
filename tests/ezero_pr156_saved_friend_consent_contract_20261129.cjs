"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const crypto=require("node:crypto");
const read=p=>fs.readFileSync(p,"utf8");
const client=read("js/ezero_trusted_friend_foreground_client_candidate_v0_1.js");
const qr=read("js/ezero_permanent_identity_qr_staging_20261118.js");
const controls=read("js/ezero_trusted_friends_controls_candidate_v0_1.js");
const worker=read("signaling/cloudflare/src/trusted_inbox_pr156_preview_v2.js");
const html=read("ezero_trusted_friends_staging_20261106.html");
const engine=read("js/ezero_saved_friend_stage_engine_v0_1.js");
const signaling=read("js/ezero_trusted_stage_signaling_v0_1.js");
const oneRequest=read("js/ezero_trusted_stage_one_request_v0_1.js");
const config=read("js/ezero_auto_signaling_config_pr156_preview_v2_20261116.js");

// Permission is not successful on WebSocket send alone: it waits for the
// matching server acknowledgement and fails closed on timeout/error.
assert.match(client,/trustMutationPending=true/);
assert.match(client,/events\.addEventListener\("trust-updated",onUpdated\)/);
assert.match(client,/packet\.fp!==fp/);
assert.match(client,/packet\.trusted===allowed/);
assert.match(client,/TRUST_ACK_TIMEOUT/);
assert.match(client,/events\.addEventListener\("error",onError\)/);

// Server persists the permission before acknowledging it.
const persist=worker.indexOf('await this.ctx.storage.put("trusted"');
const ack=worker.indexOf('send(ws,{t:"trust-updated",fp:msg.fp,trusted:msg.t==="trust"})');
assert.ok(persist>=0&&ack>persist,"server ACK must follow durable trust storage");
assert.ok(worker.includes('send(caller,{t:"delivered-to-active-tab",callId:msg.callId})'));
assert.ok(worker.includes('send(owner,{t:"incoming",from:a.fp,callId:msg.callId,'));
assert.ok(worker.includes('kind:msg.kind,invite:msg.invite}'));

// Save Friend and Allow Calls remain separate explicit actions.
const save=qr.slice(qr.indexOf("async function saveFriend("),qr.indexOf("saveFriendButton.addEventListener"));
assert.doesNotMatch(save,/setFriendTrust|openOwnerInbox/);
assert.match(qr,/allowCallsButton\.addEventListener\("click"/);
assert.match(qr,/await lab\.setFriendTrust\(savedFriendFingerprint,true\)/);
assert.match(controls,/await api\.setFriendTrust\(item\.fp,true\)/);

// The PR156 page must use its isolated signaling endpoint, never the old pilot.
assert.match(html,/ezero_auto_signaling_config_pr156_preview_v2_20261116\.js/);
assert.doesNotMatch(html,/ezero_auto_signaling_lab_config_20261106\.js/);
assert.match(config,/ezero-browser-signaling-pr156-preview-v2\.coma39658\.workers\.dev/);

// Route offers and answers into the actual signed WebRTC engine controls.
assert.match(signaling,/\$\("createOffer"\)\.click\(\)/);
assert.match(signaling,/\$\("acceptOffer"\)\.click\(\)/);
assert.match(signaling,/\$\("applyAnswer"\)\.click\(\)/);
assert.doesNotMatch(signaling,/\$\("guidedOffer"\)\.click\(\)/);
assert.doesNotMatch(signaling,/\$\("guidedContinue"\)\.click\(\)/);

// A saved friend must be the expected signed SDP peer on both caller/receiver.
assert.match(controls,/ezero:expected-peer-fingerprint/);
assert.match(engine,/ezero:expected-peer-fingerprint/);
assert.match(engine,/expectedPeerFingerprint=fp/);
assert.match(oneRequest,/input\[name="mode"\]\[value="/);

// Pair comparison is symmetric on both devices and exactly five symbols.
const alphabet="23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
function pairCode(a,b){
 const pair=[a,b].sort().join("\n");
 const digest=crypto.createHash("sha256").update(pair).digest();
 return Array.from(digest.subarray(0,5),x=>alphabet[x&31]).join("");
}
const A="a".repeat(64),B="b".repeat(64);
assert.equal(pairCode(A,B),pairCode(B,A));
assert.match(pairCode(A,B),/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{5}$/);
assert.match(qr,/async function pairComparisonCode\(peerFingerprint\)/);
assert.match(qr,/const pair=\[local\.fingerprint,peerFingerprint\]\.sort\(\)\.join\("\\n"\)/);

// Saved-friend call flow must route an existing contact and fresh signed invite;
// it must not require a new QR scan.
assert.match(controls,/prepareSavedCall\(fp,kind\)/);
assert.match(client,/FRESH_SIGNED_QR_INVITE_REQUIRED/);
assert.match(client,/callSavedFriend\(fp,mode,invite\)/);
console.log("EZERO_PR156_SAVED_FRIEND_CONSENT_CONTRACT_PASS");

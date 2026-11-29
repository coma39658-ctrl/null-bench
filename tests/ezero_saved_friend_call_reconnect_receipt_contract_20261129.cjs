#!/usr/bin/env node
/* Static regression gate for the isolated saved-friend call reconnect fix.
 * This does not claim a real phone call or WebRTC media connection.
 */
const fs=require("node:fs");
const assert=require("node:assert/strict");
const inbox=fs.readFileSync("js/ezero_trusted_friends_controls_candidate_v0_1.js","utf8");
const client=fs.readFileSync("js/ezero_trusted_friend_foreground_client_candidate_v0_1.js","utf8");
const page=fs.readFileSync("ezero_trusted_friends_staging_20261106.html","utf8");

assert.match(inbox,/const RECEIVE_CONSENT_KEY="ezero_trusted_inbox_receive_consent_v1"/);
assert.match(inbox,/api\.on\("inbox-online",[\s\S]*?localStorage\.setItem\(RECEIVE_CONSENT_KEY,"1"\)/,
  "Only the explicit authenticated inbox-online event persists receive consent");
assert.match(inbox,/async function restoreConsentedInbox\(\)[\s\S]*?hasReceiveConsent\(\)[\s\S]*?contacts\(\)\.length[\s\S]*?document\.hidden[\s\S]*?api\.openOwnerInbox\(\)/,
  "Inbox reconnect is gated by prior consent, a saved friend, and a visible foreground tab");
assert.match(inbox,/document\.addEventListener\("visibilitychange",[\s\S]*?restoreConsentedInbox\(\)/,
  "A visible tab can restore a previously consented inbox without background polling");
assert.match(inbox,/window\.addEventListener\("pagehide",[\s\S]*?api\.closeOwnerInbox\(\)/,
  "The inbox still closes on page exit");

const callStart=client.indexOf("async function callSavedFriend(fp,mode,invite){");
const callEnd=client.indexOf("\n  function closeOwnerInbox(){",callStart);
assert.ok(callStart>=0&&callEnd>callStart,"Saved-friend call sender exists");
const call=client.slice(callStart,callEnd);
const listen=call.indexOf('ws.addEventListener("message",onReceipt)');
const send=call.indexOf('ws.send(JSON.stringify({t:"call",kind:mode,callId,invite}))');
assert.ok(listen>=0&&send>listen,
  "Delivery receipt listener must be registered before the invitation is sent");
assert.match(call,/DELIVERY_RECEIPT_TIMEOUT/);
assert.match(call,/INBOX_CLOSED_BEFORE_RECEIPT/);
assert.match(call,/delivered-to-active-tab/);
assert.match(call,/finally\{[\s\S]*?state\.waiting\.delete\(fp\)/);
assert.match(page,/<script defer src="\.\/js\/ezero_trusted_friend_foreground_client_candidate_v0_1\.js/);
assert.match(page,/<script defer src="\.\/js\/ezero_trusted_friends_controls_candidate_v0_1\.js/);

console.log("PASS: prior explicit inbox consent gates foreground reconnect");
console.log("PASS: inbox reconnect requires saved friend and visible page");
console.log("PASS: page exit closes the inbox; no background delivery is claimed");
console.log("PASS: delivery receipt listener is installed before invitation send");
console.log("PASS: missing delivery receipt and socket closure remain explicit failures");
console.log("EZERO_SAVED_FRIEND_CALL_RECONNECT_RECEIPT_CONTRACT_PASS");

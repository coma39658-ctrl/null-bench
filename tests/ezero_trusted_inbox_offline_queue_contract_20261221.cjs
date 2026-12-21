#!/usr/bin/env node
/* Static contract for the isolated 90-second trusted-inbox queue.
 * This does not run Cloudflare Durable Objects or prove push/background delivery.
 */
const fs=require("node:fs");
const assert=require("node:assert/strict");
const worker=fs.readFileSync("signaling/cloudflare/src/trusted_inbox_pr261_staging_v1.js","utf8");
const client=fs.readFileSync("js/ezero_trusted_friend_foreground_client_candidate_v0_1.js","utf8");

const checks=[
  ["queue lifetime is capped at 90 seconds",()=>assert.match(worker,/PENDING_CALL_TTL_MS=90000/)],
  ["only one pending invite per recipient is retained",()=>assert.match(worker,/existing&&existing\.expiresAt>now&&existing\.callId!==msg\.callId[\s\S]*?PENDING_CALL_EXISTS/)],
  ["queued record is bound to caller, recipient, call, mode and exact a05 invite",()=>{
    assert.match(worker,/const pending=\{from:a\.fp,to:a\.target,callId:msg\.callId,kind:msg\.kind,[\s\S]*?invite:msg\.invite[\s\S]*?expiresAt,deliveredAt:null\}/);
  }],
  ["offline queue response is distinct from delivery acknowledgement",()=>{
    assert.match(worker,/if\(!owner\)[\s\S]*?t:"queued"[\s\S]*?expiresAt/);
    assert.doesNotMatch(worker,/RECIPIENT_OFFLINE/);
  }],
  ["authenticated owner reconnect receives only its own still-trusted valid invite",()=>{
    assert.match(worker,/pending\.to===person\.fp[\s\S]*?this\.trusted\(\)\)\.includes\(pending\.from\)[\s\S]*?validInvite\(pending\.invite,pending\.kind,a\.origin\)[\s\S]*?t:"incoming"/);
  }],
  ["queue is deleted only after owner confirms the exact unexpired call",()=>{
    assert.match(worker,/pending\.callId!==msg\.callId\|\|pending\.from!==msg\.from[\s\S]*?pending\.to!==a\.fp[\s\S]*?pending\.expiresAt<=Date\.now\(\)[\s\S]*?delete\("pendingCall"\)/);
  }],
  ["friend revocation deletes that friend's queued invite",()=>{
    assert.match(worker,/pending\?\.from===msg\.fp[\s\S]*?delete\("pendingCall"\)/);
  }],
  ["Durable Object Alarm expires and deletes queued invites",()=>{
    assert.match(worker,/async scheduleAlarm\(\)[\s\S]*?storage\.setAlarm\(pending\.expiresAt\)/);
    assert.match(worker,/async alarm\(\)[\s\S]*?pending\.expiresAt<=Date\.now\(\)[\s\S]*?delete\("pendingCall"\)/);
  }],
  ["client accepts only matching queued call ID and bounded expiry",()=>{
    assert.match(client,/packet\?\.t==="queued"&&packet\.callId===callId[\s\S]*?packet\.expiresAt<=Date\.now\(\)\+90000[\s\S]*?outgoing-queued/);
  }],
  ["queued status is not mislabeled as delivered",()=>{
    assert.match(client,/emit\("outgoing-queued"/);
    assert.match(client,/finish\(null\)/);
    assert.match(worker,/t:"delivered-to-active-tab"/);
  }],
  ["invite storage excludes media, SDP, audio, video and chat payloads",()=>{
    assert.doesNotMatch(worker,/pending\s*=\s*\{[^}]*\b(?:sdp|audio|videoBytes|chat|recording)\s*:/i);
  }]
];
let failed=0;
for(const [name,fn] of checks){
  try{fn();console.log("PASS "+name);}
  catch(error){failed++;console.error("FAIL "+name+": "+error.message);}
}
console.log("EZERO_TRUSTED_INBOX_OFFLINE_QUEUE_STATIC_CONTRACT: "+(checks.length-failed)+" PASS, "+failed+" FAIL");
console.log("LIMITATION: static source assertions only; no deployed Worker, FCM, Android background ringing, or physical two-phone proof.");
if(failed)process.exitCode=1;

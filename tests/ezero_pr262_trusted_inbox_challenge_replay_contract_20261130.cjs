#!/usr/bin/env node
/* PR262 Trusted Inbox challenge/replay static contract.
 * Verifies the existing ephemeral WebSocket authentication challenge.
 * This is a source contract only: it does NOT execute a Cloudflare Worker,
 * prove nonce randomness statistically, or establish physical pairing.
 */
const fs=require("node:fs");
const assert=require("node:assert/strict");
const worker=fs.readFileSync("signaling/cloudflare/src/trusted_inbox_candidate_v0_1.js","utf8");
const client=fs.readFileSync("js/ezero_trusted_friend_foreground_client_candidate_v0_1.js","utf8");

const checks=[
 ["fresh 192-bit nonce per socket",()=>assert.match(worker,/crypto\.getRandomValues\(new Uint8Array\(24\)\)/)],
 ["nonce is attached to this pending socket",()=>assert.match(worker,/serializeAttachment\(\{role:"pending",opened,nonce,target:m\[1\]\}\)/)],
 ["challenge has a bounded 20-second lifetime",()=>{
   assert.match(worker,/HELLO_MS\s*=\s*20000/);
   assert.match(worker,/expires:opened\+HELLO_MS/);
 }],
 ["server rejects stale pending authentication",()=>assert.match(worker,/Date\.now\(\)-s\.opened>HELLO_MS/)],
 ["signed proof binds origin, target, role, fingerprint, nonce and opened time",()=>{
   assert.match(worker,/\["EZERO-TRUSTED-INBOX-1",ORIGIN,target,hello\.role,/);
   assert.match(worker,/hello\.fp,s\.nonce,String\(s\.opened\)/);
 }],
 ["server verifies ECDSA proof before authenticating",()=>{
   assert.match(worker,/crypto\.subtle\.verify\(\{name:"ECDSA",hash:"SHA-256"\}/);
   assert.match(worker,/if\(!person\)return ws\.close\(1008,"unauthorized"\)/);
 }],
 ["pending state is replaced after one successful proof",()=>{
   assert.match(worker,/ws\.serializeAttachment\(\{\.\.\.person,target:a\.target\}\)/);
 }],
 ["client rejects malformed, wrong-target or expired challenge",()=>{
   assert.match(client,/m\.target!==target/);
   assert.match(client,/m\.expires-m\.opened!==20000/);
   assert.match(client,/Date\.now\(\)>m\.expires/);
 }],
 ["client signs the exact server challenge",()=>{
   assert.match(client,/\["EZERO-TRUSTED-INBOX-1",ORIGIN,target,role,/);
   assert.match(client,/id\.fingerprint,m\.nonce,String\(m\.opened\)/);
 }],
 ["client sends one hello only after challenge validation",()=>{
   assert.match(client,/if\(authenticated\|\|!/);
   assert.match(client,/authenticated=true/);
   assert.match(client,/ws\.send\(JSON\.stringify\(\{t:"hello"/);
 }],
 ["call invitation replay is separately blocked by callId",()=>{
   assert.match(worker,/prior\?\.callId===msg\.callId&&prior\.expires>now/);
   assert.match(worker,/code:"REPLAY"/);
 }],
 ["per-caller replay retention is bounded to ten minutes",()=>assert.match(worker,/REPLAY_MS\s*=\s*600000/)]
];
let failures=0;
for(const [name,fn] of checks){
 try{fn();console.log("PASS "+name);}
 catch(error){failures++;console.error("FAIL "+name+": "+error.message);}
}
console.log("PR262_TRUSTED_INBOX_CHALLENGE_STATIC_CONTRACT: "+(checks.length-failures)+" PASS, "+failures+" FAIL");
console.log("LIMITATION: static source assertions only; no live Worker, two-device mutual pairing, or deployed endpoint test.");
if(failures)process.exitCode=1;

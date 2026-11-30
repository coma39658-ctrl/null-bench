#!/usr/bin/env node
/* PR262 permanent QR pairing consent and identity-separation contract.
 * Static source checks only; no physical two-phone pairing is implied.
 */
const fs=require("node:fs");
const assert=require("node:assert/strict");
const qr=fs.readFileSync("js/ezero_permanent_identity_qr_staging_20261118.js","utf8");
const identity=fs.readFileSync("js/ezero_secure_connect_device_identity_v0_1.js","utf8");
const tests=[
 ["scanned QR is signature-verified before pending friend UI",()=>{
   assert.match(qr,/async function verifyToken\(token\)/);
   assert.match(qr,/await verifyProof\(row,parts\[3\]\)/);
   assert.match(qr,/pendingFriend=\{token:detail\.token,fingerprint:verified\.fingerprint\}/);
 }],
 ["scan verification does not write friend storage automatically",()=>{
   const start=qr.indexOf('document.addEventListener("ezero:friend-verification"');
   const end=qr.indexOf('saveFriendButton.addEventListener("click"',start);
   assert.ok(start>=0&&end>start);
   const scanFlow=qr.slice(start,end);
   assert.ok(!scanFlow.includes("localStorage.setItem"));
   assert.ok(!scanFlow.includes("saveFriend("));
   assert.match(scanFlow,/friendForm\.hidden=false/);
 }],
 ["friend persistence requires explicit Save Friend click",()=>{
   assert.match(qr,/saveFriendButton\.addEventListener\("click",async\(\)=>\{/);
   assert.match(qr,/const result=await saveFriend\(pendingFriend\.token,friendName\.value\)/);
 }],
 ["saved peer identity is checked against local identity and self-pairing rejected",()=>{
   assert.match(qr,/const local=await store\.read\(\)/);
   assert.match(qr,/if\(local\.fingerprint===verified\.fingerprint\)throw Error\("SELF_ID"\)/);
 }],
 ["friend record is stored under the friend-only key, not the device identity database",()=>{
   assert.match(qr,/const contactKey="ezero_secure_connect_staging_fingerprints_v0_1"/);
   assert.match(qr,/localStorage\.setItem\(contactKey,JSON\.stringify\(next\)\)/);
   assert.match(identity,/const DB_NAME="ezero_secure_connect_device_identity_staging_v0_1"/);
 }],
 ["friend save read-back verifies peer fingerprint and public key",()=>{
   assert.match(qr,/saved\.spki!==verified\.spki\|\|saved\.name!==clean/);
 }],
 ["own device identity store has no peer-import operation",()=>{
   assert.match(identity,/async save\(keys,spki,fingerprint\)/);
   assert.doesNotMatch(identity,/importPeer|setCurrentIdentity|replaceIdentityFromQr/);
 }],
 ["each phone must independently perform its own local save",()=>{
   assert.match(qr,/دوست کا نام \(اس فون پر\)/);
   assert.match(qr,/enter the friend name separately on each phone/);
 }]
];
let failures=0;
for(const [name,fn] of tests){
 try{fn();console.log("PASS "+name);}
 catch(error){failures++;console.error("FAIL "+name+": "+error.message);}
}
console.log("PR262_PERMANENT_QR_CONSENT_CONTRACT: "+(tests.length-failures)+" PASS, "+failures+" FAIL");
console.log("LIMITATION: static contracts only; physical reciprocal save, reload persistence and calls remain untested.");
if(failures)process.exitCode=1;

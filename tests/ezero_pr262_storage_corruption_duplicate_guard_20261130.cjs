#!/usr/bin/env node
/* PR262 storage corruption and duplicate-friend fail-closed contracts.
 * Static source assertions only; no physical Android/storage fault injection.
 */
const fs=require("node:fs");
const assert=require("node:assert/strict");
const identity=fs.readFileSync("js/ezero_secure_connect_device_identity_v0_1.js","utf8");
const qr=fs.readFileSync("js/ezero_permanent_identity_qr_staging_20261118.js","utf8");
const friendStore=fs.readFileSync("js/ezero_saved_friend_storage_lock_v1.js","utf8");
const read=identity.slice(identity.indexOf("async read(){"),identity.indexOf("async save(keys,spki,fingerprint)"));
const saveGuard=identity.slice(identity.indexOf("async function saveOnlyIfEmptyOrSame"),identity.indexOf("async function saveProofAtomically"));
const friend=qr.slice(qr.indexOf("async function saveFriend(token,name){"),qr.indexOf('document.addEventListener("ezero:friend-verification"'));
const tests=[
 ["missing identity returns null but corrupt identity rejects",()=>{
   assert.match(read,/if\(row===null\)return null/);
   assert.match(read,/if\(!validRecord\(row\)\)throw Error\("SAVED_DEVICE_IDENTITY_INVALID"\)/);
 }],
 ["identity read path is read-only and never creates a replacement",()=>{
   assert.match(read,/transaction\("readonly","get"\)/);
   assert.doesNotMatch(read,/transaction\("readwrite"|\.put\(|saveOnlyIfEmptyOrSame/);
 }],
 ["corrupt existing identity blocks save and aborts instead of overwriting",()=>{
   assert.match(saveGuard,/if\(!validRecord\(current\)\)/);
   assert.match(saveGuard,/EXISTING_IDENTITY_UNVERIFIED/);
   assert.match(saveGuard,/tx\.abort\(\)/);
   assert.ok(saveGuard.indexOf("EXISTING_IDENTITY_UNVERIFIED")<saveGuard.indexOf("store.put(row,KEY)"));
 }],
 ["malformed friend JSON rejects before any write",()=>{
   assert.match(friendStore,/try\{value=JSON\.parse\(raw\);\}catch\(_\)\{throw Error\("BAD_FRIEND_STORE"\);\}/);
   assert.match(friendStore,/function readUnlocked\(\)/);
   assert.ok(friendStore.indexOf("JSON.parse(raw)")<friendStore.indexOf("localStorage.setItem(KEY,encoded)"));
 }],
 ["malformed friend rows and duplicate fingerprints reject without replacing the raw store",()=>{
   assert.match(friendStore,/seen\.has\(row\.fp\)/);
   assert.match(friendStore,/throw Error\("BAD_FRIEND_STORE"\)/);
   assert.ok(friendStore.indexOf("seen.has(row.fp)")<friendStore.indexOf("localStorage.setItem(KEY,encoded)"));
 }],
 ["saving an already-present peer replaces one matching row rather than duplicating it",()=>{
   assert.match(friend,/const existing=items\.find\(x=>x\.fp===verified\.fingerprint\)/);
   assert.match(friend,/const next=items\.filter\(x=>x\.fp!==verified\.fingerprint\)/);
   assert.match(friend,/next\.unshift\(\{\.\.\.existing,fp:verified\.fingerprint/);
 }],
 ["friend save reads own identity and rejects self-pairing without changing own identity",()=>{
   assert.match(friend,/const local=await store\.read\(\)/);
   assert.match(friend,/if\(local\.fingerprint===verified\.fingerprint\)throw Error\("SELF_ID"\)/);
   assert.doesNotMatch(friend,/store\.save\(|EZERO_DEVICE_IDENTITY_STORE\.save/);
 }],
 ["friend write is read back and validated after save",()=>{
   assert.match(friend,/friendStore\.update\(items=>/);
   assert.match(friendStore,/localStorage\.setItem\(KEY,encoded\)/);
   assert.match(friendStore,/JSON\.stringify\(checked\)!==encoded/);
   assert.match(friend,/saved\.spki!==verified\.spki\|\|saved\.name!==clean/);
   assert.match(friend,/FRIEND_SAVE_READBACK_FAILED/);
 }]
];
let failures=0;
for(const [name,fn] of tests){
 try{fn();console.log("PASS "+name);}
 catch(error){failures++;console.error("FAIL "+name+": "+error.message);}
}
console.log("PR262_STORAGE_CORRUPTION_DUPLICATE_GUARD: "+(tests.length-failures)+" PASS, "+failures+" FAIL");
console.log("LIMITATION: static source contracts only; real browser fault injection and physical two-phone persistence remain pending.");
if(failures)process.exitCode=1;

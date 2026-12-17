#!/usr/bin/env node
/* PR262 saved peer identity display contract.
 * Static source checks only; does not prove a physical phone's localStorage
 * or a live call identity. No storage mutation or deployment is performed.
 */
const fs=require("node:fs");
const assert=require("node:assert/strict");
const dock=fs.readFileSync("js/ezero_contact_first_call_dock_v0_1.js","utf8");
const qr=fs.readFileSync("js/ezero_permanent_identity_qr_staging_20261118.js","utf8");
const css=fs.readFileSync("css/ezero_contact_first_call_dock_v0_1.css","utf8");
const tests=[
 ["friend list reads the peer fingerprint from the friend record",()=>{
   assert.match(dock,/map\(x=>\(\{fp:x\.fp,/);
   assert.match(dock,/peerFp\.textContent="SHA-256 · "\+friend\.fp/);
 }],
 ["selected friend card displays the same peer fingerprint",()=>{
   assert.match(dock,/selectedFingerprint\.textContent=person\?"SHA-256 · "\+person\.fp/);
   assert.match(dock,/identity\.append\(selectedName,selectedNote,selectedFingerprint\)/);
 }],
 ["the friend UI does not substitute the local device fingerprint",()=>{
   assert.match(dock,/const people=contacts\(\)/);
   assert.match(dock,/selected=fp/);
   assert.doesNotMatch(dock,/EZERO_DEVICE_IDENTITY_STORE\.read/);
 }],
 ["friend record source persists the QR-verified peer fingerprint and SPKI",()=>{
   assert.match(qr,/next\.unshift\(\{\.\.\.existing,fp:verified\.fingerprint,spki:verified\.spki/);
   assert.match(qr,/await verifyProof\(row,parts\[3\]\)/);
 }],
 ["fingerprint display remains readable on narrow screens and selectable",()=>{
   assert.match(css,/\.ezero-peer-fingerprint/);
   assert.match(css,/overflow-wrap:anywhere/);
   assert.match(css,/user-select:text/);
 }]
];
let failures=0;
for(const [name,fn] of tests){
 try{fn();console.log("PASS "+name);}
 catch(error){failures++;console.error("FAIL "+name+": "+error.message);}
}
console.log("PR262_SAVED_PEER_FINGERPRINT_DISPLAY_CONTRACT: "+(tests.length-failures)+" PASS, "+failures+" FAIL");
console.log("LIMITATION: static source contracts only; physical two-phone friend identity and WebRTC call evidence remain pending.");
if(failures)process.exitCode=1;

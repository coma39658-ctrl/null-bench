#!/usr/bin/env node
/* Static diagnostic contract only. Does not contact Workers or read device storage. */
const fs=require("node:fs");
const assert=require("node:assert/strict");
const client=fs.readFileSync("js/ezero_trusted_friend_foreground_client_candidate_v0_1.js","utf8");
const controls=fs.readFileSync("js/ezero_trusted_friends_controls_candidate_v0_1.js","utf8");

const errorHandler=client.indexOf('if(m.t==="error")');
const preReadyFallback=client.indexOf('if(!settled)return fail("SERVER_NOT_READY")');
assert.ok(errorHandler>=0,"Worker error handler must exist");
assert.ok(preReadyFallback>errorHandler,"Worker errors must be handled before generic pre-ready fallback");
assert.match(client,/const raw=String\(m\.code\|\|"INBOX_ERROR"\)\.toUpperCase\(\)/);
assert.match(client,/const code=\/\^\[A-Z0-9_\]\{1,40\}\$\/.test\(raw\)\?raw:"UNKNOWN_WORKER_ERROR"/);
assert.match(client,/if\(!settled\)return fail\("WORKER_"\+code\)/);
assert.equal((client.match(/if\(m\.t==="error"\)/g)||[]).length,1,
  "Only one Worker error handler should remain");

assert.match(client,/let ownerConnectPromise=null;/,
  "Owner WebSocket handshake must have one shared in-flight promise");
assert.match(client,/if\(ownerConnectPromise\)return ownerConnectPromise;/,
  "Concurrent enable, restore and visibility calls must reuse the pending handshake");
assert.match(client,/finally\{\s*ownerConnectPromise=null;\s*\}/,
  "Owner handshake lock must release after success or failure");
assert.match(client,/addEventListener\("close",event=>/);
assert.match(client,/INBOX_CLOSED_"\+reason\+closeCode/,
  "WebSocket close reason and code must be preserved in safe diagnostics");

assert.match(controls,/function showOfflineError\(error\)/);
assert.match(controls,/const code=\/\^\[A-Z0-9_\]\{1,48\}\$\/.test\(raw\)\?raw:"UNCLASSIFIED"/);
assert.match(controls,/else showOfflineError\(error\)/,
  "Enable-inbox failure must expose sanitized diagnostic code");
assert.match(controls,/catch\(error\)\{active=false;showOfflineError\(error\);\}/,
  "Auto-restore failure must expose sanitized diagnostic code");
assert.ok(!controls.includes('catch(_){active=false;status("offline",true);}'),
  "Generic restore catch must be removed");
console.log("PASS: Worker error packets are not hidden by SERVER_NOT_READY fallback");
console.log("PASS: diagnostic error codes are restricted to safe uppercase tokens");
console.log("PASS: owner enable and auto-restore both display sanitized error codes");
console.log("PASS: concurrent owner inbox opens share one WebSocket handshake");
console.log("PASS: WebSocket close reason and code remain visible in diagnostics");
console.log("EZERO_PR261_INBOX_ERROR_DIAGNOSTICS_CONTRACT_PASS");

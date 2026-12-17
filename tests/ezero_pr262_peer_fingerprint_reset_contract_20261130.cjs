#!/usr/bin/env node
/* PR262 peer-fingerprint lifecycle contract.
 * Static source assertions only; physical two-phone calls remain unverified.
 */
const fs=require("node:fs");
const assert=require("node:assert/strict");
const source=fs.readFileSync("js/ezero_saved_friend_stage_engine_v0_1.js","utf8");
const start=source.indexOf("function hardHangup(show=true)");
const end=source.indexOf("// Narrow, size-limited interface",start);
assert.ok(start>=0&&end>start,"hardHangup implementation must exist");
const teardown=source.slice(start,end);
assert.match(teardown,/expectedPeerFingerprint=null;/,
  "hangup/teardown must clear the previous peer pin before another call");
assert.ok(teardown.indexOf('role=null;')<teardown.indexOf("expectedPeerFingerprint=null;"),
  "peer pin reset must occur in the teardown path after call state is detached");
console.log("PASS teardown clears stale expected peer fingerprint");
console.log("PR262_PEER_FINGERPRINT_RESET: 1 PASS, 0 FAIL");
console.log("LIMITATION: static source contract only; physical two-phone call and fingerprint mismatch tests remain pending.");

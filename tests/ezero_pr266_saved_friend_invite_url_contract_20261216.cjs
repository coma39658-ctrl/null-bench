#!/usr/bin/env node
/* Regression contract: page-only query metadata must never leak into a
 * saved-friend invite. The inbox accepts exactly one query parameter: mode.
 * This is a URL-contract test, not proof of a delivered call or WebRTC media.
 */
const fs=require("node:fs");
const assert=require("node:assert/strict");
const signaling=fs.readFileSync("js/ezero_trusted_stage_signaling_v0_1.js","utf8");
const client=fs.readFileSync("js/ezero_trusted_friend_foreground_client_candidate_v0_1.js","utf8");

const start=signaling.indexOf("const shareLink=()=>{");
const end=signaling.indexOf("\n  async function start()",start);
assert.ok(start>=0&&end>start,"staging signaling shareLink() exists");
const share=signaling.slice(start,end);
assert.match(share,/new URL\("\.\/ezero_trusted_friends_staging_20261106\.html",location\.href\)/,
  "invite URL must be rebuilt from the exact staging page, not location.href");
assert.match(share,/u\.searchParams\.set\("mode",mode\)/,
  "invite URL must add the selected call mode");
assert.match(share,/u\.hash="room="\+session\.room\+"\."\+session\.guestToken/,
  "invite URL must retain the one-shot room fragment");
assert.doesNotMatch(share,/new URL\(isLab\?[^;]*location\.href,location\.href\)/,
  "page query parameters must not be copied into the invite");

assert.match(client,/u\.searchParams\.size===1&&u\.searchParams\.get\("mode"\)===mode/,
  "trusted inbox intentionally accepts only the mode query parameter");

for (const page of [
  "https://preview.example/ezero_trusted_friends_staging_20261106.html",
  "https://preview.example/ezero_trusted_friends_staging_20261106.html?stageBuild=a2804431718b",
  "https://preview.example/ezero_trusted_friends_staging_20261106.html?stageBuild=a2804431718b&lang=en"
]) {
  const u=new URL("./ezero_trusted_friends_staging_20261106.html",page);
  u.searchParams.set("mode","audio");
  u.hash="room="+"A".repeat(32)+"."+"B".repeat(43);
  assert.equal(u.searchParams.size,1,"only mode may remain in the invite URL");
  assert.equal(u.searchParams.get("mode"),"audio");
  assert.equal(u.pathname,"/ezero_trusted_friends_staging_20261106.html");
  assert.match(u.hash,/^#room=[A-Za-z0-9_-]{32}\.[A-Za-z0-9_-]{43}$/);
}
console.log("PASS: clean page URL produces valid saved-friend invite");
console.log("PASS: stageBuild/lang query parameters are stripped");
console.log("PASS: inbox invite retains only mode plus the room fragment");
console.log("EZERO_PR266_SAVED_FRIEND_INVITE_URL_CONTRACT_PASS");

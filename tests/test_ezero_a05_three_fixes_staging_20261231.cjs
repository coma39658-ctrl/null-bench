"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");

const source=fs.readFileSync("js/ezero_trusted_stage_signaling_v0_1.js","utf8");
const section=(start,end)=>{
  const a=source.indexOf(start);
  assert.notEqual(a,-1,"missing section: "+start);
  const b=source.indexOf(end,a+start.length);
  assert.notEqual(b,-1,"missing section end: "+end);
  return source.slice(a,b);
};

// Fix A: hash navigation must not reload over any active attempt or invite.
const hash=section('window.addEventListener("hashchange"', "  let session=null;");
assert.ok(hash.includes("if(session||incoming||window.EZERO_PEER_PROFILE_TRANSPORT?.connected()===true)"));
assert.ok(hash.indexOf("return;")<hash.indexOf("location.reload();"));
assert.ok(hash.includes("location.reload();"));

// Fix B: CONNECTING and pre-WebSocket attempts count as active.
const start=section("  async function start(){", "  function openedInvite(){");
assert.ok(start.includes("if(!existing.ws||existing.ws.readyState===WebSocket.CONNECTING)"));
assert.ok(start.includes("const attempt=session;"));
assert.ok(start.includes("await connectSocket(attempt);"));
assert.ok(start.includes("if(session!==attempt)return;"));
assert.ok(start.includes("if(session===attempt)signalError(\"server\",error?.message);"));
assert.ok(!start.includes("catch(error){signalError(\"server\",error?.message);}"),
  "stale start errors must not close a newer session");

// Fix C: consume incoming invite synchronously into an immutable snapshot.
const accept=section("  async function accept(){", "  document.addEventListener(\"ezero:signal-ready\"");
assert.ok(accept.includes("const invite=Object.freeze({"));
assert.ok(accept.includes("incoming=null;"));
assert.ok(accept.indexOf("incoming=null;")<accept.indexOf("await connectSocket(attempt);"));
assert.ok(accept.includes("room:invite.room,guestToken:invite.guestToken"));
assert.ok(accept.includes("if(session===attempt)signalError(\"server\",error?.message);"));
assert.ok(!accept.includes("incoming=invite"),"consumed invitation must never be restored");

// Safety predicate must include the in-memory pending invite as well.
assert.ok(source.includes('updateSafe:()=>session===null && incoming===null && $("ezeroAutoIncoming")?.hidden===true,'));

console.log("A05_HASHCHANGE_ACTIVE_ATTEMPT_GUARD: PASS");
console.log("A05_START_CONNECTING_AND_STALE_CALLBACK_GUARD: PASS");
console.log("A05_ACCEPT_ONE_TIME_INVITE_CONSUMPTION: PASS");
console.log("A05_SAFE_UPDATE_PENDING_INVITE_GUARD: PASS");

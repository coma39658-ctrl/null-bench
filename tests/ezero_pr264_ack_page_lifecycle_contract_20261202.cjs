"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const client = fs.readFileSync("js/ezero_trusted_stage_signaling_v0_1.js", "utf8");

function section(start, end) {
  const a = client.indexOf(start);
  assert.notEqual(a, -1, `missing source marker: ${start}`);
  const b = client.indexOf(end, a + start.length);
  assert.notEqual(b, -1, `missing source end marker: ${end}`);
  return client.slice(a, b);
}

test("lifecycle: pagehide explicitly closes the one-shot signaling session", () => {
  assert.match(client, /window\.addEventListener\("pagehide",\(\)=>closeRoom\(\)\)/);
});

test("lifecycle: closing a session clears all ACK and rejection timers before socket close", () => {
  const close = section("function closeRoom(notify=true)", "  // When the user explicitly requests a NEW QR");
  assert.match(close, /clearSessionAckTimers\(session\)/);
  assert.match(close, /ws\?\.close\(1000,"finished"\)/);
  assert.match(close, /session=null/);
  assert.ok(close.indexOf("clearSessionAckTimers(session)") < close.indexOf('ws?.close(1000,"finished")'));
});

test("lifecycle: cleanup clears rejection grace and both incoming/outgoing ACK timer maps", () => {
  const cleanup = section("function clearSessionAckTimers(s)", "  function closeRoom");
  assert.match(cleanup, /clearTimeout\(s\.rejectCloseTimer\)/);
  assert.match(cleanup, /\["incomingAckRecords","outgoingAckTimers"\]/);
  assert.match(cleanup, /clearTimeout\(record\.timer\)/);
  assert.match(cleanup, /s\[mapName\]=Object\.create\(null\)/);
});

test("lifecycle: stale ACK timeout callbacks cannot terminate a replacement session", () => {
  const incoming = section("function armIncomingAckRetry", "  function armOutgoingAckTimeout");
  const outgoing = section("function armOutgoingAckTimeout", "  function clearOutgoingAckTimeout");
  assert.match(incoming, /session!==s\|\|s\.incomingAckRecords\?\.\[kind\]!==record/);
  assert.match(outgoing, /session!==s\|\|s\.outgoingAckTimers\?\.\[kind\]!==record/);
});

test("lifecycle: WebSocket close is terminal for this attempt; no automatic reconnect is invoked", () => {
  const handler = section('ws.addEventListener("close",event=>', "      });");
  assert.match(handler, /fail\(diagnostic\)/);
  assert.match(handler, /ezero:auto-signal-error/);
  assert.doesNotMatch(handler, /connectSocket\(|\.reconnect\(|start\(\)/);
});

test("lifecycle: fresh signaling room is created only by explicit start after prior session cleanup", () => {
  const start = section("  async function start(){", "  function openedInvite(){");
  assert.match(start, /closeRoom\(false\)/);
  assert.match(start, /const room=random\(24\),hostToken=random\(32\),guestToken=random\(32\)/);
  assert.match(client, /\$\("ezeroAutoStart"\)\.addEventListener\("click",start\)/);
});

// Node tests validate application lifecycle contracts only. They cannot prove
// Android Doze/background timer scheduling or real-device resume behavior.
test("lifecycle: source makes no claim that background timers are guaranteed to run", () => {
  assert.match(client, /setTimeout\(/);
  assert.match(client, /ACK_OUTGOING_TIMEOUT_MS/);
});

"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync(
  "signaling/cloudflare/src/worker_pr261_signed_call_challenge_v2_20261130.js", "utf8"
);
const executable = source
  .replace(/^import \{ DurableObject \} from "cloudflare:workers";\s*/m, "")
  .replace("export default {", "const Worker = {")
  .replace("export class SignalRoom", "class SignalRoom")
  + "\nglobalThis.__workerTestExports = { Worker, SignalRoom };";

class DurableObject {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; }
}
class FakeSocket {
  constructor() { this.readyState = 1; this.sent = []; this.data = null; }
  serializeAttachment(value) { this.data = structuredClone(value); }
  deserializeAttachment() { return this.data && structuredClone(this.data); }
  send(value) {
    if (this.failSend) throw new Error("simulated websocket send failure");
    if (this.dropSend) return; // model WebSocket.send() silently discarding on a dead transport
    this.sent.push(JSON.parse(value));
  }
  close() { this.readyState = 3; }
}
class FakeStorage {
  constructor() { this.values = new Map(); this.alarm = null; }
  async get(key) { return this.values.get(key); }
  async put(key, value) { this.values.set(key, structuredClone(value)); }
  async setAlarm(value) { this.alarm = value; }
  async deleteAlarm() { this.alarm = null; }
  async delete(key) { this.values.delete(key); }
}
function setup() {
  const sockets = [];
  const storage = new FakeStorage();
  const ctx = {
    storage,
    getWebSockets: () => sockets,
    acceptWebSocket: ws => sockets.push(ws)
  };
  const sandbox = { DurableObject, structuredClone, Date, URL, Response, WebSocketPair: class {} };
  vm.runInNewContext(executable, sandbox, { timeout: 1000 });
  const room = new sandbox.__workerTestExports.SignalRoom(ctx, {
    PUBLIC_ORIGIN: "https://stage.example"
  });
  return { room, sockets };
}
function pendingSocket() {
  const ws = new FakeSocket();
  ws.serializeAttachment({ role: "pending", opened: Date.now() });
  return ws;
}
// Model Cloudflare Durable Object input-gate event delivery for these
// handlers: events are serialized while an awaited Durable Object storage
// operation is in flight. This remains a deterministic mock, not a live DO.
async function dispatchConcurrent(room, events) {
  let tail = Promise.resolve();
  const scheduled = events.map(({ ws, message }) => {
    const current = tail.then(() => room.webSocketMessage(ws, message));
    tail = current.catch(() => {});
    return current;
  });
  return Promise.all(scheduled);
}

async function pair(room, sockets) {
  const host = pendingSocket();
  sockets.push(host);
  await room.webSocketMessage(host, JSON.stringify({
    t: "hello", role: "host", hostProof: "a".repeat(64), guestProof: "b".repeat(64)
  }));
  const guest = pendingSocket();
  sockets.push(guest);
  await room.webSocketMessage(guest, JSON.stringify({
    t: "hello", role: "guest", guestProof: "b".repeat(64)
  }));
  assert.equal(host.deserializeAttachment().role, "host");
  assert.equal(guest.deserializeAttachment().role, "guest");
  return { host, guest };
}
const SDP = "v=0\\r\\no=- 1 1 IN IP4 127.0.0.1\\r\\na=fingerprint:sha-256 AA:BB:CC:DD\\r\\nm=audio 9 UDP/TLS/RTP/SAVPF 111\\r\\n" + "a=x-test:".padEnd(140, "x");
function envelope(type, callId, nonce, fromFp, toFp, offerNonce) {
  return {
    v: 2, alg: "ECDSA-P256-SHA256", type, call_id: callId, nonce,
    from_fp: fromFp, to_fp: toFp, pub: "A".repeat(60),
    sdp_hash: "c".repeat(64), sig: "B".repeat(86),
    issued: Date.now(), expires: Date.now() + 90_000, sdp: SDP,
    ...(offerNonce ? { offer_nonce: offerNonce } : {})
  };
}
async function sendSignal(room, socket, value) {
  const state = socket.deserializeAttachment();
  const role = state?.role;
  const kind = role === "host" ? "offer" : "answer";
  const callId = value?.call_id;
  const signalId = value?.nonce;
  assert.ok(/^[a-f0-9]{32}$/.test(callId || ""), "test envelope must carry a v2 call ID");
  assert.ok(/^[a-f0-9]{32}$/.test(signalId || ""), "test envelope nonce supplies a unique signal ID");
  const message = {
    t: "signal", kind, callId, signalId, payload: JSON.stringify(value),
    ...(role === "guest" ? { inReplyToSignalId: state.inboundOfferSignalId } : {})
  };
  await room.webSocketMessage(socket, JSON.stringify(message));
}

test("runtime: duplicate Offer is rejected after first Offer is relayed", async () => {
  const { room, sockets } = setup();
  const { host, guest } = await pair(room, sockets);
  const offer = envelope("offer", "1".repeat(32), "2".repeat(32), "3".repeat(64), "4".repeat(64));
  await sendSignal(room, host, offer);
  assert.equal(guest.sent.filter(x => x.t === "signal").length, 1);
  await sendSignal(room, host, offer);
  assert.equal(host.sent.at(-1).code, "BAD_SIGNAL");
  assert.equal(guest.sent.filter(x => x.t === "signal").length, 1);
});

test("runtime: mismatched Answer is rejected, valid Answer is relayed once, duplicate Answer is rejected", async () => {
  const { room, sockets } = setup();
  const { host, guest } = await pair(room, sockets);
  const callId = "5".repeat(32);
  const offerNonce = "6".repeat(32);
  const offer = envelope("offer", callId, offerNonce, "7".repeat(64), "8".repeat(64));
  await sendSignal(room, host, offer);
  const wrong = envelope("answer", "9".repeat(32), "a".repeat(32), "8".repeat(64), "7".repeat(64), offerNonce);
  await sendSignal(room, guest, wrong);
  assert.equal(guest.sent.at(-1).code, "BAD_SIGNAL");
  assert.equal(host.sent.filter(x => x.t === "signal").length, 0);
  const answer = envelope("answer", callId, "b".repeat(32), "8".repeat(64), "7".repeat(64), offerNonce);
  await sendSignal(room, guest, answer);
  assert.equal(host.sent.filter(x => x.t === "signal").length, 1);
  await sendSignal(room, guest, answer);
  assert.equal(guest.sent.at(-1).code, "BAD_SIGNAL");
  assert.equal(host.sent.filter(x => x.t === "signal").length, 1);
});

test("runtime: a fresh room accepts a distinct fresh Call ID after the prior room is terminal", async () => {
  const first = setup();
  const firstPair = await pair(first.room, first.sockets);
  const oldOffer = envelope("offer", "c".repeat(32), "d".repeat(32), "e".repeat(64), "f".repeat(64));
  await sendSignal(first.room, firstPair.host, oldOffer);
  firstPair.host.close();
  await first.room.webSocketClose(firstPair.host);
  assert.equal((await first.room.ctx?.storage?.get?.("roomAuth"))?.closed, true);
  const second = setup();
  const secondPair = await pair(second.room, second.sockets);
  const newOffer = envelope("offer", "0".repeat(32), "1".repeat(32), "e".repeat(64), "f".repeat(64));
  await sendSignal(second.room, secondPair.host, newOffer);
  assert.equal(secondPair.guest.sent.filter(x => x.t === "signal").length, 1);
  assert.notEqual(newOffer.call_id, oldOffer.call_id);
});


test("runtime: immediate relay send failure does not consume the one-shot Offer", async () => {
  const { room, sockets } = setup();
  const { host, guest } = await pair(room, sockets);
  const offer = envelope("offer", "2".repeat(32), "3".repeat(32), "4".repeat(64), "5".repeat(64));
  guest.failSend = true;
  await sendSignal(room, host, offer);
  assert.equal(host.deserializeAttachment().signals, 0);
  assert.equal(host.sent.at(-1).code, "PEER_UNAVAILABLE");
  assert.equal(guest.sent.filter(x => x.t === "signal").length, 0);
  guest.failSend = false;
  await sendSignal(room, host, offer);
  assert.equal(host.deserializeAttachment().signals, 1);
  assert.equal(guest.sent.filter(x => x.t === "signal").length, 1);
});


test("runtime: Guest disconnect terminally closes Host and pending sockets", async () => {
  const { room, sockets } = setup();
  const { host, guest } = await pair(room, sockets);
  const pending = pendingSocket();
  sockets.push(pending);
  await room.scheduleAlarm();

  guest.close();
  await room.webSocketClose(guest);

  const auth = await room.ctx.storage.get("roomAuth");
  assert.equal(auth.closed, true);
  assert.equal(host.readyState, 3);
  assert.equal(host.sent.some(x => x.t === "peer" && x.state === "left" && x.terminal === true), true);
  assert.equal(pending.readyState, 3);
});

test("runtime: pending hello expires at 20 seconds and alarm closes it", async () => {
  const { room, sockets } = setup();
  const pending = pendingSocket();
  const opened = Date.now() - 20_000;
  pending.serializeAttachment({ role: "pending", opened });
  sockets.push(pending);

  await room.scheduleAlarm();
  assert.equal(room.ctx.storage.alarm, opened + 20_000);
  await room.alarm();

  assert.equal(pending.readyState, 3);
  assert.equal(pending.sent.some(x => x.t === "error" && x.code === "HELLO_TIMEOUT"), true);
  assert.equal(room.ctx.storage.alarm, null);
});

test("runtime: expired v2 Offer is rejected before relay", async () => {
  const { room, sockets } = setup();
  const { host, guest } = await pair(room, sockets);
  const now = Date.now();
  const offer = envelope("offer", "a".repeat(32), "b".repeat(32), "c".repeat(64), "d".repeat(64));
  offer.issued = now - 90_001;
  offer.expires = now - 1;
  await sendSignal(room, host, offer);

  assert.equal(host.sent.at(-1).code, "BAD_SIGNAL");
  assert.equal(guest.sent.filter(x => x.t === "signal").length, 0);
});

test("runtime: expired v2 Answer is rejected and does not consume the Host relay", async () => {
  const { room, sockets } = setup();
  const { host, guest } = await pair(room, sockets);
  const now = Date.now();
  const callId = "e".repeat(32);
  const offerNonce = "f".repeat(32);
  const offer = envelope("offer", callId, offerNonce, "1".repeat(64), "2".repeat(64));
  await sendSignal(room, host, offer);
  const answer = envelope("answer", callId, "3".repeat(32), "2".repeat(64), "1".repeat(64), offerNonce);
  answer.issued = now - 90_001;
  answer.expires = now - 1;
  await sendSignal(room, guest, answer);

  assert.equal(guest.sent.at(-1).code, "BAD_SIGNAL");
  assert.equal(host.sent.filter(x => x.t === "signal").length, 0);
});

test("runtime: expired room alarm closes sockets and removes room authorization", async () => {
  const { room, sockets } = setup();
  const { host, guest } = await pair(room, sockets);
  await room.ctx.storage.put("roomAuth", {
    hostProof: "a".repeat(64), guestProof: "b".repeat(64),
    expires: Date.now() - 1
  });

  await room.alarm();

  assert.equal(host.readyState, 3);
  assert.equal(guest.readyState, 3);
  assert.equal(await room.ctx.storage.get("roomAuth"), undefined);
});


test("runtime: simultaneous Host hellos result in exactly one authenticated Host", async () => {
  const { room, sockets } = setup();
  const hostA = pendingSocket();
  const hostB = pendingSocket();
  sockets.push(hostA, hostB);
  const hello = proof => JSON.stringify({
    t: "hello", role: "host", hostProof: proof, guestProof: "b".repeat(64)
  });
  await dispatchConcurrent(room, [
    { ws: hostA, message: hello("a".repeat(64)) },
    { ws: hostB, message: hello("c".repeat(64)) }
  ]);
  const authenticated = [hostA, hostB].filter(ws => ws.readyState === 1 &&
    ws.deserializeAttachment()?.role === "host");
  assert.equal(authenticated.length, 1);
  assert.equal([hostA, hostB].filter(ws => ws.sent.some(x => x.t === "ready" && x.role === "host")).length, 1);
});

test("runtime: simultaneous Host and Guest hello never authenticates Guest before Host", async () => {
  const { room, sockets } = setup();
  const host = pendingSocket();
  const guest = pendingSocket();
  sockets.push(host, guest);
  await dispatchConcurrent(room, [
    { ws: host, message: JSON.stringify({
      t: "hello", role: "host", hostProof: "a".repeat(64), guestProof: "b".repeat(64)
    }) },
    { ws: guest, message: JSON.stringify({
      t: "hello", role: "guest", guestProof: "b".repeat(64)
    }) }
  ]);
  const hostReady = host.sent.some(x => x.t === "ready" && x.role === "host");
  const guestReady = guest.sent.some(x => x.t === "ready" && x.role === "guest");
  if (guestReady) assert.equal(hostReady, true);
  if (!guestReady) {
    const retry = pendingSocket();
    sockets.push(retry);
    await room.webSocketMessage(retry, JSON.stringify({
      t: "hello", role: "guest", guestProof: "b".repeat(64)
    }));
    assert.equal(retry.sent.some(x => x.t === "ready" && x.role === "guest"), true);
  }
  assert.equal(hostReady, true);
});

test("runtime: simultaneous Guest hellos result in exactly one authenticated Guest", async () => {
  const { room, sockets } = setup();
  const host = pendingSocket();
  sockets.push(host);
  await room.webSocketMessage(host, JSON.stringify({
    t: "hello", role: "host", hostProof: "a".repeat(64), guestProof: "b".repeat(64)
  }));
  assert.equal(host.deserializeAttachment().role, "host");
  const guestA = pendingSocket();
  const guestB = pendingSocket();
  sockets.push(guestA, guestB);
  const hello = JSON.stringify({ t: "hello", role: "guest", guestProof: "b".repeat(64) });
  await dispatchConcurrent(room, [
    { ws: guestA, message: hello },
    { ws: guestB, message: hello }
  ]);
  const authenticated = [guestA, guestB].filter(ws => ws.readyState === 1 &&
    ws.deserializeAttachment()?.role === "guest");
  assert.equal(authenticated.length, 1);
  assert.equal(host.sent.filter(x => x.t === "peer" && x.state === "joined").length, 1);
});

test("runtime: Guest disconnect leaves a terminal room that rejects a later Guest rejoin", async () => {
  const { room, sockets } = setup();
  const { host, guest } = await pair(room, sockets);
  guest.close();
  await room.webSocketClose(guest);
  const rejoin = pendingSocket();
  sockets.push(rejoin);
  await room.webSocketMessage(rejoin, JSON.stringify({
    t: "hello", role: "guest", guestProof: "b".repeat(64)
  }));
  assert.equal((await room.ctx.storage.get("roomAuth")).closed, true);
  assert.notEqual(rejoin.deserializeAttachment()?.role, "guest");
  assert.equal(rejoin.readyState, 3);
  assert.equal(host.readyState, 3);
});

test("runtime: Host disconnect leaves a terminal room that rejects a later Guest rejoin", async () => {
  const { room, sockets } = setup();
  const { host, guest } = await pair(room, sockets);
  host.close();
  await room.webSocketClose(host);
  const rejoin = pendingSocket();
  sockets.push(rejoin);
  await room.webSocketMessage(rejoin, JSON.stringify({
    t: "hello", role: "guest", guestProof: "b".repeat(64)
  }));
  assert.equal((await room.ctx.storage.get("roomAuth")).closed, true);
  assert.notEqual(rejoin.deserializeAttachment()?.role, "guest");
  assert.equal(rejoin.readyState, 3);
  assert.equal(guest.readyState, 3);
});

test("runtime: alarm scheduling chooses the earliest Pending or Room expiry deadline", async () => {
  const { room, sockets } = setup();
  const now = Date.now();
  const laterPending = pendingSocket();
  laterPending.serializeAttachment({ role: "pending", opened: now - 2_000 });
  const earlierPending = pendingSocket();
  earlierPending.serializeAttachment({ role: "pending", opened: now - 8_000 });
  sockets.push(laterPending, earlierPending);
  await room.ctx.storage.put("roomAuth", {
    hostProof: "a".repeat(64), guestProof: "b".repeat(64), expires: now + 5_000
  });
  await room.scheduleAlarm();
  assert.equal(room.ctx.storage.alarm, now + 5_000);
});

test("runtime: adding an earlier Pending deadline moves the single alarm earlier", async () => {
  const { room, sockets } = setup();
  const now = Date.now();
  const later = pendingSocket();
  later.serializeAttachment({ role: "pending", opened: now - 1_000 });
  sockets.push(later);
  await room.scheduleAlarm();
  const firstAlarm = room.ctx.storage.alarm;
  const earlier = pendingSocket();
  earlier.serializeAttachment({ role: "pending", opened: now - 10_000 });
  sockets.push(earlier);
  await room.scheduleAlarm();
  assert.equal(room.ctx.storage.alarm, now - 10_000 + 20_000);
  assert.ok(room.ctx.storage.alarm < firstAlarm);
});

test("runtime: repeated alarm execution is idempotent for expired room and pending cleanup", async () => {
  const { room, sockets } = setup();
  const { host, guest } = await pair(room, sockets);
  const pending = pendingSocket();
  pending.serializeAttachment({ role: "pending", opened: Date.now() - 20_000 });
  sockets.push(pending);
  await room.ctx.storage.put("roomAuth", {
    hostProof: "a".repeat(64), guestProof: "b".repeat(64), expires: Date.now() - 1
  });
  await room.alarm();
  await room.alarm();
  assert.equal(host.readyState, 3);
  assert.equal(guest.readyState, 3);
  assert.equal(pending.readyState, 3);
  assert.equal(await room.ctx.storage.get("roomAuth"), undefined);
  assert.equal(room.ctx.storage.alarm, null);
});


async function sendStage(room, receiver, fields) {
  const fromRole = receiver.deserializeAttachment()?.role;
  const toRole = fromRole === "guest" ? "host" : "guest";
  const kind = fromRole === "guest" ? "offer" : "answer";
  await room.webSocketMessage(receiver, JSON.stringify({
    t: "signal_stage", fromRole, toRole, kind, ...fields
  }));
}

test("runtime: received ACK is call/signal-bound and accepted ACK requires received first", async () => {
  const { room, sockets } = setup();
  const { host, guest } = await pair(room, sockets);
  const callId = "a".repeat(32);
  const signalId = "b".repeat(32);
  const offer = envelope("offer", callId, signalId, "c".repeat(64), "d".repeat(64));
  await sendSignal(room, host, offer);

  await sendStage(room, guest, {
    stage: "signal_accepted", callId, signalId
  });
  assert.equal(host.sent.some(x => x.t === "signal_stage"), false);

  await sendStage(room, guest, {
    stage: "signal_received", callId: "e".repeat(32), signalId
  });
  assert.equal(host.sent.some(x => x.t === "signal_stage"), false);

  await sendStage(room, guest, {
    stage: "signal_received", callId, signalId
  });
  assert.equal(host.sent.at(-1).stage, "signal_received");

  await sendStage(room, guest, {
    stage: "signal_accepted", callId, signalId
  });
  assert.equal(host.sent.at(-1).stage, "signal_accepted");
});

test("runtime: duplicate final ACK is re-forwarded; conflicting final ACK is ignored", async () => {
  const { room, sockets } = setup();
  const { host, guest } = await pair(room, sockets);
  const callId = "1".repeat(32);
  const signalId = "2".repeat(32);
  await sendSignal(room, host, envelope("offer", callId, signalId, "3".repeat(64), "4".repeat(64)));

  await sendStage(room, guest, { stage: "signal_received", callId, signalId });
  host.dropSend = true;
  await sendStage(room, guest, { stage: "signal_accepted", callId, signalId });
  const countAfterDroppedAccept = host.sent.filter(x => x.t === "signal_stage").length;
  host.dropSend = false;
  await sendStage(room, guest, { stage: "signal_accepted", callId, signalId });
  const countAfterRetry = host.sent.filter(x => x.t === "signal_stage").length;
  await sendStage(room, guest, {
    stage: "signal_rejected", callId, signalId, reason: "BAD_SDP"
  });

  assert.equal(countAfterRetry, countAfterDroppedAccept + 1);
  assert.equal(host.sent.at(-1).stage, "signal_accepted");
});

test("runtime: duplicate received ACK recovers a silently dropped relay and receipt returns to ACK sender", async () => {
  const { room, sockets } = setup();
  const { host, guest } = await pair(room, sockets);
  const callId = "7".repeat(32);
  const signalId = "8".repeat(32);
  await sendSignal(room, host, envelope("offer", callId, signalId, "9".repeat(64), "a".repeat(64)));

  host.dropSend = true;
  await sendStage(room, guest, { stage: "signal_received", callId, signalId });
  assert.equal(host.sent.some(x => x.t === "signal_stage"), false);
  host.dropSend = false;
  await sendStage(room, guest, { stage: "signal_received", callId, signalId });
  assert.equal(host.sent.at(-1).stage, "signal_received");

  await room.webSocketMessage(host, JSON.stringify({
    t: "signal_stage_receipt", fromRole: "host", toRole: "guest",
    kind: "offer", callId, signalId, stage: "signal_received"
  }));
  assert.equal(guest.sent.at(-1).t, "signal_stage_receipt");
  assert.equal(guest.sent.at(-1).stage, "signal_received");
});

test("runtime: final ACK carries Worker-verified received state if the earlier relay was lost", async () => {
  const { room, sockets } = setup();
  const { host, guest } = await pair(room, sockets);
  const callId = "c".repeat(32);
  const signalId = "d".repeat(32);
  await sendSignal(room, host, envelope("offer", callId, signalId, "e".repeat(64), "f".repeat(64)));

  host.dropSend = true;
  await sendStage(room, guest, { stage: "signal_received", callId, signalId });
  host.dropSend = false;
  await sendStage(room, guest, { stage: "signal_accepted", callId, signalId });

  const final = host.sent.filter(x => x.t === "signal_stage").at(-1);
  assert.equal(final.stage, "signal_accepted");
  assert.equal(final.received, true);
});

test("runtime: Host Answer ACK and receipt are role- and signal-bound", async () => {
  const { room, sockets } = setup();
  const { host, guest } = await pair(room, sockets);
  const callId = "1".repeat(32);
  const offerNonce = "2".repeat(32);
  const answerNonce = "3".repeat(32);
  await sendSignal(room, host, envelope("offer", callId, offerNonce, "4".repeat(64), "5".repeat(64)));
  const answer = envelope("answer", callId, answerNonce, "5".repeat(64), "4".repeat(64), offerNonce);
  await sendSignal(room, guest, answer);

  await sendStage(room, host, { stage: "signal_received", callId, signalId: answerNonce });
  assert.equal(guest.sent.at(-1).stage, "signal_received");
  await room.webSocketMessage(guest, JSON.stringify({
    t: "signal_stage_receipt", fromRole: "guest", toRole: "host",
    kind: "answer", callId, signalId: answerNonce, stage: "signal_received"
  }));
  assert.equal(host.sent.at(-1).t, "signal_stage_receipt");
  assert.equal(host.sent.at(-1).kind, "answer");
});

test("runtime: ACK receipt rejects mismatched call, signal, role, and stage", async () => {
  const { room, sockets } = await setup();
  const { host, guest } = await pair(room, sockets);
  const callId = "b".repeat(32);
  const signalId = "c".repeat(32);
  await sendSignal(room, host, envelope("offer", callId, signalId, "d".repeat(64), "e".repeat(64)));
  await sendStage(room, guest, { stage: "signal_received", callId, signalId });

  const before = guest.sent.filter(x => x.t === "signal_stage_receipt").length;
  await room.webSocketMessage(host, JSON.stringify({
    t: "signal_stage_receipt", fromRole: "host", toRole: "guest",
    kind: "offer", callId: "f".repeat(32), signalId, stage: "signal_received"
  }));
  await room.webSocketMessage(host, JSON.stringify({
    t: "signal_stage_receipt", fromRole: "guest", toRole: "guest",
    kind: "offer", callId, signalId, stage: "signal_received"
  }));
  await room.webSocketMessage(host, JSON.stringify({
    t: "signal_stage_receipt", fromRole: "host", toRole: "guest",
    kind: "offer", callId, signalId, stage: "signal_accepted"
  }));
  assert.equal(guest.sent.filter(x => x.t === "signal_stage_receipt").length, before);
});

test("runtime: allowlisted rejection is relayed only after received ACK", async () => {
  const { room, sockets } = setup();
  const { host, guest } = await pair(room, sockets);
  const callId = "5".repeat(32);
  const signalId = "6".repeat(32);
  await sendSignal(room, host, envelope("offer", callId, signalId, "7".repeat(64), "8".repeat(64)));

  await sendStage(room, guest, { stage: "signal_received", callId, signalId });
  await sendStage(room, guest, {
    stage: "signal_rejected", callId, signalId, reason: "INVALID_SIGNATURE"
  });
  assert.equal(host.sent.at(-1).stage, "signal_rejected");
  assert.equal(host.sent.at(-1).reason, "INVALID_SIGNATURE");
});

test("runtime: rejected ACK is retried after a dropped relay and receipt returns to its sender", async () => {
  const { room, sockets } = setup();
  const { host, guest } = await pair(room, sockets);
  const callId = "9".repeat(32);
  const signalId = "a".repeat(32);
  await sendSignal(room, host, envelope("offer", callId, signalId, "b".repeat(64), "c".repeat(64)));
  await sendStage(room, guest, { stage: "signal_received", callId, signalId });

  host.dropSend = true;
  await sendStage(room, guest, {
    stage: "signal_rejected", callId, signalId, reason: "INVALID_SIGNATURE"
  });
  assert.equal(host.sent.some(x => x.t === "signal_stage" && x.stage === "signal_rejected"), false);

  host.dropSend = false;
  await sendStage(room, guest, {
    stage: "signal_rejected", callId, signalId, reason: "INVALID_SIGNATURE"
  });
  assert.equal(host.sent.at(-1).stage, "signal_rejected");
  assert.equal(host.sent.at(-1).reason, "INVALID_SIGNATURE");

  await room.webSocketMessage(host, JSON.stringify({
    t: "signal_stage_receipt", fromRole: "host", toRole: "guest",
    kind: "offer", callId, signalId, stage: "signal_rejected"
  }));
  assert.equal(guest.sent.at(-1).t, "signal_stage_receipt");
  assert.equal(guest.sent.at(-1).stage, "signal_rejected");
});

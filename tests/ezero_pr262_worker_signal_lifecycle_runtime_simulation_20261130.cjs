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
  await room.webSocketMessage(socket, JSON.stringify({
    t: "signal", payload: JSON.stringify(value)
  }));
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

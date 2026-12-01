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
  constructor() { this.readyState = 1; this.sent = []; this.data = null; this.closeCode = null; }
  serializeAttachment(value) { this.data = structuredClone(value); }
  deserializeAttachment() { return this.data && structuredClone(this.data); }
  send(value) { this.sent.push(JSON.parse(value)); }
  close(code = 1000, reason = "") { this.readyState = 3; this.closeCode = { code, reason }; }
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
  const env = { PUBLIC_ORIGIN: "https://stage.example" };
  const sandbox = { DurableObject, structuredClone, Date, URL, Response, WebSocketPair: class {} };
  vm.runInNewContext(executable, sandbox, { timeout: 1000 });
  const { SignalRoom } = sandbox.__workerTestExports;
  const room = new SignalRoom(ctx, env);
  return { room, sockets, storage };
}
function pendingSocket() {
  const ws = new FakeSocket();
  ws.serializeAttachment({ role: "pending", opened: Date.now() });
  return ws;
}
const hostProof = "a".repeat(64);
const guestProof = "b".repeat(64);
async function authenticatePair(room, sockets) {
  const host = pendingSocket();
  sockets.push(host);
  await room.webSocketMessage(host, JSON.stringify({
    t: "hello", role: "host", hostProof, guestProof
  }));
  const guest = pendingSocket();
  sockets.push(guest);
  await room.webSocketMessage(guest, JSON.stringify({
    t: "hello", role: "guest", guestProof
  }));
  assert.equal(host.deserializeAttachment().role, "host");
  assert.equal(guest.deserializeAttachment().role, "guest");
  return { host, guest };
}

test("runtime: Guest disconnect persists terminal marker and closes Host", async () => {
  const { room, sockets, storage } = setup();
  const { host, guest } = await authenticatePair(room, sockets);
  guest.close(1000, "test-disconnect");
  await room.webSocketClose(guest);
  assert.equal((await storage.get("roomAuth")).closed, true);
  assert.equal(host.readyState, 3);
});

test("runtime: Host disconnect persists terminal marker before closing Guest", async () => {
  const { room, sockets, storage } = setup();
  const { host, guest } = await authenticatePair(room, sockets);
  host.close(1000, "test-disconnect");
  await room.webSocketClose(host);
  assert.equal((await storage.get("roomAuth")).closed, true);
  assert.equal(guest.readyState, 3);
});

test("runtime: stale Host cannot reclaim terminal room", async () => {
  const { room, sockets, storage } = setup();
  const { host } = await authenticatePair(room, sockets);
  host.close(1000, "test-disconnect");
  await room.webSocketClose(host);
  assert.equal((await storage.get("roomAuth")).closed, true);
  const staleHost = pendingSocket();
  sockets.push(staleHost);
  await room.webSocketMessage(staleHost, JSON.stringify({
    t: "hello", role: "host", hostProof, guestProof
  }));
  assert.equal(staleHost.readyState, 3);
  assert.equal(staleHost.deserializeAttachment().role, "pending");
});

test("runtime: Guest cannot join terminal room after Host disconnect", async () => {
  const { room, sockets, storage } = setup();
  const { host } = await authenticatePair(room, sockets);
  host.close(1000, "test-disconnect");
  await room.webSocketClose(host);
  assert.equal((await storage.get("roomAuth")).closed, true);
  const staleGuest = pendingSocket();
  sockets.push(staleGuest);
  await room.webSocketMessage(staleGuest, JSON.stringify({
    t: "hello", role: "guest", guestProof
  }));
  assert.equal(staleGuest.readyState, 3);
  assert.equal(staleGuest.deserializeAttachment().role, "pending");
});

test("runtime: simultaneous stale Host and Guest rejoin attempts are both rejected", async () => {
  const { room, sockets, storage } = setup();
  const { host } = await authenticatePair(room, sockets);
  host.close(1000, "test-disconnect");
  await room.webSocketClose(host);
  assert.equal((await storage.get("roomAuth")).closed, true);
  const staleHost = pendingSocket();
  const staleGuest = pendingSocket();
  sockets.push(staleHost, staleGuest);
  await Promise.all([
    room.webSocketMessage(staleHost, JSON.stringify({
      t: "hello", role: "host", hostProof, guestProof
    })),
    room.webSocketMessage(staleGuest, JSON.stringify({
      t: "hello", role: "guest", guestProof
    }))
  ]);
  assert.equal(staleHost.readyState, 3);
  assert.equal(staleGuest.readyState, 3);
});

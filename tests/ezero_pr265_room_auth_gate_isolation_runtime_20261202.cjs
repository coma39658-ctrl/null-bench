"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync(
  "signaling/cloudflare/src/worker_pr261_signed_call_challenge_v2_20261130.js", "utf8"
);
const originalProofComparator = `const sameProof = (a,b) => {
  if(!PROOF.test(a || "") || !PROOF.test(b || "")) return false;
  let xor=0;
  for(let i=0;i<a.length;i++) xor|=a.charCodeAt(i)^b.charCodeAt(i);
  return xor===0;
};`;
const testOnlyComparator = "const sameProof = (a,b) => PROOF.test(a || '') && PROOF.test(b || '');";

class DurableObject {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; }
}
class FakeSocket {
  constructor() { this.readyState = 1; this.sent = []; this.data = null; }
  serializeAttachment(value) { this.data = structuredClone(value); }
  deserializeAttachment() { return this.data && structuredClone(this.data); }
  send(value) { this.sent.push(JSON.parse(value)); }
  close() { this.readyState = 3; }
}
class FakeStorage {
  constructor() { this.values = new Map(); }
  async get(key) { return this.values.get(key); }
  async put(key, value) { this.values.set(key, structuredClone(value)); }
  async setAlarm() {}
  async deleteAlarm() {}
}
function loadRoom(testOnlyBypass) {
  let executable = source
    .replace(/^import \{ DurableObject \} from "cloudflare:workers";\s*/m, "")
    .replace("export default {", "const Worker = {")
    .replace("export class SignalRoom", "class SignalRoom");
  if (testOnlyBypass) {
    assert.ok(executable.includes(originalProofComparator), "expected exact comparator must exist");
    executable = executable.replace(originalProofComparator, testOnlyComparator);
  }
  executable += "\nglobalThis.__testExports = { Worker, SignalRoom };";
  const sandbox = { DurableObject, structuredClone, Date, URL, Response };
  vm.runInNewContext(executable, sandbox, { timeout: 1000 });
  const sockets = [];
  const storage = new FakeStorage();
  const ctx = {
    storage,
    getWebSockets: () => sockets,
    acceptWebSocket: ws => sockets.push(ws)
  };
  const room = new sandbox.__testExports.SignalRoom(ctx, {
    PUBLIC_ORIGIN: "https://stage.example"
  });
  return { room, sockets, storage };
}
function pending() {
  const ws = new FakeSocket();
  ws.serializeAttachment({ role: "pending", opened: Date.now() });
  return ws;
}
async function hostHello(room, sockets) {
  const host = pending();
  sockets.push(host);
  await room.webSocketMessage(host, JSON.stringify({
    t: "hello", role: "host", hostProof: "a".repeat(64), guestProof: "b".repeat(64)
  }));
  return host;
}
async function guestHello(room, sockets, proof) {
  const guest = pending();
  sockets.push(guest);
  await room.webSocketMessage(guest, JSON.stringify({
    t: "hello", role: "guest", guestProof: proof
  }));
  return guest;
}

test("baseline: mismatched Guest proof is rejected by the unmodified Worker", async () => {
  const { room, sockets } = loadRoom(false);
  const host = await hostHello(room, sockets);
  assert.equal(host.deserializeAttachment().role, "host");
  const guest = await guestHello(room, sockets, "c".repeat(64));
  assert.equal(guest.readyState, 3);
  assert.notEqual(guest.deserializeAttachment()?.role, "guest");
  assert.equal(host.sent.some(x => x.t === "peer" && x.state === "joined"), false);
});

test("isolated experiment: proof-equality gate alone is bypassed in the in-memory test copy", async () => {
  const { room, sockets } = loadRoom(true);
  const host = await hostHello(room, sockets);
  assert.equal(host.deserializeAttachment().role, "host");
  const guest = await guestHello(room, sockets, "c".repeat(64));
  assert.equal(guest.readyState, 1);
  assert.equal(guest.deserializeAttachment().role, "guest");
  assert.equal(host.sent.some(x => x.t === "peer" && x.state === "joined"), true);
});

test("isolated experiment: proof format, one-Host/one-Guest, and SDP structure gates remain active", async () => {
  const { room, sockets } = loadRoom(true);
  const host = await hostHello(room, sockets);
  const guest = await guestHello(room, sockets, "c".repeat(64));
  assert.equal(guest.deserializeAttachment().role, "guest");

  const secondGuest = await guestHello(room, sockets, "d".repeat(64));
  assert.equal(secondGuest.readyState, 3);

  const badFormatGuest = pending();
  sockets.push(badFormatGuest);
  await room.webSocketMessage(badFormatGuest, JSON.stringify({
    t: "hello", role: "guest", guestProof: "not-a-64-hex-proof"
  }));
  assert.equal(badFormatGuest.readyState, 3);

  const malformed = {
    v: 2, alg: "ECDSA-P256-SHA256", type: "offer",
    call_id: "1".repeat(32), nonce: "2".repeat(32),
    from_fp: "3".repeat(64), to_fp: "4".repeat(64),
    pub: "A".repeat(60), sdp_hash: "5".repeat(64), sig: "B".repeat(86),
    issued: Date.now(), expires: Date.now() + 60000, sdp: "not-an-sdp"
  };
  await room.webSocketMessage(host, JSON.stringify({
    t: "signal", payload: JSON.stringify(malformed)
  }));
  assert.equal(host.sent.at(-1).code, "BAD_SIGNAL");
  assert.equal(guest.sent.some(x => x.t === "signal"), false);
});

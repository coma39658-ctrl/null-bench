import { env } from "cloudflare:workers";
import {
  evictDurableObject,
  runDurableObjectAlarm,
  runInDurableObject,
} from "cloudflare:test";
import { describe, expect, it } from "vitest";


const ORIGIN = "https://ezero-saved-friend-inbox-pr261-staging.onrender.com";

async function openPendingSocket(stub) {
  const room = crypto.randomUUID().replaceAll("-", "").slice(0, 32);
  const response = await stub.fetch(new Request(`https://room.test/v1/rooms/${room}`, {
    headers: { Origin: ORIGIN, Upgrade: "websocket" },
  }));
  if (response.status !== 101 || !response.webSocket) {
    throw new Error(`Expected WebSocket upgrade, received HTTP ${response.status}`);
  }
  const socket = response.webSocket;
  socket.accept();
  return socket;
}

function waitForMessage(socket, predicate) {
  return new Promise((resolve, reject) => {
    const onMessage = (event) => {
      let parsed;
      try { parsed = JSON.parse(event.data); } catch (_) { return; }
      if (!predicate(parsed)) return;
      socket.removeEventListener("message", onMessage);
      resolve(parsed);
    };
    socket.addEventListener("message", onMessage);
    if (socket.readyState !== 1) reject(new Error("WebSocket closed before expected message"));
  });
}

function waitForClose(socket) {
  return new Promise((resolve) => {
    if (socket.readyState === 3) return resolve({ code: 1006 });
    socket.addEventListener("close", (event) => resolve(event), { once: true });
  });
}

function helloHostJson() {
  return JSON.stringify({
    t: "hello", role: "host",
    hostProof: "a".repeat(64), guestProof: "b".repeat(64),
  });
}

function makeStub(label) {
  const id = env.ROOMS.idFromName(`pr262-workerd-${label}-${crypto.randomUUID()}`);
  return env.ROOMS.get(id);
}

async function installSockets(stub, count, roles = []) {
  await runInDurableObject(stub, (instance) => {
    const sockets = Array.from({ length: count }, (_, index) => ({
      readyState: 1,
      data: null,
      sent: [],
      serializeAttachment(value) { this.data = structuredClone(value); },
      deserializeAttachment() { return this.data && structuredClone(this.data); },
      send(value) { this.sent.push(JSON.parse(value)); return true; },
      close() { this.readyState = 3; },
    }));
    sockets.forEach((socket, index) => {
      socket.serializeAttachment(roles[index] || {
        role: "pending",
        opened: Date.now(),
      });
    });
    instance.__pr262TestSockets = sockets;
    instance.members = function () {
      return this.__pr262TestSockets.filter((socket) => socket.readyState === 1);
    };
    return true;
  });
}

function helloHost(hostProof, guestProof) {
  return JSON.stringify({
    t: "hello", role: "host", hostProof, guestProof,
  });
}

function helloGuest(guestProof) {
  return JSON.stringify({ t: "hello", role: "guest", guestProof });
}

describe("PR262 Durable Object — Cloudflare workerd runtime", () => {
  it("serializes simultaneous Host authentication: exactly one Host wins", async () => {
    const stub = makeStub("host-race");
    await installSockets(stub, 2);

    await Promise.all([
      runInDurableObject(stub, (instance) =>
        instance.webSocketMessage(
          instance.__pr262TestSockets[0],
          helloHost("a".repeat(64), "b".repeat(64)),
        )),
      runInDurableObject(stub, (instance) =>
        instance.webSocketMessage(
          instance.__pr262TestSockets[1],
          helloHost("c".repeat(64), "d".repeat(64)),
        )),
    ]);

    const result = await runInDurableObject(stub, (instance) =>
      instance.__pr262TestSockets.map((socket) => ({
        role: socket.deserializeAttachment()?.role,
        ready: socket.readyState === 1,
        hostReady: socket.sent.some((message) =>
          message.t === "ready" && message.role === "host"),
      })),
    );
    expect(result.filter((socket) => socket.role === "host" && socket.ready)).toHaveLength(1);
    expect(result.filter((socket) => socket.hostReady)).toHaveLength(1);
  });

  it("serializes simultaneous Guest authentication: exactly one Guest joins", async () => {
    const stub = makeStub("guest-race");
    await installSockets(stub, 3, [
      { role: "host", hostProof: "a".repeat(64), guestProof: "b".repeat(64),
        expires: Date.now() + 600_000, signals: 0 },
      { role: "pending", opened: Date.now() },
      { role: "pending", opened: Date.now() },
    ]);
    await runInDurableObject(stub, async (_instance, state) => {
      await state.storage.put("roomAuth", {
        hostProof: "a".repeat(64), guestProof: "b".repeat(64),
        expires: Date.now() + 600_000,
      });
    });

    await Promise.all([
      runInDurableObject(stub, (instance) =>
        instance.webSocketMessage(instance.__pr262TestSockets[1], helloGuest("b".repeat(64)))),
      runInDurableObject(stub, (instance) =>
        instance.webSocketMessage(instance.__pr262TestSockets[2], helloGuest("b".repeat(64)))),
    ]);

    const result = await runInDurableObject(stub, (instance) =>
      instance.__pr262TestSockets.map((socket) => ({
        role: socket.deserializeAttachment()?.role,
        joined: socket.sent.some((message) =>
          message.t === "ready" && message.role === "guest"),
      })),
    );
    expect(result.filter((socket) => socket.role === "guest")).toHaveLength(1);
    expect(result.filter((socket) => socket.joined)).toHaveLength(1);
  });

  it("runs the real DO alarm to expire a pending hello without waiting 20 seconds", async () => {
    const stub = makeStub("pending-alarm");
    await installSockets(stub, 1);
    await runInDurableObject(stub, async (instance) => {
      const socket = instance.__pr262TestSockets[0];
      socket.serializeAttachment({ role: "pending", opened: Date.now() });
      await instance.scheduleAlarm();
      const scheduled = await instance.ctx.storage.getAlarm();
      if (scheduled === null) throw new Error("Expected a scheduled Pending alarm");
      socket.serializeAttachment({ role: "pending", opened: Date.now() - 20_001 });
    });

    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const result = await runInDurableObject(stub, (instance) => ({
      readyState: instance.__pr262TestSockets[0].readyState,
      timedOut: instance.__pr262TestSockets[0].sent.some((message) =>
        message.t === "error" && message.code === "HELLO_TIMEOUT"),
    }));
    expect(result.readyState).toBe(3);
    expect(result.timedOut).toBe(true);
  });

  it("runs the real DO alarm to remove expired room authorization", async () => {
    const stub = makeStub("room-expiry");
    await runInDurableObject(stub, async (_instance, state) => {
      await state.storage.put("roomAuth", {
        hostProof: "a".repeat(64), guestProof: "b".repeat(64),
        expires: Date.now() + 60_000,
      });
      await state.storage.setAlarm(Date.now() + 60_000);
      const scheduled = await state.storage.getAlarm();
      if (scheduled === null) throw new Error("Expected a scheduled room-expiry alarm");
      await state.storage.put("roomAuth", {
        hostProof: "a".repeat(64), guestProof: "b".repeat(64),
        expires: Date.now() - 1,
      });
    });

    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const auth = await runInDurableObject(stub, (_instance, state) =>
      state.storage.get("roomAuth"));
    expect(auth).toBeUndefined();
    expect(await runDurableObjectAlarm(stub)).toBe(false);
  });

  it("preserves room authorization across a real workerd Durable Object eviction", async () => {
    const stub = makeStub("eviction");
    const expected = {
      hostProof: "a".repeat(64),
      guestProof: "b".repeat(64),
      expires: Date.now() + 600_000,
    };
    await runInDurableObject(stub, (_instance, state) =>
      state.storage.put("roomAuth", expected));

    await evictDurableObject(stub);

    const actual = await runInDurableObject(stub, (_instance, state) =>
      state.storage.get("roomAuth"));
    expect(actual).toEqual(expected);
  });
});

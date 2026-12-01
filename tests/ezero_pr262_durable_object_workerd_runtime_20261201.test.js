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


async function openPendingSocketInRoom(stub, room) {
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

function newRoomId() {
  return crypto.randomUUID().replaceAll("-", "").slice(0, 32);
}

function waitForReady(socket, role) {
  return waitForMessage(socket, (message) => message.t === "ready" && message.role === role);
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

  it("fails closed when roomAuth persistence fails during Host authentication", async () => {
    const stub = makeStub("storage-put-failure");
    const socket = await openPendingSocket(stub);
    const closed = waitForClose(socket);

    await runInDurableObject(stub, (_instance, state) => {
      const storage = state.storage;
      const originalPut = storage.put.bind(storage);
      Object.defineProperty(storage, "put", {
        configurable: true,
        value: async (key, value) => {
          if (key === "roomAuth") throw new Error("injected storage write failure");
          return originalPut(key, value);
        },
      });
    });

    socket.send(helloHostJson());
    const event = await closed;
    expect(event.code).toBe(1011);
    const auth = await runInDurableObject(stub, (_instance, state) =>
      state.storage.get("roomAuth"));
    expect(auth).toBeUndefined();
  });

  it("fails closed when roomAuth read fails during Guest authentication", async () => {
    const stub = makeStub("storage-get-failure");
    const host = await openPendingSocket(stub);
    const hostReady = waitForMessage(host, (message) =>
      message.t === "ready" && message.role === "host");
    host.send(helloHostJson());
    await hostReady;

    const guest = await openPendingSocket(stub);
    const guestClosed = waitForClose(guest);
    await runInDurableObject(stub, (_instance, state) => {
      const storage = state.storage;
      Object.defineProperty(storage, "get", {
        configurable: true,
        value: async () => { throw new Error("injected storage read failure"); },
      });
    });

    guest.send(helloGuest("b".repeat(64)));
    const event = await guestClosed;
    expect(event.code).toBe(1011);
    const guestCount = await runInDurableObject(stub, (instance) =>
      instance.ctx.getWebSockets().filter((ws) =>
        ws.deserializeAttachment()?.role === "guest").length);
    expect(guestCount).toBe(0);
    host.close(1000, "test-cleanup");
  });

  it("returns unavailable and closes the pending socket when alarm scheduling fails", async () => {
    const stub = makeStub("alarm-schedule-failure");
    await runInDurableObject(stub, (_instance, state) => {
      const storage = state.storage;
      Object.defineProperty(storage, "setAlarm", {
        configurable: true,
        value: async () => { throw new Error("injected alarm scheduling failure"); },
      });
    });

    const room = crypto.randomUUID().replaceAll("-", "").slice(0, 32);
    const response = await stub.fetch(new Request(`https://room.test/v1/rooms/${room}`, {
      headers: { Origin: ORIGIN, Upgrade: "websocket" },
    }));
    expect(response.status).toBe(503);
    expect(response.webSocket).toBeNull();
    const alarm = await runInDurableObject(stub, (_instance, state) =>
      state.storage.getAlarm());
    expect(alarm).toBeNull();
  });

  it("hibernates an authenticated WebSocket across workerd eviction and resumes ping/pong", async () => {
    const stub = makeStub("websocket-hibernation");
    const socket = await openPendingSocket(stub);
    const ready = waitForMessage(socket, (message) =>
      message.t === "ready" && message.role === "host");
    socket.send(helloHostJson());
    await ready;

    const before = await runInDurableObject(stub, (instance) =>
      instance.ctx.getWebSockets().map((ws) => ws.deserializeAttachment()?.role));
    expect(before).toContain("host");

    await evictDurableObject(stub, { webSockets: "hibernate" });

    const after = await runInDurableObject(stub, (instance) =>
      instance.ctx.getWebSockets().map((ws) => ws.deserializeAttachment()?.role));
    expect(after).toContain("host");

    const pong = waitForMessage(socket, (message) => message.t === "pong");
    socket.send(JSON.stringify({ t: "ping" }));
    expect((await pong).t).toBe("pong");
    socket.close(1000, "test-cleanup");
  });


  it("authenticates simultaneous real Host WebSockets with exactly one winner", async () => {
    const stub = makeStub("real-host-race");
    const room = newRoomId();
    const [first, second] = await Promise.all([
      openPendingSocketInRoom(stub, room),
      openPendingSocketInRoom(stub, room),
    ]);
    const firstReady = waitForReady(first, "host");
    const secondReady = waitForReady(second, "host");
    const firstClosed = waitForClose(first);
    const secondClosed = waitForClose(second);

    first.send(helloHostJson());
    second.send(JSON.stringify({
      t: "hello", role: "host",
      hostProof: "c".repeat(64), guestProof: "d".repeat(64),
    }));

    const outcomes = await Promise.all([
      Promise.race([firstReady.then(() => "ready"), firstClosed.then(() => "closed")]),
      Promise.race([secondReady.then(() => "ready"), secondClosed.then(() => "closed")]),
    ]);
    expect(outcomes.filter((value) => value === "ready")).toHaveLength(1);
    expect(outcomes.filter((value) => value === "closed")).toHaveLength(1);
    first.close(1000, "test-cleanup");
    second.close(1000, "test-cleanup");
  });

  it("authenticates simultaneous real Guest WebSockets with exactly one winner", async () => {
    const stub = makeStub("real-guest-race");
    const room = newRoomId();
    const host = await openPendingSocketInRoom(stub, room);
    const hostReady = waitForReady(host, "host");
    host.send(helloHostJson());
    await hostReady;

    const [guestA, guestB] = await Promise.all([
      openPendingSocketInRoom(stub, room),
      openPendingSocketInRoom(stub, room),
    ]);
    const readyA = waitForReady(guestA, "guest");
    const readyB = waitForReady(guestB, "guest");
    const closedA = waitForClose(guestA);
    const closedB = waitForClose(guestB);

    guestA.send(helloGuest("b".repeat(64)));
    guestB.send(helloGuest("b".repeat(64)));

    const outcomes = await Promise.all([
      Promise.race([readyA.then(() => "ready"), closedA.then(() => "closed")]),
      Promise.race([readyB.then(() => "ready"), closedB.then(() => "closed")]),
    ]);
    expect(outcomes.filter((value) => value === "ready")).toHaveLength(1);
    expect(outcomes.filter((value) => value === "closed")).toHaveLength(1);

    const stored = await runInDurableObject(stub, (_instance, state) =>
      state.storage.get("roomAuth"));
    expect(stored?.closed).not.toBe(true);
    host.close(1000, "test-cleanup");
    guestA.close(1000, "test-cleanup");
    guestB.close(1000, "test-cleanup");
  });

  it("terminally rejects a real Guest reconnect after Guest disconnect", async () => {
    const stub = makeStub("real-guest-reconnect");
    const room = newRoomId();
    const host = await openPendingSocketInRoom(stub, room);
    const hostReady = waitForReady(host, "host");
    host.send(helloHostJson());
    await hostReady;

    const guest = await openPendingSocketInRoom(stub, room);
    const guestReady = waitForReady(guest, "guest");
    const peerLeft = waitForMessage(host, (message) =>
      message.t === "peer" && message.state === "left" && message.terminal === true);
    const hostClosed = waitForClose(host);
    guest.send(helloGuest("b".repeat(64)));
    await guestReady;
    guest.close(1000, "simulate-disconnect");
    await peerLeft;
    const hostCloseEvent = await hostClosed;
    expect(hostCloseEvent.code).toBe(1000);

    const auth = await runInDurableObject(stub, (_instance, state) =>
      state.storage.get("roomAuth"));
    expect(auth?.closed).toBe(true);

    const reconnect = await openPendingSocketInRoom(stub, room);
    const reconnectClosed = waitForClose(reconnect);
    reconnect.send(helloGuest("b".repeat(64)));
    const reconnectEvent = await reconnectClosed;
    expect(reconnectEvent.code).toBe(1008);
  });


  it("serializes concurrent alarm updates so a stale empty snapshot cannot delete a pending deadline", async () => {
    const stub = makeStub("alarm-update-race");
    let releaseFirstGet;
    let markFirstGetStarted;
    const firstGetStarted = new Promise((resolve) => { markFirstGetStarted = resolve; });
    const firstGetGate = new Promise((resolve) => { releaseFirstGet = resolve; });

    await runInDurableObject(stub, async (instance, state) => {
      const liveSockets = [];
      const pendingSocket = {
        readyState: 1,
        data: { role: "pending", opened: Date.now() },
        deserializeAttachment() { return this.data; },
      };
      instance.members = () => liveSockets;
      const storage = state.storage;
      const originalGet = storage.get.bind(storage);
      let holdFirstRoomRead = true;
      Object.defineProperty(storage, "get", {
        configurable: true,
        value: async (key) => {
          if (key === "roomAuth" && holdFirstRoomRead) {
            holdFirstRoomRead = false;
            markFirstGetStarted();
            await firstGetGate;
          }
          return originalGet(key);
        },
      });

      const staleEmptyUpdate = instance.scheduleAlarm();
      await firstGetStarted;
      liveSockets.push(pendingSocket);
      const pendingUpdate = instance.scheduleAlarm();
      releaseFirstGet();
      await Promise.all([staleEmptyUpdate, pendingUpdate]);
    });

    const alarm = await runInDurableObject(stub, (_instance, state) =>
      state.storage.getAlarm());
    expect(alarm).not.toBeNull();
    expect(alarm).toBeGreaterThan(Date.now());
  });

  it("closes a Guest reconnect that races with the prior Guest disconnect cleanup", async () => {
    const stub = makeStub("guest-disconnect-reconnect-race");
    const hostProof = "a".repeat(64);
    const guestProof = "b".repeat(64);
    await installSockets(stub, 3, [
      { role: "host", hostProof, guestProof, expires: Date.now() + 600_000, signals: 0 },
      { role: "guest", expires: Date.now() + 600_000, signals: 0 },
      { role: "pending", opened: Date.now() },
    ]);
    await runInDurableObject(stub, async (_instance, state) => {
      await state.storage.put("roomAuth", {
        hostProof, guestProof, expires: Date.now() + 600_000,
      });
    });

    await runInDurableObject(stub, async (instance, state) => {
      const [host, disconnectedGuest, reconnect] = instance.__pr262TestSockets;
      // The close event is delivered after the old Guest is no longer active.
      disconnectedGuest.readyState = 3;

      let releaseDisconnectRead;
      let markDisconnectReadStarted;
      const disconnectReadStarted = new Promise((resolve) => {
        markDisconnectReadStarted = resolve;
      });
      const disconnectReadGate = new Promise((resolve) => {
        releaseDisconnectRead = resolve;
      });
      const storage = state.storage;
      const originalGet = storage.get.bind(storage);
      let holdNextRoomRead = true;
      Object.defineProperty(storage, "get", {
        configurable: true,
        value: async (key) => {
          if (key === "roomAuth" && holdNextRoomRead) {
            holdNextRoomRead = false;
            markDisconnectReadStarted();
            await disconnectReadGate;
          }
          return originalGet(key);
        },
      });

      const disconnectCleanup = instance.webSocketClose(disconnectedGuest);
      await disconnectReadStarted;

      // Force the reconnect's authorization read to complete before the
      // disconnect handler persists the terminal marker.
      await instance.webSocketMessage(reconnect, helloGuest(guestProof));
      expect(reconnect.sent.some((message) =>
        message.t === "ready" && message.role === "guest")).toBe(true);

      releaseDisconnectRead();
      await disconnectCleanup;

      expect(host.readyState).toBe(3);
      expect(reconnect.readyState).toBe(3);
      const auth = await originalGet("roomAuth");
      expect(auth?.closed).toBe(true);
      expect(instance.members().filter((socket) =>
        socket.deserializeAttachment()?.role === "guest")).toHaveLength(0);
    });
  });;


});

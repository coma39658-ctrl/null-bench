"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync("js/ezero_trusted_stage_signaling_v0_1.js", "utf8");

function makeBrowser() {
  const windowListeners = Object.create(null);
  const documentListeners = Object.create(null);
  const timers = new Map();
  let nextTimer = 1;
  const sockets = [];
  const elements = Object.create(null);
  const makeElement = id => elements[id] ||= {
    id, hidden: false, disabled: false, checked: false, value: "",
    dataset: {}, textContent: "", listeners: Object.create(null),
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    click() { for (const fn of this.listeners.click || []) fn({ type: "click" }); }
  };
  const ids = [
    "ezeroAutoPilot","ezeroAutoStatus","ezeroAutoShare","ezeroAutoStart",
    "ezeroAutoAccept","ezeroAutoDecline","ezeroAutoIncoming","ezeroAutoStun",
    "enableStun","language","hangup","createOffer","localSignal","remoteSignal"
  ];
  ids.forEach(makeElement);
  makeElement("ezeroAutoPilot");
  const modeRadio = { value: "audio", checked: true, dispatchEvent() {} };
  const document = {
    documentElement: { lang: "ur" },
    getElementById: makeElement,
    querySelectorAll() { return []; },
    querySelector(selector) {
      if (selector.includes('input[name="mode"]')) return modeRadio;
      return null;
    },
    addEventListener(type, fn) { (documentListeners[type] ||= []).push(fn); },
    dispatchEvent(event) {
      for (const fn of documentListeners[event.type] || []) fn(event);
      return true;
    }
  };
  class FakeWebSocket {
    static OPEN = 1;
    constructor(url) {
      this.url = url; this.readyState = 0; this.listeners = Object.create(null);
      this.sent = []; this.closeCalls = [];
      sockets.push(this);
    }
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
    emit(type, event = {}) { for (const fn of this.listeners[type] || []) fn(event); }
    send(value) { this.sent.push(value); }
    open() { this.readyState = 1; this.emit("open"); }
    message(value) { this.emit("message", { data: JSON.stringify(value) }); }
    remoteClose(code = 1006, reason = "") {
      this.readyState = 3; this.emit("close", { code, reason });
    }
    close(code = 1000, reason = "") {
      this.closeCalls.push({ code, reason }); this.readyState = 3;
      this.emit("close", { code, reason });
    }
  }
  const window = {
    EZERO_AUTO_SIGNALING_CONFIG: { enabled: true, websocketOrigin: "wss://signal.example.test" },
    EZERO_PEER_PROFILE_TRANSPORT: { connected: () => false },
    addEventListener(type, fn) { (windowListeners[type] ||= []).push(fn); },
    dispatch(type, event = {}) { for (const fn of windowListeners[type] || []) fn(event); }
  };
  const context = {
    window, document, WebSocket: FakeWebSocket,
    location: { href: "https://app.example.test/connect.html", origin: "https://app.example.test",
      pathname: "/connect.html", hash: "" },
    history: { replaceState() {} },
    URL, URLSearchParams, TextEncoder,
    crypto: {
      getRandomValues(array) { array.fill(7); return array; },
      subtle: { async digest() { return new Uint8Array(32).buffer; } }
    },
    btoa(value) { return Buffer.from(value, "binary").toString("base64"); },
    CustomEvent: class { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } },
    Event: class { constructor(type) { this.type = type; } },
    setTimeout(fn, delay) { const id = nextTimer++; timers.set(id, { fn, delay }); return id; },
    clearTimeout(id) { timers.delete(id); },
    console, Buffer, Date, Math, Promise, Object, Array, String, Number, RegExp, Error, JSON
  };
  vm.runInNewContext(source, context, { filename: "ezero_trusted_stage_signaling_v0_1.js" });
  return { window, document, elements, sockets, timers };
}

async function startAndReady(browser) {
  browser.elements.ezeroAutoStart.click();
  await Promise.resolve();
  const ws = browser.sockets.at(-1);
  assert.ok(ws, "explicit Start should create a WebSocket");
  ws.open();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(ws.sent.some(packet => JSON.parse(packet).t === "hello"), "socket should send hello");
  ws.message({ t: "ready", role: "host", expires: Date.now() + 60_000 });
  await new Promise(resolve => setImmediate(resolve));
  return ws;
}

test("browser simulation: pagehide closes the active one-shot socket and clears timers", async () => {
  const browser = makeBrowser();
  const ws = await startAndReady(browser);
  assert.equal(ws.readyState, 1);
  browser.window.dispatch("pagehide");
  assert.equal(ws.readyState, 3);
  assert.deepEqual(ws.closeCalls[0], { code: 1000, reason: "finished" });
  assert.equal(browser.timers.size, 0);
});

test("browser simulation: pageshow does not silently reconnect; a new user tap creates the next room", async () => {
  const browser = makeBrowser();
  const first = await startAndReady(browser);
  browser.window.dispatch("pagehide");
  browser.window.dispatch("pageshow", { persisted: true });
  assert.equal(browser.sockets.length, 1, "pageshow must not auto-create a room");
  const second = await startAndReady(browser);
  assert.notEqual(second, first);
  assert.equal(browser.sockets.length, 2);
});

test("browser simulation: visibility changes and abnormal WebSocket close do not auto-reconnect", async () => {
  const browser = makeBrowser();
  const ws = await startAndReady(browser);
  browser.document.dispatchEvent({ type: "visibilitychange" });
  assert.equal(browser.sockets.length, 1);
  ws.remoteClose(1006, "");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(browser.sockets.length, 1, "unexpected close must not start a replacement socket");
  assert.equal(ws.readyState, 3);
});

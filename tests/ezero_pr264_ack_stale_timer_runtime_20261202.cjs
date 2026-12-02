"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync("js/ezero_trusted_stage_signaling_v0_1.js", "utf8");

function extract(start, end) {
  const a = source.indexOf(start);
  assert.notEqual(a, -1, "missing function start: " + start);
  const b = source.indexOf(end, a + start.length);
  assert.notEqual(b, -1, "missing function end: " + end);
  return source.slice(a, b);
}

const incomingFunction = extract("function armIncomingAckRetry", "  function armOutgoingAckTimeout");
const outgoingFunction = extract("function armOutgoingAckTimeout", "  function clearOutgoingAckTimeout");

function makeRuntime() {
  const timers = new Map();
  const errors = [];
  let nextTimer = 1;
  const context = vm.createContext({
    session: null,
    ACK_MAX_RETRIES: 2,
    ACK_RETRY_MS: 100,
    ACK_OUTGOING_TIMEOUT_MS: 500,
    active: () => true,
    signalError: (...args) => errors.push(args),
    setTimeout(fn, delay) {
      const id = nextTimer++;
      timers.set(id, { fn, delay });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    timers,
    errors
  });
  vm.runInContext(incomingFunction + "\nthis.armIncomingAckRetry = armIncomingAckRetry;", context);
  vm.runInContext(outgoingFunction + "\nthis.armOutgoingAckTimeout = armOutgoingAckTimeout;", context);
  return {
    context, timers, errors,
    fire(id) {
      const timer = timers.get(id);
      assert.ok(timer, "expected timer to exist");
      timers.delete(id);
      timer.fn();
    }
  };
}

test("runtime: stale incoming ACK retry cannot mutate a replacement session", () => {
  const rt = makeRuntime();
  const oldSession = { incomingAckRecords: Object.create(null) };
  const newRecord = { stage: "signal_received", retries: 0, packet: { t: "signal_stage" } };
  const newSession = { incomingAckRecords: { offer: newRecord } };
  const oldRecord = { stage: "signal_received", retries: 0, packet: { t: "signal_stage" } };
  oldSession.incomingAckRecords.offer = oldRecord;
  rt.context.session = oldSession;
  rt.context.armIncomingAckRetry(oldSession, "offer", oldRecord);
  const timerId = oldRecord.timer;
  rt.context.session = newSession;

  rt.fire(timerId);

  assert.equal(oldRecord.retries, 0);
  assert.equal(newSession.incomingAckRecords.offer, newRecord);
  assert.equal(newRecord.retries, 0);
  assert.equal(rt.errors.length, 0);
});

test("runtime: stale outgoing ACK timeout cannot terminate a replacement session", () => {
  const rt = makeRuntime();
  const oldSession = { outgoingAckTimers: Object.create(null), signalStates: { offer: "sent" } };
  const newRecord = { expected: "signal_received", callId: "b".repeat(32), signalId: "c".repeat(32), timer: null };
  const newSession = { outgoingAckTimers: { offer: newRecord }, signalStates: { offer: "sent" } };
  const oldRecord = { expected: "signal_received", callId: "a".repeat(32), signalId: "d".repeat(32), timer: null };
  oldSession.outgoingAckTimers.offer = oldRecord;
  rt.context.session = oldSession;
  rt.context.armOutgoingAckTimeout(oldSession, "offer", "signal_received", oldRecord.callId, oldRecord.signalId);
  const timerId = oldSession.outgoingAckTimers.offer.timer;
  rt.context.session = newSession;

  rt.fire(timerId);

  assert.equal(newSession.outgoingAckTimers.offer, newRecord);
  assert.equal(rt.errors.length, 0);
});

test("runtime: current incoming ACK timer still retries its own packet", () => {
  const rt = makeRuntime();
  const current = { incomingAckRecords: Object.create(null) };
  const record = { stage: "signal_received", retries: 0, packet: { t: "signal_stage" }, sent: 0 };
  current.incomingAckRecords.offer = record;
  const send = record.packet;
  current.ws = { send() { record.sent++; } };
  // The production callback sends through s.ws; retain that exact call shape.
  record.packet = send;
  rt.context.session = current;
  rt.context.active = () => true;
  rt.context.armIncomingAckRetry(current, "offer", record);
  const timerId = record.timer;
  rt.fire(timerId);
  assert.equal(record.retries, 1);
  assert.equal(rt.timers.size, 1);
  assert.equal(rt.errors.length, 0);
});

test("runtime: current outgoing ACK timeout still raises its timeout diagnostic", () => {
  const rt = makeRuntime();
  const current = { outgoingAckTimers: Object.create(null), signalStates: { offer: "sent" } };
  const record = { expected: "signal_received", callId: "a".repeat(32), signalId: "b".repeat(32), timer: null };
  current.outgoingAckTimers.offer = record;
  rt.context.session = current;
  rt.context.armOutgoingAckTimeout(current, "offer", "signal_received", record.callId, record.signalId);
  const timerId = current.outgoingAckTimers.offer.timer;

  rt.fire(timerId);

  assert.equal(current.outgoingAckTimers.offer, undefined);
  assert.deepEqual(rt.errors, [["server", "SIGNAL_ACK_RECEIVED_TIMEOUT"]]);
});

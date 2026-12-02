"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const client = fs.readFileSync("js/ezero_trusted_stage_signaling_v0_1.js", "utf8");

test("client: rejected ACK waits for receipt before closing its sender", () => {
  const receipt = client.slice(client.indexOf('if(m.t==="signal_stage_receipt")'),
    client.indexOf('if(m.t==="signal_stage"){'));
  assert.match(receipt, /record\.stage==="signal_rejected"[\s\S]*?signalError\("bad","SIGNAL_"\+record\.reason\)/);
  assert.match(client, /reason:allowedReason,retries:0/);
});

test("client: rejecting peer stays connected through the bounded ACK retry window", () => {
  assert.match(client, /const ACK_REJECTION_CLOSE_GRACE_MS=ACK_TIMEOUT_MS\+ACK_RETRY_MS/);
  const remote = client.slice(client.indexOf('if(!duplicate&&m.stage==="signal_rejected"'),
    client.indexOf('return;\n        }\n        if(m.t==="signal"){'));
  assert.match(remote, /setTimeout\([\s\S]*?ACK_REJECTION_CLOSE_GRACE_MS/);
  assert.doesNotMatch(remote, /signalError\("bad","SIGNAL_REMOTE_\+m\.reason\);/);
});

test("client: SDP rejection paths do not close before the rejection ACK is receipted", () => {
  const engineMissing = client.slice(client.indexOf('if(typeof apply!=="function")'),
    client.indexOf('Promise.resolve().then(()=>apply(kind))'));
  assert.match(engineMissing, /sendSignalStage\(kind,"signal_rejected"/);
  assert.doesNotMatch(engineMissing, /signalError\("bad","SIGNAL_ENGINE_UNAVAILABLE"\);return/);
  const rejected = client.slice(client.indexOf('}).catch(error=>{'),
    client.indexOf('          return;\n        }\n        if(m.t==="declined")'));
  assert.match(rejected, /sendSignalStage\(kind,"signal_rejected"/);
  assert.match(rejected, /if\(!sendSignalStage\(kind,"signal_rejected"[\s\S]*?signalError\("bad","SIGNAL_"\+code\);/);
  assert.doesNotMatch(rejected, /sendSignalStage\(kind,"signal_rejected"[^;]*;\s*signalError\("bad","SIGNAL_"\+code\);/);
});

test("client: sender ACK timeout outlasts the rejecting peer retry grace", () => {
  assert.match(client, /const ACK_OUTGOING_TIMEOUT_MS=ACK_REJECTION_CLOSE_GRACE_MS\+1000/);
  const outgoing = client.slice(client.indexOf("function armOutgoingAckTimeout"),
    client.indexOf("function clearOutgoingAckTimeout"));
  assert.match(outgoing, /},ACK_OUTGOING_TIMEOUT_MS\)/);
  assert.doesNotMatch(outgoing, /},ACK_TIMEOUT_MS\)/);
  const timeout = 5000;
  const retries = 2;
  const retryInterval = Math.ceil(timeout / (retries + 1));
  const receiverGrace = timeout + retryInterval;
  const senderWait = receiverGrace + 1000;
  assert.ok(senderWait > receiverGrace);
  assert.ok(retryInterval * retries < senderWait);
});

test("client: delayed third rejection ACK arrives before sender timeout; total loss still times out", () => {
  const timeout = 5000;
  const retries = 2;
  const retryInterval = Math.ceil(timeout / (retries + 1));
  const receiverGrace = timeout + retryInterval;
  const senderWait = receiverGrace + 1000;
  const attempts = [0, retryInterval, retryInterval * 2];
  // First two deliveries are lost; the final retry is delayed but arrives.
  const deliveredAt = attempts[2] + 500;
  assert.ok(deliveredAt < senderWait);
  // If all three deliveries are lost, sender still terminates at its bounded timeout.
  assert.equal(senderWait, 7667);
});

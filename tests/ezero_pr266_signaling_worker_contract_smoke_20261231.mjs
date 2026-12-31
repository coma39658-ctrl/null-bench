/* PR266 isolated Worker live synthetic relay smoke.
 * This verifies two synthetic WebSocket peers and relay metadata only.
 * It is NOT ECDSA verification, SDP validation, WebRTC, or a phone call.
 * The test creates one random, short-lived Durable Object room.
 */
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const WebSocket = require(process.env.EZERO_WS_MODULE || "ws");
const ORIGIN = process.env.EZERO_PR266_ORIGIN ||
  "https://ezero-connect-clean-preview-20261120.onrender.com";
const BASE = process.env.EZERO_PR266_WS_BASE ||
  "wss://ezero-browser-signaling-pr266-staging-20261206.coma39658.workers.dev";

const room = randomBytes(24).toString("base64url");
const hostToken = randomBytes(32).toString("base64url");
const guestToken = randomBytes(32).toString("base64url");
const hash = value => createHash("sha256").update(value).digest("hex");
const url = BASE + "/v1/rooms/" + room;
const sockets = [];

function waitFor(ws, predicate, label, timeout = 10000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(Error(label + "_TIMEOUT")), timeout);
    const clean = () => {
      clearTimeout(timer);
      ws.off("message", onMessage);
      ws.off("error", onError);
      ws.off("close", onClose);
    };
    const finish = (error, value) => {
      clean();
      error ? reject(error) : resolve(value);
    };
    const onMessage = raw => {
      let message;
      try { message = JSON.parse(raw.toString("utf8")); } catch { return; }
      if (predicate(message)) finish(null, message);
      else if (message.t === "error" || message.t === "closed") {
        finish(Error(label + "_" + (message.code || message.reason || "CLOSED")));
      }
    };
    const onError = error => finish(error);
    const onClose = (code, reason) =>
      finish(Error(label + "_CLOSED_" + code + "_" + reason.toString()));
    ws.on("message", onMessage);
    ws.once("error", onError);
    ws.once("close", onClose);
  });
}

async function connect(role) {
  const ws = new WebSocket(url, {
    headers: { Origin: ORIGIN },
    handshakeTimeout: 10000
  });
  sockets.push(ws);

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("OPEN_TIMEOUT_" + role)), 10000);
    ws.once("open", () => { clearTimeout(timer); resolve(); });
    ws.once("error", error => { clearTimeout(timer); reject(error); });
  });

  const ready = waitFor(
    ws,
    message => message.t === "ready" && message.role === role,
    "READY_" + role
  );

  const hello = { t: "hello", role };
  if (role === "host") {
    hello.hostProof = hash(hostToken);
    hello.guestProof = hash(guestToken);
  } else {
    hello.guestProof = hash(guestToken);
  }

  ws.send(JSON.stringify(hello));
  await ready;
  return ws;
}

const callId = randomBytes(16).toString("hex");
const hostFp = "a".repeat(64);
const guestFp = "b".repeat(64);
const offerNonce = randomBytes(16).toString("hex");
const testSdp =
  "v=0\\r\\no=- 1 1 IN IP4 0.0.0.0\\r\\ns=-\\r\\nt=0 0\\r\\n" +
  "a=fingerprint:sha-256 " + "AA:".repeat(30) + "AA\\r\\n";

const signal = type => {
  const issued = Date.now();
  return JSON.stringify({
    v: 2,
    alg: "ECDSA-P256-SHA256",
    type,
    call_id: callId,
    issued,
    expires: issued + 80000,
    nonce: type === "offer" ? offerNonce : randomBytes(16).toString("hex"),
    from_fp: type === "offer" ? hostFp : guestFp,
    to_fp: type === "offer" ? guestFp : hostFp,
    pub: randomBytes(91).toString("base64url"),
    sdp_hash: randomBytes(32).toString("hex"),
    sdp: testSdp,
    sig: randomBytes(64).toString("base64url"),
    ...(type === "answer" ? { offer_nonce: offerNonce } : {})
  });
};

try {
  const health = await fetch(BASE.replace(/^wss:/, "https:") + "/v1/health");
  assert.equal(health.status, 200);
  const healthJson = await health.json();
  assert.equal(healthJson.status, "ok");
  assert.equal(healthJson.purpose, "signaling-only");

  const host = await connect("host");
  const joined = waitFor(
    host,
    message => message.t === "peer" && message.state === "joined",
    "PEER_JOIN"
  );
  const guest = await connect("guest");
  await joined;

  const offerSignalId = randomBytes(16).toString("hex");
  const gotOffer = waitFor(
    guest,
    message => message.t === "signal" && message.role === "host",
    "OFFER_RELAY"
  );
  host.send(JSON.stringify({
    t: "signal",
    kind: "offer",
    callId,
    signalId: offerSignalId,
    payload: signal("offer")
  }));

  const offer = await gotOffer;
  assert.equal(offer.kind, "offer");
  assert.equal(offer.callId, callId);
  assert.equal(offer.signalId, offerSignalId);
  assert.equal(JSON.parse(offer.payload).type, "offer");

  const answerSignalId = randomBytes(16).toString("hex");
  const gotAnswer = waitFor(
    host,
    message => message.t === "signal" && message.role === "guest",
    "ANSWER_RELAY"
  );
  guest.send(JSON.stringify({
    t: "signal",
    kind: "answer",
    callId,
    signalId: answerSignalId,
    inReplyToSignalId: offerSignalId,
    payload: signal("answer")
  }));

  const answer = await gotAnswer;
  assert.equal(answer.kind, "answer");
  assert.equal(answer.callId, callId);
  assert.equal(answer.signalId, answerSignalId);
  assert.equal(answer.inReplyToSignalId, offerSignalId);
  assert.equal(JSON.parse(answer.payload).type, "answer");

  console.log("PR266_WORKER_HEALTH: PASS");
  console.log("PR266_TWO_SYNTHETIC_PEER_AUTH: PASS");
  console.log("PR266_OFFER_METADATA_AND_RELAY: PASS");
  console.log("PR266_ANSWER_METADATA_AND_RELAY: PASS");
  console.log("CRYPTOGRAPHIC_AND_WEBRTC_PROOF: NOT_TESTED");
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  for (const ws of sockets) {
    try { ws.close(1000, "synthetic-test-finished"); } catch {}
  }
}

"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { webcrypto } = require("node:crypto");

const ENGINE_PATH = path.join(__dirname, "../js/ezero_saved_friend_stage_engine_v0_1.js");
const HTML_PATH = path.join(__dirname, "../ezero_trusted_friends_staging_20261106.html");
const SIGNALING_PATH = path.join(__dirname, "../js/ezero_trusted_stage_signaling_v0_1.js");
const WORKER_PATH = path.join(__dirname, "../signaling/cloudflare/src/worker_pr261_signed_call_challenge_v2_20261130.js");
const worker = fs.readFileSync(WORKER_PATH, "utf8");
const signaling = fs.readFileSync(SIGNALING_PATH, "utf8");
const html = fs.readFileSync(HTML_PATH, "utf8");
const HELPER_PATH = path.join(__dirname, "../js/ezero_signed_call_challenge_v2_staging_20261130.js");
const helperReady = fs.existsSync(HELPER_PATH);
const engine = fs.readFileSync(ENGINE_PATH, "utf8");

// The v2 helper API is deliberately specified by these tests before it is
// implemented. Skips are explicit (not PASS) until the helper exists.
const api = helperReady ? require(HELPER_PATH) : null;
const pending = name => ({ skip: helperReady ? false : "PENDING_V2_HELPER_IMPLEMENTATION: " + name });

const NOW = 1_796_040_000_000;
const TTL = 90_000;
const SKEW = 60_000;
const SDP = [
  "v=0",
  "o=- 46117317 2 IN IP4 127.0.0.1",
  "s=-",
  "t=0 0",
  "a=fingerprint:sha-256 AA:BB:CC:DD",
  "m=audio 9 UDP/TLS/RTP/SAVPF 111",
  "a=mid:0"
].join("\r\n") + "\r\n";

async function identity() {
  const keys = await webcrypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]
  );
  const spki = new Uint8Array(await webcrypto.subtle.exportKey("spki", keys.publicKey));
  const digest = new Uint8Array(await webcrypto.subtle.digest("SHA-256", spki));
  const fp = [...digest].map(x => x.toString(16).padStart(2, "0")).join("");
  const b64url = Buffer.from(spki).toString("base64url");
  return { keys, spki: b64url, fp };
}

async function makeEnvelope(type = "offer", overrides = {}) {
  const generatedFrom = await identity();
  const generatedTo = await identity();
  const from = overrides.fromIdentity || generatedFrom;
  const to = overrides.toIdentity || generatedTo;
  const cleanOverrides = { ...overrides };
  delete cleanOverrides.fromIdentity;
  delete cleanOverrides.toIdentity;
  const fields = {
    type,
    callId: "0123456789abcdef0123456789abcdef",
    issued: NOW,
    expires: NOW + TTL,
    nonce: "a".repeat(32),
    fromFp: from.fp,
    toFp: to.fp,
    publicKeySpki: from.spki,
    sdp: SDP,
    ...(type === "answer" ? { offerNonce: "b".repeat(32) } : {}),
    ...cleanOverrides
  };
  const envelope = await api.createSignedCallChallengeV2({
    ...fields,
    privateKey: from.keys.privateKey
  });
  return { envelope, from, to, fields };
}

function replayCache(options = {}) {
  return api.createSignedCallChallengeV2ReplayCache({
    now: NOW, maxEntries: 256, ttlMs: TTL, ...options
  });
}

test("01 valid v2 offer: signed SDP hash and envelope verify", pending("valid offer"), async () => {
  const { envelope, to } = await makeEnvelope();
  const result = await api.verifySignedCallChallengeV2(envelope, {
    expectedType: "offer", expectedToFp: to.fp, now: NOW, replayCache: replayCache()
  });
  assert.equal(result.verified, true);
  assert.equal(result.version, 2);
  assert.equal(typeof envelope.sdp_hash, "string");
});

test("02 SDP tampering after signing is rejected", pending("SDP tamper"), async () => {
  const { envelope, to } = await makeEnvelope();
  const tampered = { ...envelope, sdp: envelope.sdp.replace("s=-", "s=evil") };
  await assert.rejects(api.verifySignedCallChallengeV2(tampered, {
    expectedType: "offer", expectedToFp: to.fp, now: NOW, replayCache: replayCache()
  }));
});

test("03 wrong to_fp is rejected", pending("target binding"), async () => {
  const { envelope } = await makeEnvelope();
  await assert.rejects(api.verifySignedCallChallengeV2(envelope, {
    expectedType: "offer", expectedToFp: "f".repeat(64), now: NOW, replayCache: replayCache()
  }));
});

test("04 from_fp must equal SHA-256(SPKI)", pending("SPKI fingerprint binding"), async () => {
  const { envelope } = await makeEnvelope();
  const forged = { ...envelope, from_fp: "e".repeat(64) };
  await assert.rejects(api.verifySignedCallChallengeV2(forged, {
    expectedType: "offer", now: NOW, replayCache: replayCache()
  }));
});

test("05 Answer call_id must match the pending Offer", pending("call id binding"), async () => {
  const cache = replayCache();
  const offer = await makeEnvelope("offer");
  await api.verifySignedCallChallengeV2(offer.envelope, {
    expectedType: "offer", expectedToFp: offer.to.fp, now: NOW, replayCache: cache
  });
  const answer = await makeEnvelope("answer", {
    callId: "ffffffffffffffffffffffffffffffff",
    offerNonce: offer.envelope.nonce,
    toFp: offer.from.fp
  });
  await assert.rejects(api.verifySignedCallChallengeV2(answer.envelope, {
    expectedType: "answer", expectedCallId: offer.envelope.call_id,
    expectedOfferNonce: offer.envelope.nonce, expectedToFp: offer.from.fp,
    now: NOW, replayCache: cache
  }));
});

test("06 Answer offer_nonce must equal the original Offer nonce", pending("offer nonce binding"), async () => {
  const cache = replayCache();
  const offer = await makeEnvelope("offer");
  await api.verifySignedCallChallengeV2(offer.envelope, {
    expectedType: "offer", expectedToFp: offer.to.fp, now: NOW, replayCache: cache
  });
  const answer = await makeEnvelope("answer", {
    callId: offer.envelope.call_id,
    offerNonce: "c".repeat(32),
    toFp: offer.from.fp
  });
  await assert.rejects(api.verifySignedCallChallengeV2(answer.envelope, {
    expectedType: "answer", expectedCallId: offer.envelope.call_id,
    expectedOfferNonce: offer.envelope.nonce, expectedToFp: offer.from.fp,
    now: NOW, replayCache: cache
  }));
});

test("07 expired expires is rejected", pending("expiry"), async () => {
  const { envelope, to } = await makeEnvelope("offer", { expires: NOW - 1 });
  await assert.rejects(api.verifySignedCallChallengeV2(envelope, {
    expectedType: "offer", expectedToFp: to.fp, now: NOW, replayCache: replayCache()
  }));
});

test("08 issued older than TTL plus allowed skew is rejected", pending("stale issued"), async () => {
  const issued = NOW - TTL - SKEW - 1;
  const { envelope, to } = await makeEnvelope("offer", {
    issued, expires: issued + TTL
  });
  await assert.rejects(api.verifySignedCallChallengeV2(envelope, {
    expectedType: "offer", expectedToFp: to.fp, now: NOW, replayCache: replayCache()
  }));
});

test("09 issued up to 60 seconds in the future is accepted", pending("clock skew tolerance"), async () => {
  const issued = NOW + SKEW;
  const { envelope, to } = await makeEnvelope("offer", {
    issued, expires: issued + TTL
  });
  const result = await api.verifySignedCallChallengeV2(envelope, {
    expectedType: "offer", expectedToFp: to.fp, now: NOW, replayCache: replayCache()
  });
  assert.equal(result.verified, true);
});

test("10 issued greater than expires is rejected", pending("illogical timestamps"), async () => {
  const { envelope, to } = await makeEnvelope("offer", {
    issued: NOW + 1_000, expires: NOW
  });
  await assert.rejects(api.verifySignedCallChallengeV2(envelope, {
    expectedType: "offer", expectedToFp: to.fp, now: NOW, replayCache: replayCache()
  }));
});

test("11 previously accepted nonce cannot be replayed", pending("nonce replay"), async () => {
  const cache = replayCache();
  const { envelope, to } = await makeEnvelope();
  const options = { expectedType: "offer", expectedToFp: to.fp, now: NOW, replayCache: cache };
  assert.equal((await api.verifySignedCallChallengeV2(envelope, options)).verified, true);
  await assert.rejects(api.verifySignedCallChallengeV2(envelope, options));
});

test("12 only the first valid Answer consumes a pending Offer", pending("single-answer finalization"), async () => {
  const cache = replayCache();
  const offer = await makeEnvelope("offer");
  await api.verifySignedCallChallengeV2(offer.envelope, {
    expectedType: "offer", expectedToFp: offer.to.fp, now: NOW, replayCache: cache
  });
  const answer = await makeEnvelope("answer", {
    fromIdentity: offer.to,
    nonce: "d".repeat(32),
    callId: offer.envelope.call_id,
    offerNonce: offer.envelope.nonce,
    toFp: offer.from.fp
  });
  const options = {
    expectedType: "answer", expectedCallId: offer.envelope.call_id,
    expectedOfferNonce: offer.envelope.nonce, expectedToFp: offer.from.fp,
    now: NOW, replayCache: cache
  };
  assert.equal((await api.verifySignedCallChallengeV2(answer.envelope, options)).verified, true);
  await assert.rejects(api.verifySignedCallChallengeV2(answer.envelope, options));
});

test("13 replay cache is bounded and sweeps expired entries", pending("bounded cache cleanup"), () => {
  const cache = replayCache({ maxEntries: 2, ttlMs: 1_000 });
  cache.rememberNonce("1".repeat(32), NOW + 500);
  cache.rememberNonce("2".repeat(32), NOW + 500);
  cache.rememberNonce("3".repeat(32), NOW + 500);
  assert.ok(cache.size <= 2);
  cache.sweep(NOW + 2_000);
  assert.equal(cache.size, 0);
});

test("14 legacy v1 signing and parsing remain present and separate", () => {
  assert.match(engine, /E-ZERO-RTC-SIGNED-1/);
  assert.match(engine, /s\?\.v!==1/);
  assert.match(engine, /async function makeSignal\(type\)/);
  assert.match(engine, /async function parseSignal\(type\)/);
});

test("15 verifier result does not claim delivery, WebRTC connection, or media confirmation", pending("evidence separation"), async () => {
  const { envelope, to } = await makeEnvelope();
  const result = await api.verifySignedCallChallengeV2(envelope, {
    expectedType: "offer", expectedToFp: to.fp, now: NOW, replayCache: replayCache()
  });
  assert.equal(result.verified, true);
  assert.equal(result.delivered, undefined);
  assert.equal(result.connected, undefined);
  assert.equal(result.mediaConfirmed, undefined);
});

test("16 issued more than 60 seconds in the future is rejected", pending("future timestamp boundary"), async () => {
  const issued = NOW + SKEW + 1;
  const { envelope, to } = await makeEnvelope("offer", {
    issued, expires: issued + TTL
  });
  await assert.rejects(api.verifySignedCallChallengeV2(envelope, {
    expectedType: "offer", expectedToFp: to.fp, now: NOW, replayCache: replayCache()
  }));
});

test("17 SDP hash is recomputed from the received SDP, not trusted from the envelope", pending("SDP hash recomputation"), async () => {
  const { envelope, to } = await makeEnvelope();
  const forged = { ...envelope, sdp_hash: "0".repeat(64) };
  await assert.rejects(api.verifySignedCallChallengeV2(forged, {
    expectedType: "offer", expectedToFp: to.fp, now: NOW, replayCache: replayCache()
  }));
});

test("18 Answer nonce is independent from the Offer nonce", pending("independent answer nonce"), async () => {
  const offer = await makeEnvelope("offer");
  const answer = await makeEnvelope("answer", {
    callId: offer.envelope.call_id,
    nonce: "d".repeat(32),
    offerNonce: offer.envelope.nonce,
    toFp: offer.from.fp
  });
  assert.notEqual(answer.envelope.nonce, offer.envelope.nonce);
  assert.equal(answer.envelope.offer_nonce, offer.envelope.nonce);
});

if (!helperReady) {
  console.log("PR262_V2_SIGNED_CALL_CHALLENGE: IMPLEMENTATION PENDING; 17 behavior tests are explicitly SKIPPED, not PASS.");
}


test("20 Answer nonce must not reuse the Offer nonce", pending("answer nonce reuse"), async () => {
  const cache = replayCache();
  const offer = await makeEnvelope("offer");
  await api.verifySignedCallChallengeV2(offer.envelope, {
    expectedType: "offer", expectedToFp: offer.to.fp, now: NOW, replayCache: cache
  });
  const answer = await makeEnvelope("answer", {
    fromIdentity: offer.to,
    callId: offer.envelope.call_id,
    nonce: offer.envelope.nonce,
    offerNonce: offer.envelope.nonce,
    toFp: offer.from.fp
  });
  await assert.rejects(api.verifySignedCallChallengeV2(answer.envelope, {
    expectedType: "answer", expectedCallId: offer.envelope.call_id,
    expectedOfferNonce: offer.envelope.nonce, expectedToFp: offer.from.fp,
    now: NOW, replayCache: cache
  }), /ANSWER_NONCE_REUSED/);
});


test("19 call engine integrates v2 with strict local/peer/offer binding and keeps v1 isolated", () => {
  assert.match(engine, /window\.EZERO_SIGNED_CALL_CHALLENGE_V2/);
  assert.match(engine, /expectedToFp:i\.fingerprint/);
  assert.match(engine, /expectedFromFp:expectedPeerFingerprint/);
  assert.match(engine, /options\.expectedCallId=activeCallChallenge\.callId/);
  assert.match(engine, /options\.expectedOfferNonce=activeCallChallenge\.offerNonce/);
  assert.match(engine, /async function makeLegacySignal\(type\)/);
  assert.match(engine, /s\?\.v!==1/);
  assert.match(engine, /V2_ANSWER_REQUIRED/);
  assert.ok(html.indexOf("ezero_signed_call_challenge_v2_staging_20261130.js") <
    html.indexOf("ezero_saved_friend_stage_engine_v0_1.js"));
});


test("21 automatic relay accepts bounded v2 envelopes while leaving cryptographic verification to the endpoint", () => {
  assert.match(signaling, /v\?\.v===2/);
  assert.match(signaling, /v\.alg==="ECDSA-P256-SHA256"/);
  assert.match(signaling, /v\.sdp_hash/);
  assert.match(signaling, /v\.from_fp/);
  assert.match(signaling, /v\.to_fp/);
  assert.match(signaling, /v\.offer_nonce/);
  assert.match(signaling, /v\?\.v===1/);
  assert.match(signaling, /cryptographic signature, fingerprint, SDP hash and clock validation/);
  assert.doesNotMatch(signaling, /crypto\.subtle\.verify/);
});


test("22 signed Offer creation is deferred until the authenticated guest joins", () => {
  const startBody = signaling.match(/async function start\(\)\s*\{([\s\S]*?)\n  \}\n  function openedInvite/);
  assert.ok(startBody, "automatic signaling start handler exists");
  assert.match(startBody[1], /await connectSocket\(session\)/);
  assert.match(startBody[1], /\$\("ezeroAutoShare"\)\.disabled=false/);
  assert.match(startBody[1], /ezero:auto-invite-ready/);
  assert.doesNotMatch(startBody[1], /\$\("createOffer"\)\.click\(\)/,
    "host must not create a signed Offer immediately after room readiness");
  assert.match(signaling, /function beginHostOffer\(s\)/);
  assert.match(signaling, /s\.peerJoined\|\|s\.offerStarted\|\|localOffer/);
  assert.match(signaling, /if\(m\.state==="joined"\)[\s\S]*?beginHostOffer\(s\)/);
  assert.match(signaling, /Start the signed 90-second challenge only after the guest has joined/);
  assert.match(signaling, /if\(!link\|\|!active\(\)\|\|session\.role!=="host"\)/);
});


test("23 Worker bounds pending sockets and automatically expires unauthenticated hellos", () => {
  assert.match(worker, /const PENDING_TTL_MS = 20_000/);
  assert.match(worker, /const MAX_PENDING = 2/);
  assert.match(worker, /pending\(\)\s*\{/);
  assert.match(worker, /this\.pending\(\)\.length >= MAX_PENDING/);
  assert.match(worker, /async scheduleAlarm\(\)/);
  assert.match(worker, /await this\.ctx\.storage\.setAlarm\(Math\.min\(\.\.\.deadlines\)\)/);
  assert.match(worker, /async alarm\(\)[\s\S]*?now-opened>=PENDING_TTL_MS/);
  assert.match(worker, /code:"HELLO_TIMEOUT"/);
  assert.match(worker, /await this\.scheduleAlarm\(\)/);
});


test("24 Guest disconnect terminally invalidates the one-shot room and client releases stale Offer state", () => {
  assert.match(worker, /stored\.closed===true/);
  assert.match(worker, /roomAuth",\{\.\.\.roomAuth,closed:true\}/);
  assert.match(worker, /state:"left",terminal:true/);
  assert.match(worker, /host\.close\(1000,"peer-left"\)/);
  assert.match(signaling, /m\.state==="left"&&m\.terminal===true/);
  assert.match(signaling, /s\.peerJoined=false;\s*closeRoom\(false\)/);
  assert.match(signaling, /const room=random\(24\),hostToken=random\(32\),guestToken=random\(32\)/);
});
 
test("25 terminal room marker blocks Guest rejoin even while Host socket close is pending", () => {
  const guestBranch = worker.match(/if\(m\.role==="guest"\)\{([\s\S]*?)\n      \}/);
  assert.ok(guestBranch, "Guest authentication branch exists");
  assert.match(guestBranch[1], /await this\.ctx\.storage\.get\("roomAuth"\)/);
  assert.match(guestBranch[1], /roomAuth\.closed===true/);
  assert.match(guestBranch[1], /roomAuth\.expires<=now/);
  assert.match(guestBranch[1], /sameProof\(roomAuth\.hostProof,ha\.hostProof\)/);
  assert.match(guestBranch[1], /sameProof\(roomAuth\.guestProof,ha\.guestProof\)/);
});

test("26 Host disconnect terminally invalidates the room and blocks stale Host or Guest rejoin", () => {
  const hostClose = worker.match(/if\(a\?\.role==="host"\)\s*\{([\s\S]*?)\}\s*else if\(a\?\.role==="guest"\)/);
  assert.ok(hostClose, "Host disconnect branch exists");
  assert.match(hostClose[1], /await this\.ctx\.storage\.get\("roomAuth"\)/);
  assert.match(hostClose[1], /roomAuth",\{\.\.\.roomAuth,closed:true\}/);
  assert.ok(hostClose[1].indexOf("closed:true") < hostClose[1].indexOf('this.closeAll("host-left")'),
    "terminal marker is persisted before closing the other socket");
  assert.match(worker, /stored\.closed===true/);
  assert.match(worker, /roomAuth\.closed===true/);
  assert.match(signaling, /if\(session\)\s*\{/);
  assert.match(signaling, /closeRoom\(false\)/);
});


test("27 valid signed challenge is rejected after its actual expiry instant", pending("actual expiry boundary"), async () => {
  const issued = NOW - TTL;
  const expires = NOW - 1;
  const { envelope, to } = await makeEnvelope("offer", { issued, expires });
  await assert.rejects(api.verifySignedCallChallengeV2(envelope, {
    expectedType: "offer", expectedToFp: to.fp, now: NOW, replayCache: replayCache()
  }), /EXPIRED/);
});

test("28 signed challenge cannot extend beyond the 90-second maximum lifetime", pending("maximum challenge lifetime"), async () => {
  const { envelope, to } = await makeEnvelope("offer", {
    issued: NOW, expires: NOW + TTL + 1
  });
  await assert.rejects(api.verifySignedCallChallengeV2(envelope, {
    expectedType: "offer", expectedToFp: to.fp, now: NOW, replayCache: replayCache()
  }), /INVALID_TIME/);
});

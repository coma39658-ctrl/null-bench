/* E-ZERO Signed Call Challenge v2 — isolated, test-first helper.
 * Fixed-order JSON array canonicalization with explicit domain separation.
 * Browser + Node CommonJS compatible. Does not alter legacy v1 encoding.
 */
(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.EZERO_SIGNED_CALL_CHALLENGE_V2 = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const DOMAIN = "E-ZERO-SECURE-CALL-CHALLENGE";
  const VERSION = 2;
  const ALGORITHM = "ECDSA-P256-SHA256";
  const MAX_TTL_MS = 90_000;
  const MAX_CLOCK_SKEW_MS = 60_000;
  const MAX_SDP_LENGTH = 120_000;
  const MIN_SDP_LENGTH = 100;
  const encoder = new TextEncoder();
  const HEX32 = /^[a-f0-9]{32}$/;
  const HEX64 = /^[a-f0-9]{64}$/;
  const B64URL = /^[A-Za-z0-9_-]{50,240}$/;
  const ENVELOPE_KEYS = new Set([
    "v", "type", "call_id", "issued", "expires", "nonce",
    "from_fp", "to_fp", "pub", "sdp_hash", "sdp", "offer_nonce", "sig", "alg"
  ]);

  function cryptoApi() {
    const c = globalThis.crypto;
    if (!c || !c.subtle || typeof c.subtle.digest !== "function") {
      throw new Error("WEBCRYPTO_UNAVAILABLE");
    }
    return c;
  }

  function fail(code) { throw new Error(code); }

  function bytesToHex(bytes) {
    return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
  }

  function decodeB64url(value) {
    if (typeof value !== "string" || !B64URL.test(value)) fail("INVALID_SPKI");
    const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
    const binary = typeof atob === "function"
      ? atob(normalized + "=".repeat((4 - normalized.length % 4) % 4))
      : Buffer.from(normalized, "base64").toString("binary");
    return Uint8Array.from(binary, ch => ch.charCodeAt(0));
  }

  function encodeB64url(value) {
    const bytes = new Uint8Array(value);
    let binary = "";
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    const encoded = typeof btoa === "function"
      ? btoa(binary)
      : Buffer.from(bytes).toString("base64");
    return encoded.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }

  function validateSdp(sdp) {
    if (typeof sdp !== "string" || sdp.length < MIN_SDP_LENGTH ||
        sdp.length > MAX_SDP_LENGTH || !sdp.startsWith("v=0") ||
        !sdp.includes("a=fingerprint:")) fail("INVALID_SDP");
  }

  function validateBaseFields(fields) {
    if (!fields || typeof fields !== "object" || Array.isArray(fields)) fail("INVALID_FIELDS");
    if (fields.type !== "offer" && fields.type !== "answer") fail("INVALID_TYPE");
    if (typeof fields.callId !== "string" || !HEX32.test(fields.callId)) fail("INVALID_CALL_ID");
    if (!Number.isSafeInteger(fields.issued) || !Number.isSafeInteger(fields.expires)) fail("INVALID_TIME");
    if (typeof fields.nonce !== "string" || !HEX32.test(fields.nonce)) fail("INVALID_NONCE");
    if (typeof fields.fromFp !== "string" || !HEX64.test(fields.fromFp)) fail("INVALID_FROM_FP");
    if (typeof fields.toFp !== "string" || !HEX64.test(fields.toFp)) fail("INVALID_TO_FP");
    if (typeof fields.publicKeySpki !== "string" || !B64URL.test(fields.publicKeySpki)) fail("INVALID_SPKI");
    validateSdp(fields.sdp);
    if (fields.type === "answer") {
      if (typeof fields.offerNonce !== "string" || !HEX32.test(fields.offerNonce)) fail("INVALID_OFFER_NONCE");
    } else if (fields.offerNonce !== undefined && fields.offerNonce !== null) {
      fail("UNEXPECTED_OFFER_NONCE");
    }
  }

  function canonicalPayload(envelope) {
    // Fixed-position array avoids object-key ordering ambiguity and leaves the
    // legacy v1 newline format completely untouched.
    return JSON.stringify([
      DOMAIN, VERSION, ALGORITHM,
      envelope.type, envelope.call_id, envelope.issued, envelope.expires,
      envelope.nonce, envelope.from_fp, envelope.to_fp, envelope.pub,
      envelope.sdp_hash, envelope.type === "answer" ? envelope.offer_nonce : ""
    ]);
  }

  async function fingerprintForSpki(spkiText) {
    const spki = decodeB64url(spkiText);
    if (spki.length < 50 || spki.length > 240) fail("INVALID_SPKI_LENGTH");
    const digest = await cryptoApi().subtle.digest("SHA-256", spki);
    return bytesToHex(digest);
  }

  async function createSignedCallChallengeV2(fields) {
    validateBaseFields(fields);
    if (!fields.privateKey || fields.privateKey.type !== "private" ||
        fields.privateKey.algorithm?.name !== "ECDSA" ||
        fields.privateKey.algorithm?.namedCurve !== "P-256") fail("INVALID_PRIVATE_KEY");

    const derivedFp = await fingerprintForSpki(fields.publicKeySpki);
    if (derivedFp !== fields.fromFp) fail("FROM_FINGERPRINT_MISMATCH");

    const sdpHash = bytesToHex(await cryptoApi().subtle.digest("SHA-256", encoder.encode(fields.sdp)));
    const envelope = {
      v: VERSION,
      alg: ALGORITHM,
      type: fields.type,
      call_id: fields.callId,
      issued: fields.issued,
      expires: fields.expires,
      nonce: fields.nonce,
      from_fp: fields.fromFp,
      to_fp: fields.toFp,
      pub: fields.publicKeySpki,
      sdp_hash: sdpHash,
      sdp: fields.sdp
    };
    if (fields.type === "answer") envelope.offer_nonce = fields.offerNonce;

    const signature = await cryptoApi().subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      fields.privateKey,
      encoder.encode(canonicalPayload(envelope))
    );
    envelope.sig = encodeB64url(signature);
    return envelope;
  }

  function createSignedCallChallengeV2ReplayCache(options = {}) {
    const maxEntries = Number.isSafeInteger(options.maxEntries)
      ? Math.max(1, Math.min(options.maxEntries, 4096)) : 256;
    const ttlMs = Number.isSafeInteger(options.ttlMs)
      ? Math.max(1_000, Math.min(options.ttlMs, 600_000)) : MAX_TTL_MS;
    let clock = Number.isSafeInteger(options.now) ? options.now : Date.now();
    const nonces = new Map();
    const offers = new Map();
    const offerKey = (callId, nonce) => callId + ":" + nonce;

    function sweep(now = Date.now()) {
      if (!Number.isSafeInteger(now)) fail("INVALID_CACHE_TIME");
      clock = now;
      for (const [nonce, expiry] of nonces) if (expiry <= now) nonces.delete(nonce);
      for (const [key, offer] of offers) if (offer.expires <= now) offers.delete(key);
      return nonces.size;
    }

    function rememberNonce(nonce, expiresAt) {
      if (typeof nonce !== "string" || !HEX32.test(nonce) ||
          !Number.isSafeInteger(expiresAt)) fail("INVALID_REPLAY_ENTRY");
      sweep(clock);
      if (nonces.has(nonce)) return false;
      while (nonces.size >= maxEntries) nonces.delete(nonces.keys().next().value);
      nonces.set(nonce, Math.min(expiresAt, clock + ttlMs));
      return true;
    }

    function rememberOffer(callId, nonce, record) {
      if (!HEX32.test(callId || "") || !HEX32.test(nonce || "") ||
          !record || !HEX64.test(record.from_fp || "") ||
          !HEX64.test(record.to_fp || "") || !Number.isSafeInteger(record.expires)) {
        fail("INVALID_PENDING_OFFER");
      }
      sweep(clock);
      const key = offerKey(callId, nonce);
      if (offers.has(key)) return false;
      while (offers.size >= maxEntries) offers.delete(offers.keys().next().value);
      offers.set(key, Object.freeze({
        from_fp: record.from_fp, to_fp: record.to_fp,
        expires: Math.min(record.expires, clock + ttlMs)
      }));
      return true;
    }

    function getOffer(callId, nonce) {
      sweep(clock);
      return offers.get(offerKey(callId, nonce)) || null;
    }

    function consumeOffer(callId, nonce) {
      sweep(clock);
      const key = offerKey(callId, nonce);
      const value = offers.get(key) || null;
      if (value) offers.delete(key);
      return value;
    }

    return Object.freeze({
      rememberNonce,
      rememberOffer,
      getOffer,
      consumeOffer,
      sweep,
      hasNonce(nonce) { sweep(clock); return nonces.has(nonce); },
      get size() { sweep(clock); return nonces.size; },
      get pendingOfferCount() { sweep(clock); return offers.size; }
    });
  }

  async function verifySignedCallChallengeV2(envelope, options = {}) {
    if (!envelope || typeof envelope !== "object" || Array.isArray(envelope)) fail("INVALID_ENVELOPE");
    for (const key of Object.keys(envelope)) if (!ENVELOPE_KEYS.has(key)) fail("UNKNOWN_ENVELOPE_FIELD");
    if (envelope.v !== VERSION) fail("UNSUPPORTED_VERSION");
    if (envelope.alg !== ALGORITHM) fail("UNSUPPORTED_ALGORITHM");
    if (envelope.type !== "offer" && envelope.type !== "answer") fail("INVALID_TYPE");
    if (typeof envelope.call_id !== "string" || !HEX32.test(envelope.call_id)) fail("INVALID_CALL_ID");
    if (!Number.isSafeInteger(envelope.issued) || !Number.isSafeInteger(envelope.expires) ||
        envelope.expires <= envelope.issued ||
        envelope.expires - envelope.issued > MAX_TTL_MS) fail("INVALID_TIME");
    if (typeof envelope.nonce !== "string" || !HEX32.test(envelope.nonce)) fail("INVALID_NONCE");
    if (typeof envelope.from_fp !== "string" || !HEX64.test(envelope.from_fp)) fail("INVALID_FROM_FP");
    if (typeof envelope.to_fp !== "string" || !HEX64.test(envelope.to_fp)) fail("INVALID_TO_FP");
    if (typeof envelope.pub !== "string" || !B64URL.test(envelope.pub)) fail("INVALID_SPKI");
    if (typeof envelope.sdp_hash !== "string" || !HEX64.test(envelope.sdp_hash)) fail("INVALID_SDP_HASH");
    if (typeof envelope.sig !== "string" || !/^[A-Za-z0-9_-]{80,100}$/.test(envelope.sig)) fail("INVALID_SIGNATURE");
    validateSdp(envelope.sdp);
    if (envelope.type === "answer") {
      if (typeof envelope.offer_nonce !== "string" || !HEX32.test(envelope.offer_nonce)) fail("INVALID_OFFER_NONCE");
      if (envelope.nonce === envelope.offer_nonce) fail("ANSWER_NONCE_REUSED");
    } else if (Object.prototype.hasOwnProperty.call(envelope, "offer_nonce")) {
      fail("UNEXPECTED_OFFER_NONCE");
    }

    const now = options.now === undefined ? Date.now() : options.now;
    if (!Number.isSafeInteger(now)) fail("INVALID_NOW");
    if (envelope.issued > now + MAX_CLOCK_SKEW_MS) fail("ISSUED_TOO_FAR_IN_FUTURE");
    if (now > envelope.expires) fail("EXPIRED");
    if (now - envelope.issued > MAX_TTL_MS + MAX_CLOCK_SKEW_MS) fail("STALE");
    if (envelope.issued > envelope.expires) fail("INVALID_TIME");

    if (options.expectedType && options.expectedType !== envelope.type) fail("TYPE_MISMATCH");
    if (options.expectedCallId && options.expectedCallId !== envelope.call_id) fail("CALL_ID_MISMATCH");
    if (options.expectedOfferNonce && options.expectedOfferNonce !== envelope.offer_nonce &&
        envelope.type === "answer") fail("OFFER_NONCE_MISMATCH");
    if (options.expectedToFp && options.expectedToFp !== envelope.to_fp) fail("TARGET_FINGERPRINT_MISMATCH");
    if (options.expectedFromFp && options.expectedFromFp !== envelope.from_fp) fail("SENDER_FINGERPRINT_MISMATCH");

    const cache = options.replayCache;
    if (!cache || typeof cache.hasNonce !== "function" ||
        typeof cache.rememberNonce !== "function" ||
        typeof cache.sweep !== "function") fail("REPLAY_CACHE_REQUIRED");
    cache.sweep(now);
    if (cache.hasNonce(envelope.nonce)) fail("REPLAY_DETECTED");

    let pendingOffer = null;
    if (envelope.type === "answer") {
      if (!cache.getOffer || !cache.consumeOffer) fail("PENDING_OFFER_CACHE_REQUIRED");
      pendingOffer = cache.getOffer(envelope.call_id, envelope.offer_nonce);
      if (!pendingOffer) fail("PENDING_OFFER_NOT_FOUND");
      if (pendingOffer.expires < now) fail("PENDING_OFFER_EXPIRED");
      if (pendingOffer.to_fp !== envelope.from_fp ||
          pendingOffer.from_fp !== envelope.to_fp) fail("ANSWER_PEER_BINDING_MISMATCH");
    }

    const calculatedHash = bytesToHex(
      await cryptoApi().subtle.digest("SHA-256", encoder.encode(envelope.sdp))
    );
    if (calculatedHash !== envelope.sdp_hash) fail("SDP_HASH_MISMATCH");

    const actualFp = await fingerprintForSpki(envelope.pub);
    if (actualFp !== envelope.from_fp) fail("FROM_FINGERPRINT_MISMATCH");
    const publicKey = await cryptoApi().subtle.importKey(
      "spki", decodeB64url(envelope.pub),
      { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]
    );
    const validSignature = await cryptoApi().subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      publicKey,
      decodeB64url(envelope.sig),
      encoder.encode(canonicalPayload(envelope))
    );
    if (!validSignature) fail("BAD_SIGNATURE");

    // Commit replay state only after every cryptographic and binding check.
    // These cache operations are synchronous, so only one concurrent Answer
    // can consume the same pending Offer.
    if (envelope.type === "answer") {
      const consumed = cache.consumeOffer(envelope.call_id, envelope.offer_nonce);
      if (!consumed) fail("PENDING_OFFER_ALREADY_CONSUMED");
    }
    if (!cache.rememberNonce(envelope.nonce, envelope.expires)) fail("REPLAY_DETECTED");
    if (envelope.type === "offer") {
      if (!cache.rememberOffer ||
          !cache.rememberOffer(envelope.call_id, envelope.nonce, {
            from_fp: envelope.from_fp, to_fp: envelope.to_fp, expires: envelope.expires
          })) fail("DUPLICATE_PENDING_OFFER");
    }

    return Object.freeze({
      verified: true,
      version: VERSION,
      type: envelope.type,
      call_id: envelope.call_id,
      from_fp: envelope.from_fp,
      to_fp: envelope.to_fp,
      publicKeySpki: envelope.pub,
      sdp: envelope.sdp,
      issued: envelope.issued,
      expires: envelope.expires,
      nonce: envelope.nonce,
      offer_nonce: envelope.type === "answer" ? envelope.offer_nonce : undefined
    });
  }

  return Object.freeze({
    createSignedCallChallengeV2,
    verifySignedCallChallengeV2,
    createSignedCallChallengeV2ReplayCache,
    constants: Object.freeze({
      version: VERSION,
      maxTtlMs: MAX_TTL_MS,
      maxClockSkewMs: MAX_CLOCK_SKEW_MS,
      algorithm: ALGORITHM,
      domain: DOMAIN
    })
  });
});

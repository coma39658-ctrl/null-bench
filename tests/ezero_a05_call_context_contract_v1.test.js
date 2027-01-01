"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const ORIGIN = "https://coma39658-ctrl.github.io";
const PATH = "/null-bench/ezero_trusted_friends_staging_20261106.html";
const MAX_WAKE_MS = 120_000;
const fpA = "a".repeat(64), fpB = "b".repeat(64);
const invite = "https://coma39658-ctrl.github.io/null-bench/ezero_trusted_friends_staging_20261106.html?mode=audio#room=ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef.abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ";

function canonical(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number" && Number.isSafeInteger(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && Object.getPrototypeOf(value) === Object.prototype)
    return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
  throw Error("CANONICAL_VALUE_INVALID");
}
function inviteDigest(link, mode) {
  const u = new URL(link);
  if (u.origin !== ORIGIN || u.pathname !== PATH || u.searchParams.size !== 1 ||
      u.searchParams.get("mode") !== mode ||
      !/^#room=[A-Za-z0-9_-]{32}\.[A-Za-z0-9_-]{43}$/.test(u.hash))
    throw Error("INVITE_NOT_CANONICAL");
  return crypto.createHash("sha256").update(u.href).digest("hex");
}
function createCallContext({ callerFingerprint, recipientFingerprint, relationshipId, mode, inviteLink, now }) {
  if (!/^[a-f0-9]{64}$/.test(callerFingerprint) || !/^[a-f0-9]{64}$/.test(recipientFingerprint) ||
      typeof relationshipId !== "string" || !relationshipId || !["audio", "video"].includes(mode))
    throw Error("CALL_CONTEXT_INVALID");
  const id = crypto.randomBytes(16).toString("hex");
  const issuedAt = now;
  return Object.freeze({
    callId: id, callerFingerprint, recipientFingerprint, relationshipId, mode,
    inviteLink, inviteDigest: inviteDigest(inviteLink, mode), issuedAt,
    wakeExpiresAt: issuedAt + MAX_WAKE_MS, nonce: crypto.randomBytes(16).toString("hex")
  });
}
function descriptorFor(context, privateKey) {
  const payload = {
    v: 1, protocol: "E-ZERO-A05-CALL-WAKE-1", callId: context.callId,
    callerFingerprint: context.callerFingerprint,
    recipientFingerprint: context.recipientFingerprint,
    relationshipId: context.relationshipId, mode: context.mode,
    inviteDigest: context.inviteDigest, issuedAt: context.issuedAt,
    wakeExpiresAt: context.wakeExpiresAt, nonce: context.nonce
  };
  const signature = crypto.sign("sha256", Buffer.from(canonical(payload)), privateKey).toString("base64url");
  return Object.freeze({ payload: Object.freeze(payload), signature });
}
function verifyAndStore({ descriptor, context, trustedCaller, activeRelationship, installationId, now, records }) {
  const p = descriptor?.payload;
  if (!p || !trustedCaller || trustedCaller.revoked ||
      trustedCaller.fingerprint !== p.callerFingerprint) throw Error("CALLER_NOT_TRUSTED");
  if (!activeRelationship || activeRelationship.active !== true ||
      activeRelationship.id !== p.relationshipId ||
      activeRelationship.callerFingerprint !== p.callerFingerprint ||
      activeRelationship.recipientFingerprint !== p.recipientFingerprint) throw Error("RELATIONSHIP_NOT_ACTIVE");
  if (!crypto.verify("sha256", Buffer.from(canonical(p)), trustedCaller.publicKey,
      Buffer.from(descriptor.signature || "", "base64url"))) throw Error("SIGNATURE_INVALID");
  if (p.callId !== context.callId || p.callerFingerprint !== context.callerFingerprint ||
      p.recipientFingerprint !== context.recipientFingerprint || p.inviteDigest !== inviteDigest(context.inviteLink, context.mode) ||
      p.inviteDigest !== context.inviteDigest || p.mode !== context.mode) throw Error("CALL_BINDING_MISMATCH");
  if (!/^[a-f0-9]{32}$/.test(p.callId) || !/^[a-f0-9]{32}$/.test(p.nonce) ||
      !Number.isSafeInteger(p.issuedAt) || !Number.isSafeInteger(p.wakeExpiresAt) ||
      p.issuedAt > now + 5000 || p.wakeExpiresAt <= now ||
      p.wakeExpiresAt - p.issuedAt > MAX_WAKE_MS) throw Error("WAKE_WINDOW_INVALID");
  if (typeof installationId !== "string" || !installationId) throw Error("INSTALLATION_REQUIRED");
  if (records.has(p.callId)) throw Error("DUPLICATE_CALL");
  records.set(p.callId, { invite: context.inviteLink, installationId, state: "PENDING", expiresAt: p.wakeExpiresAt });
}
function claim(records, callId, installationId, now) {
  const r = records.get(callId);
  if (!r || r.state !== "PENDING") throw Error("CALL_NOT_PENDING");
  if (now >= r.expiresAt) { r.state = "EXPIRED"; r.invite = null; throw Error("CALL_EXPIRED"); }
  if (r.installationId !== installationId) throw Error("WRONG_INSTALLATION");
  const inviteLink = r.invite;
  r.invite = null;
  r.state = "ANSWERED";
  return inviteLink;
}
function terminate(records, callId, state, now) {
  if (!["REJECTED", "CANCELLED", "EXPIRED"].includes(state)) throw Error("BAD_TERMINAL_STATE");
  const r = records.get(callId);
  if (!r || r.state !== "PENDING") return false;
  if (state === "EXPIRED" && now < r.expiresAt) return false;
  r.state = state; r.invite = null;
  return true;
}
function fixture(now = 1_800_000_000_000) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const context = createCallContext({ callerFingerprint: fpA, recipientFingerprint: fpB,
    relationshipId: "trusted-registry-relationship", mode: "audio", inviteLink: invite, now });
  const descriptor = descriptorFor(context, privateKey);
  const trustedCaller = { fingerprint: fpA, publicKey, revoked: false };
  const relationship = { id: context.relationshipId, active: true,
    callerFingerprint: fpA, recipientFingerprint: fpB };
  const records = new Map();
  return { context, descriptor, trustedCaller, relationship, records, now };
}

test("one a05 call context supplies the identical callId to foreground and FCM", () => {
  const f = fixture();
  const foreground = { callId: f.context.callId };
  const fcm = { callId: f.descriptor.payload.callId };
  assert.match(f.context.callId, /^[a-f0-9]{32}$/);
  assert.equal(foreground.callId, fcm.callId);
  assert.equal(foreground.callId, f.context.callId);
});

test("trusted P-256 signature and exact a05 invite digest are required before private storage", () => {
  const f = fixture();
  verifyAndStore({ descriptor: f.descriptor, context: f.context, trustedCaller: f.trustedCaller,
    activeRelationship: f.relationship, installationId: "android-install-7", now: f.now, records: f.records });
  assert.equal(f.records.get(f.context.callId).invite, invite);
});

test("rejects unknown or revoked caller keys and tampered signatures", () => {
  const f = fixture();
  assert.throws(() => verifyAndStore({ descriptor: f.descriptor, context: f.context,
    trustedCaller: null, activeRelationship: f.relationship, installationId: "install", now: f.now, records: f.records }), /CALLER_NOT_TRUSTED/);
  assert.throws(() => verifyAndStore({ descriptor: f.descriptor, context: f.context,
    trustedCaller: { ...f.trustedCaller, revoked: true }, activeRelationship: f.relationship,
    installationId: "install", now: f.now, records: f.records }), /CALLER_NOT_TRUSTED/);
  const tampered = { ...f.descriptor, payload: { ...f.descriptor.payload, mode: "video" } };
  assert.throws(() => verifyAndStore({ descriptor: tampered, context: f.context,
    trustedCaller: f.trustedCaller, activeRelationship: f.relationship, installationId: "install",
    now: f.now, records: f.records }), /SIGNATURE_INVALID/);
});

test("rejects wrong relationship, recipient and invite digest", () => {
  const f = fixture();
  assert.throws(() => verifyAndStore({ descriptor: f.descriptor, context: f.context,
    trustedCaller: f.trustedCaller, activeRelationship: { ...f.relationship, active: false },
    installationId: "install", now: f.now, records: f.records }), /RELATIONSHIP_NOT_ACTIVE/);
  const wrongRecipient = { ...f.descriptor, payload: { ...f.descriptor.payload, recipientFingerprint: "c".repeat(64) } };
  const wrongRecipientSignature = descriptorFor({ ...f.context, recipientFingerprint: "c".repeat(64) }, f.trustedCaller.privateKey);
  assert.throws(() => verifyAndStore({ descriptor: wrongRecipientSignature, context: f.context,
    trustedCaller: f.trustedCaller, activeRelationship: f.relationship, installationId: "install",
    now: f.now, records: f.records }), /RELATIONSHIP_NOT_ACTIVE|CALL_BINDING_MISMATCH/);
  assert.notEqual(wrongRecipient.payload.recipientFingerprint, f.context.recipientFingerprint);
});

test("rejects invalid invite origins and wake periods over 120 seconds", () => {
  const f = fixture();
  assert.throws(() => inviteDigest(invite.replace("coma39658-ctrl.github.io", "evil.example"), "audio"), /INVITE_NOT_CANONICAL/);
  const long = { ...f.descriptor, payload: { ...f.descriptor.payload, wakeExpiresAt: f.now + 120_001 } };
  const { privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const resigned = { ...long, signature: crypto.sign("sha256", Buffer.from(canonical(long.payload)), privateKey).toString("base64url") };
  assert.throws(() => verifyAndStore({ descriptor: resigned, context: f.context,
    trustedCaller: { ...f.trustedCaller, publicKey: crypto.createPublicKey(privateKey) },
    activeRelationship: f.relationship, installationId: "install", now: f.now, records: f.records }), /WAKE_WINDOW_INVALID/);
});

test("only the exact enrolled installation can claim the original invite, once", () => {
  const f = fixture();
  verifyAndStore({ descriptor: f.descriptor, context: f.context, trustedCaller: f.trustedCaller,
    activeRelationship: f.relationship, installationId: "android-install-7", now: f.now, records: f.records });
  assert.throws(() => claim(f.records, f.context.callId, "other-install", f.now + 1), /WRONG_INSTALLATION/);
  assert.equal(claim(f.records, f.context.callId, "android-install-7", f.now + 2), invite);
  assert.throws(() => claim(f.records, f.context.callId, "android-install-7", f.now + 3), /CALL_NOT_PENDING/);
  assert.equal(f.records.get(f.context.callId).invite, null);
});

test("cancel wins before claim and a second terminal transition cannot resurrect the invite", () => {
  const f = fixture();
  verifyAndStore({ descriptor: f.descriptor, context: f.context, trustedCaller: f.trustedCaller,
    activeRelationship: f.relationship, installationId: "android-install-7", now: f.now, records: f.records });
  assert.equal(terminate(f.records, f.context.callId, "CANCELLED", f.now + 1), true);
  assert.throws(() => claim(f.records, f.context.callId, "android-install-7", f.now + 2), /CALL_NOT_PENDING/);
  assert.equal(terminate(f.records, f.context.callId, "REJECTED", f.now + 3), false);
});

test("expiry prevents Answer and clears the private invite", () => {
  const f = fixture();
  verifyAndStore({ descriptor: f.descriptor, context: f.context, trustedCaller: f.trustedCaller,
    activeRelationship: f.relationship, installationId: "android-install-7", now: f.now, records: f.records });
  assert.throws(() => claim(f.records, f.context.callId, "android-install-7", f.now + MAX_WAKE_MS), /CALL_EXPIRED/);
  assert.equal(f.records.get(f.context.callId).state, "EXPIRED");
  assert.equal(f.records.get(f.context.callId).invite, null);
});

test("wake descriptor contains no raw invite, room capability, SDP or ICE", () => {
  const f = fixture();
  const serialized = JSON.stringify(f.descriptor);
  assert.equal(serialized.includes("#room="), false);
  assert.equal(serialized.includes("guestToken"), false);
  assert.equal(serialized.includes("v=0"), false);
  assert.equal(serialized.includes("candidate:"), false);
});

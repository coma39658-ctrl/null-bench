import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { canonicalCallWakeV1, normalizeP256Signature, signCallWakeV1 } from "./call_wake_signing_v1.js";

globalThis.crypto ??= webcrypto;

const NOW = 1_800_000_000_000;
const valid = {
  call_id: "call_12345678",
  mode: "AUDIO",
  nonce: "nonce_1234567890"
};

async function keyPair() {
  return crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]
  );
}

test("canonical encoder rejects malformed call IDs and expiry encodings", () => {
  for (const call_id of ["short", "call/12345678", "x".repeat(129)]) {
    assert.throws(() => canonicalCallWakeV1({
      wake_v: "1", ...valid, call_id, expires_at: String(NOW + 90_000)
    }), TypeError);
  }
  for (const expires_at of ["180000009000", "18000000900000", "1.8e12", "-1"]) {
    assert.throws(() => canonicalCallWakeV1({
      wake_v: "1", ...valid, expires_at
    }), TypeError);
  }
});

test("signer rejects invalid mode, nonce, call ID, and unsafe clock", async () => {
  const pair = await keyPair();
  for (const overrides of [
    { mode: "TEXT" },
    { nonce: "short" },
    { call_id: "call/12345678" },
    { nowMillis: Number.MAX_SAFE_INTEGER + 1 },
    { nowMillis: -1 }
  ]) {
    await assert.rejects(
      signCallWakeV1({ privateKey: pair.privateKey, ...valid, nowMillis: NOW, ...overrides }),
      TypeError
    );
  }
});

test("signed envelope has bounded lifetime and contains only wake protocol fields", async () => {
  const pair = await keyPair();
  const envelope = await signCallWakeV1({ privateKey: pair.privateKey, ...valid, nowMillis: NOW });
  assert.deepEqual(
    Object.keys(envelope).sort(),
    ["call_id", "expires_at", "mode", "nonce", "server_sig", "wake_v"].sort()
  );
  assert.equal(Number(envelope.expires_at) - NOW, 90_000);
  assert.match(envelope.server_sig, /^[A-Za-z0-9_-]+$/);
  assert.equal(envelope.server_sig.includes("="), false);
});

test("signer rejects non-signing and non-P256 key material", async () => {
  const pair = await keyPair();
  await assert.rejects(
    signCallWakeV1({ privateKey: pair.publicKey, ...valid, nowMillis: NOW }),
    TypeError
  );
  const hmac = await crypto.subtle.generateKey(
    { name: "HMAC", hash: "SHA-256", length: 256 }, true, ["sign", "verify"]
  );
  await assert.rejects(
    signCallWakeV1({ privateKey: hmac, ...valid, nowMillis: NOW }),
    TypeError
  );
});

const P256_ORDER = BigInt("0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551");
const P256_HALF_ORDER = P256_ORDER / 2n;
function scalarBytes(value) {
  const out = new Uint8Array(32);
  for (let i = 31; i >= 0; i -= 1) { out[i] = Number(value & 255n); value >>= 8n; }
  return out;
}
function scalarValue(bytes) {
  return bytes.reduce((n, b) => (n << 8n) | BigInt(b), 0n);
}

test("P-256 signature normalization enforces scalar ranges and low-S", async () => {
  const pair = await keyPair();
  const raw = new Uint8Array(await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" }, pair.privateKey,
    canonicalCallWakeV1({ wake_v: "1", ...valid, expires_at: String(NOW + 90_000) })
  ));
  const r = scalarValue(raw.slice(0, 32));
  const s = scalarValue(raw.slice(32));
  assert.ok(r >= 1n && r < P256_ORDER);
  assert.ok(s >= 1n && s < P256_ORDER);
  const normalized = normalizeP256Signature(raw);
  const normalizedS = scalarValue(normalized.slice(32));
  assert.ok(normalizedS >= 1n && normalizedS <= P256_HALF_ORDER);
  assert.equal(scalarValue(normalized.slice(0, 32)), r);
  const highS = new Uint8Array(64);
  highS.set(raw.slice(0, 32));
  highS.set(scalarBytes(P256_ORDER - (s <= P256_HALF_ORDER ? s : P256_ORDER - s)), 32);
  assert.ok(scalarValue(normalizeP256Signature(highS).slice(32)) <= P256_HALF_ORDER);
  for (const bad of [
    new Uint8Array(64),
    (() => { const x = new Uint8Array(64); x.fill(255, 0, 32); x.set(raw.slice(32), 32); return x; })(),
    (() => { const x = new Uint8Array(64); x.set(raw.slice(0, 32)); x.fill(255, 32); return x; })()
  ]) assert.throws(() => normalizeP256Signature(bad), TypeError);
});

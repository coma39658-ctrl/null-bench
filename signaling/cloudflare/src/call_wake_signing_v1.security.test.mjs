import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { canonicalCallWakeV1, signCallWakeV1 } from "./call_wake_signing_v1.js";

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

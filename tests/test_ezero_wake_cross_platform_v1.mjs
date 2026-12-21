import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { generateKeyPairSync, createPublicKey, verify as verifySignature } from "node:crypto";
import {
  canonicalWakeMessage,
  rawEcdsaSignatureToDer,
  signWakePayload
} from "../signaling/ezero-connect-v1/android_wake.mjs";

function derIntegerBody(bytes) {
  let start = 0;
  while (start < bytes.length - 1 && bytes[start] === 0) start++;
  const body = [...bytes.slice(start)];
  if (body[0] & 0x80) body.unshift(0);
  return body;
}

function assertDerIntegerBoundaryVectors() {
  const cases = [
    { r: new Uint8Array(32).fill(0), s: new Uint8Array(32).fill(0), expectedR: [0], expectedS: [0] },
    { r: Uint8Array.from([0x80, ...new Array(31).fill(0x11)]), s: Uint8Array.from([0x7f, ...new Array(31).fill(0x22)]), expectedRPrefix: [0, 0x80], expectedSPrefix: [0x7f] },
    { r: Uint8Array.from([0, 0, 0x80, ...new Array(29).fill(0x33)]), s: Uint8Array.from([0, 0, 0x7f, ...new Array(29).fill(0x44)]), expectedRPrefix: [0, 0x80], expectedSPrefix: [0x7f] }
  ];
  for (const item of cases) {
    const der = rawEcdsaSignatureToDer(Uint8Array.from([...item.r, ...item.s]));
    assert.equal(der[0], 0x30, "DER signature is a SEQUENCE");
    assert.equal(der[1], der.length - 2, "short-form DER sequence length is exact");
    const rLength = der[3];
    const r = [...der.slice(4, 4 + rLength)];
    const sOffset = 4 + rLength;
    assert.equal(der[sOffset], 0x02, "second component is INTEGER");
    const sLength = der[sOffset + 1];
    const s = [...der.slice(sOffset + 2, sOffset + 2 + sLength)];
    if (item.expectedR) assert.deepEqual(r, item.expectedR);
    if (item.expectedS) assert.deepEqual(s, item.expectedS);
    if (item.expectedRPrefix) assert.deepEqual(r.slice(0, 2), item.expectedRPrefix);
    if (item.expectedSPrefix) assert.deepEqual(s.slice(0, 1), item.expectedSPrefix);
    assert.equal(sOffset + 2 + sLength, der.length, "DER sequence has no trailing bytes");
  }
}

const [mode, fileFlag, filePath] = process.argv.slice(2);
assert.equal(fileFlag, "--file", "usage: node test_ezero_wake_cross_platform_v1.mjs <prepare|verify-android> --file <path>");
assert.ok(filePath, "cross-platform vector path is required");

if (mode === "prepare") {
  assertDerIntegerBoundaryVectors();
  const pair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const privateKeyPkcs8 = pair.privateKey.export({ type: "pkcs8", format: "der" });
  const publicKeySpki = pair.publicKey.export({ type: "spki", format: "der" });
  const now = Date.now();
  const payload = {
    wake_v: "1",
    call_id: "crossPlatformCall_20261221",
    mode: "VIDEO",
    expires_at: String(now + 90_000),
    nonce: "crossPlatformNonce_20261221"
  };
  const signed = await signWakePayload(payload, privateKeyPkcs8.toString("base64"), now);
  const publicKey = createPublicKey({ key: publicKeySpki, format: "der", type: "spki" });
  assert.equal(verifySignature(
    "sha256",
    Buffer.from(canonicalWakeMessage(signed)),
    { key: publicKey, dsaEncoding: "der" },
    Buffer.from(signed.server_sig, "base64url")
  ), true, "JavaScript signature self-check passes before Android cross-verification");
  const lines = [
    "wake_v=" + payload.wake_v,
    "call_id=" + payload.call_id,
    "mode=" + payload.mode,
    "expires_at=" + payload.expires_at,
    "nonce=" + payload.nonce,
    "now_millis=" + now,
    "private_key_pkcs8_base64=" + privateKeyPkcs8.toString("base64"),
    "public_key_spki_base64=" + publicKeySpki.toString("base64"),
    "javascript_signature_base64url=" + signed.server_sig
  ];
  await writeFile(filePath, lines.join("\n") + "\n", { mode: 0o600 });
  console.log("PASS generated ephemeral test-only P-256 vector and JavaScript DER signature");
} else if (mode === "verify-android") {
  const raw = await readFile(filePath, "utf8");
  const values = Object.fromEntries(raw.trim().split(/\r?\n/).map(line => {
    const index = line.indexOf("=");
    return [line.slice(0, index), line.slice(index + 1)];
  }));
  assert.ok(values.android_signature_base64url, "Android JVM test must write its signature");
  const publicKey = createPublicKey({
    key: Buffer.from(values.public_key_spki_base64, "base64"),
    format: "der",
    type: "spki"
  });
  const payload = {
    wake_v: values.wake_v,
    call_id: values.call_id,
    mode: values.mode,
    expires_at: values.expires_at,
    nonce: values.nonce
  };
  assert.equal(verifySignature(
    "sha256",
    Buffer.from(canonicalWakeMessage(payload)),
    { key: publicKey, dsaEncoding: "der" },
    Buffer.from(values.android_signature_base64url, "base64url")
  ), true, "Android-generated DER signature verifies in JavaScript");
  console.log("PASS Android-generated ECDSA DER signature verified by JavaScript");
} else {
  throw new Error("mode must be prepare or verify-android");
}

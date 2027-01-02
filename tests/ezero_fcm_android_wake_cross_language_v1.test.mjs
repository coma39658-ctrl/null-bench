import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";
import { createSignedCallWake } from "../signaling/cloudflare/src/fcm_call_wake_sender_v1.js";

globalThis.crypto ??= webcrypto;

const now = 1_800_000_000_000;
const pair = await crypto.subtle.generateKey(
  { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]
);
const privateKey = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
const publicKey = new Uint8Array(await crypto.subtle.exportKey("spki", pair.publicKey));
const b64url = bytes => Buffer.from(bytes).toString("base64url");
const b64 = bytes => Buffer.from(bytes).toString("base64");
const input = {
  callId: "call_12345678",
  mode: "AUDIO",
  expiresAt: now + 90_000,
  nonce: "nonce_1234567890"
};
const wake = await createSignedCallWake(
  { CALL_WAKE_SIGNING_PRIVATE_KEY_PKCS8_BASE64URL: b64url(privateKey) },
  input,
  now
);
assert.equal(wake.wake_v, "1");
assert.equal(wake.call_id, input.callId);
assert.equal(wake.mode, input.mode);
assert.equal(wake.expires_at, String(input.expiresAt));
assert.equal(wake.nonce, input.nonce);
assert.match(wake.server_sig, /^[A-Za-z0-9_-]+$/);

const lines = [
  ["wake_v", wake.wake_v],
  ["call_id", wake.call_id],
  ["mode", wake.mode],
  ["expires_at", wake.expires_at],
  ["nonce", wake.nonce],
  ["server_sig", wake.server_sig],
  ["public_key_spki_base64", b64(publicKey)],
  ["now_millis", String(now)]
].map(([key, value]) => `${key}=${value}`).join("\n") + "\n";
const output = "android/app/src/test/resources/ezero-call-wake-cross-language.properties";
await mkdir("android/app/src/test/resources", { recursive: true });
await writeFile(output, lines, "utf8");
console.log("EZERO_FCM_ANDROID_WAKE_CROSS_LANGUAGE_FIXTURE_PASS");

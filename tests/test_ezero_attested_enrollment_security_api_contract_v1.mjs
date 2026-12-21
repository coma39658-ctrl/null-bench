import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const path = new URL("../android/EZERO_ATTESTED_ENROLLMENT_SECURITY_API_CONTRACT_REVISION_V1.md", import.meta.url);
const doc = readFileSync(path, "utf8");

const required = [
  "DESIGN / STATIC CONTRACT ONLY / NOT IMPLEMENTED",
  "FID Registry Coordinator",
  "HMAC-SHA-256",
  "RESERVED",
  "COMMITTED",
  "same-FID race",
  "device_epoch",
  "revocation-outbox",
  "authoritative enrollment state",
  "60 seconds maximum",
  "10 minutes",
  "approval_nonce",
  "EZERO-ANDROID-ENROLL-POP-V1",
  "base64url-without-padding",
  "IEEE P1363 raw",
  "exactly 64 bytes",
  "DER signatures",
  "160 KiB maximum",
  "96 KiB",
  "duplicate JSON keys",
  "submittedDeviceSpkiBase64",
  "leaf attested public key",
  "AES-256-GCM",
  "96-bit nonce",
  "wrapped DEK",
  "key-version",
  "Cloudflare Access Service Auth",
  "HMAC-SHA-256 key",
  "30 seconds",
  "durable shared storage",
  "response MAC or signature",
  "No delivery until FID registry commit",
  "No secrets, Firebase project, FID",
  "a05"
];

for (const clause of required) {
  test(`contract contains: ${clause}`, () => {
    assert.ok(doc.includes(clause), `Missing required contract clause: ${clause}`);
  });
}

test("contract does not claim implementation or deployment", () => {
  assert.match(doc, /NOT IMPLEMENTED/);
  assert.match(doc, /No runtime endpoint/);
  assert.match(doc, /merge, PR or deployment is implemented or authorized/i);
});

test("FID is never authorized before Root approval", () => {
  const section = doc.slice(doc.indexOf("## 3. API contract additions"), doc.indexOf("## 4. Worker-to-verifier"));
  assert.match(section, /Only `APPROVED_PENDING_FID`/);
  assert.match(section, /No FID is accepted/i);
});

test("revocation gate is mandatory before every wake dispatch", () => {
  assert.match(doc, /Every wake-dispatch path MUST perform a fresh authorization check/);
  assert.match(doc, /If the authority is unavailable, dispatch is denied/);
});

test("cross-object operations are not misrepresented as atomic", () => {
  assert.match(doc, /not a claim of a cross-Durable-Object atomic transaction/i);
  assert.match(doc, /durable outbox\/inbox events/);
});

test("a05 and active services remain explicit non-goals", () => {
  assert.match(doc, /existing a05 page, signaling Worker, trusted-inbox Worker/);
  assert.match(doc, /No runtime endpoint, Android code/);
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const doc = readFileSync(new URL("../android/EZERO_ATTESTED_ENROLLMENT_SECURITY_AUDIT_FINDINGS_V1.md", import.meta.url), "utf8");

test("cross-object revocation is non-atomic and fail-closed", () => {
  assert.match(doc, /cannot atomically mutate another object's private storage/i);
  assert.match(doc, /authoritative send gate/i);
  assert.match(doc, /idempotently/i);
  assert.match(doc, /dispatch is denied/i);
});

test("FID index key rotation preserves global uniqueness", () => {
  assert.match(doc, /dedicated stable registry-index key/i);
  assert.match(doc, /both old and new indexes|both old and new/i);
  assert.match(doc, /reconciliation/i);
  assert.match(doc, /do not rotate the index key online/i);
});

test("P-256 signatures require canonical low-S P1363", () => {
  assert.match(doc, /exactly 64-byte P1363/i);
  assert.match(doc, /1 <= s <= n\/2/);
  assert.match(doc, /Reject high-S/i);
  assert.match(doc, /strict DER/i);
});

test("Root approval timestamps are server-issued", () => {
  assert.match(doc, /approval_issued_at/);
  assert.match(doc, /approval_expires_at/);
  assert.match(doc, /accepted_at_server/);
  assert.match(doc, /Replace ambiguous approved_at/i);
});

test("Firebase unregister, installation deletion and E-ZERO revocation differ", () => {
  assert.match(doc, /three distinct lifecycle operations/i);
  assert.match(doc, /FCM unregister\(\)/i);
  assert.match(doc, /Firebase Installation deletion/i);
  assert.match(doc, /E-ZERO device revocation/i);
});

test("FCM wake hints never authorize invitations", () => {
  assert.match(doc, /queued or delayed FCM messages as untrusted hints/i);
  assert.match(doc, /Accept must fetch from E-ZERO/i);
});

test("findings are design-only and preserve a05", () => {
  assert.match(doc, /READ-ONLY FINDINGS \/ DESIGN ONLY \/ NOT IMPLEMENTED/);
  assert.match(doc, /No Android runtime code/);
  assert.match(doc, /a05 page/);
});

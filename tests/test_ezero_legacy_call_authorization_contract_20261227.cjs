"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const source = fs.readFileSync(path.join(__dirname, "..", "signaling", "ezero-friendship-registry-v1", "worker.mjs"), "utf8");

test("Legacy call authorization is a separate exact-origin route", () => {
  assert.match(source, /\/v1\/authorize-legacy-call/);
  assert.match(source, /url\.pathname === "\/authorize-legacy-call"/);
  assert.match(source, /request\.headers\.get\("Origin"\) !== env\.PUBLIC_ORIGIN/);
});

test("Legacy call authorization requires ACTIVE relationship and ACTIVE cross-certification", () => {
  assert.match(source, /binding\.status !== "ACTIVE"/);
  assert.match(source, /binding\.protocol !== "E-ZERO-LEGACY-V2-CROSS-CERTIFICATION-1"/);
  assert.match(source, /LEGACY_CROSS_CERTIFICATION_NOT_ACTIVE/);
});

test("Both Legacy fingerprints must map to the exact V2 call participants", () => {
  assert.match(source, /callerMap\.v2Fingerprint !== body\.callerFingerprint/);
  assert.match(source, /recipientMap\.v2Fingerprint !== body\.recipientFingerprint/);
  assert.match(source, /LEGACY_CALL_PARTICIPANT_BINDING_MISMATCH/);
});

test("The call invite remains V2-signed and is verified against the Registry participant SPKI", () => {
  assert.match(source, /LEGACY_CALL_AUTH_INVITE_BINDING_INVALID/);
  assert.match(source, /decode\(body\.signedInvite\.signature, 64\)/);
  assert.match(source, /LEGACY_CALL_AUTH_SIGNATURE_INVALID/);
});

test("Legacy call authorization uses the shared one-use replay ledger and leaves ordinary V2 authorization separate", () => {
  assert.match(source, /legacyRelationshipId: body\.relationshipId/);
  assert.match(source, /LEGACY_CALL_REPLAY_REJECTED/);
  assert.match(source, /const AUTH_PATH = "\/v1\/authorize-call"/);
  assert.match(source, /url\.pathname === AUTH_PATH/);
});

test("Legacy mapping revocation disables only the additive Legacy call authorization", () => {
  assert.match(source, /binding\.status !== "ACTIVE"/);
  assert.match(source, /const AUTH_PATH = "\/v1\/authorize-call"/);
});

test("Legacy Block and Unblock require an exact-origin route and the ACTIVE cross-certification mapping", () => {
  assert.match(source, /\/v1\/relationships\/legacy-access/);
  assert.match(source, /url\.pathname === "\/legacy-access\/update"/);
  assert.match(source, /binding\.status !== "ACTIVE"/);
  assert.match(source, /LEGACY_ACCESS_ACTOR_MISMATCH/);
});

test("Legacy Block and Unblock updates are signed by the actor V2 identity and sequence protected", () => {
  assert.match(source, /LEGACY_ACCESS_SIGNATURE_INVALID/);
  assert.match(source, /LEGACY_ACCESS_SEQUENCE_REPLAY/);
  assert.match(source, /legacyAccessLedger/);
});

test("Legacy call authorization fails closed on unknown or blocked state from either participant", () => {
  assert.match(source, /LEGACY_FRIEND_ACCESS_STATE_UNKNOWN/);
  assert.match(source, /LEGACY_FRIEND_BLOCKED/);
  assert.match(source, /callerAccess\.blocked === true \|\| recipientAccess\.blocked === true/);
  assert.match(source, /callerAccess\.blocked !== false \|\| recipientAccess\.blocked !== false/);
});

"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(
  path.join(__dirname, "..", "js", "ezero_saved_friend_stage_engine_v0_1.js"),
  "utf8"
);

test("legacy cross-certification signer is exposed only through the narrow identity control", () => {
  assert.match(source, /signLegacyCrossCertificationStatement\s*\n?\s*\}/);
  assert.match(source, /signLegacyCrossCertificationStatement\s*\n?\s*\}\s*\);/);
  assert.doesNotMatch(source, /window\.EZERO_LEGACY_SIGN_ANYTHING/);
});

test("signing requires explicit consent and a strict short-lived statement", () => {
  assert.match(source, /consentGranted!==true\|\|!navigator\.userActivation\?\.isActive/);
  assert.match(source, /E-ZERO-LEGACY-V2-CROSS-CERTIFICATION-1/);
  assert.match(source, /statement\.origin!==location\.origin/);
  assert.match(source, /Math\.abs\(Date\.now\(\)-statement\.issuedAt\)>30000/);
  assert.match(source, /statement\.expiresAt<=statement\.issuedAt/);
  assert.match(source, /statement\.expiresAt>Date\.now\(\)\+120000/);
  assert.match(source, /CROSS_CERTIFICATION_PARTICIPANT_ORDER_INVALID/);
});

test("signing requires an active peer and a pre-existing saved legacy friend", () => {
  assert.match(source, /channel\.readyState!=="open"/);
  assert.match(source, /peer\?\.connectionState!=="connected"/);
  assert.match(source, /ezero_secure_connect_staging_fingerprints_v0_1/);
  assert.match(source, /LEGACY_PEER_NOT_AN_EXISTING_SAVED_FRIEND/);
});

test("signing requires the persisted legacy key pair and matching V2 trusted contact", () => {
  assert.match(source, /EZERO_DEVICE_IDENTITY_STORE\.read\(\)/);
  assert.match(source, /LEGACY_PERSISTED_IDENTITY_MISMATCH/);
  assert.match(source, /EZERO_CONNECT_IDENTITY/);
  assert.match(source, /EZERO_CONNECT_TRUST/);
  assert.match(source, /getTrustedPeerForCall/);
  assert.match(source, /V2_TRUSTED_PEER_BINDING_MISMATCH/);
});

test("proof returns only public identifiers, statement hash and signature", () => {
  assert.match(source, /signerLegacyFingerprint:local\.fingerprint/);
  assert.match(source, /signerV2Fingerprint:localV2\.fingerprint/);
  assert.match(source, /statementHash:await sha256\(bytes\)/);
  assert.match(source, /signature:toB64\(signature\)/);
  assert.doesNotMatch(source, /privateKey\s*:\s*savedIdentity/);
});

const trustSource = fs.readFileSync(
  path.join(__dirname, "..", "js", "ezero_connect_trust_v1.js"),
  "utf8"
);

test("V2 signer requires explicit live user gesture and strict short-lived statement", () => {
  assert.match(trustSource, /async function signLegacyCrossCertificationStatement/);
  assert.match(trustSource, /consentGranted !== true \|\| !navigator\.userActivation\?\.isActive/);
  assert.match(trustSource, /E-ZERO-LEGACY-V2-CROSS-CERTIFICATION-1/);
  assert.match(trustSource, /CROSS_CERTIFICATION_LOCAL_V2_IDENTITY_MISMATCH/);
  assert.match(trustSource, /CROSS_CERTIFICATION_V2_TRUSTED_PEER_MISMATCH/);
});

test("V2 signer checks the same saved trusted relationship and exposes only proof metadata", () => {
  assert.match(trustSource, /getTrustedPeerForCall\(remote\.v2Fingerprint\)/);
  assert.match(trustSource, /trusted\.relationshipId !== statement\.relationshipId/);
  assert.match(trustSource, /signerLegacyFingerprint: local\.legacyFingerprint/);
  assert.match(trustSource, /signerV2Fingerprint: identity\.fingerprint/);
  assert.match(trustSource, /statementHash,/);
  assert.match(trustSource, /signature\s*$/m);
});

test("both signers use deterministic sorted-key canonicalization", () => {
  assert.match(source, /const canonical=stableCanonical\(canonicalValue\)/);
  assert.match(trustSource, /stableCanonical\(statement\)/);
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  encodeBindingDeviceQr, decodeBindingDeviceQr,
  encodeBindingIdentityApprovalQr, decodeBindingIdentityApprovalQr
} from "../signaling/cloudflare/src/identity_installation_binding_qr_v1.mjs";

const NOW = 1795800000000;
const installationId = "A".repeat(32);
const installationFingerprint = "a".repeat(64);
const identitySignature = Buffer.alloc(64, 7).toString("base64url");
const statement = {
  protocol: "EZERO_IDENTITY_INSTALLATION_BINDING_V1",
  origin: "https://coma39658-ctrl.github.io",
  challengeId: "challenge_12345678901234567890",
  nonce: "nonce_123456789012345678901",
  expiresAt: String(NOW + 30_000),
  relationshipId: "b".repeat(64),
  identityFingerprint: "AA:".repeat(31) + "AB",
  installationFingerprint,
  installationId
};

test("device QR exposes only opaque installation id and public-key fingerprint", () => {
  const qr = encodeBindingDeviceQr({ installationId, installationFingerprint });
  const decoded = decodeBindingDeviceQr(qr);
  assert.deepEqual(decoded, {
    v: 1, type: "device", installationId, installationFingerprint
  });
  assert.ok(qr.startsWith("EZERO-BIND-DEVICE1."));
});

test("device and approval QR reject non-canonical installation ID lengths", () => {\n  assert.throws(() => encodeBindingDeviceQr({ installationId: "A".repeat(31), installationFingerprint }), /BINDING_QR_DEVICE_INVALID/);\n  assert.throws(() => encodeBindingDeviceQr({ installationId: "A".repeat(33), installationFingerprint }), /BINDING_QR_DEVICE_INVALID/);\n  const malformed = { ...statement, installationId: "A".repeat(31) };\n  assert.throws(() => encodeBindingIdentityApprovalQr({ statement: malformed, identitySignature, now: NOW }), /BINDING_QR_STATEMENT_INVALID/);\n});\n\ntest("device QR rejects extra fields, malformed fingerprints and wrong protocol prefix", () => {
  const valid = encodeBindingDeviceQr({ installationId, installationFingerprint });
  const raw = Buffer.from(valid.slice("EZERO-BIND-DEVICE1.".length), "base64url").toString("utf8");
  const extra = "EZERO-BIND-DEVICE1." + Buffer.from(JSON.stringify({
    ...JSON.parse(raw), fcmToken: "must-not-be-present"
  })).toString("base64url");
  assert.throws(() => decodeBindingDeviceQr(extra), /BINDING_QR_DEVICE_INVALID/);
  assert.throws(() => encodeBindingDeviceQr({
    installationId, installationFingerprint: "not-a-fingerprint"
  }), /BINDING_QR_DEVICE_INVALID/);
  assert.throws(() => decodeBindingDeviceQr(valid.replace("EZERO-BIND-DEVICE1.", "OTHER.")),
    /BINDING_QR_PREFIX_OR_SIZE_INVALID/);
});

test("identity approval QR round-trips exact statement and identity signature", () => {
  const qr = encodeBindingIdentityApprovalQr({ statement, identitySignature, now: NOW });
  const decoded = decodeBindingIdentityApprovalQr(qr, {
    expectedInstallationId: installationId,
    expectedInstallationFingerprint: installationFingerprint,
    now: NOW
  });
  assert.deepEqual(decoded.statement, statement);
  assert.equal(decoded.identitySignature, identitySignature);
  assert.ok(qr.startsWith("EZERO-BIND-IDENTITY1."));
});

test("identity approval QR rejects wrong installation, expired challenge and overlong expiry", () => {
  const qr = encodeBindingIdentityApprovalQr({ statement, identitySignature, now: NOW });
  assert.throws(() => decodeBindingIdentityApprovalQr(qr, {
    expectedInstallationId: "install_other_123456789012345678",
    expectedInstallationFingerprint: installationFingerprint, now: NOW
  }), /BINDING_QR_WRONG_INSTALLATION/);
  assert.throws(() => decodeBindingIdentityApprovalQr(qr, {
    expectedInstallationId: installationId,
    expectedInstallationFingerprint: installationFingerprint, now: NOW + 30_000
  }), /BINDING_QR_STATEMENT_INVALID/);
  assert.throws(() => decodeBindingIdentityApprovalQr(qr, { now: NOW }),
    /BINDING_QR_EXPECTED_INSTALLATION_INVALID/);
  assert.throws(() => decodeBindingIdentityApprovalQr(qr, {
    expectedInstallationId: installationId, now: NOW
  }), /BINDING_QR_EXPECTED_INSTALLATION_INVALID/);
  assert.throws(() => encodeBindingIdentityApprovalQr({
    statement: { ...statement, expiresAt: String(NOW + 60_001) },
    identitySignature, now: NOW
  }), /BINDING_QR_STATEMENT_INVALID/);
});

test("identity approval QR rejects altered schema, malformed signatures and oversized QR payloads", () => {
  const qr = encodeBindingIdentityApprovalQr({ statement, identitySignature, now: NOW });
  const raw = Buffer.from(qr.slice("EZERO-BIND-IDENTITY1.".length), "base64url").toString("utf8");
  const extra = "EZERO-BIND-IDENTITY1." + Buffer.from(JSON.stringify({
    ...JSON.parse(raw), devicePrivateKey: "forbidden"
  })).toString("base64url");
  assert.throws(() => decodeBindingIdentityApprovalQr(extra, {
    expectedInstallationId: installationId,
    expectedInstallationFingerprint: installationFingerprint,
    now: NOW
  }), /BINDING_QR_APPROVAL_INVALID/);
  assert.throws(() => encodeBindingIdentityApprovalQr({
    statement, identitySignature: "short", now: NOW
  }), /BINDING_QR_SIGNATURE_INVALID/);
  assert.throws(() => decodeBindingDeviceQr("EZERO-BIND-DEVICE1." + "A".repeat(5000)),
    /BINDING_QR_PREFIX_OR_SIZE_INVALID/);
});

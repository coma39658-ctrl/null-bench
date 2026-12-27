import test from "node:test";
import assert from "node:assert/strict";

const origin = "https://coma39658-ctrl.github.io";
const workerOrigin = "https://ezero-identity-installation-binding-public-staging-v1.coma39658.workers.dev";
const relationshipId = "a".repeat(64);
const identityFingerprint = "AA:".repeat(31) + "AA";
const installationId = "B".repeat(32);
const installationFingerprint = "b".repeat(64);
const statement = {
  protocol: "EZERO_IDENTITY_INSTALLATION_BINDING_V1",
  origin,
  challengeId: "C".repeat(32),
  nonce: "N".repeat(32),
  expiresAt: String(Date.now() + 50_000),
  relationshipId, identityFingerprint, installationFingerprint, installationId
};
const b64url = value => Buffer.from(value).toString("base64url");
const deviceQr = "EZERO-BIND-DEVICE1." + b64url(JSON.stringify({
  v: 1, type: "device", installationId, installationFingerprint
}));
await import("../js/ezero_identity_installation_binding_client_v1.js");

function setup({ contacts = [{ relationshipId, status: "TRUSTED", displayName: "friend" }],
  statementValue = statement } = {}) {
  let captured;
  globalThis.isSecureContext = true;
  globalThis.location = { origin };
  globalThis.EZERO_IDENTITY_INSTALLATION_BINDING_CONFIG = { gatewayUrl: workerOrigin };
  globalThis.EZERO_CONNECT_TRUST = { async listTrustedContacts() { return contacts; } };
  globalThis.EZERO_CONNECT_IDENTITY = {
    async getPublicIdentity() { return { fingerprint: identityFingerprint, publicKeySpki: "public-spki" }; },
    async signInstallationBinding(value, consent) {
      assert.deepEqual(value, statementValue);
      assert.equal(consent, true);
      return { identityFingerprint, signature: "S".repeat(86),
        encoding: "P1363_BASE64URL", privateKeyExported: false };
    }
  };
  globalThis.fetch = async (url, init) => {
    captured = { url, init, body: JSON.parse(init.body) };
    return Response.json({ statement: statementValue }, { status: 201 });
  };
  return { api: globalThis.EZERO_IDENTITY_INSTALLATION_BINDING_V1, get captured() { return captured; } };
}

test("decodes only exact device QR schema and canonical installation identifiers", () => {
  const { api } = setup();
  assert.deepEqual(api.decodeDeviceQr(deviceQr), { installationId, installationFingerprint });
  assert.throws(() => api.decodeDeviceQr(deviceQr + "x"), /BINDING_DEVICE_QR_INVALID/);
  const extra = "EZERO-BIND-DEVICE1." + b64url(JSON.stringify({
    v: 1, type: "device", installationId, installationFingerprint, fcmToken: "secret"
  }));
  assert.throws(() => api.decodeDeviceQr(extra), /BINDING_DEVICE_QR_INVALID/);
});

test("requires a locally saved active friend and creates identity approval QR only after explicit consent", async () => {
  const f = setup();
  const result = await f.api.prepareApproval({ deviceQr, relationshipId, explicitConsent: true });
  assert.equal(f.captured.url, workerOrigin + "/v1/identity-installation-binding/challenge");
  assert.equal(f.captured.init.credentials, "omit");
  assert.equal(f.captured.init.redirect, "error");
  assert.deepEqual(f.captured.body, {
    protocol: "EZERO-IDENTITY-INSTALLATION-BINDING-CHALLENGE-1",
    request: { relationshipId, identityFingerprint, installationId, installationFingerprint }
  });
  assert.equal(result.relationshipId, relationshipId);
  assert.equal(result.approvalQr.startsWith("EZERO-BIND-IDENTITY1."), true);
  const envelope = JSON.parse(Buffer.from(result.approvalQr.slice("EZERO-BIND-IDENTITY1.".length), "base64url").toString("utf8"));
  assert.deepEqual(envelope, {
    v: 1, type: "identity-approval", statement, identitySignature: "S".repeat(86)
  });
});

test("refuses missing dedicated gateway configuration instead of falling back to the signaling Worker", async () => {
  const f = setup();
  globalThis.EZERO_IDENTITY_INSTALLATION_BINDING_CONFIG = { gatewayUrl: "" };
  await assert.rejects(() => f.api.prepareApproval({ deviceQr, relationshipId, explicitConsent: true }),
    /BINDING_GATEWAY_NOT_CONFIGURED/);
  assert.equal(f.captured, undefined);
});

test("refuses missing consent and non-TRUSTED relationship before network access", async () => {
  const f = setup({ contacts: [{ relationshipId, status: "BLOCKED" }] });
  await assert.rejects(() => f.api.prepareApproval({ deviceQr, relationshipId, explicitConsent: false }),
    /EXPLICIT_BINDING_CONSENT_REQUIRED/);
  await assert.rejects(() => f.api.prepareApproval({ deviceQr, relationshipId, explicitConsent: true }),
    /BINDING_RELATIONSHIP_NOT_TRUSTED/);
  assert.equal(f.captured, undefined);
});

test("rejects a challenge statement bound to a different device or identity", async () => {
  const bad = { ...statement, installationId: "Z".repeat(32) };
  const f = setup({ statementValue: bad });
  await assert.rejects(() => f.api.prepareApproval({ deviceQr, relationshipId, explicitConsent: true }),
    /BINDING_CHALLENGE_STATEMENT_MISMATCH/);
  assert.ok(f.captured);
});
console.log("EZERO_IDENTITY_INSTALLATION_BINDING_CLIENT_V1_PASS");

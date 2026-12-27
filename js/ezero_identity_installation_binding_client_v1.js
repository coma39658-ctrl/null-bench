(() => {
  "use strict";
  const ORIGIN = "https://coma39658-ctrl.github.io";
  const DEVICE_PREFIX = "EZERO-BIND-DEVICE1.";
  const IDENTITY_PREFIX = "EZERO-BIND-IDENTITY1.";
  const RELATIONSHIP_ID = /^[a-f0-9]{64}$/;
  const IDENTITY_FP = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/;
  const INSTALLATION_ID = /^[A-Za-z0-9_-]{32}$/;
  const INSTALLATION_FP = /^[a-f0-9]{64}$/;
  const FIELDS = [
    "protocol","origin","challengeId","nonce","expiresAt","relationshipId",
    "identityFingerprint","installationFingerprint","installationId"
  ];

  function exactKeys(value, keys) {
    return !!value && typeof value === "object" && !Array.isArray(value) &&
      Object.keys(value).sort().join(",") === [...keys].sort().join(",");
  }
  function fromBase64url(value) {
    if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value) || value.length > 6000)
      throw new Error("BINDING_QR_ENCODING_INVALID");
    const padded = value.replaceAll("-", "+").replaceAll("_", "/") +
      "=".repeat((4 - value.length % 4) % 4);
    let raw;
    try { raw = atob(padded); } catch (_) { throw new Error("BINDING_QR_ENCODING_INVALID"); }
    return Uint8Array.from(raw, c => c.charCodeAt(0));
  }
  function decodeDeviceQr(raw) {
    if (typeof raw !== "string" || raw.length > 4096 || !raw.startsWith(DEVICE_PREFIX))
      throw new Error("BINDING_DEVICE_QR_INVALID");
    let value;
    try { value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(
      fromBase64url(raw.slice(DEVICE_PREFIX.length))
    )); } catch (_) { throw new Error("BINDING_DEVICE_QR_INVALID"); }
    if (!exactKeys(value, ["v","type","installationId","installationFingerprint"]) ||
        value.v !== 1 || value.type !== "device" ||
        !INSTALLATION_ID.test(value.installationId || "") ||
        !INSTALLATION_FP.test(value.installationFingerprint || ""))
      throw new Error("BINDING_DEVICE_QR_INVALID");
    return Object.freeze({
      installationId: value.installationId,
      installationFingerprint: value.installationFingerprint
    });
  }
  function encodeApprovalQr(statement, identitySignature) {
    const raw = IDENTITY_PREFIX + btoa(String.fromCharCode(...new TextEncoder().encode(
      JSON.stringify({ v: 1, type: "identity-approval", statement, identitySignature })
    ))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
    if (raw.length > 4096) throw new Error("BINDING_QR_TOO_LARGE");
    return raw;
  }
  function gatewayBase() {
    const gateway = globalThis.EZERO_IDENTITY_INSTALLATION_BINDING_CONFIG?.gatewayUrl;
    if (typeof gateway !== "string" || !gateway) throw new Error("BINDING_GATEWAY_NOT_CONFIGURED");
    const url = new URL(gateway);
    if (url.protocol !== "https:" || !url.hostname.endsWith(".workers.dev") ||
        url.pathname !== "/" || url.search || url.hash || url.username || url.password)
      throw new Error("BINDING_GATEWAY_CONFIG_INVALID");
    return url.origin;
  }
  async function prepareApproval({ deviceQr, relationshipId, explicitConsent }) {
    if (explicitConsent !== true) throw new Error("EXPLICIT_BINDING_CONSENT_REQUIRED");
    if (!globalThis.isSecureContext || globalThis.location?.origin !== ORIGIN ||
        !globalThis.EZERO_CONNECT_IDENTITY || !globalThis.EZERO_CONNECT_TRUST)
      throw new Error("BINDING_SECURE_BROWSER_RUNTIME_REQUIRED");
    if (!RELATIONSHIP_ID.test(relationshipId || "")) throw new Error("BINDING_RELATIONSHIP_INVALID");
    const device = decodeDeviceQr(deviceQr);
    const contacts = await globalThis.EZERO_CONNECT_TRUST.listTrustedContacts();
    const selected = contacts.find(contact =>
      contact.relationshipId === relationshipId && contact.status === "TRUSTED");
    if (!selected) throw new Error("BINDING_RELATIONSHIP_NOT_TRUSTED");
    const identity = await globalThis.EZERO_CONNECT_IDENTITY.getPublicIdentity();
    if (!IDENTITY_FP.test(identity.fingerprint || "")) throw new Error("BINDING_IDENTITY_UNAVAILABLE");

    const endpoint = gatewayBase() + "/v1/identity-installation-binding/challenge";
    const response = await fetch(endpoint, {
      method: "POST", mode: "cors", credentials: "omit", redirect: "error",
      cache: "no-store",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({
        protocol: "EZERO-IDENTITY-INSTALLATION-BINDING-CHALLENGE-1",
        request: {
          relationshipId,
          identityFingerprint: identity.fingerprint,
          installationId: device.installationId,
          installationFingerprint: device.installationFingerprint
        }
      })
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !exactKeys(result, ["statement"]))
      throw new Error(typeof result?.error === "string" ? result.error : "BINDING_CHALLENGE_REJECTED");
    const statement = result.statement;
    if (!exactKeys(statement, FIELDS) ||
        statement.protocol !== "EZERO_IDENTITY_INSTALLATION_BINDING_V1" ||
        statement.origin !== ORIGIN ||
        statement.relationshipId !== relationshipId ||
        statement.identityFingerprint !== identity.fingerprint ||
        statement.installationId !== device.installationId ||
        statement.installationFingerprint !== device.installationFingerprint ||
        !/^[A-Za-z0-9_-]{22,128}$/.test(statement.challengeId || "") ||
        !/^[A-Za-z0-9_-]{22,128}$/.test(statement.nonce || "") ||
        !/^\d{13}$/.test(statement.expiresAt || "") ||
        Number(statement.expiresAt) <= Date.now() ||
        Number(statement.expiresAt) > Date.now() + 60_000)
      throw new Error("BINDING_CHALLENGE_STATEMENT_MISMATCH");

    const signed = await globalThis.EZERO_CONNECT_IDENTITY.signInstallationBinding(statement, true);
    if (!signed || signed.identityFingerprint !== identity.fingerprint ||
        signed.encoding !== "P1363_BASE64URL" || signed.privateKeyExported !== false ||
        !/^[A-Za-z0-9_-]{86}$/.test(signed.signature || ""))
      throw new Error("BINDING_IDENTITY_SIGNATURE_INVALID");
    return Object.freeze({
      approvalQr: encodeApprovalQr(statement, signed.signature),
      expiresAt: Number(statement.expiresAt),
      relationshipId,
      identityFingerprint: identity.fingerprint,
      installationFingerprint: device.installationFingerprint
    });
  }

  globalThis.EZERO_IDENTITY_INSTALLATION_BINDING_V1 = Object.freeze({
    decodeDeviceQr, prepareApproval
  });
})();

const DEVICE_PREFIX = "EZERO-BIND-DEVICE1.";
const IDENTITY_PREFIX = "EZERO-BIND-IDENTITY1.";
const ORIGIN = "https://coma39658-ctrl.github.io";
const INSTALLATION_ID = /^[A-Za-z0-9_-]{32}$/;
const INSTALLATION_FP = /^[a-f0-9]{64}$/;
const IDENTITY_FP = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/;
const RELATIONSHIP_ID = /^[a-f0-9]{64}$/;
const OPAQUE_ID = /^[A-Za-z0-9_-]{22,128}$/;
const FIELDS = [
  "protocol", "origin", "challengeId", "nonce", "expiresAt",
  "relationshipId", "identityFingerprint", "installationFingerprint", "installationId"
];
const MAX_QR_CHARS = 4096;

function exactKeys(value, keys) {
  return !!value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).sort().join(",") === [...keys].sort().join(",");
}
function toBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function fromBase64Url(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new TypeError("BINDING_QR_BASE64_INVALID");
  }
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - value.length % 4) % 4);
  let binary;
  try { binary = atob(padded); } catch (_) {
    throw new TypeError("BINDING_QR_BASE64_INVALID");
  }
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}
function encode(prefix, value) {
  const raw = prefix + toBase64Url(new TextEncoder().encode(JSON.stringify(value)));
  if (raw.length > MAX_QR_CHARS) throw new TypeError("BINDING_QR_TOO_LARGE");
  return raw;
}
function decode(raw, prefix) {
  if (typeof raw !== "string" || raw.length > MAX_QR_CHARS || !raw.startsWith(prefix)) {
    throw new TypeError("BINDING_QR_PREFIX_OR_SIZE_INVALID");
  }
  let parsed;
  try {
    const bytes = fromBase64Url(raw.slice(prefix.length));
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch (_) {
    throw new TypeError("BINDING_QR_PAYLOAD_INVALID");
  }
  return parsed;
}
function validateStatement(statement, now) {
  if (!exactKeys(statement, FIELDS) ||
      statement.protocol !== "EZERO_IDENTITY_INSTALLATION_BINDING_V1" ||
      statement.origin !== ORIGIN ||
      !OPAQUE_ID.test(statement.challengeId || "") ||
      !OPAQUE_ID.test(statement.nonce || "") ||
      typeof statement.expiresAt !== "string" || !/^\d{13}$/.test(statement.expiresAt) ||
      Number(statement.expiresAt) <= now || Number(statement.expiresAt) > now + 60_000 ||
      !RELATIONSHIP_ID.test(statement.relationshipId || "") ||
      !IDENTITY_FP.test(statement.identityFingerprint || "") ||
      !INSTALLATION_FP.test(statement.installationFingerprint || "") ||
      !INSTALLATION_ID.test(statement.installationId || "")) {
    throw new TypeError("BINDING_QR_STATEMENT_INVALID");
  }
}
function validateSignature(signature) {
  if (typeof signature !== "string" || !/^[A-Za-z0-9_-]{86}$/.test(signature)) {
    throw new TypeError("BINDING_QR_SIGNATURE_INVALID");
  }
  const bytes = fromBase64Url(signature);
  if (bytes.length !== 64) throw new TypeError("BINDING_QR_SIGNATURE_INVALID");
}

export function encodeBindingDeviceQr({ installationId, installationFingerprint }) {
  if (!INSTALLATION_ID.test(installationId || "") || !INSTALLATION_FP.test(installationFingerprint || "")) {
    throw new TypeError("BINDING_QR_DEVICE_INVALID");
  }
  return encode(DEVICE_PREFIX, {
    v: 1, type: "device", installationId, installationFingerprint
  });
}
export function decodeBindingDeviceQr(raw) {
  const value = decode(raw, DEVICE_PREFIX);
  if (!exactKeys(value, ["v", "type", "installationId", "installationFingerprint"]) ||
      value.v !== 1 || value.type !== "device" ||
      !INSTALLATION_ID.test(value.installationId || "") ||
      !INSTALLATION_FP.test(value.installationFingerprint || "")) {
    throw new TypeError("BINDING_QR_DEVICE_INVALID");
  }
  return Object.freeze({
    v: 1, type: "device", installationId: value.installationId,
    installationFingerprint: value.installationFingerprint
  });
}
export function encodeBindingIdentityApprovalQr({ statement, identitySignature, now = Date.now() }) {
  validateStatement(statement, now);
  validateSignature(identitySignature);
  return encode(IDENTITY_PREFIX, {
    v: 1, type: "identity-approval", statement, identitySignature
  });
}
export function decodeBindingIdentityApprovalQr(raw, { expectedInstallationId, expectedInstallationFingerprint, now = Date.now() } = {}) {
  if (!INSTALLATION_ID.test(expectedInstallationId || "") ||
      !INSTALLATION_FP.test(expectedInstallationFingerprint || "")) {
    throw new TypeError("BINDING_QR_EXPECTED_INSTALLATION_INVALID");
  }
  const value = decode(raw, IDENTITY_PREFIX);
  if (!exactKeys(value, ["v", "type", "statement", "identitySignature"]) ||
      value.v !== 1 || value.type !== "identity-approval") {
    throw new TypeError("BINDING_QR_APPROVAL_INVALID");
  }
  validateStatement(value.statement, now);
  validateSignature(value.identitySignature);
  if (value.statement.installationId !== expectedInstallationId) {
    throw new TypeError("BINDING_QR_WRONG_INSTALLATION");
  }
  if (value.statement.installationFingerprint !== expectedInstallationFingerprint) {
    throw new TypeError("BINDING_QR_WRONG_INSTALLATION");
  }
  return Object.freeze({
    v: 1, type: "identity-approval",
    statement: Object.freeze({ ...value.statement }),
    identitySignature: value.identitySignature
  });
}

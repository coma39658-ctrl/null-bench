import {
  canonicalBindingV1, verifyIdentityInstallationBindingV1, sha256Hex
} from "./identity_installation_binding_v1.mjs";

const ORIGIN = "https://coma39658-ctrl.github.io";
const IDENTITY_FP = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/;
const INSTALLATION_FP = /^[a-f0-9]{64}$/;
const ROOT_FP = /^[a-f0-9]{64}$/;
function rootFingerprintForIdentity(identityFingerprint) {
  return identityFingerprint.replaceAll(":", "").toLowerCase();
}
const RELATIONSHIP_ID = /^[a-f0-9]{64}$/;
const OPAQUE_ID = /^[A-Za-z0-9_-]{22,128}$/;
const INSTALLATION_ID = /^[A-Za-z0-9_-]{32}$/;
const enc = new TextEncoder();

function exactKeys(value, keys) {
  return !!value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).sort().join(",") === [...keys].sort().join(",");
}
function randomId(size = 24) {
  const bytes = crypto.getRandomValues(new Uint8Array(size));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function decodeSpki(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value) || value.length > 512) {
    throw new Error("BINDING_REGISTRY_KEY_INVALID");
  }
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
  let raw;
  try { raw = atob(padded); } catch (_) { throw new Error("BINDING_REGISTRY_KEY_INVALID"); }
  const bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
  if (bytes.length < 80 || bytes.length > 160) throw new Error("BINDING_REGISTRY_KEY_INVALID");
  return bytes;
}
function validateRequest(value) {
  if (!exactKeys(value, ["relationshipId", "identityFingerprint", "installationId", "installationFingerprint"]) ||
      !RELATIONSHIP_ID.test(value.relationshipId || "") ||
      !IDENTITY_FP.test(value.identityFingerprint || "") ||
      !INSTALLATION_ID.test(value.installationId || "") ||
      !INSTALLATION_FP.test(value.installationFingerprint || "")) {
    throw new Error("BINDING_REQUEST_INVALID");
  }
}
function validateStatement(value, now) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).sort().join(",") !== [
        "protocol","origin","challengeId","nonce","expiresAt","relationshipId",
        "identityFingerprint","installationFingerprint","installationId"
      ].sort().join(",") ||
      value.protocol !== "EZERO_IDENTITY_INSTALLATION_BINDING_V1" ||
      value.origin !== ORIGIN || !OPAQUE_ID.test(value.challengeId || "") ||
      !OPAQUE_ID.test(value.nonce || "") || typeof value.expiresAt !== "string" ||
      !/^\d{13}$/.test(value.expiresAt) || Number(value.expiresAt) <= now ||
      Number(value.expiresAt) > now + 60_000 ||
      !RELATIONSHIP_ID.test(value.relationshipId || "") ||
      !IDENTITY_FP.test(value.identityFingerprint || "") ||
      !INSTALLATION_FP.test(value.installationFingerprint || "") ||
      !INSTALLATION_ID.test(value.installationId || "")) {
    throw new Error("BINDING_STATEMENT_INVALID");
  }
}
async function postPrivate(binding, url, body, unavailableCode, internalSecret) {
  if (!binding || typeof binding.fetch !== "function") throw new Error(unavailableCode);
  const response = await binding.fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-EZERO-Registry-Internal": typeof internalSecret === "string" ? internalSecret : ""
    },
    body: JSON.stringify(body)
  });
  if (!response || response.status !== 200) throw new Error(unavailableCode);
  const value = await response.json().catch(() => null);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(unavailableCode);
  return value;
}
async function resolveAuthorities(env, fields) {
  const friendship = await postPrivate(
    env?.FRIENDSHIP_REGISTRY,
    "https://friendship-registry.internal/v1/bindings/resolve-participant",
    { protocol: "EZERO-BINDING-REGISTRY-1", relationshipId: fields.relationshipId,
      identityFingerprint: fields.identityFingerprint },
    "BINDING_FRIENDSHIP_REGISTRY_UNAVAILABLE",
    env?.FRIENDSHIP_REGISTRY_INTERNAL_ACCESS_SECRET
  );
  if (!exactKeys(friendship, ["active","relationshipId","identityFingerprint","identitySpki"]) ||
      friendship.active !== true || friendship.relationshipId !== fields.relationshipId ||
      friendship.identityFingerprint !== fields.identityFingerprint) {
    throw new Error("BINDING_FRIENDSHIP_NOT_ACTIVE");
  }
  const enrollment = await postPrivate(
    env?.ENROLLMENT_REGISTRY,
    "https://enrollment-registry.internal/internal/v1/installations/resolve",
    { protocol: "EZERO-BINDING-REGISTRY-1", installationId: fields.installationId,
      installationFingerprint: fields.installationFingerprint },
    "BINDING_ENROLLMENT_REGISTRY_UNAVAILABLE",
    env?.ENROLLMENT_REGISTRY_INTERNAL_ACCESS_SECRET
  );
  if (!exactKeys(enrollment, ["active","rootActive","rootFingerprint","installationId","installationFingerprint","installationSpki"]) ||
      enrollment.active !== true || enrollment.rootActive !== true ||
      !ROOT_FP.test(enrollment.rootFingerprint || "") ||
      enrollment.rootFingerprint !== rootFingerprintForIdentity(fields.identityFingerprint) ||
      enrollment.installationId !== fields.installationId ||
      enrollment.installationFingerprint !== fields.installationFingerprint) {
    throw new Error("BINDING_INSTALLATION_NOT_ACTIVE");
  }
  const identitySpki = decodeSpki(friendship.identitySpki);
  const installationSpki = decodeSpki(enrollment.installationSpki);
  const identityHash = await sha256Hex(identitySpki);
  const identityFingerprint = identityHash.match(/.{2}/g).join(":").toUpperCase();
  const installationFingerprint = await sha256Hex(installationSpki);
  if (identityFingerprint !== fields.identityFingerprint ||
      installationFingerprint !== fields.installationFingerprint) {
    throw new Error("BINDING_REGISTRY_KEY_FINGERPRINT_MISMATCH");
  }
  return { identitySpki, installationSpki };
}
function storageKey(prefix, id) { return prefix + ":" + id; }

// Per-relationship, per-identity challenge issuance limit: five per ten minutes.
function consumeBindingChallengeRateLimit(storage, identityFingerprint, now) {
  if (!storage || typeof storage.transactionSync !== "function") {
    throw new Error("BINDING_STORAGE_TRANSACTION_UNAVAILABLE");
  }
  const key = storageKey("binding-challenge-rate", identityFingerprint);
  const accepted = storage.transactionSync(tx => {
    const current = tx.get(key);
    if (!current || !Number.isSafeInteger(current.windowStartedAt) ||
        !Number.isInteger(current.count) || now - current.windowStartedAt >= 10 * 60_000 ||
        now < current.windowStartedAt) {
      tx.put(key, { windowStartedAt: now, count: 1 });
      return true;
    }
    if (current.count >= 5) return false;
    tx.put(key, { windowStartedAt: current.windowStartedAt, count: current.count + 1 });
    return true;
  });
  if (!accepted) throw new Error("BINDING_CHALLENGE_RATE_LIMITED");
}

// Bounded opportunistic cleanup for expired, never-completed challenges.
// Durable Object storage.list({ prefix, limit }) returns a Map.
export async function pruneExpiredIdentityInstallationBindingChallenges({ storage, now = Date.now(), limit = 100 }) {
  if (!storage || typeof storage.list !== "function" || typeof storage.delete !== "function") {
    throw new Error("BINDING_STORAGE_LIST_UNAVAILABLE");
  }
  const boundedLimit = Math.max(1, Math.min(100, Number.isInteger(limit) ? limit : 100));
  const entries = await storage.list({ prefix: "binding-challenge:", limit: boundedLimit });
  if (!entries || typeof entries[Symbol.iterator] !== "function") {
    throw new Error("BINDING_STORAGE_LIST_INVALID");
  }
  let deleted = 0;
  for (const [key, value] of entries) {
    if (typeof key !== "string" || !key.startsWith("binding-challenge:") ||
        !value || value.state !== "ISSUED" || !value.statement ||
        typeof value.statement.expiresAt !== "string" || !/^\d{13}$/.test(value.statement.expiresAt)) continue;
    if (Number(value.statement.expiresAt) <= now) {
      await storage.delete(key);
      deleted++;
    }
  }
  return Object.freeze({ scanned: entries.size ?? deleted, deleted });
}
function sameBytes(left, right) {
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return false;
  return true;
}

/**
 * Staging-only state machine. The caller must be a private, non-public Worker
 * using authenticated service bindings and Durable Object storage.
 *
 * Required storage contract: get/put/delete plus synchronous transactionSync.
 * Challenge records are consumed before asynchronous proof checks so only one
 * concurrent completion can proceed. A failed completion requires a new challenge.
 */
export async function issueIdentityInstallationBindingChallenge({ env, storage, request, now = Date.now() }) {
  validateRequest(request);
  if (!storage || typeof storage.put !== "function" || typeof storage.transactionSync !== "function")
    throw new Error("BINDING_STORAGE_UNAVAILABLE");
  // Verify the saved-friend relationship and enrolled Android installation
  // before consuming the per-identity challenge quota. Untrusted requests must
  // not be able to exhaust a legitimate identity's rate limit.
  await resolveAuthorities(env, request);
  consumeBindingChallengeRateLimit(storage, request.identityFingerprint, now);
  await pruneExpiredIdentityInstallationBindingChallenges({ storage, now });
  const statement = {
    protocol: "EZERO_IDENTITY_INSTALLATION_BINDING_V1",
    origin: ORIGIN,
    challengeId: randomId(),
    nonce: randomId(),
    expiresAt: String(now + 60_000),
    relationshipId: request.relationshipId,
    identityFingerprint: request.identityFingerprint,
    installationFingerprint: request.installationFingerprint,
    installationId: request.installationId
  };
  await storage.put(storageKey("binding-challenge", statement.challengeId), {
    statement, issuedAt: now, state: "ISSUED"
  });
  return Object.freeze({ statement });
}

export async function completeIdentityInstallationBinding({ env, storage, request, now = Date.now() }) {
  if (!exactKeys(request, ["statement","identitySignature","installationSignature"])) {
    throw new Error("BINDING_COMPLETION_INVALID");
  }
  validateStatement(request.statement, now);
  if (typeof request.identitySignature !== "string" ||
      typeof request.installationSignature !== "string") {
    throw new Error("BINDING_COMPLETION_INVALID");
  }
  if (!storage || typeof storage.transactionSync !== "function" || typeof storage.put !== "function") {
    throw new Error("BINDING_STORAGE_UNAVAILABLE");
  }

  const challengeKey = storageKey("binding-challenge", request.statement.challengeId);
  // Consume atomically before awaits: replay and concurrent completion fail closed.
  const saved = storage.transactionSync(tx => {
    const current = tx.get(challengeKey);
    if (!current || current.state !== "ISSUED") return null;
    tx.delete(challengeKey);
    return current;
  });
  if (!saved || saved.statement.expiresAt !== request.statement.expiresAt ||
      !sameBytes(canonicalBindingV1(saved.statement), canonicalBindingV1(request.statement))) {
    throw new Error("BINDING_CHALLENGE_UNKNOWN_USED_OR_MISMATCHED");
  }
  if (Number(saved.statement.expiresAt) <= now || now - saved.issuedAt > 60_000) {
    throw new Error("BINDING_CHALLENGE_EXPIRED");
  }

  const authorities = await resolveAuthorities(env, saved.statement);
  const verified = await verifyIdentityInstallationBindingV1({
    statement: saved.statement,
    identitySpki: authorities.identitySpki,
    installationSpki: authorities.installationSpki,
    identitySignature: request.identitySignature,
    installationSignature: request.installationSignature,
    now
  });
  const bindingId = await sha256Hex(enc.encode([
    saved.statement.identityFingerprint,
    saved.statement.installationId,
    saved.statement.relationshipId
  ].join("\n")));
  const key = storageKey("identity-installation-binding", bindingId);
  const record = {
    protocol: "EZERO_IDENTITY_INSTALLATION_BINDING_RECORD_V1",
    bindingId,
    relationshipId: saved.statement.relationshipId,
    identityFingerprint: saved.statement.identityFingerprint,
    installationId: saved.statement.installationId,
    installationFingerprint: saved.statement.installationFingerprint,
    statementHash: verified.statementHash,
    createdAt: now,
    status: "ACTIVE"
  };
  const result = storage.transactionSync(tx => {
    if (tx.get(key)) return "DUPLICATE";
    const indexKey = storageKey("identity-installation-binding-by-identity", saved.statement.identityFingerprint);
    const index = tx.get(indexKey) || [];
    if (!Array.isArray(index) || index.length >= 10) return "INDEX_LIMIT";
    tx.put(key, record);
    tx.put(indexKey, [...index, bindingId]);
    return "CREATED";
  });
  if (result === "INDEX_LIMIT") throw new Error("BINDING_INSTALLATION_INDEX_LIMIT");
  if (result !== "CREATED") throw new Error("BINDING_ALREADY_EXISTS");
  return Object.freeze({ ok: true, bindingId, status: "ACTIVE" });
}

export async function resolveActiveIdentityInstallationBinding({ env, storage, request }) {
  if (!exactKeys(request, ["relationshipId", "identityFingerprint"]) ||
      !RELATIONSHIP_ID.test(request.relationshipId || "") ||
      !IDENTITY_FP.test(request.identityFingerprint || "")) {
    throw new Error("BINDING_RESOLVE_REQUEST_INVALID");
  }
  if (!storage || typeof storage.get !== "function") throw new Error("BINDING_STORAGE_UNAVAILABLE");
  const index = await storage.get(storageKey("identity-installation-binding-by-identity", request.identityFingerprint));
  if (!Array.isArray(index) || index.length === 0 || index.length > 10) {
    throw new Error("BINDING_INSTALLATION_NOT_FOUND");
  }
  const matches = [];
  for (const bindingId of index) {
    if (typeof bindingId !== "string" || !/^[a-f0-9]{64}$/.test(bindingId)) {
      throw new Error("BINDING_INSTALLATION_INDEX_CORRUPT");
    }
    const record = await storage.get(storageKey("identity-installation-binding", bindingId));
    if (!record || record.status !== "ACTIVE" ||
        record.identityFingerprint !== request.identityFingerprint ||
        record.relationshipId !== request.relationshipId ||
        !INSTALLATION_ID.test(record.installationId || "") ||
        !INSTALLATION_FP.test(record.installationFingerprint || "")) continue;
    matches.push(record);
  }
  if (matches.length === 0) throw new Error("BINDING_INSTALLATION_NOT_FOUND");
  if (matches.length !== 1) throw new Error("BINDING_MULTIPLE_INSTALLATIONS_REQUIRE_SELECTION");
  const record = matches[0];
  await resolveAuthorities(env, {
    relationshipId: record.relationshipId,
    identityFingerprint: record.identityFingerprint,
    installationId: record.installationId,
    installationFingerprint: record.installationFingerprint
  });
  return Object.freeze({
    active: true,
    relationshipId: record.relationshipId,
    identityFingerprint: record.identityFingerprint,
    installationId: record.installationId,
    installationFingerprint: record.installationFingerprint
  });
}

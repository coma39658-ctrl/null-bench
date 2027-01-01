const ID = /^[A-Za-z0-9_-]{32}$/;
const FP = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/;
const MODES = new Set(["audio", "video"]);
const MAX_BODY = 16 * 1024;
const CANCEL_PROTOCOL = "E-ZERO-SAVED-FRIEND-CALL-CANCEL-1";

const exactKeys = (value, keys) => !!value && typeof value === "object" &&
  !Array.isArray(value) && Object.keys(value).sort().join(",") === [...keys].sort().join(",");

function json(value, status = 200, origin = "") {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Vary": "Origin"
  };
  if (origin) headers["Access-Control-Allow-Origin"] = origin;
  return new Response(JSON.stringify(value), { status, headers });
}

function canonical(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
  }
  throw new Error("CANCEL_CANONICAL_INVALID");
}

function decodeBase64url(value, expectedBytes) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value) || value.length > 2048) {
    throw new Error("CANCEL_ENCODING_INVALID");
  }
  const padded = value.replaceAll("-", "+").replaceAll("_", "/") +
    "=".repeat((4 - value.length % 4) % 4);
  let binary;
  try { binary = atob(padded); } catch (_) { throw new Error("CANCEL_ENCODING_INVALID"); }
  const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
  if (expectedBytes && bytes.length !== expectedBytes) throw new Error("CANCEL_SIGNATURE_LENGTH_INVALID");
  return bytes;
}

async function readJson(request) {
  if (Number(request.headers.get("Content-Length") || 0) > MAX_BODY) return null;
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > MAX_BODY) return null;
  try { return JSON.parse(raw); } catch (_) { return null; }
}

async function fingerprintFromSpki(spki) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", decodeBase64url(spki)));
  return Array.from(digest, b => b.toString(16).padStart(2, "0").toUpperCase()).join(":");
}

function validInviteBinding(body, now, origin) {
  const invite = body.signedInvite?.payload;
  const inviteKeys = [
    "callerFingerprint", "callerPublicKeySpki", "callId", "expiresAt", "issuedAt",
    "mode", "nonce", "origin", "protocol", "recipientFingerprint", "relationshipId", "v"
  ];
  return exactKeys(body, [
    "protocol", "relationshipId", "callerFingerprint", "recipientFingerprint",
    "callId", "nonce", "mode", "expiresAt", "signedInvite", "installationId", "cancelProof"
  ]) &&
    body.protocol === "EZERO-CALL-CANCEL-REQUEST-1" &&
    /^[a-f0-9]{64}$/.test(body.relationshipId || "") &&
    FP.test(body.callerFingerprint || "") && FP.test(body.recipientFingerprint || "") &&
    body.callerFingerprint !== body.recipientFingerprint &&
    ID.test(body.callId || "") && ID.test(body.nonce || "") &&
    MODES.has(body.mode) &&
    Number.isSafeInteger(body.expiresAt) && body.expiresAt > now && body.expiresAt <= now + 120_000 &&
    ID.test(body.installationId || "") &&
    exactKeys(body.signedInvite, ["payload", "signature"]) &&
    exactKeys(invite, inviteKeys) &&
    typeof body.signedInvite.signature === "string" &&
    invite.v === 1 && invite.protocol === "E-ZERO-SAVED-FRIEND-CALL-1" &&
    invite.origin === origin &&
    invite.callerFingerprint === body.callerFingerprint &&
    invite.recipientFingerprint === body.recipientFingerprint &&
    invite.relationshipId === body.relationshipId &&
    invite.callId === body.callId && invite.nonce === body.nonce &&
    invite.mode === body.mode && invite.expiresAt === body.expiresAt &&
    Number.isSafeInteger(invite.issuedAt) && invite.issuedAt <= now + 5_000 &&
    invite.expiresAt > invite.issuedAt && invite.expiresAt - invite.issuedAt <= 120_000;
}

async function verifyCallerCancelProof(body, now, origin) {
  const proof = body.cancelProof;
  const payload = proof?.payload;
  const keys = [
    "v", "protocol", "origin", "relationshipId", "callerFingerprint",
    "recipientFingerprint", "callId", "nonce", "mode", "expiresAt",
    "installationId", "issuedAt", "cancelNonce"
  ];
  if (!exactKeys(proof, ["payload", "signature"]) || !exactKeys(payload, keys) ||
      typeof proof.signature !== "string" ||
      payload.v !== 1 || payload.protocol !== CANCEL_PROTOCOL ||
      payload.origin !== origin ||
      payload.relationshipId !== body.relationshipId ||
      payload.callerFingerprint !== body.callerFingerprint ||
      payload.recipientFingerprint !== body.recipientFingerprint ||
      payload.callId !== body.callId || payload.nonce !== body.nonce ||
      payload.mode !== body.mode || payload.expiresAt !== body.expiresAt ||
      payload.installationId !== body.installationId ||
      !Number.isSafeInteger(payload.issuedAt) ||
      payload.issuedAt < now - 30_000 || payload.issuedAt > now + 5_000 ||
      payload.issuedAt > payload.expiresAt ||
      !/^[A-Za-z0-9_-]{32}$/.test(payload.cancelNonce || "")) return false;

  const invite = body.signedInvite.payload;
  if (await fingerprintFromSpki(invite.callerPublicKeySpki) !== body.callerFingerprint) return false;
  const key = await crypto.subtle.importKey(
    "spki", decodeBase64url(invite.callerPublicKeySpki),
    { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]
  );
  return crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    decodeBase64url(proof.signature, 64),
    new TextEncoder().encode(canonical(payload))
  );
}

/**
 * Public, origin-bound caller gateway. It verifies the original saved-friend
 * invite with the Friendship Registry and a separate cancellation proof with
 * the same caller key, then forwards through a private Service Binding.
 * No internal secret is accepted from or returned to browser code.
 */
export async function handleCallerCancellation(request, env, { now = Date.now() } = {}) {
  const origin = env.PUBLIC_ORIGIN || "";
  const requestOrigin = request.headers.get("Origin") || "";
  const url = new URL(request.url);
  if (url.pathname !== "/v1/calls/cancel") return json({ error: "NOT_FOUND" }, 404);
  if (!origin || requestOrigin !== origin) return json({ error: "ORIGIN_REJECTED" }, 403);

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "600",
        "Vary": "Origin"
      }
    });
  }
  if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405, origin);
  if (!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json")) {
    return json({ error: "CONTENT_TYPE" }, 415, origin);
  }

  const body = await readJson(request);
  if (!body || !validInviteBinding(body, now, origin)) {
    return json({ error: "CALL_CANCEL_REQUEST_INVALID" }, 400, origin);
  }
  try {
    if (!await verifyCallerCancelProof(body, now, origin)) {
      return json({ error: "CALL_CANCEL_SIGNATURE_INVALID" }, 403, origin);
    }
  } catch (_) {
    return json({ error: "CALL_CANCEL_SIGNATURE_INVALID" }, 403, origin);
  }

  if (!env.FRIENDSHIP_REGISTRY?.fetch ||
      !env.CALL_DELIVERY_COORDINATOR?.fetch ||
      typeof env.CALL_DELIVERY_INTERNAL_ACCESS_SECRET !== "string" ||
      env.CALL_DELIVERY_INTERNAL_ACCESS_SECRET.length < 32) {
    return json({ error: "CANCEL_GATEWAY_DEPENDENCY_UNAVAILABLE" }, 503, origin);
  }

  // Re-authorize the exact original signed invite. Registry permits only an
  // exact idempotent retry of an invite already accepted for queue creation.
  let authorization;
  try {
    const response = await env.FRIENDSHIP_REGISTRY.fetch(
      "https://friendship.internal/v1/authorize-call", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Origin": origin
        },
        body: JSON.stringify({
          protocol: "E-ZERO-SAVED-FRIEND-AUTH-1",
          relationshipId: body.relationshipId,
          callerFingerprint: body.callerFingerprint,
          recipientFingerprint: body.recipientFingerprint,
          callId: body.callId,
          nonce: body.nonce,
          mode: body.mode,
          expiresAt: body.expiresAt,
          signedInvite: body.signedInvite,
          expectedOrigin: origin
        })
      }
    );
    authorization = await response.json().catch(() => null);
    if (!response.ok || authorization?.authorized !== true ||
        authorization.relationshipId !== body.relationshipId) {
      return json({ error: "SAVED_FRIEND_AUTHORIZATION_FAILED" }, response.status >= 500 ? 503 : 403, origin);
    }
  } catch (_) {
    return json({ error: "FRIENDSHIP_REGISTRY_UNAVAILABLE" }, 503, origin);
  }

  try {
    const response = await env.CALL_DELIVERY_COORDINATOR.fetch(
      "https://call-delivery.internal/internal/v1/calls/cancel", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-EZERO-Call-Delivery-Internal": env.CALL_DELIVERY_INTERNAL_ACCESS_SECRET
        },
        body: JSON.stringify({
          protocol: "EZERO-OFFLINE-CALL-CANCEL-1",
          callId: body.callId,
          nonce: body.nonce,
          callerFingerprint: body.callerFingerprint,
          relationshipId: body.relationshipId,
          installationId: body.installationId
        })
      }
    );
    const result = await response.json().catch(() => null);
    if (result?.status === "CANCELLED" && result.callId === body.callId &&
        ["SENT", "FAILED"].includes(result.wakeStatus)) {
      return json(result, response.status, origin);
    }
    return json({ error: "CALL_CANCEL_COORDINATOR_REJECTED" }, response.status >= 400 ? response.status : 503, origin);
  } catch (_) {
    return json({ error: "CALL_CANCEL_COORDINATOR_UNAVAILABLE" }, 503, origin);
  }
}

export default {
  async fetch(request, env) {
    return handleCallerCancellation(request, env);
  }
};

const FP = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/;
const ID = /^[A-Za-z0-9_-]{32}$/;
const RELATIONSHIP_ID = /^[a-f0-9]{64}$/;
const MODES = new Set(["audio", "video"]);
const MAX_BODY = 16 * 1024;
const INVITE_PROTOCOL = "E-ZERO-SAVED-FRIEND-CALL-1";

const exactKeys = (value, keys) => !!value && typeof value === "object" &&
  !Array.isArray(value) && Object.keys(value).sort().join(",") === [...keys].sort().join(",");
const json = (value, status = 200, origin = "") => {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Vary": "Origin"
  };
  if (origin) headers["Access-Control-Allow-Origin"] = origin;
  return new Response(JSON.stringify(value), { status, headers });
};
async function readJson(request) {
  if (Number(request.headers.get("Content-Length") || 0) > MAX_BODY) return null;
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > MAX_BODY) return null;
  try { return JSON.parse(raw); } catch (_) { return null; }
}
function secretReady(value) {
  return typeof value === "string" && value.length >= 32;
}
function validateInvite(body, now, origin) {
  if (!exactKeys(body, ["protocol", "signedInvite"]) ||
      body.protocol !== "EZERO-CALL-PENDING-REQUEST-1" ||
      !exactKeys(body.signedInvite, ["payload", "signature"])) return false;
  const p = body.signedInvite.payload;
  const fields = [
    "callerFingerprint", "callerPublicKeySpki", "callId", "expiresAt", "issuedAt",
    "mode", "nonce", "origin", "protocol", "recipientFingerprint", "relationshipId", "v"
  ];
  return exactKeys(p, fields) &&
    typeof body.signedInvite.signature === "string" &&
    /^[A-Za-z0-9_-]{86}$/.test(body.signedInvite.signature) &&
    p.v === 1 && p.protocol === INVITE_PROTOCOL && p.origin === origin &&
    FP.test(p.callerFingerprint || "") && FP.test(p.recipientFingerprint || "") &&
    p.callerFingerprint !== p.recipientFingerprint &&
    RELATIONSHIP_ID.test(p.relationshipId || "") &&
    ID.test(p.callId || "") && ID.test(p.nonce || "") &&
    MODES.has(p.mode) &&
    typeof p.callerPublicKeySpki === "string" &&
    /^[A-Za-z0-9_-]{80,256}$/.test(p.callerPublicKeySpki) &&
    Number.isSafeInteger(p.issuedAt) && Number.isSafeInteger(p.expiresAt) &&
    p.issuedAt <= now + 5_000 && p.expiresAt > now &&
    p.expiresAt > p.issuedAt && p.expiresAt - p.issuedAt <= 120_000;
}
async function postBinding(env, payload) {
  if (!env.IDENTITY_INSTALLATION_BINDING?.fetch ||
      !secretReady(env.IDENTITY_BINDING_INTERNAL_ACCESS_SECRET)) {
    return { response: json({ error: "IDENTITY_BINDING_UNAVAILABLE" }, 503), value: null };
  }
  const response = await env.IDENTITY_INSTALLATION_BINDING.fetch(
    "https://identity-binding.internal/internal/v1/binding/resolve-for-call", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-EZERO-Binding-Internal": env.IDENTITY_BINDING_INTERNAL_ACCESS_SECRET
      },
      body: JSON.stringify({
        relationshipId: payload.relationshipId,
        identityFingerprint: payload.recipientFingerprint
      })
    }
  );
  const value = await response.json().catch(() => null);
  if (!response.ok || !value || value.active !== true ||
      value.relationshipId !== payload.relationshipId ||
      value.identityFingerprint !== payload.recipientFingerprint ||
      !ID.test(value.installationId || "") ||
      !/^[a-f0-9]{64}$/.test(value.installationFingerprint || "")) {
    return { response: json({ error: "RECIPIENT_ANDROID_INSTALLATION_NOT_BOUND" },
      response.status >= 500 ? 503 : 403), value: null };
  }
  return { response: null, value };
}

/** Origin-bound public gateway; secrets and FCM tokens never reach browser code. */
export async function handleCallerPendingCall(request, env, { now = Date.now() } = {}) {
  const origin = env.PUBLIC_ORIGIN || "";
  const requestOrigin = request.headers.get("Origin") || "";
  const url = new URL(request.url);
  if (url.pathname !== "/v1/calls/pending") return json({ error: "NOT_FOUND" }, 404);
  if (!origin || requestOrigin !== origin) return json({ error: "ORIGIN_REJECTED" }, 403);
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "600",
      "Vary": "Origin"
    }});
  }
  if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405, origin);
  if (!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json"))
    return json({ error: "CONTENT_TYPE" }, 415, origin);
  const body = await readJson(request);
  if (!body || !validateInvite(body, now, origin))
    return json({ error: "CALL_PENDING_REQUEST_INVALID" }, 400, origin);

  const p = body.signedInvite.payload;
  if (!env.FRIENDSHIP_REGISTRY?.fetch ||
      !env.CALL_DELIVERY_COORDINATOR?.fetch ||
      !secretReady(env.CALL_DELIVERY_INTERNAL_ACCESS_SECRET)) {
    return json({ error: "CALL_PENDING_DEPENDENCY_UNAVAILABLE" }, 503, origin);
  }

  // Registry verifies the original caller signature and current ACTIVE friendship.
  try {
    const response = await env.FRIENDSHIP_REGISTRY.fetch(
      "https://friendship.internal/v1/authorize-call", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Origin": origin },
        body: JSON.stringify({
          protocol: "E-ZERO-SAVED-FRIEND-AUTH-1",
          relationshipId: p.relationshipId,
          callerFingerprint: p.callerFingerprint,
          recipientFingerprint: p.recipientFingerprint,
          callId: p.callId,
          nonce: p.nonce,
          mode: p.mode,
          expiresAt: p.expiresAt,
          signedInvite: body.signedInvite,
          expectedOrigin: origin
        })
      }
    );
    const authorization = await response.json().catch(() => null);
    if (!response.ok || authorization?.authorized !== true ||
        authorization.relationshipId !== p.relationshipId) {
      return json({ error: "SAVED_FRIEND_AUTHORIZATION_FAILED" },
        response.status >= 500 ? 503 : 403, origin);
    }
  } catch (_) {
    return json({ error: "FRIENDSHIP_REGISTRY_UNAVAILABLE" }, 503, origin);
  }

  let binding;
  try {
    binding = await postBinding(env, p);
    if (binding.response) return json(
      await binding.response.json(), binding.response.status, origin
    );
  } catch (_) {
    return json({ error: "IDENTITY_BINDING_UNAVAILABLE" }, 503, origin);
  }

  try {
    const response = await env.CALL_DELIVERY_COORDINATOR.fetch(
      "https://call-delivery.internal/internal/v1/calls/pending", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-EZERO-Call-Delivery-Internal": env.CALL_DELIVERY_INTERNAL_ACCESS_SECRET
        },
        body: JSON.stringify({
          protocol: "EZERO-OFFLINE-CALL-DELIVERY-1",
          relationshipId: p.relationshipId,
          callerFingerprint: p.callerFingerprint,
          recipientFingerprint: p.recipientFingerprint,
          callId: p.callId,
          nonce: p.nonce,
          mode: p.mode,
          expiresAt: p.expiresAt,
          signedInvite: body.signedInvite,
          installationId: binding.value.installationId,
          installationFingerprint: binding.value.installationFingerprint
        })
      }
    );
    const result = await response.json().catch(() => null);
    if (result?.status === "PENDING" && result.callId === p.callId &&
        ["SENT", "FAILED"].includes(result.wakeStatus)) {
      return json(result, response.status, origin);
    }
    return json({ error: "CALL_DELIVERY_COORDINATOR_REJECTED" },
      response.status >= 400 ? response.status : 503, origin);
  } catch (_) {
    return json({ error: "CALL_DELIVERY_COORDINATOR_UNAVAILABLE" }, 503, origin);
  }
}

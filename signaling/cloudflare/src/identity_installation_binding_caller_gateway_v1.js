const ORIGIN = "https://coma39658-ctrl.github.io";
const IDENTITY_FP = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/;
const INSTALLATION_ID = /^[A-Za-z0-9_-]{32}$/;
const INSTALLATION_FP = /^[a-f0-9]{64}$/;
const RELATIONSHIP_ID = /^[a-f0-9]{64}$/;
const SIGNATURE = /^[A-Za-z0-9_-]{86}$/;
const MAX_BODY = 16 * 1024;
const json = (value, status = 200, cors = false) => {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Vary": "Origin"
  };
  if (cors) headers["Access-Control-Allow-Origin"] = ORIGIN;
  return new Response(JSON.stringify(value), { status, headers });
};
const exactKeys = (value, keys) => !!value && typeof value === "object" &&
  !Array.isArray(value) && Object.keys(value).sort().join(",") === [...keys].sort().join(",");
async function readJson(request) {
  if (Number(request.headers.get("Content-Length") || 0) > MAX_BODY) return null;
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > MAX_BODY) return null;
  try { return JSON.parse(raw); } catch (_) { return null; }
}
function secretReady(value) { return typeof value === "string" && value.length >= 32; }
function validStatement(s, now = Date.now()) {
  return exactKeys(s, ["protocol","origin","challengeId","nonce","expiresAt",
    "relationshipId","identityFingerprint","installationFingerprint","installationId"]) &&
    s.protocol === "EZERO_IDENTITY_INSTALLATION_BINDING_V1" &&
    s.origin === ORIGIN &&
    /^[A-Za-z0-9_-]{22,128}$/.test(s.challengeId || "") &&
    /^[A-Za-z0-9_-]{22,128}$/.test(s.nonce || "") &&
    /^\d{13}$/.test(s.expiresAt || "") &&
    Number(s.expiresAt) > now && Number(s.expiresAt) <= now + 60_000 &&
    RELATIONSHIP_ID.test(s.relationshipId || "") &&
    IDENTITY_FP.test(s.identityFingerprint || "") &&
    INSTALLATION_FP.test(s.installationFingerprint || "") &&
    INSTALLATION_ID.test(s.installationId || "");
}
function privateReady(env) {
  return !!env.IDENTITY_INSTALLATION_BINDING?.fetch &&
    secretReady(env.IDENTITY_BINDING_INTERNAL_ACCESS_SECRET);
}
async function privatePost(env, path, body) {
  const response = await env.IDENTITY_INSTALLATION_BINDING.fetch(
    "https://identity-binding.internal" + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "X-EZERO-Binding-Internal": env.IDENTITY_BINDING_INTERNAL_ACCESS_SECRET
      },
      body: JSON.stringify(body)
    }
  );
  const value = await response.json().catch(() => null);
  return { response, value };
}

export async function handleIdentityInstallationBindingGateway(request, env, { now = Date.now() } = {}) {
  const url = new URL(request.url);
  const challengePath = "/v1/identity-installation-binding/challenge";
  const completePath = "/v1/identity-installation-binding/complete";
  if (url.pathname !== challengePath && url.pathname !== completePath)
    return json({ error: "NOT_FOUND" }, 404);

  if (url.pathname === challengePath) {
    if (request.headers.get("Origin") !== ORIGIN)
      return json({ error: "ORIGIN_REJECTED" }, 403);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: {
      "Access-Control-Allow-Origin": ORIGIN,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "300",
      "Vary": "Origin"
    }});
    if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405, true);
    if (!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json"))
      return json({ error: "CONTENT_TYPE" }, 415, true);
    const body = await readJson(request);
    if (!exactKeys(body, ["protocol","request"]) ||
        body.protocol !== "EZERO-IDENTITY-INSTALLATION-BINDING-CHALLENGE-1" ||
        !exactKeys(body.request, ["relationshipId","identityFingerprint","installationId","installationFingerprint"]) ||
        !RELATIONSHIP_ID.test(body.request.relationshipId || "") ||
        !IDENTITY_FP.test(body.request.identityFingerprint || "") ||
        !INSTALLATION_ID.test(body.request.installationId || "") ||
        !INSTALLATION_FP.test(body.request.installationFingerprint || "")) {
      return json({ error: "BINDING_CHALLENGE_REQUEST_INVALID" }, 400, true);
    }
    if (!privateReady(env)) return json({ error: "BINDING_SERVICE_UNAVAILABLE" }, 503, true);
    try {
      const { response, value } = await privatePost(env, "/internal/v1/binding/challenge", {
        request: body.request
      });
      if (!response.ok) {
        if (response.status === 429) return json({ error: "BINDING_CHALLENGE_RATE_LIMITED" }, 429, true);
        return json({ error: response.status >= 500 ? "BINDING_SERVICE_UNAVAILABLE" : "BINDING_CHALLENGE_REJECTED" },
          response.status >= 500 ? 503 : 403, true);
      }
      if (!exactKeys(value, ["statement"]) ||
          !validStatement(value.statement, now) ||
          value.statement.relationshipId !== body.request.relationshipId ||
          value.statement.identityFingerprint !== body.request.identityFingerprint ||
          value.statement.installationId !== body.request.installationId ||
          value.statement.installationFingerprint !== body.request.installationFingerprint) {
        return json({ error: "BINDING_CHALLENGE_REJECTED" }, 403, true);
      }
      return json({ statement: value.statement }, 201, true);
    } catch (_) {
      return json({ error: "BINDING_SERVICE_UNAVAILABLE" }, 503, true);
    }
  }

  // Completion is called by the enrolled Android app. It intentionally has no
  // Origin header; the two signatures and live Registry rechecks are authority.
  if (request.method !== "POST" || request.headers.has("Origin"))
    return json({ error: "NATIVE_COMPLETION_REQUEST_REJECTED" }, 403);
  if (!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json"))
    return json({ error: "CONTENT_TYPE" }, 415);
  const body = await readJson(request);
  if (!exactKeys(body, ["protocol","statement","identitySignature","installationSignature"]) ||
      body.protocol !== "EZERO-IDENTITY-INSTALLATION-BINDING-COMPLETE-1" ||
      !validStatement(body.statement, now) ||
      !SIGNATURE.test(body.identitySignature || "") ||
      !SIGNATURE.test(body.installationSignature || "")) {
    return json({ error: "BINDING_COMPLETION_REQUEST_INVALID" }, 400);
  }
  if (!privateReady(env)) return json({ error: "BINDING_SERVICE_UNAVAILABLE" }, 503);
  try {
    const { response, value } = await privatePost(env, "/internal/v1/binding/complete", {
      statement: body.statement,
      identitySignature: body.identitySignature,
      installationSignature: body.installationSignature
    });
    if (!response.ok || value?.ok !== true || value?.status !== "ACTIVE" ||
        typeof value.bindingId !== "string" || !/^[a-f0-9]{64}$/.test(value.bindingId)) {
      return json({ error: response.status >= 500 ? "BINDING_SERVICE_UNAVAILABLE" :
        (typeof value?.error === "string" ? value.error : "BINDING_COMPLETION_REJECTED") },
        response.status >= 500 ? 503 : 400);
    }
    return json({ ok: true, status: "ACTIVE", bindingId: value.bindingId }, 200);
  } catch (_) {
    return json({ error: "BINDING_SERVICE_UNAVAILABLE" }, 503);
  }
}

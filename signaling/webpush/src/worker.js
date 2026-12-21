import { DurableObject } from "cloudflare:workers";
import * as WebPush from "@portable/web-push";

const FP = /^[a-f0-9]{64}$/;
const CALL_REF = /^[a-f0-9]{32}$/;
const B64URL = /^[A-Za-z0-9_-]+$/;
const ORIGINS = new Set([
  "https://ezero-connect-clean-preview-20261120.onrender.com"
]);
const MAX_BODY = 8192;
const CHALLENGE_TTL_MS = 60_000;
const MAX_CHALLENGES_PER_MINUTE = 5;
const encoder = new TextEncoder();

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers
    }
  });
}
function b64url(bytes) {
  let raw = "";
  for (const b of bytes) raw += String.fromCharCode(b);
  return btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromB64url(value, max = 512) {
  if (typeof value !== "string" || !B64URL.test(value) || value.length > max) return null;
  try {
    const raw = atob(value.replace(/-/g, "+").replace(/_/g, "/") +
      "=".repeat((4 - value.length % 4) % 4));
    return Uint8Array.from(raw, c => c.charCodeAt(0));
  } catch (_) { return null; }
}
function hex(bytes) {
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}
function equalSecret(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length || !a.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function cors(origin) {
  if (!ORIGINS.has(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "600",
    "Vary": "Origin"
  };
}
function validSubscription(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  if (typeof value.endpoint !== "string" || value.endpoint.length > 2048) return false;
  let u;
  try { u = new URL(value.endpoint); } catch (_) { return false; }
  if (u.protocol !== "https:" || u.username || u.password || u.port && u.port !== "443") return false;
  const host = u.hostname.toLowerCase();
  const allowed = host === "fcm.googleapis.com" ||
    host === "fcmregistrations.googleapis.com" ||
    host === "updates.push.services.mozilla.com" ||
    host.endsWith(".push.apple.com") ||
    host.endsWith(".notify.windows.com") ||
    host.endsWith(".push.samsung.com") ||
    host.endsWith(".push.services.mozilla.com");
  if (!allowed) return false;
  const keys = value.keys;
  if (!keys || typeof keys !== "object" ||
      typeof keys.p256dh !== "string" || keys.p256dh.length > 200 ||
      typeof keys.auth !== "string" || keys.auth.length > 100) return false;
  const p256dh = fromB64url(keys.p256dh, 200);
  const auth = fromB64url(keys.auth, 100);
  return !!p256dh && p256dh.length === 65 && !!auth && auth.length === 16;
}
async function readJson(request) {
  const len = Number(request.headers.get("Content-Length") || 0);
  if (len > MAX_BODY) throw new Error("BODY_TOO_LARGE");
  const text = await request.text();
  if (text.length > MAX_BODY) throw new Error("BODY_TOO_LARGE");
  try { return JSON.parse(text); } catch (_) { throw new Error("BAD_JSON"); }
}
function configured(env) {
  return !!(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY &&
    env.VAPID_SUBJECT && env.PUSH_DISPATCH_TOKEN);
}
function validInvite(value, kind, origin) {
  if (typeof value !== "string" || value.length > 240) return false;
  let u;
  try { u = new URL(value); } catch (_) { return false; }
  return u.origin === origin &&
    u.pathname === "/ezero_trusted_friends_staging_20261106.html" &&
    u.searchParams.size === 1 && u.searchParams.get("mode") === kind &&
    /^#room=[A-Za-z0-9_-]{32}\\.[A-Za-z0-9_-]{43}$/.test(u.hash);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const headers = cors(origin);
    if (request.method === "OPTIONS") {
      if (!ORIGINS.has(origin)) return new Response("Forbidden", { status: 403 });
      return new Response(null, { status: 204, headers });
    }
    if (url.search || url.hash) return json({ error: "NOT_FOUND" }, 404, headers);
    if (url.pathname === "/health" && request.method === "GET") {
      return json({ status: "ok", purpose: "isolated-webpush-candidate",
        configured: configured(env) }, 200, headers);
    }
    if (url.pathname === "/v1/config" && request.method === "GET") {
      if (!ORIGINS.has(origin)) return json({ error: "ORIGIN_FORBIDDEN" }, 403);
      if (!env.VAPID_PUBLIC_KEY) return json({ error: "PUSH_NOT_CONFIGURED" }, 503, headers);
      return json({ version: 1, publicKey: env.VAPID_PUBLIC_KEY }, 200, headers);
    }
    if (!ORIGINS.has(origin)) return json({ error: "ORIGIN_FORBIDDEN" }, 403);
    if (url.pathname === "/v1/challenge" && request.method === "POST") {
      let body;
      try { body = await readJson(request); } catch (e) {
        return json({ error: e.message }, e.message === "BODY_TOO_LARGE" ? 413 : 400, headers);
      }
      if (!FP.test(body?.fingerprint || "")) return json({ error: "BAD_FINGERPRINT" }, 400, headers);
      const id = env.PUSH_REGISTRY.idFromName(body.fingerprint);
      const stub = env.PUSH_REGISTRY.get(id);
      const response = await stub.fetch("https://registry.internal/challenge", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fingerprint: body.fingerprint, origin })
      });
      return new Response(response.body, { status: response.status,
        headers: { ...headers, "Content-Type": "application/json", "Cache-Control": "no-store" } });
    }
    if (url.pathname === "/v1/register" && request.method === "POST") {
      let body;
      try { body = await readJson(request); } catch (e) {
        return json({ error: e.message }, e.message === "BODY_TOO_LARGE" ? 413 : 400, headers);
      }
      if (!FP.test(body?.fingerprint || "") || !validSubscription(body?.subscription))
        return json({ error: "INVALID_REGISTRATION" }, 400, headers);
      const id = env.PUSH_REGISTRY.idFromName(body.fingerprint);
      const stub = env.PUSH_REGISTRY.get(id);
      const response = await stub.fetch("https://registry.internal/register", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, origin })
      });
      return new Response(response.body, { status: response.status,
        headers: { ...headers, "Content-Type": "application/json", "Cache-Control": "no-store" } });
    }
    if (url.pathname === "/v1/pending/claim" && request.method === "POST") {
      let body;
      try { body = await readJson(request); } catch (e) {
        return json({ error: e.message }, e.message === "BODY_TOO_LARGE" ? 413 : 400, headers);
      }
      if (!FP.test(body?.fingerprint || "") || !CALL_REF.test(body?.callRef || ""))
        return json({ error: "INVALID_CLAIM" }, 400, headers);
      const stub = env.PUSH_REGISTRY.get(env.PUSH_REGISTRY.idFromName(body.fingerprint));
      const response = await stub.fetch("https://registry.internal/claim-pending", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, origin })
      });
      return new Response(response.body, { status: response.status,
        headers: { ...headers, "Content-Type": "application/json", "Cache-Control": "no-store" } });
    }
    if (url.pathname === "/v1/revoke" && request.method === "POST") {
      let body;
      try { body = await readJson(request); } catch (e) {
        return json({ error: e.message }, e.message === "BODY_TOO_LARGE" ? 413 : 400, headers);
      }
      if (!FP.test(body?.fingerprint || "")) return json({ error: "BAD_FINGERPRINT" }, 400, headers);
      const id = env.PUSH_REGISTRY.idFromName(body.fingerprint);
      const stub = env.PUSH_REGISTRY.get(id);
      const response = await stub.fetch("https://registry.internal/revoke", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, origin })
      });
      return new Response(response.body, { status: response.status,
        headers: { ...headers, "Content-Type": "application/json", "Cache-Control": "no-store" } });
    }
    if (url.pathname === "/v1/dispatch" && request.method === "POST") {
      const authorization = request.headers.get("Authorization") || "";
      const tokenMatch = /^Bearer ([A-Za-z0-9_-]{32,256})$/.exec(authorization);
      if (!env.PUSH_DISPATCH_TOKEN || !tokenMatch ||
          !equalSecret(tokenMatch[1], env.PUSH_DISPATCH_TOKEN))
        return json({ error: "UNAUTHORIZED" }, 401);
      if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !env.VAPID_SUBJECT)
        return json({ error: "PUSH_NOT_CONFIGURED" }, 503);
      let body;
      try { body = await readJson(request); } catch (e) {
        return json({ error: e.message }, e.message === "BODY_TOO_LARGE" ? 413 : 400);
      }
      if (!FP.test(body?.fingerprint || "") || !FP.test(body?.callerFingerprint || "") ||
          !CALL_REF.test(body?.callRef || "") || !["audio", "video"].includes(body?.kind) ||
          !validInvite(body?.invite, body.kind, env.PUBLIC_ORIGIN))
        return json({ error: "INVALID_DISPATCH" }, 400);
      const stub = env.PUSH_REGISTRY.get(env.PUSH_REGISTRY.idFromName(body.fingerprint));
      const reserve = await stub.fetch("https://registry.internal/reserve-dispatch", { method: "POST" });
      if (!reserve.ok) return new Response(reserve.body, { status: reserve.status });
      const pending = await stub.fetch("https://registry.internal/store-pending", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          callRef: body.callRef, callerFingerprint: body.callerFingerprint,
          kind: body.kind, invite: body.invite
        })
      });
      if (!pending.ok) return new Response(pending.body, { status: pending.status });
      const stored = await stub.fetch("https://registry.internal/subscription");
      if (!stored.ok) {
        await stub.fetch("https://registry.internal/delete-pending", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ callRef: body.callRef })
        });
        return json({ error: "SUBSCRIPTION_NOT_FOUND" }, 404);
      }
      const subscription = await stored.json();
      try {
        const result = await WebPush.send({
          subscription,
          payload: JSON.stringify({ v: 1, type: "incoming-call", ref: body.callRef }),
          vapid: {
            subject: env.VAPID_SUBJECT,
            publicKey: env.VAPID_PUBLIC_KEY,
            privateKey: env.VAPID_PRIVATE_KEY
          },
          ttl: 30,
          urgency: "high",
          fetch: req => fetch(req, { redirect: "error" })
        });
        if (result.kind === "gone") {
          await stub.fetch("https://registry.internal/revoke-stale", { method: "POST" });
          await stub.fetch("https://registry.internal/delete-pending", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ callRef: body.callRef })
          });
          return json({ status: "stale-subscription" }, 410);
        }
        return json({ status: "push-accepted-by-provider" }, 202);
      } catch (_) {
        await stub.fetch("https://registry.internal/delete-pending", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ callRef: body.callRef })
        });
        // Never return or log the subscription endpoint, provider response body,
        // VAPID material, or encrypted payload.
        return json({ error: "PUSH_PROVIDER_FAILED" }, 502);
      }
    }
    return json({ error: "NOT_FOUND" }, 404, headers);
  }
};

export class PushRegistry extends DurableObject {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.origin !== "https://registry.internal" || url.search || url.hash)
      return json({ error: "NOT_FOUND" }, 404);
    if (request.method === "POST" && url.pathname === "/challenge") {
      const body = await request.json().catch(() => null);
      if (!FP.test(body?.fingerprint || "") || !ORIGINS.has(body?.origin || ""))
        return json({ error: "BAD_CHALLENGE_REQUEST" }, 400);
      const now = Date.now();
      const times = (await this.ctx.storage.get("challenge-times") || [])
        .filter(t => Number.isSafeInteger(t) && now - t < 60_000);
      if (times.length >= MAX_CHALLENGES_PER_MINUTE)
        return json({ error: "RATE_LIMITED" }, 429);
      const nonce = b64url(crypto.getRandomValues(new Uint8Array(24)));
      const challenges = (await this.ctx.storage.get("challenges") || [])
        .filter(x => x && typeof x.nonce === "string" &&
          Number.isSafeInteger(x.created) && now - x.created < CHALLENGE_TTL_MS);
      challenges.push({ nonce, origin: body.origin, created: now });
      await this.ctx.storage.put("challenge-times", [...times, now]);
      await this.ctx.storage.put("challenges", challenges.slice(-MAX_CHALLENGES_PER_MINUTE));
      return json({ nonce, expiresAt: now + CHALLENGE_TTL_MS });
    }
    if (request.method === "POST" && ["/register", "/revoke", "/claim"].includes(url.pathname)) {
      const body = await request.json().catch(() => null);
      const action = url.pathname === "/register" ? "register" :
        url.pathname === "/revoke" ? "revoke" : "claim";
      const now = Date.now();
      const challenges = (await this.ctx.storage.get("challenges") || []);
      const challengeIndex = challenges.findIndex(x => x?.nonce === body?.nonce &&
        x?.origin === body?.origin && Number.isSafeInteger(x.created) &&
        now - x.created <= CHALLENGE_TTL_MS);
      const challenge = challengeIndex >= 0 ? challenges[challengeIndex] : null;
      if (!challenge ||
          !Number.isSafeInteger(body?.issuedAt) ||
          Math.abs(Date.now() - body.issuedAt) > 30_000)
        return json({ error: "CHALLENGE_EXPIRED_OR_INVALID" }, 401);
      if (!FP.test(body?.fingerprint || "") ||
          typeof body?.spki !== "string" || body.spki.length > 240 ||
          typeof body?.signature !== "string")
        return json({ error: "BAD_IDENTITY_PROOF" }, 400);
      const spki = fromB64url(body.spki, 240);
      const signature = fromB64url(body.signature, 180);
      if (!spki || spki.length < 75 || !signature || signature.length !== 64)
        return json({ error: "BAD_IDENTITY_PROOF" }, 400);
      const fingerprint = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", spki)));
      if (fingerprint !== body.fingerprint)
        return json({ error: "FINGERPRINT_MISMATCH" }, 401);
      let subscription = null;
      let subDigest = "-";
      if (action === "register") {
        if (!validSubscription(body.subscription))
          return json({ error: "INVALID_SUBSCRIPTION" }, 400);
        const canonicalSubscription = {
          endpoint: body.subscription.endpoint,
          expirationTime: body.subscription.expirationTime ?? null,
          keys: {
            p256dh: body.subscription.keys.p256dh,
            auth: body.subscription.keys.auth
          }
        };
        subDigest = hex(new Uint8Array(await crypto.subtle.digest(
          "SHA-256", encoder.encode(JSON.stringify(canonicalSubscription)))));
        subscription = canonicalSubscription;
      } else if (action === "claim") {
        if (!CALL_REF.test(body.callRef || ""))
          return json({ error: "BAD_CALL_REFERENCE" }, 400);
        subDigest = body.callRef;
      }
      const canonical = [
        "EZERO-WEBPUSH-REGISTER-1", action, challenge.origin, body.fingerprint,
        challenge.nonce, String(body.issuedAt), subDigest
      ].join("\n");
      let verified = false;
      try {
        const publicKey = await crypto.subtle.importKey("spki", spki,
          { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
        verified = await crypto.subtle.verify(
          { name: "ECDSA", hash: "SHA-256" }, publicKey, signature, encoder.encode(canonical));
      } catch (_) { verified = false; }
      if (!verified) return json({ error: "SIGNATURE_INVALID" }, 401);
      challenges.splice(challengeIndex, 1);
      await this.ctx.storage.put("challenges", challenges);
      if (action === "register") {
        await this.ctx.storage.put("subscription", subscription);
        await this.ctx.storage.put("registered-at", Date.now());
        return json({ status: "registered" }, 201);
      }
      if (action === "revoke") {
        await this.ctx.storage.delete("subscription");
        await this.ctx.storage.delete("registered-at");
        return json({ status: "revoked" }, 200);
      }
      const pendingKey = "pending:" + body.callRef;
      const pendingCall = await this.ctx.storage.get(pendingKey);
      if (!pendingCall || pendingCall.expiresAt <= Date.now())
        return json({ error: "PENDING_CALL_NOT_FOUND" }, 404);
      await this.ctx.storage.delete(pendingKey);
      return json({ status: "pending-call", call: pendingCall }, 200);
    }
    if (request.method === "POST" && url.pathname === "/store-pending") {
      const body = await request.json().catch(() => null);
      if (!CALL_REF.test(body?.callRef || "") || !FP.test(body?.callerFingerprint || "") ||
          !["audio", "video"].includes(body?.kind) ||
          !validInvite(body?.invite, body.kind, ORIGINS.values().next().value))
        return json({ error: "INVALID_PENDING_CALL" }, 400);
      const now = Date.now();
      const keys = await this.ctx.storage.list({ prefix: "pending:" });
      if (keys.size >= 5) return json({ error: "PENDING_LIMIT" }, 429);
      await this.ctx.storage.put("pending:" + body.callRef, {
        callRef: body.callRef, callerFingerprint: body.callerFingerprint,
        kind: body.kind, invite: body.invite, createdAt: now, expiresAt: now + 45_000
      });
      return json({ status: "stored" }, 201);
    }
    if (request.method === "POST" && url.pathname === "/delete-pending") {
      const body = await request.json().catch(() => null);
      if (!CALL_REF.test(body?.callRef || "")) return json({ error: "BAD_CALL_REFERENCE" }, 400);
      await this.ctx.storage.delete("pending:" + body.callRef);
      return json({ status: "deleted" });
    }
    if (request.method === "GET" && url.pathname === "/subscription") {
      const value = await this.ctx.storage.get("subscription");
      return value ? json(value) : json({ error: "NOT_FOUND" }, 404);
    }
    if (request.method === "POST" && url.pathname === "/reserve-dispatch") {
      const now = Date.now();
      const last = await this.ctx.storage.get("last-dispatch-at") || 0;
      if (now - last < 30_000) return json({ error: "DISPATCH_COOLDOWN" }, 429);
      if (!(await this.ctx.storage.get("subscription")))
        return json({ error: "NOT_REGISTERED" }, 404);
      await this.ctx.storage.put("last-dispatch-at", now);
      return json({ status: "reserved" });
    }
    if (request.method === "POST" && url.pathname === "/revoke-stale") {
      await this.ctx.storage.delete("subscription");
      await this.ctx.storage.delete("registered-at");
      return json({ status: "removed" });
    }
    return json({ error: "NOT_FOUND" }, 404);
  }
}

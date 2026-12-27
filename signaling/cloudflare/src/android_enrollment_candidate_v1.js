/*
 * E-ZERO Android root-approved enrollment Worker candidate V1.
 * ISOLATED / NOT DEPLOYED. Not referenced by the active wrangler entrypoint.
 *
 * Root keys must be pre-provisioned out-of-band with ROOT_BOOTSTRAP_SECRET.
 * Includes authenticated encrypted FCM-token registration; no FCM sender exists here.
 */
import { DurableObject } from "cloudflare:workers";

const ORIGIN = "https://coma39658-ctrl.github.io";
const FP = /^[a-f0-9]{64}$/;
const INSTALLATION_ID = /^[A-Za-z0-9_-]{32}$/;
const ID = /^[A-Za-z0-9_-]{16,128}$/;
const B64 = /^[A-Za-z0-9_-]+$/;
const MAX_BODY = 8192;
const CHALLENGE_MS = 90000;
const enc = new TextEncoder();

export function base64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
export function decode64(value, max = 512) {
  if (typeof value !== "string" || !B64.test(value) || value.length > max) return null;
  try {
    const raw = atob(value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4-value.length%4)%4));
    return Uint8Array.from(raw, c => c.charCodeAt(0));
  } catch (_) { return null; }
}
export function hex(bytes) {
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}
export async function fingerprint(spki) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", spki)));
}
export function canonical(tag, fields, order) {
  return enc.encode(tag + "\n" + order.map(k => k + "=" + fields[k] + "\n").join(""));
}
export async function importP256(spki) {
  return crypto.subtle.importKey("spki", spki, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
}
async function readJson(request) {
  const len = Number(request.headers.get("Content-Length") || 0);
  if (len > MAX_BODY) return null;
  const raw = await request.text();
  if (raw.length > MAX_BODY) return null;
  try { return JSON.parse(raw); } catch (_) { return null; }
}
function response(body, status=200) {
  return new Response(JSON.stringify(body), { status, headers: {
    "Content-Type":"application/json; charset=utf-8", "Cache-Control":"no-store",
    "X-Content-Type-Options":"nosniff", "Access-Control-Allow-Origin":ORIGIN,
    "Vary":"Origin"
  }});
}
const CHALLENGE_ORDER = ["challenge_id","device_fp","nonce","audience","expires_at"];
const APPROVAL_ORDER = ["root_fp","device_fp","challenge_id","nonce","audience","expires_at"];

const TOKEN_ORDER = ["device_fp","issued_at","nonce","token_sha256"];
const TOKEN_NONCE = /^[A-Za-z0-9_-]{16,128}$/;
function derToP1363(der) {
  if (!(der instanceof Uint8Array) || der.length < 8 || der.length > 80 || der[0] !== 0x30 || der[1] !== der.length - 2)
    return null;
  let p = 2;
  const readInteger = () => {
    if (der[p++] !== 0x02) return null;
    const n = der[p++];
    if (!n || p + n > der.length) return null;
    let v = der.slice(p, p + n); p += n;
    if ((v[0] & 0x80) || (v.length > 1 && v[0] === 0 && !(v[1] & 0x80))) return null;
    if (v[0] === 0) v = v.slice(1);
    if (v.length > 32) return null;
    const out = new Uint8Array(32); out.set(v, 32 - v.length); return out;
  };
  const r = readInteger(), t = readInteger();
  if (!r || !t || p !== der.length) return null;
  const out = new Uint8Array(64); out.set(r, 0); out.set(t, 32); return out;
}
async function encryptPushToken(token, deviceFp, keyText) {
  const raw = decode64(keyText, 64);
  if (!raw || raw.length !== 32) throw new TypeError("TOKEN_ENCRYPTION_KEY_INVALID");
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
    {name:"AES-GCM",iv,additionalData:enc.encode("EZERO_FCM_TOKEN_V1:"+deviceFp),tagLength:128},
    key,enc.encode(token)
  ));
  const combined = new Uint8Array(iv.length+ciphertext.length);
  combined.set(iv); combined.set(ciphertext,iv.length);
  return base64url(combined);
}

export default {
  async fetch(request, env) {
    const u = new URL(request.url);
    if (request.method === "OPTIONS" && u.pathname.startsWith("/v1/android/")) {
      if (request.headers.get("Origin") !== ORIGIN) return response({error:"ORIGIN_DENIED"},403);
      return new Response(null,{status:204,headers:{
        "Access-Control-Allow-Origin":ORIGIN,"Access-Control-Allow-Methods":"POST, PUT, OPTIONS",
        "Access-Control-Allow-Headers":"Content-Type","Access-Control-Max-Age":"300","Vary":"Origin"
      }});
    }
    const origin = request.headers.get("Origin");
    const internalResolveRoute = u.pathname === "/internal/v1/installations/resolve";
    if (internalResolveRoute) {
      const secret = env.ENROLLMENT_INTERNAL_ACCESS_SECRET || "";
      const supplied = request.headers.get("X-EZERO-Enrollment-Internal") || "";
      if (request.method !== "POST" || origin !== null || !secret || secret.length < 32 ||
          supplied.length !== secret.length) return response({error:"INTERNAL_ACCESS_REJECTED"},403);
      let diff = 0;
      for (let i = 0; i < secret.length; i++) diff |= secret.charCodeAt(i) ^ supplied.charCodeAt(i);
      if (diff !== 0) return response({error:"INTERNAL_ACCESS_REJECTED"},403);
      if (!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json"))
        return response({error:"CONTENT_TYPE"},415);
      const body = await readJson(request);
      if (!body) return response({error:"BAD_BODY"},400);
      if (!env.ENROLLMENT?.idFromName) return response({error:"UNAVAILABLE"},503);
      const id = env.ENROLLMENT.idFromName("global-root-enrollment-v1");
      return env.ENROLLMENT.get(id).fetch(new Request("https://enrollment.internal/internal/v1/installations/resolve", {
        method:"POST", headers:{
          "Content-Type":"application/json",
          "X-EZERO-Enrollment-Internal":supplied
        }, body:JSON.stringify(body)
      }));
    }
    const androidRoute = u.pathname === "/v1/android/enrollment/challenge" ||
      u.pathname === "/v1/android/enrollment/complete" ||
      u.pathname === "/v1/android/devices/current/push-token";
    const rootAdminRoute = u.pathname.startsWith("/v1/admin/");
    if (!androidRoute && !rootAdminRoute) return response({error:"NOT_FOUND"},404);

    // Native Android HTTP clients do not send a browser Origin header.
    // Permit an absent Origin only on proof-gated Android endpoints.
    // Browser callers must still be the canonical web origin; foreign origins fail closed.
    if (rootAdminRoute && origin !== ORIGIN) return response({error:"ORIGIN_DENIED"},403);
    if (androidRoute && origin !== null && origin !== ORIGIN)
      return response({error:"ORIGIN_DENIED"},403);
    if (!env.ENROLLMENT?.idFromName) return response({error:"UNAVAILABLE"},503);
    const expectedMethod = u.pathname === "/v1/android/devices/current/push-token" ? "PUT" : "POST";
    if (request.method !== expectedMethod) return response({error:"METHOD_NOT_ALLOWED"},405);
    if (!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json"))
      return response({error:"CONTENT_TYPE"},415);
    const body = await readJson(request);
    if (!body) return response({error:"BAD_BODY"},400);
    const id = env.ENROLLMENT.idFromName("global-root-enrollment-v1");
    return env.ENROLLMENT.get(id).fetch(new Request("https://enrollment.internal"+u.pathname,{
      method:"POST",headers:{
        "Content-Type":"application/json",
        "X-Root-Bootstrap":request.headers.get("X-Root-Bootstrap") || "",
        // Cloudflare supplies CF-Connecting-IP at the edge; only its hash is persisted.
        "X-EZERO-Client-IP":request.headers.get("CF-Connecting-IP") || "unknown"
      },body:JSON.stringify(body)
    }));
  }
};

export class AndroidEnrollmentRegistry extends DurableObject {
  async consumeRateLimit(request, route) {
    const clientIp = request.headers.get("X-EZERO-Client-IP") || "unknown";
    // Do not persist raw IP addresses; use a one-way digest in the per-route bucket key.
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(clientIp)));
    const key = "rate:" + route + ":" + hex(digest);
    const now = Date.now();
    const admin = route.startsWith("/v1/admin/");
    const windowMs = admin ? 60 * 60 * 1000 : 60 * 1000;
    const limit = admin ? 3 : 10;
    const windowStart = Math.floor(now / windowMs) * windowMs;
    return this.ctx.storage.transactionSync(tx => {
      const previous = tx.get(key);
      const count = previous?.window_start === windowStart ? previous.count : 0;
      if (count >= limit) return false;
      tx.put(key, { window_start:windowStart, count:count + 1 });
      return true;
    });
  }

  async fetch(request) {
    const u = new URL(request.url);
    if (u.pathname === "/internal/v1/installations/resolve") {
      const secret = this.env.ENROLLMENT_INTERNAL_ACCESS_SECRET || "";
      const supplied = request.headers.get("X-EZERO-Enrollment-Internal") || "";
      if (request.method !== "POST" || request.headers.has("Origin") || !secret || secret.length < 32 ||
          supplied.length !== secret.length) return response({error:"INTERNAL_ACCESS_REJECTED"},403);
      let diff = 0;
      for (let i = 0; i < secret.length; i++) diff |= secret.charCodeAt(i) ^ supplied.charCodeAt(i);
      if (diff !== 0) return response({error:"INTERNAL_ACCESS_REJECTED"},403);
      const body = await readJson(request);
      if (!body || Object.keys(body).sort().join(",") !== "installationFingerprint,installationId,protocol" ||
          body.protocol !== "EZERO-BINDING-REGISTRY-1" ||
          !INSTALLATION_ID.test(body.installationId || "") || !FP.test(body.installationFingerprint || "")) {
        return response({error:"INTERNAL_RESOLVE_REQUEST_INVALID"},400);
      }
      const index = await this.ctx.storage.get("installation-id:"+body.installationId);
      if (!index || !FP.test(index.device_fp || "")) return response({error:"INSTALLATION_NOT_ACTIVE"},404);
      const devices = (await this.ctx.storage.get("devices")) || {};
      const device = devices[index.device_fp];
      if (!device || device.active !== true || device.revoked === true ||
          device.installation_id !== body.installationId || !FP.test(device.root_fp || "") ||
          typeof device.device_spki !== "string") return response({error:"INSTALLATION_NOT_ACTIVE"},404);
      const deviceSpkiBytes = decode64(device.device_spki,512);
      if (!deviceSpkiBytes || await fingerprint(deviceSpkiBytes) !== body.installationFingerprint ||
          await fingerprint(deviceSpkiBytes) !== index.device_fp) return response({error:"INSTALLATION_KEY_MISMATCH"},403);
      const roots = (await this.ctx.storage.get("roots")) || {};
      const root = roots[device.root_fp];
      if (!root || root.active !== true) return response({error:"ROOT_NOT_ACTIVE"},403);
      const rootSpkiBytes = decode64(root.spki,512);
      if (!rootSpkiBytes || await fingerprint(rootSpkiBytes) !== device.root_fp)
        return response({error:"ROOT_REGISTRY_CORRUPT"},503);
      return response({
        active:true,
        rootActive:true,
        rootFingerprint:device.root_fp,
        installationId:body.installationId,
        installationFingerprint:body.installationFingerprint,
        installationSpki:device.device_spki
      });
    }
    const body = await readJson(request);
    if (!body) return response({error:"BAD_BODY"},400);
    const rateAllowed = await this.consumeRateLimit(request, u.pathname);
    if (!rateAllowed) return new Response(JSON.stringify({error:"RATE_LIMITED"}), {
      status:429, headers:{"Content-Type":"application/json; charset=utf-8",
        "Cache-Control":"no-store","Retry-After":u.pathname.startsWith("/v1/admin/") ? "3600" : "60",
        "X-Content-Type-Options":"nosniff","Access-Control-Allow-Origin":ORIGIN,"Vary":"Origin"}
    });

    if (u.pathname.startsWith("/v1/admin/")) {
      const secret = this.env.ROOT_BOOTSTRAP_SECRET;
      if (!secret || request.headers.get("X-Root-Bootstrap") !== secret)
        return response({error:"ADMIN_UNAUTHORIZED"},403);
    }

    if (u.pathname === "/v1/admin/root-revoke") {
      const rootFp = body.root_fp;
      const reason = body.reason;
      if (!FP.test(rootFp || "") ||
          !["ROOT_COMPROMISE","OPERATOR_ROTATION","SECURITY_REVIEW"].includes(reason))
        return response({error:"BAD_ROOT_REVOCATION"},400);
      const now = Date.now();
      const revoked = this.ctx.storage.transactionSync(tx => {
        const roots = tx.get("roots") || {};
        const root = roots[rootFp];
        if (!root || !root.active) return false;
        roots[rootFp] = {...root,active:false,revoked_at:now,revocation_reason:reason};
        const devices = tx.get("devices") || {};
        for (const [deviceFp,device] of Object.entries(devices)) {
          if (device.root_fp !== rootFp) continue;
          devices[deviceFp] = {...device,active:false,revoked:true,revoked_at:now};
          const token = tx.get("push-token:"+deviceFp);
          if (token) tx.put("push-token:"+deviceFp,{...token,active:false,revoked_at:now});
        }
        tx.put("roots",roots);
        tx.put("devices",devices);
        return true;
      });
      return revoked
        ? response({ok:true,status:"ROOT_AND_CHILD_INSTALLATIONS_REVOKED",root_fp:rootFp})
        : response({error:"ROOT_NOT_ACTIVE"},409);
    }

    if (u.pathname === "/v1/admin/device-revoke") {
      const deviceFp = body.device_fp;
      const reason = body.reason;
      if (!FP.test(deviceFp || "") ||
          !["USER_REQUEST","DEVICE_LOST","SECURITY_REVIEW"].includes(reason))
        return response({error:"BAD_DEVICE_REVOCATION"},400);
      const now = Date.now();
      const revoked = this.ctx.storage.transactionSync(tx => {
        const devices = tx.get("devices") || {};
        const device = devices[deviceFp];
        if (!device || !device.active) return false;
        devices[deviceFp] = {...device,active:false,revoked:true,revoked_at:now,
          revocation_reason:reason};
        tx.put("devices",devices);
        const token = tx.get("push-token:"+deviceFp);
        if (token) tx.put("push-token:"+deviceFp,{...token,active:false,revoked_at:now});
        return true;
      });
      return revoked
        ? response({ok:true,status:"INSTALLATION_REVOKED",device_fp:deviceFp})
        : response({error:"DEVICE_NOT_ACTIVE"},409);
    }

    if (u.pathname === "/v1/admin/root-register") {
      const spki = decode64(body.root_spki, 512);
      if (!spki || spki.length < 80 || spki.length > 160)
        return response({error:"BAD_ROOT_KEY"},400);
      try {
        const key = await importP256(spki);
        const fp = await fingerprint(spki);
        // Serialize root provisioning with root/device revocation. A read-then-put
        // across awaits could otherwise restore a root after a concurrent revoke.
        const registered = this.ctx.storage.transactionSync(tx => {
          const roots = tx.get("roots") || {};
          if (roots[fp]) return false;
          roots[fp] = { spki:body.root_spki, added_at:Date.now(), active:true };
          tx.put("roots",roots);
          return true;
        });
        if (!registered) return response({error:"ROOT_EXISTS"},409);
        return response({ok:true,root_fp:fp});
      } catch (_) { return response({error:"BAD_ROOT_KEY"},400); }
    }


    if (u.pathname === "/v1/android/devices/current/push-token") {
      const deviceFp = body.device_fp;
      const issuedAt = body.issued_at;
      const nonce = body.nonce;
      const token = body.fcm_token;
      if (!FP.test(deviceFp || "") || !/^\d{13}$/.test(String(issuedAt || "")) ||
          !TOKEN_NONCE.test(nonce || "") || typeof token !== "string" ||
          token.length < 20 || token.length > 4096 ||
          typeof body.device_signature !== "string")
        return response({error:"BAD_TOKEN_REGISTRATION"},400);
      const now = Date.now(), issued = Number(issuedAt);
      if (!Number.isSafeInteger(issued) || Math.abs(now-issued) > 120000)
        return response({error:"TOKEN_REGISTRATION_EXPIRED"},401);
      const devices = (await this.ctx.storage.get("devices")) || {};
      const device = devices[deviceFp];
      if (!device?.active || !FP.test(device.root_fp || ""))
        return response({error:"DEVICE_NOT_ENROLLED"},403);
      const roots = (await this.ctx.storage.get("roots")) || {};
      if (!roots[device.root_fp]?.active)
        return response({error:"ROOT_REVOKED"},403);
      if (!this.env.TOKEN_ENCRYPTION_KEY_BASE64URL)
        return response({error:"TOKEN_STORAGE_UNAVAILABLE"},503);
      const tokenHash = hex(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(token))));
      const signedFields = {device_fp:deviceFp,issued_at:String(issued),nonce,token_sha256:tokenHash};
      const signedBytes = canonical("EZERO_ANDROID_PUSH_TOKEN_V1",signedFields,TOKEN_ORDER);
      const der = decode64(body.device_signature,180);
      const p1363 = der ? derToP1363(der) : null;
      if (!p1363) return response({error:"BAD_DEVICE_SIGNATURE"},400);
      let valid = false;
      try {
        const publicKey = await importP256(decode64(device.device_spki,512));
        valid = await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},publicKey,p1363,signedBytes);
      } catch (_) { valid = false; }
      if (!valid) return response({error:"DEVICE_AUTH_FAILED"},403);
      const encryptedToken = await encryptPushToken(token,deviceFp,this.env.TOKEN_ENCRYPTION_KEY_BASE64URL || "");
      const nonceKey = "push-token-nonces:"+deviceFp;
      const accepted = this.ctx.storage.transactionSync(tx => {
        // Re-check revocation atomically with token persistence.
        const currentDevices = tx.get("devices") || {};
        const currentDevice = currentDevices[deviceFp];
        const currentRoots = tx.get("roots") || {};
        if (!currentDevice?.active || !currentRoots[currentDevice.root_fp]?.active)
          return "REVOKED";
        const prior = tx.get(nonceKey) || [];
        const fresh = prior.filter(x => x.expires_at > now);
        if (fresh.some(x => x.nonce === nonce)) return "REPLAY";
        fresh.push({nonce,expires_at:now+120000});
        tx.put(nonceKey,fresh.slice(-128));
        tx.put("push-token:"+deviceFp,{
          encrypted_token:encryptedToken,token_sha256:tokenHash,
          updated_at:now,expires_at:now+90*24*60*60*1000,active:true
        });
        return "STORED";
      });
      if (accepted === "REVOKED") return response({error:"DEVICE_OR_ROOT_REVOKED"},403);
      if (accepted === "REPLAY") return response({error:"TOKEN_NONCE_REPLAY"},409);
      return response({ok:true,status:"TOKEN_REGISTERED",device_fp:deviceFp,token_expires_at:now+90*24*60*60*1000});
    }

    if (u.pathname === "/v1/android/enrollment/challenge") {
      const spki = decode64(body.device_spki,512);
      if (!spki || spki.length < 80 || spki.length > 160)
        return response({error:"BAD_DEVICE_KEY"},400);
      try {
        await importP256(spki);
        const deviceFp = await fingerprint(spki);
        const now = Date.now();
        const challenge = {
          challenge_id:base64url(crypto.getRandomValues(new Uint8Array(24))),
          device_fp:deviceFp,
          nonce:base64url(crypto.getRandomValues(new Uint8Array(24))),
          audience:ORIGIN,
          expires_at:String(now+CHALLENGE_MS)
        };
        await this.ctx.storage.put("challenge:"+challenge.challenge_id,{
          challenge,device_spki:body.device_spki,created_at:now
        });
        return response({challenge,device_challenge:base64url(canonical(
          "EZERO_ANDROID_ENROLL_CHALLENGE_V1",challenge,CHALLENGE_ORDER))});
      } catch (_) { return response({error:"BAD_DEVICE_KEY"},400); }
    }

    if (u.pathname === "/v1/android/enrollment/complete") {
      const challengeId = body.challenge_id;
      if (!ID.test(challengeId || "") || !FP.test(body.root_fp || "") ||
          typeof body.device_proof !== "string" || typeof body.root_approval !== "string")
        return response({error:"BAD_ENROLLMENT"},400);
      const key = "challenge:"+challengeId;
      // Atomically reserve/consume before asynchronous signature checks. This
      // prevents two concurrent completion requests from both enrolling.
      // Invalid proofs require a fresh challenge; fail closed rather than replay.
      const saved = this.ctx.storage.transactionSync(tx => {
        const value = tx.get(key);
        if (!value) return null;
        tx.delete(key);
        return value;
      });
      if (!saved) return response({error:"CHALLENGE_UNKNOWN_OR_USED"},409);
      const c = saved.challenge, now = Date.now();
      if (Number(c.expires_at) <= now || Number(c.expires_at)-saved.created_at > CHALLENGE_MS) {
        await this.ctx.storage.delete(key);
        return response({error:"CHALLENGE_EXPIRED"},410);
      }
      const roots = (await this.ctx.storage.get("roots")) || {};
      const root = roots[body.root_fp];
      if (!root?.active) return response({error:"ROOT_NOT_AUTHORIZED"},403);
      try {
        const deviceSpki = decode64(saved.device_spki,512);
        const deviceKey = await importP256(deviceSpki);
        const rootSpki = decode64(root.spki,512);
        if (await fingerprint(rootSpki) !== body.root_fp) return response({error:"ROOT_REGISTRY_CORRUPT"},503);
        const rootKey = await importP256(rootSpki);
        const deviceSig = decode64(body.device_proof,180);
        const rootSig = decode64(body.root_approval,180);
        const challengeBytes = canonical("EZERO_ANDROID_ENROLL_CHALLENGE_V1",c,CHALLENGE_ORDER);
        const approval = {
          root_fp:body.root_fp, device_fp:c.device_fp, challenge_id:c.challenge_id,
          nonce:c.nonce, audience:c.audience, expires_at:c.expires_at
        };
        const approvalBytes = canonical("EZERO_ANDROID_ROOT_APPROVAL_V1",approval,APPROVAL_ORDER);
        const [deviceOK,rootOK] = await Promise.all([
          crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},deviceKey,deviceSig,challengeBytes),
          crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},rootKey,rootSig,approvalBytes)
        ]);
        if (!deviceOK || !rootOK) return response({error:"PROOF_INVALID"},403);
        // Server-generated opaque installation identity: 24 random bytes, canonical base64url.
        // It is distinct from device_fp (the Keystore SPKI fingerprint).
        const installationId = base64url(crypto.getRandomValues(new Uint8Array(24)));
        const enrollmentResult = this.ctx.storage.transactionSync(tx => {
          const currentRoots = tx.get("roots") || {};
          if (!currentRoots[body.root_fp]?.active) return "ROOT_REVOKED";
          const devices = tx.get("devices") || {};
          if (devices[c.device_fp]) return "DEVICE_ALREADY_SEEN";
          if (!INSTALLATION_ID.test(installationId) || tx.get("installation-id:"+installationId))
            return "INSTALLATION_ID_COLLISION";
          devices[c.device_fp] = {root_fp:body.root_fp,device_spki:saved.device_spki,
            installation_id:installationId,enrolled_at:now,active:true,revoked:false};
          tx.put("devices",devices);
          tx.put("installation-id:"+installationId,{device_fp:c.device_fp,created_at:now});
          return "ENROLLED";
        });
        if (enrollmentResult !== "ENROLLED")
          return response({error:enrollmentResult},409);
        await this.ctx.storage.delete(key);
        return response({ok:true,device_fp:c.device_fp,root_fp:body.root_fp,installation_id:installationId,status:"ENROLLED"});
      } catch (_) { return response({error:"PROOF_INVALID"},403); }
    }
    return response({error:"NOT_FOUND"},404);
  }
}

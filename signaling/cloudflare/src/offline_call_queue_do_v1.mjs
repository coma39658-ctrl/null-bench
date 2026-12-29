const CALL_ID = /^[A-Za-z0-9_-]{8,128}$/;
const FINGERPRINT = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/;
const NONCE = /^[A-Za-z0-9_-]{16,128}$/;
const MAX_INVITE_BYTES = 12 * 1024;
const MAX_PENDING_MS = 30_000;
const MAX_LIVE_REPLAY_RECORDS = 4096;
const CREATE_CALL_PREFIX = "create:call:v1:";
const CREATE_NONCE_PREFIX = "create:nonce:v1:";
const DEVICE_PROOF_PREFIX = "device-proof:nonce:v1:";
const CREATE_MIGRATION_KEY = "createdCallsReplayMigrationV1";
const DEVICE_PROOF_MIGRATION_KEY = "deviceProofReplayMigrationV1";
const MISSED_CALL_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_MISSED_CALLS = 100;

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
}
function exactKeys(value, keys) {
  return value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).sort().join(",") === [...keys].sort().join(",");
}
function decode64url(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("QUEUE_KEY_ENCODING_INVALID");
  const padded = value.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - value.length % 4) % 4);
  let binary;
  try { binary = atob(padded); } catch (_) { throw new Error("QUEUE_KEY_ENCODING_INVALID"); }
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}
async function fingerprintFromSpki(spki) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", spki));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0").toUpperCase()).join(":");
}
function canonical(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
  }
  throw new Error("QUEUE_CANONICAL_INVALID");
}
async function readJson(request, maxBytes = 16 * 1024) {
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > maxBytes) throw new Error("QUEUE_BODY_TOO_LARGE");
  try { return JSON.parse(raw); } catch (_) { throw new Error("QUEUE_JSON_INVALID"); }
}
function derToP1363(der) {
  if (!(der instanceof Uint8Array) || der.length < 8 || der.length > 80 ||
      der[0] !== 0x30 || der[1] !== der.length - 2) return null;
  let p = 2;
  const readInteger = () => {
    if (der[p++] !== 0x02) return null;
    const n = der[p++];
    if (!n || p + n > der.length) return null;
    let value = der.slice(p, p + n); p += n;
    if ((value[0] & 0x80) || (value.length > 1 && value[0] === 0 && !(value[1] & 0x80))) return null;
    if (value[0] === 0) value = value.slice(1);
    if (value.length > 32) return null;
    const out = new Uint8Array(32); out.set(value, 32 - value.length); return out;
  };
  const r = readInteger(), s = readInteger();
  if (!r || !s || p !== der.length) return null;
  const out = new Uint8Array(64); out.set(r, 0); out.set(s, 32); return out;
}
async function verifyDeviceProof(spki, signature, payload) {
  const key = await crypto.subtle.importKey("spki", decode64url(spki),
    { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  const encoded = decode64url(signature);
  const sig = encoded.length === 64 ? encoded : derToP1363(encoded);
  if (!sig) return false;
  return crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, sig,
    new TextEncoder().encode(canonical(payload)));
}
function statusFor(error) {
  if (/TOO_LARGE/.test(error.message)) return 413;
  if (/INVALID|ENCODING|CANONICAL|JSON/.test(error.message)) return 400;
  return 503;
}

/**
 * One instance must be addressed by a single recipient installation ID.
 * It is intentionally not bound to a public Worker route in this stage.
 * The trusted caller MUST re-check Registry authorization before /internal/create.
 */
export class EzeroOfflineCallQueue {
  constructor(ctx, env) { this.ctx = ctx; this.env = env || {}; }
  async migrateReplayLedgers(now) {
    return this.ctx.storage.transaction(async txn => {
      const createMarker = await txn.get(CREATE_MIGRATION_KEY);
      if (createMarker === undefined) {
        const legacy = await txn.get("createdCalls");
        if (legacy !== undefined && !Array.isArray(legacy)) throw new Error("QUEUE_CREATE_REPLAY_LEGACY_CORRUPT");
        const calls = new Set(), nonces = new Set(), live = [];
        for (const item of legacy || []) {
          if (!exactKeys(item, ["callId","nonce","expiresAt"]) || !CALL_ID.test(item.callId || "") || !NONCE.test(item.nonce || "") || !Number.isSafeInteger(item.expiresAt) || calls.has(item.callId) || nonces.has(item.nonce)) throw new Error("QUEUE_CREATE_REPLAY_LEGACY_CORRUPT");
          calls.add(item.callId); nonces.add(item.nonce); if (item.expiresAt > now) live.push(item);
        }
        for (const item of live) {
          const fence = { ...item, status: "LEGACY_UNKNOWN", legacy: true, payloadDigest: null };
          const ck = CREATE_CALL_PREFIX + item.callId, nk = CREATE_NONCE_PREFIX + item.nonce;
          if (await txn.get(ck) !== undefined || await txn.get(nk) !== undefined) throw new Error("QUEUE_CREATE_REPLAY_MIGRATION_CONFLICT");
          await txn.put(ck, fence); await txn.put(nk, fence);
        }
        await txn.put(CREATE_MIGRATION_KEY, { version: 1, migratedAt: now });
      } else if (!exactKeys(createMarker, ["version","migratedAt"]) || createMarker.version !== 1 || !Number.isSafeInteger(createMarker.migratedAt)) throw new Error("QUEUE_CREATE_REPLAY_MIGRATION_CORRUPT");
      const proofMarker = await txn.get(DEVICE_PROOF_MIGRATION_KEY);
      if (proofMarker === undefined) {
        const legacy = await txn.get("deviceProofNonces");
        if (legacy !== undefined && !Array.isArray(legacy)) throw new Error("QUEUE_DEVICE_REPLAY_LEGACY_CORRUPT");
        const seen = new Set(), live = [];
        for (const item of legacy || []) {
          if (!exactKeys(item, ["nonce","expiresAt"]) || !/^[a-f0-9]{48}$/.test(item.nonce || "") || !Number.isSafeInteger(item.expiresAt) || seen.has(item.nonce)) throw new Error("QUEUE_DEVICE_REPLAY_LEGACY_CORRUPT");
          seen.add(item.nonce); if (item.expiresAt > now) live.push(item);
        }
        for (const item of live) { const key = DEVICE_PROOF_PREFIX + item.nonce; if (await txn.get(key) !== undefined) throw new Error("QUEUE_DEVICE_REPLAY_MIGRATION_CONFLICT"); await txn.put(key, item); }
        await txn.put(DEVICE_PROOF_MIGRATION_KEY, { version: 1, migratedAt: now });
      } else if (!exactKeys(proofMarker, ["version","migratedAt"]) || proofMarker.version !== 1 || !Number.isSafeInteger(proofMarker.migratedAt)) throw new Error("QUEUE_DEVICE_REPLAY_MIGRATION_CORRUPT");
      return true;
    });
  }
  async consumeDeviceProofNonce(nonce, now) {
    return this.ctx.storage.transaction(async txn => {
      const key = DEVICE_PROOF_PREFIX + nonce, prior = await txn.get(key);
      if (prior && prior.expiresAt > now) return "REPLAY";
      if (prior) await txn.delete(key);
      const all = await txn.list({ prefix: DEVICE_PROOF_PREFIX }); let live = 0;
      for (const item of all.values()) {
        if (!Number.isSafeInteger(item?.expiresAt) || !/^[a-f0-9]{48}$/.test(item?.nonce || "")) throw new Error("QUEUE_DEVICE_REPLAY_LEDGER_CORRUPT");
        if (item.expiresAt > now) live++; else await txn.delete(DEVICE_PROOF_PREFIX + item.nonce);
      }
      if (live >= MAX_LIVE_REPLAY_RECORDS) return "FULL";
      await txn.put(key, { nonce, expiresAt: now + 120_000 }); return "NEW";
    });
  }
  async updateCreateReplayStatus(callId, nonce, status, at) {
    return this.ctx.storage.transaction(async txn => {
      const ck = CREATE_CALL_PREFIX + callId, nk = CREATE_NONCE_PREFIX + nonce;
      const call = await txn.get(ck), byNonce = await txn.get(nk);
      if (call === undefined && byNonce === undefined) return false;
      if (!call || !byNonce || call.callId !== callId || byNonce.callId !== callId || call.nonce !== nonce || byNonce.nonce !== nonce || call.expiresAt !== byNonce.expiresAt || call.payloadDigest !== byNonce.payloadDigest) throw new Error("QUEUE_CREATE_REPLAY_LEDGER_CORRUPT");
      if (!call.legacy) { const updated = { ...call, status, statusAt: at }; await txn.put(ck, updated); await txn.put(nk, updated); }
      return true;
    });
  }

  async fetch(request) {
    if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    const url = new URL(request.url);
    if (!["/internal/v1/create", "/internal/v1/cancel", "/v1/challenge", "/v1/claim", "/v1/reject", "/v1/missed-calls/challenge", "/v1/missed-calls"].includes(url.pathname)) {
      return json({ error: "NOT_FOUND" }, 404);
    }
    return this.ctx.blockConcurrencyWhile(async () => {
      try {
        const body = await readJson(request, url.pathname === "/internal/v1/create" ? 16 * 1024 : 4 * 1024);
        const now = Date.now();

        if (url.pathname.startsWith("/internal/")) {
          const secret = this.env.INTERNAL_QUEUE_SECRET;
          if (typeof secret !== "string" || secret.length < 32 ||
              request.headers.get("X-EZERO-Queue-Internal") !== secret) {
            return json({ error: "INTERNAL_UNAUTHORIZED" }, 403);
          }
        }

        await this.migrateReplayLedgers(now);

        if (url.pathname === "/internal/v1/cancel") {
          if (!exactKeys(body, ["callId","nonce","callerFingerprint","relationshipId"]) ||
              !CALL_ID.test(body.callId || "") || !NONCE.test(body.nonce || "") ||
              !FINGERPRINT.test(body.callerFingerprint || "") ||
              !/^[a-f0-9]{64}$/.test(body.relationshipId || "")) {
            return json({ error: "QUEUE_CANCEL_INVALID" }, 400);
          }
          const pending = await this.ctx.storage.get("pending");
          if (!pending || pending.callId !== body.callId) return json({ error: "CALL_NOT_FOUND" }, 404);
          if (pending.nonce !== body.nonce ||
              pending.callerFingerprint !== body.callerFingerprint ||
              pending.relationshipId !== body.relationshipId) {
            return json({ error: "CALL_CANCEL_BINDING_MISMATCH" }, 403);
          }
          if (pending.status === "CANCELLED") {
            // Idempotent cancellation permits a trusted coordinator to retry the
            // signed FCM stop-wake if the first provider request failed.
            return json({
              status: "CANCELLED", callId: pending.callId, callNonce: pending.nonce,
              installationId: pending.installationId,
              installationFingerprint: pending.recipientInstallationFingerprint
            });
          }
          if (pending.status !== "PENDING") {
            return json({ error: "CALL_NOT_CANCELLABLE", status: pending.status }, 409);
          }
          if (pending.expiresAt <= now) {
            pending.status = "MISSED";
            pending.missedAt = now;
            await this.ctx.storage.put("pending", pending);
            await this.updateCreateReplayStatus(pending.callId, pending.nonce, "MISSED", now);
            const history = (await this.ctx.storage.get("missedCalls") || []);
            const item = history.find(x => x.callId === pending.callId);
            if (item) { item.status = "MISSED"; item.missedAt = now; }
            await this.ctx.storage.put("missedCalls", history);
            await this.ctx.storage.deleteAlarm();
            return json({ error: "CALL_ALREADY_EXPIRED", status: "MISSED" }, 409);
          }
          pending.status = "CANCELLED";
          pending.cancelledAt = now;
          await this.ctx.storage.put("pending", pending);
          await this.updateCreateReplayStatus(pending.callId, pending.nonce, "CANCELLED", now);
          await this.ctx.storage.delete("callClaimChallenge");
          const history = (await this.ctx.storage.get("missedCalls") || []);
          const item = history.find(x => x.callId === pending.callId);
          if (item) { item.status = "CANCELLED"; item.cancelledAt = now; }
          await this.ctx.storage.put("missedCalls", history);
          await this.ctx.storage.deleteAlarm();
          return json({
            status: "CANCELLED", callId: pending.callId, callNonce: pending.nonce,
            installationId: pending.installationId,
            installationFingerprint: pending.recipientInstallationFingerprint
          });
        }

        if (url.pathname === "/internal/v1/create") {
          const keys = ["callId","callerFingerprint","devicePublicKeySpki","expiresAt","installationId",
            "invite","mode","nonce","recipientIdentityFingerprint","recipientInstallationFingerprint","relationshipId"];
          if (!exactKeys(body, keys) || !CALL_ID.test(body.callId || "") ||
              !FINGERPRINT.test(body.callerFingerprint || "") ||
              !FINGERPRINT.test(body.recipientIdentityFingerprint || "") ||
              !FINGERPRINT.test(body.recipientInstallationFingerprint || "") ||
              body.callerFingerprint === body.recipientIdentityFingerprint ||
              !/^[A-Za-z0-9_-]{32}$/.test(body.installationId || "") ||
              !/^[a-f0-9]{64}$/.test(body.relationshipId || "") ||
              !NONCE.test(body.nonce || "") || !["AUDIO","VIDEO"].includes(body.mode) ||
              !Number.isSafeInteger(body.expiresAt) || body.expiresAt <= now ||
              body.expiresAt > now + MAX_PENDING_MS ||
              typeof body.invite !== "string" ||
              new TextEncoder().encode(body.invite).length < 1 ||
              new TextEncoder().encode(body.invite).length > MAX_INVITE_BYTES ||
              typeof body.devicePublicKeySpki !== "string") {
            return json({ error: "QUEUE_CREATE_INVALID" }, 400);
          }
          const spki = decode64url(body.devicePublicKeySpki);
          if (spki.length < 80 || spki.length > 160) return json({ error: "QUEUE_DEVICE_KEY_INVALID" }, 400);
          await crypto.subtle.importKey("spki", spki, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
          // Bind the Android installation fingerprint to the exact installation public key.
          // The separate recipient account identity remains bound by the signed invite and upstream Registry.
          // The upstream enrollment service must still prove this installation is root-approved and active.
          if (await fingerprintFromSpki(spki) !== body.recipientInstallationFingerprint) {
            return json({ error: "QUEUE_DEVICE_FINGERPRINT_MISMATCH" }, 400);
          }
          const payloadDigest = Array.from(new Uint8Array(await crypto.subtle.digest(
            "SHA-256", new TextEncoder().encode(canonical(body))
          )), b => b.toString(16).padStart(2, "0")).join("");
          const outcome = await this.ctx.storage.transaction(async txn => {
            const callKey = CREATE_CALL_PREFIX + body.callId, nonceKey = CREATE_NONCE_PREFIX + body.nonce;
            const priorCall = await txn.get(callKey), priorNonce = await txn.get(nonceKey);
            if (priorCall !== undefined || priorNonce !== undefined) {
              const exact = priorCall && priorNonce && !priorCall.legacy && !priorNonce.legacy &&
                priorCall.callId === body.callId && priorNonce.callId === body.callId &&
                priorCall.nonce === body.nonce && priorNonce.nonce === body.nonce &&
                priorCall.payloadDigest === payloadDigest && priorNonce.payloadDigest === payloadDigest &&
                priorCall.expiresAt === body.expiresAt && priorNonce.expiresAt === body.expiresAt &&
                priorCall.installationId === body.installationId && priorNonce.installationId === body.installationId &&
                priorCall.relationshipId === body.relationshipId && priorNonce.relationshipId === body.relationshipId;
              return exact ? { kind: "RETRY", record: priorCall } : { kind: "REPLAY" };
            }
            const calls = await txn.list({ prefix: CREATE_CALL_PREFIX }); let live = 0, pruned = 0;
            for (const [key, item] of calls) {
              if (!item || !CALL_ID.test(item.callId || "") || !NONCE.test(item.nonce || "") ||
                  !Number.isSafeInteger(item.expiresAt) || key !== CREATE_CALL_PREFIX + item.callId) throw new Error("QUEUE_CREATE_REPLAY_LEDGER_CORRUPT");
              if (item.expiresAt > now) live++;
              else if (pruned < 128) {
                const paired = await txn.get(CREATE_NONCE_PREFIX + item.nonce);
                if (!paired || paired.callId !== item.callId || paired.nonce !== item.nonce ||
                    paired.expiresAt !== item.expiresAt || paired.payloadDigest !== item.payloadDigest) throw new Error("QUEUE_CREATE_REPLAY_LEDGER_CORRUPT");
                await txn.delete(key); await txn.delete(CREATE_NONCE_PREFIX + item.nonce); pruned++;
              }
            }
            if (live >= MAX_LIVE_REPLAY_RECORDS) return { kind: "FULL" };
            const current = await txn.get("pending");
            if (current && current.expiresAt > now && current.status === "PENDING") return { kind: "BUSY" };
            if (current && current.status === "PENDING" && current.expiresAt <= now) {
              current.status = "MISSED"; current.missedAt = now; await txn.put("pending", current);
              const oldHistory = await txn.get("missedCalls") || [];
              const oldItem = oldHistory.find(x => x.callId === current.callId);
              if (oldItem) { oldItem.status = "MISSED"; oldItem.missedAt = now; }
              await txn.put("missedCalls", oldHistory);
              const oldFence = await txn.get(CREATE_CALL_PREFIX + current.callId);
              if (oldFence && !oldFence.legacy) {
                const updated = { ...oldFence, status: "MISSED", statusAt: now };
                await txn.put(CREATE_CALL_PREFIX + current.callId, updated);
                await txn.put(CREATE_NONCE_PREFIX + current.nonce, updated);
              }
            }
            const record = {
              callId: body.callId, callerFingerprint: body.callerFingerprint,
              recipientIdentityFingerprint: body.recipientIdentityFingerprint,
              recipientInstallationFingerprint: body.recipientInstallationFingerprint,
              relationshipId: body.relationshipId, installationId: body.installationId,
              devicePublicKeySpki: body.devicePublicKeySpki, invite: body.invite, mode: body.mode,
              nonce: body.nonce, createdAt: now, expiresAt: body.expiresAt, status: "PENDING"
            };
            const fence = { callId: body.callId, nonce: body.nonce, expiresAt: body.expiresAt,
              payloadDigest, installationId: body.installationId, relationshipId: body.relationshipId, status: "PENDING" };
            await txn.put("pending", record);
            await txn.put("installationIdentity", { installationId: body.installationId,
              installationFingerprint: body.recipientInstallationFingerprint, devicePublicKeySpki: body.devicePublicKeySpki });
            const history = (await txn.get("missedCalls") || [])
              .filter(x => x.retentionExpiresAt > now && x.callId !== body.callId);
            history.push({ callId: body.callId, mode: body.mode, createdAt: now, expiresAt: body.expiresAt,
              missedAt: null, status: "RINGING", retentionExpiresAt: now + MISSED_CALL_RETENTION_MS });
            await txn.put("missedCalls", history.slice(-MAX_MISSED_CALLS));
            await txn.put(callKey, fence); await txn.put(nonceKey, fence);
            return { kind: "NEW", record };
          });
          if (outcome.kind === "REPLAY") return json({ error: "CALL_REPLAY_REJECTED" }, 409);
          if (outcome.kind === "FULL") return json({ error: "QUEUE_REPLAY_CAPACITY_REACHED" }, 503);
          if (outcome.kind === "BUSY") return json({ error: "RECIPIENT_BUSY" }, 409);
          if (outcome.kind === "RETRY") {
            const current = await this.ctx.storage.get("pending");
            const status = current?.callId === body.callId && current.status !== "PENDING" ? current.status :
              (current?.callId === body.callId && current.expiresAt > now ? "PENDING" :
                (outcome.record.status === "PENDING" ? "ALREADY_PROCESSED" : outcome.record.status));
            return json({ status, callId: body.callId, expiresAt: body.expiresAt,
              idempotent: true, dispatchRequired: false }, 200);
          }
          await this.ctx.storage.setAlarm(body.expiresAt);
          return json({ status: "PENDING", callId: body.callId, expiresAt: body.expiresAt,
            idempotent: false, dispatchRequired: true }, 201);
        }

        if (url.pathname === "/v1/missed-calls/challenge") {
          if (!exactKeys(body, ["installationId"]) || !/^[A-Za-z0-9_-]{32}$/.test(body.installationId || "")) {
            return json({ error: "SYNC_CHALLENGE_REQUEST_INVALID" }, 400);
          }
          const identity = await this.ctx.storage.get("installationIdentity");
          if (!identity || identity.installationId !== body.installationId) return json({ error: "DEVICE_OR_INSTALLATION_MISMATCH" }, 403);
          const pendingCall = await this.ctx.storage.get("pending");
          if (pendingCall && pendingCall.status === "PENDING" && pendingCall.expiresAt <= now) {
            pendingCall.status = "MISSED";
            pendingCall.missedAt = now;
            await this.ctx.storage.put("pending", pendingCall);
            await this.updateCreateReplayStatus(pendingCall.callId, pendingCall.nonce, "MISSED", now);
            const pendingHistory = (await this.ctx.storage.get("missedCalls") || []);
            const missedItem = pendingHistory.find(x => x.callId === pendingCall.callId);
            if (missedItem) { missedItem.status = "MISSED"; missedItem.missedAt = now; }
            await this.ctx.storage.put("missedCalls", pendingHistory);
          }
          let challenge = await this.ctx.storage.get("missedCallsChallenge");
          if (!challenge || challenge.expiresAt <= now) {
            const random = crypto.getRandomValues(new Uint8Array(24));
            const nonce = Array.from(random, b => b.toString(16).padStart(2, "0")).join("");
            challenge = { issuedAt: now, nonce, expiresAt: now + 60_000 };
            await this.ctx.storage.put("missedCallsChallenge", challenge);
          }
          return json({ status: "CHALLENGE", installationId: identity.installationId,
            issuedAt: challenge.issuedAt, nonce: challenge.nonce, expiresAt: challenge.expiresAt });
        }

        if (url.pathname === "/v1/missed-calls") {
          if (!exactKeys(body, ["installationId","issuedAt","nonce","signature"]) ||
              !/^[A-Za-z0-9_-]{32}$/.test(body.installationId || "") ||
              !Number.isSafeInteger(body.issuedAt) || !/^[a-f0-9]{48}$/.test(body.nonce || "") ||
              typeof body.signature !== "string") return json({ error: "SYNC_PROOF_INVALID" }, 400);
          const identity = await this.ctx.storage.get("installationIdentity");
          const challenge = await this.ctx.storage.get("missedCallsChallenge");
          if (!identity || identity.installationId !== body.installationId ||
              !challenge || challenge.expiresAt <= now ||
              challenge.issuedAt !== body.issuedAt || challenge.nonce !== body.nonce) {
            return json({ error: "SYNC_CHALLENGE_EXPIRED_OR_MISMATCHED" }, 401);
          }
          const proofPayload = {
            protocol: "E-ZERO-OFFLINE-CALL-SYNC-1",
            method: "POST",
            path: url.pathname,
            installationId: identity.installationId,
            issuedAt: body.issuedAt,
            nonce: body.nonce
          };
          if (!await verifyDeviceProof(identity.devicePublicKeySpki, body.signature, proofPayload)) {
            return json({ error: "DEVICE_AUTH_FAILED" }, 403);
          }
          await this.ctx.storage.delete("missedCallsChallenge");
          const history = (await this.ctx.storage.get("missedCalls") || [])
            .filter(x => x.retentionExpiresAt > now && x.status === "MISSED");
          return json({ status: "OK", missedCalls: history.map(x => ({
            callId: x.callId, mode: x.mode, createdAt: x.createdAt, missedAt: x.missedAt
          })) });
        }

        if (url.pathname === "/v1/challenge") {
          if (!exactKeys(body, ["callId","installationId"]) ||
              !CALL_ID.test(body.callId || "") || !/^[A-Za-z0-9_-]{32}$/.test(body.installationId || "")) {
            return json({ error: "CALL_CHALLENGE_REQUEST_INVALID" }, 400);
          }
          const pending = await this.ctx.storage.get("pending");
          if (!pending || pending.callId !== body.callId || pending.installationId !== body.installationId ||
              pending.expiresAt <= now || pending.status !== "PENDING") {
            return json({ error: "CALL_NOT_AVAILABLE" }, 404);
          }
          let challenge = await this.ctx.storage.get("callClaimChallenge");
          if (!challenge || challenge.callId !== pending.callId || challenge.expiresAt <= now) {
            const random = crypto.getRandomValues(new Uint8Array(24));
            const nonce = Array.from(random, b => b.toString(16).padStart(2, "0")).join("");
            challenge = { callId: pending.callId, issuedAt: now, nonce,
              expiresAt: Math.min(now + 60_000, pending.expiresAt) };
            await this.ctx.storage.put("callClaimChallenge", challenge);
          }
          return json({ status: "CHALLENGE", callId: pending.callId,
            installationId: pending.installationId,
            recipientIdentityFingerprint: pending.recipientIdentityFingerprint,
            recipientInstallationFingerprint: pending.recipientInstallationFingerprint,
            issuedAt: challenge.issuedAt, nonce: challenge.nonce,
            expiresAt: challenge.expiresAt, mode: pending.mode });
        }

        const pending = await this.ctx.storage.get("pending");
        if (!pending || pending.expiresAt <= now || pending.status !== "PENDING") {
          if (pending && pending.expiresAt <= now && pending.status === "PENDING") {
            pending.status = "MISSED";
            pending.missedAt = now;
            await this.ctx.storage.put("pending", pending);
            await this.updateCreateReplayStatus(pending.callId, pending.nonce, "MISSED", now);
            const history = (await this.ctx.storage.get("missedCalls") || []);
            const item = history.find(x => x.callId === pending.callId);
            if (item) { item.status = "MISSED"; item.missedAt = now; }
            await this.ctx.storage.put("missedCalls", history);
          }
          return json({ error: "CALL_NOT_AVAILABLE" }, 404);
        }
        if (!exactKeys(body, ["callId","installationId","issuedAt","nonce","signature"]) ||
            body.callId !== pending.callId || body.installationId !== pending.installationId) {
          return json({ error: "DEVICE_OR_CALL_MISMATCH" }, 403);
        }
        const challenge = await this.ctx.storage.get("callClaimChallenge");
        if (!challenge || challenge.callId !== pending.callId || challenge.expiresAt <= now ||
            challenge.issuedAt !== body.issuedAt || challenge.nonce !== body.nonce ||
            !Number.isSafeInteger(body.issuedAt) || typeof body.signature !== "string") {
          return json({ error: "DEVICE_PROOF_INVALID" }, 401);
        }
        const proofPayload = {
          protocol: "E-ZERO-OFFLINE-CALL-CLAIM-1",
          method: "POST",
          path: url.pathname,
          callId: pending.callId,
          installationId: pending.installationId,
          recipientIdentityFingerprint: pending.recipientIdentityFingerprint,
          recipientInstallationFingerprint: pending.recipientInstallationFingerprint,
          issuedAt: body.issuedAt,
          nonce: body.nonce
        };
        if (!await verifyDeviceProof(pending.devicePublicKeySpki, body.signature, proofPayload)) {
          return json({ error: "DEVICE_AUTH_FAILED" }, 403);
        }
        const consumed = await this.consumeDeviceProofNonce(body.nonce, now);
        if (consumed === "REPLAY") return json({ error: "DEVICE_PROOF_REPLAY" }, 409);
        if (consumed === "FULL") return json({ error: "QUEUE_DEVICE_REPLAY_CAPACITY_REACHED" }, 503);

        await this.ctx.storage.delete("callClaimChallenge");

        if (url.pathname === "/v1/claim") {
          pending.status = "CLAIMED";
          pending.claimedAt = now;
          await this.ctx.storage.put("pending", pending);
          await this.updateCreateReplayStatus(pending.callId, pending.nonce, "CLAIMED", now);
          await this.ctx.storage.deleteAlarm();
          const history = (await this.ctx.storage.get("missedCalls") || []);
          const item = history.find(x => x.callId === pending.callId);
          if (item) { item.status = "ANSWERED"; item.answeredAt = now; }
          await this.ctx.storage.put("missedCalls", history);
          return json({ status: "CLAIMED", callId: pending.callId, invite: pending.invite, mode: pending.mode,
            recipientIdentityFingerprint: pending.recipientIdentityFingerprint,
            recipientInstallationFingerprint: pending.recipientInstallationFingerprint });
        }
        if (url.pathname === "/v1/reject") {
          pending.status = "REJECTED";
          pending.rejectedAt = now;
          await this.ctx.storage.put("pending", pending);
          await this.updateCreateReplayStatus(pending.callId, pending.nonce, "REJECTED", now);
          await this.ctx.storage.deleteAlarm();
          const history = (await this.ctx.storage.get("missedCalls") || []);
          const item = history.find(x => x.callId === pending.callId);
          if (item) { item.status = "REJECTED"; item.rejectedAt = now; }
          await this.ctx.storage.put("missedCalls", history);
          return json({ status: "REJECTED", callId: pending.callId });
        }
        return json({ error: "NOT_FOUND" }, 404);
      } catch (error) {
        return json({ error: error?.message || "QUEUE_FAILURE" }, statusFor(error));
      }
    });
  }

  async alarm() {
    const now = Date.now();
    const pending = await this.ctx.storage.get("pending");
    if (!pending || pending.status !== "PENDING") return;
    if (pending.expiresAt > now) {
      await this.ctx.storage.setAlarm(pending.expiresAt);
      return;
    }
    pending.status = "MISSED";
    pending.missedAt = now;
    await this.ctx.storage.put("pending", pending);
    await this.updateCreateReplayStatus(pending.callId, pending.nonce, "MISSED", now);
    const history = (await this.ctx.storage.get("missedCalls") || []);
    const item = history.find(x => x.callId === pending.callId);
    if (item) { item.status = "MISSED"; item.missedAt = now; }
    await this.ctx.storage.put("missedCalls", history);
  }
}

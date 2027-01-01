/*
 * E-ZERO a05 -> FCM shared-call wake descriptor adapter V1.
 * STAGING CANDIDATE ONLY. Not loaded by the a05 page and not wired to a Worker.
 *
 * This adapter binds an already-created a05 room link to a caller-supplied
 * callId. It never creates an invite, room, guest token, WebRTC session, or
 * Saved Calls invite. The raw a05 link is reduced to a SHA-256 digest and is
 * never returned in the wake descriptor.
 */
(() => {
  "use strict";
  const ORIGIN = "https://coma39658-ctrl.github.io";
  const PATH = "/null-bench/ezero_trusted_friends_staging_20261106.html";
  const CALL_ID = /^[a-f0-9]{32}$/;
  const FINGERPRINT = /^[a-f0-9]{64}$/;
  const MAX_WAKE_MS = 120_000;

  function fail(code) { throw new Error(code); }
  function canonical(value) {
    if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
    if (typeof value === "number" && Number.isSafeInteger(value)) return JSON.stringify(value);
    if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
    if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
      return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
    }
    return fail("A05_WAKE_CANONICAL_VALUE_INVALID");
  }
  function validateA05Invite(link, mode) {
    if (typeof link !== "string" || link.length > 512 || !["audio", "video"].includes(mode))
      return fail("A05_WAKE_INVITE_INVALID");
    let url;
    try { url = new URL(link); } catch (_) { return fail("A05_WAKE_INVITE_INVALID"); }
    if (url.origin !== ORIGIN || url.pathname !== PATH ||
        url.searchParams.size !== 1 || url.searchParams.get("mode") !== mode ||
        !/^#room=[A-Za-z0-9_-]{32}\.[A-Za-z0-9_-]{43}$/.test(url.hash))
      return fail("A05_WAKE_INVITE_NOT_CANONICAL");
    return url;
  }
  async function prepare({ inviteLink, callId, recipientFingerprint, mode, issuedAt, wakeExpiresAt, sign }) {
    if (typeof crypto?.subtle?.digest !== "function") return fail("A05_WAKE_CRYPTO_UNAVAILABLE");
    if (!CALL_ID.test(callId || "") || !FINGERPRINT.test(recipientFingerprint || "") ||
        !["audio", "video"].includes(mode) || typeof sign !== "function")
      return fail("A05_WAKE_ARGUMENT_INVALID");
    const url = validateA05Invite(inviteLink, mode);
    const now = Date.now();
    if (!Number.isSafeInteger(issuedAt) || !Number.isSafeInteger(wakeExpiresAt) ||
        issuedAt > now + 5_000 || wakeExpiresAt <= now ||
        wakeExpiresAt - issuedAt > MAX_WAKE_MS)
      return fail("A05_WAKE_WINDOW_INVALID");
    const inviteDigest = Array.from(new Uint8Array(await crypto.subtle.digest(
      "SHA-256", new TextEncoder().encode(url.href)
    )), b => b.toString(16).padStart(2, "0")).join("");
    const payload = Object.freeze({
      v: 1,
      protocol: "E-ZERO-A05-CALL-WAKE-1",
      origin: ORIGIN,
      callId,
      recipientFingerprint,
      mode,
      inviteDigest,
      issuedAt,
      wakeExpiresAt
    });
    const signature = await sign(canonical(payload));
    if (typeof signature !== "string" || signature.length < 40 || signature.length > 512)
      return fail("A05_WAKE_SIGNATURE_INVALID");
    // Deliberately excludes inviteLink, room, guestToken, SDP, ICE and room credentials.
    return Object.freeze({ payload, signature });
  }
  globalThis.EZERO_A05_CALL_WAKE_ADAPTER_V1 = Object.freeze({
    prepare,
    validateA05Invite: (link, mode) => { validateA05Invite(link, mode); return true; }
  });
})();

(() => {
  "use strict";
  const PREFIX = "EZERO-CALL1.";
  const ENDPOINT = "/v1/calls/pending";
  const MODES = new Set(["audio", "video"]);
  const FP = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/;
  const ID = /^[A-Za-z0-9_-]{32}$/;

  function decodeBase64url(value) {
    if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value) || value.length > 12_000)
      throw new Error("CALL_DELIVERY_INVITE_ENCODING_INVALID");
    const padded = value.replaceAll("-", "+").replaceAll("_", "/") +
      "=".repeat((4 - value.length % 4) % 4);
    let raw;
    try { raw = atob(padded); } catch (_) { throw new Error("CALL_DELIVERY_INVITE_ENCODING_INVALID"); }
    return Uint8Array.from(raw, c => c.charCodeAt(0));
  }
  function decodeInviteCode(inviteCode) {
    if (typeof inviteCode !== "string" || !inviteCode.startsWith(PREFIX) || inviteCode.length > 8192)
      throw new Error("CALL_DELIVERY_INVITE_INVALID");
    let value;
    try {
      value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(
        decodeBase64url(inviteCode.slice(PREFIX.length))
      ));
    } catch (_) { throw new Error("CALL_DELIVERY_INVITE_INVALID"); }
    if (!value || Object.keys(value).sort().join(",") !== "payload,signature" ||
        !value.payload || typeof value.signature !== "string")
      throw new Error("CALL_DELIVERY_INVITE_ENVELOPE_INVALID");
    return value;
  }
  function requireRuntime() {
    if (!globalThis.isSecureContext || !globalThis.EZERO_CONNECT_SAVED_CALLS ||
        typeof globalThis.fetch !== "function" || typeof globalThis.location?.origin !== "string")
      throw new Error("CALL_DELIVERY_SECURE_RUNTIME_REQUIRED");
  }

  async function createPendingCall({ recipientFingerprint, mode }) {
    requireRuntime();
    if (!FP.test(recipientFingerprint || "") || !MODES.has(mode))
      throw new Error("CALL_DELIVERY_ARGUMENT_INVALID");
    const created = await globalThis.EZERO_CONNECT_SAVED_CALLS.createCallInvite({
      recipientFingerprint, mode
    });
    if (!created || created.recipientFingerprint !== recipientFingerprint ||
        created.mode !== mode || !ID.test(created.callId || "") ||
        !Number.isSafeInteger(created.expiresAt) || created.expiresAt <= Date.now())
      throw new Error("CALL_DELIVERY_INVITE_CREATION_INVALID");
    const signedInvite = decodeInviteCode(created.inviteCode);
    const p = signedInvite.payload;
    if (p.callId !== created.callId || p.recipientFingerprint !== recipientFingerprint ||
        p.mode !== mode || p.expiresAt !== created.expiresAt ||
        p.origin !== globalThis.location.origin)
      throw new Error("CALL_DELIVERY_INVITE_BINDING_MISMATCH");

    const endpoint = new URL(ENDPOINT, globalThis.location.origin);
    const response = await globalThis.fetch(endpoint.href, {
      method: "POST",
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({
        protocol: "EZERO-CALL-PENDING-REQUEST-1",
        signedInvite
      })
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result || result.status !== "PENDING" ||
        result.callId !== created.callId || !["SENT", "FAILED"].includes(result.wakeStatus)) {
      const code = typeof result?.error === "string" ? result.error : "CALL_DELIVERY_REJECTED";
      throw new Error(code);
    }
    // Provider acceptance is not proof that Android displayed or played a ring.
    return Object.freeze({
      callId: created.callId,
      mode,
      expiresAt: created.expiresAt,
      providerAccepted: result.wakeStatus === "SENT",
      recipientRingingConfirmed: false
    });
  }

  globalThis.EZERO_CALL_DELIVERY_V1 = Object.freeze({ createPendingCall });
})();

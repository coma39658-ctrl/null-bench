(() => {
  "use strict";
  const FP = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/;
  const ID = /^[A-Za-z0-9_-]{32}$/;
  const MODES = new Set(["audio", "video"]);

  function canonical(value) {
    if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
    if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
    if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
    if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
      return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
    }
    throw new Error("CALL_CANCEL_PAYLOAD_INVALID");
  }

  function randomNonce() {
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
  }

  async function cancelPendingCall({
    signedInvite, relationshipId, recipientFingerprint, installationId
  } = {}) {
    if (!globalThis.isSecureContext || !globalThis.crypto?.subtle ||
        !globalThis.EZERO_CONNECT_IDENTITY?.getPublicIdentity ||
        !globalThis.EZERO_CONNECT_IDENTITY?.signCanonical) {
      throw new Error("SECURE_CALL_IDENTITY_UNAVAILABLE");
    }
    const invite = signedInvite?.payload;
    const inviteKeys = [
      "callerFingerprint", "callerPublicKeySpki", "callId", "expiresAt", "issuedAt",
      "mode", "nonce", "origin", "protocol", "recipientFingerprint", "relationshipId", "v"
    ];
    if (!signedInvite || !signedInvite.signature ||
        !invite || Object.keys(invite).sort().join(",") !== [...inviteKeys].sort().join(",") ||
        invite.v !== 1 || invite.protocol !== "E-ZERO-SAVED-FRIEND-CALL-1" ||
        invite.origin !== location.origin ||
        !ID.test(invite.callId || "") || !ID.test(invite.nonce || "") ||
        !FP.test(invite.callerFingerprint || "") || !FP.test(invite.recipientFingerprint || "") ||
        !MODES.has(invite.mode) || !Number.isSafeInteger(invite.expiresAt) ||
        invite.expiresAt <= Date.now() || invite.expiresAt > Date.now() + 120_000 ||
        !Number.isSafeInteger(invite.issuedAt) || invite.expiresAt <= invite.issuedAt ||
        invite.expiresAt - invite.issuedAt > 120_000 ||
        relationshipId !== invite.relationshipId ||
        recipientFingerprint !== invite.recipientFingerprint ||
        !/^[a-f0-9]{64}$/.test(relationshipId || "") ||
        !FP.test(recipientFingerprint || "") || !ID.test(installationId || "")) {
      throw new Error("CALL_CANCEL_INVITE_BINDING_INVALID");
    }

    const identity = await globalThis.EZERO_CONNECT_IDENTITY.getPublicIdentity();
    if (!identity || identity.fingerprint !== invite.callerFingerprint ||
        identity.publicKeySpki !== invite.callerPublicKeySpki) {
      throw new Error("CALL_CANCEL_CALLER_IDENTITY_MISMATCH");
    }

    const now = Date.now();
    const payload = {
      v: 1,
      protocol: "E-ZERO-SAVED-FRIEND-CALL-CANCEL-1",
      origin: location.origin,
      relationshipId,
      callerFingerprint: invite.callerFingerprint,
      recipientFingerprint,
      callId: invite.callId,
      nonce: invite.nonce,
      mode: invite.mode,
      expiresAt: invite.expiresAt,
      installationId,
      issuedAt: now,
      cancelNonce: randomNonce()
    };
    const signature = await globalThis.EZERO_CONNECT_IDENTITY.signCanonical(payload);
    if (typeof signature !== "string" || !/^[A-Za-z0-9_-]{86}$/.test(signature)) {
      throw new Error("CALL_CANCEL_SIGNATURE_INVALID");
    }

    const endpoint = new URL("/v1/calls/cancel", location.origin);
    const response = await fetch(endpoint.href, {
      method: "POST",
      mode: "cors",
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "no-referrer",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        protocol: "EZERO-CALL-CANCEL-REQUEST-1",
        relationshipId,
        callerFingerprint: invite.callerFingerprint,
        recipientFingerprint,
        callId: invite.callId,
        nonce: invite.nonce,
        mode: invite.mode,
        expiresAt: invite.expiresAt,
        signedInvite,
        installationId,
        cancelProof: { payload, signature }
      })
    });
    const result = await response.json().catch(() => null);
    if (result?.status === "CANCELLED" && result.callId === invite.callId &&
        ["SENT", "FAILED"].includes(result.wakeStatus)) {
      return {
        status: "CANCELLED",
        callId: invite.callId,
        wakeStatus: result.wakeStatus,
        providerAccepted: result.wakeStatus === "SENT",
        recipientRingingStopped: false
      };
    }
    throw new Error(result?.error || "CALL_CANCEL_REQUEST_FAILED");
  }

  globalThis.EZERO_CALL_CANCELLATION_V1 = Object.freeze({ cancelPendingCall });
})();

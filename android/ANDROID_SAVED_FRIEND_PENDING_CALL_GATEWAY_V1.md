# E-ZERO saved-friend Android pending-call gateway V1

Status: **DRAFT STAGING IMPLEMENTATION. Not deployed, not wired into the a05 page, and not proof of a real Android ring.**

## Purpose

Create a short-lived pending call only when all three authorities agree:

1. The caller's signed saved-friend invite is valid for the exact configured public origin.
2. The Friendship Registry confirms the exact relationship is ACTIVE and the invite signature is authorized.
3. The private Identity/Installation Binding service resolves exactly one ACTIVE Android installation bound to the recipient identity within that same relationship, and rechecks the authoritative Friendship and Enrollment Registries.

Only then does the public signaling Worker forward the original signed invite plus the resolved opaque installation ID/fingerprint to the private Call Delivery Coordinator. The coordinator independently rechecks friendship and active enrollment/push-token state before queueing and sending a signed opaque FCM wake.

## Browser API

EZERO_CALL_DELIVERY_V1.createPendingCall({ recipientFingerprint, mode })

The helper creates a fresh invite through the existing EZERO_CONNECT_SAVED_CALLS.createCallInvite() API, decodes only the resulting signed envelope, and sends it to same-origin /v1/calls/pending. It does not accept a caller-supplied installation ID, public key, push token, relationship authorization, or FCM credential.

The helper returns providerAccepted and always sets recipientRingingConfirmed: false. FCM provider acceptance is not evidence that the Android device received, displayed, or played a ringtone.

## Private binding lookup

The Identity/Installation Binding Durable Object stores a secondary index by identity fingerprint inside the relationship-scoped DO. The resolver:

- requires exact relationship ID and recipient identity fingerprint;
- rejects missing, malformed, revoked, or non-active records;
- rejects more than one matching active installation instead of choosing one arbitrarily;
- re-resolves the friendship participant and enrolled installation/root from authoritative registries before returning the opaque installation ID and fingerprint;
- returns no FCM token, private key, SPKI, personal profile, or relationship transcript.

The private binding Worker exposes /internal/v1/binding/resolve-for-call only behind its separate internal service-binding secret and routes the request to the DO selected by relationship ID.

## Public gateway

POST /v1/calls/pending accepts exactly:

- protocol EZERO-CALL-PENDING-REQUEST-1;
- the original signed invite envelope { payload, signature }.

The gateway validates exact schema, configured Origin, invite expiry (maximum 30 seconds), relationship ID, call ID, nonce, mode, and key/signature encoding. It then authorizes the exact signed invite with Friendship Registry, resolves the recipient Android installation through the private binding Worker, and forwards the minimal queue request through the private Call Delivery Coordinator.

The public gateway does not accept or return internal secrets, FCM tokens, device public keys, or push-token material.

## Important limitations

- The existing 30-second invite/queue lifetime remains. This is a short incoming-call delivery attempt, not a durable call invitation for an offline device.
- Existing missed-call ledger/sync remains a separate mechanism; this change does not prove that an offline recipient receives a missed-call notification after reconnect.
- Caller cancel is not yet wired into this new pending-call client; the existing cancellation gateway is a separate tested component.
- The browser client is not loaded by the a05 page and no UI button is changed.
- No Android WebRTC handoff or Telecom call lifecycle is added.
- No service is deployed and no secrets are provisioned by this change.

## Required next validation

- Private state tests prove exact relationship/identity lookup, authoritative active checks, and ambiguity rejection.
- Gateway tests prove origin checks, exact invite authorization ordering, binding resolution before queueing, and no false ring claim.
- Browser tests prove the existing signed-invite helper is used and internal installation credentials are never supplied by the browser.
- After CI, a separately approved staging configuration and two-phone test are still required to prove FCM delivery and locked-screen native ringing.

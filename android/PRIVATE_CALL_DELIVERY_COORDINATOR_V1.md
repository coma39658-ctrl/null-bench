# E-ZERO Private Call Delivery Coordinator V1

Status: **ISOLATED STAGING CANDIDATE — NOT DEPLOYED OR CONNECTED TO THE ACTIVE CALL CONTROLLER**.

## Purpose

This private coordinator composes saved-friend authorization, the private Android Enrollment Registry, a recipient-installation-scoped Durable Object queue, and the signed FCM wake sender. Its Wrangler config uses `workers_dev:false`; it accepts only authenticated service-to-service requests.

## Flow

1. A trusted call controller submits the caller-signed saved-friend invite and exact recipient Android installation ID/fingerprint.
2. The coordinator asks the Friendship Registry to verify the invite signature, active mutual relationship, participant fingerprints, origin, call ID, nonce, mode, and expiry.
3. Only after authorization succeeds, the coordinator resolves the exact root-approved installation and its active FCM token through the private Enrollment Service Binding.
4. The coordinator stores the caller-signed invite in a single-recipient Durable Object queue.
5. Only after queue admission succeeds, the sender emits a data-only HIGH-priority FCM message containing the six signed wake fields. The invite, caller identity, relationship ID, SDP, and ICE are not placed in FCM.

## Private entry point

`POST /internal/v1/calls/pending`

Requires `X-EZERO-Call-Delivery-Internal`, no `Origin` header, JSON content type, and exact request fields. The Worker has no `workers.dev` endpoint. It must be called through a private Service Binding by the trusted call controller.

## Required out-of-band configuration

- `CALL_DELIVERY_INTERNAL_ACCESS_SECRET`
- `ENROLLMENT_REGISTRY_INTERNAL_ACCESS_SECRET`
- `INTERNAL_QUEUE_SECRET`
- `CALL_WAKE_SIGNING_PRIVATE_KEY_PKCS8_BASE64URL`
- `FCM_SERVICE_ACCOUNT_JSON`

The Enrollment candidate separately retains its existing token-encryption key and Enrollment internal secret. No credential belongs in source, Android, or browser code.

## Failure semantics

- Friendship authorization failure: no token lookup, queue record, or FCM request.
- Enrollment/token failure: no queue record or FCM request.
- Queue admission failure: no FCM request.
- FCM failure after queue admission: the pending record remains until its short expiry; the coordinator reports `wakeStatus: FAILED` and does not claim delivery. Automatic FCM retry is not implemented in this candidate.
- A successful FCM API response proves provider acceptance only, not device delivery, notification display, ringtone, or user-visible ringing.

## Explicit limitations / next gates

- This candidate is not yet called by the active browser signaling/call controller.
- The recipient app does not yet claim/fetch the queued invite through an authenticated Android endpoint and hand it to the existing WebRTC engine.
- Caller cancellation, queue expiry cleanup/alarms, delivery retries, offline reconnect sync, and queue-to-Android authenticated claim integration remain separate required work.
- The Android wake-signature public key still needs an independently verified staging pin before any live send.
- No credentials are provisioned and no live Worker/DO/FCM request is performed.
- No native locked-screen ringing, offline reconnect delivery, or two-phone end-to-end result is claimed.

## Test boundary

Unit tests assert authorization ordering, installation resolution, queue-before-FCM sequencing, and fail-closed behavior. Wrangler dry-run validates the isolated Worker bundle/config only. Neither proves deployed bindings, live FCM, Android notification behavior, or WebRTC handoff.

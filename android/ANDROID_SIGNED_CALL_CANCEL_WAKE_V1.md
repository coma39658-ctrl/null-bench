# E-ZERO Signed Caller-Cancellation Wake V1 — Staging

Status: IMPLEMENTED IN AN ISOLATED STAGING BRANCH — NOT DEPLOYED OR LIVE.

## End-to-end staging flow

1. A trusted private caller invokes `POST /internal/v1/calls/cancel`. The internal access secret is server-side only and must never be embedded in browser JavaScript.
2. The Queue Durable Object checks the exact call ID, original call nonce, caller fingerprint, and relationship ID against the stored pending invite.
3. It atomically changes `PENDING` to `CANCELLED`, removes the one-use claim challenge and expiry alarm, and updates the call ledger.
4. An exact retry of the same cancellation returns the same cancelled call and recipient installation binding. This allows the coordinator to retry a failed FCM stop-wake without changing the call state.
5. The private coordinator resolves the current FCM token again through the private Enrollment Registry, bound to the exact installation ID and installation fingerprint.
6. It creates a fresh server-signed data-only cancellation envelope and sends a HIGH-priority FCM message with a 120-second TTL.
7. Android accepts only the exact six-field envelope after ECDSA verification using the pinned server public key. It binds the stop request to both the call ID and the original incoming-call nonce.
8. Android records the terminal call binding, stops only the matching ringtone service, and cancels only that call's notification. If the cancel arrives before the original wake, the terminal binding prevents the late incoming wake from starting a ringtone.

## Signed cancellation envelope

The data-only payload contains exactly:
- `cancel_v`
- `call_id`
- `call_nonce` (the original incoming call nonce)
- `cancelled_at`
- `cancel_nonce` (fresh server-generated replay identifier)
- `server_sig`

The signature canonicalization is versioned as `EZERO_CALL_CANCEL_V1`. The envelope contains no invite, caller identity, relationship ID, SDP, ICE, or FCM credential.

## Failure and retry behavior

- If the Queue has not accepted cancellation, no FCM stop-wake is sent.
- If Queue cancellation succeeds but token resolution or FCM fails, the API reports `status=CANCELLED` with `wakeStatus=FAILED`; it does not claim that the recipient stopped ringing.
- The exact cancellation can be retried privately while the same pending record remains addressable. Queue state stays cancelled and a new signed stop-wake is generated.
- If the recipient is offline, FCM delivery is not guaranteed. The original ringtone remains bounded by its signed expiry; no indefinite ringing is permitted.
- A successful FCM HTTP response means provider acceptance, not proof that the device received or processed the message.

## Security boundaries

- No internal shared secret is sent to browser code.
- Queue authorization checks the original stored caller/call/relationship binding.
- Push-token resolution revalidates the active enrolled installation and current token.
- Android verifies the server signature and exact call ID + original nonce binding.
- Invalid, stale, malformed, replayed-to-another-call, or unexpected-field cancellation messages fail closed.
- The server signing key and FCM service-account secret are not committed. The Android public-key pin remains blank by default, so verification remains fail-closed until independently reviewed and configured.

## Explicit limitations

- The browser or active caller controller is NOT yet connected to the private cancellation route. A trusted server-side caller integration is still required; do not put the internal secret in the browser.
- This branch does not deploy Workers, configure secrets, or pin a live signing key.
- FCM delivery, locked-screen ringtone dismissal, Android OEM background restrictions, and two-phone cancellation are not physically proven.
- This is not a substitute for the separate WebRTC handoff and Core-Telecom lifecycle work.

## QA

- Queue tests cover exact binding, atomic cancellation, idempotent retry, and preserving MISSED status after expiry.
- Coordinator tests cover exact installation token re-resolution, signed stop-wake invocation, and honest failure reporting.
- Sender tests verify the cancellation signature and call-nonce binding.
- Android tests verify valid signature, altered call nonce, expiry, and strict field rejection.

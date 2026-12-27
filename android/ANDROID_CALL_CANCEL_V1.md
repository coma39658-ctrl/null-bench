# E-ZERO Caller Cancellation V1 — Staging

Status: PRIVATE STAGING CONTRACT — NOT DEPLOYED OR CONNECTED TO THE BROWSER CALL CONTROLLER.

## Flow

1. The trusted call controller calls the private delivery coordinator at `POST /internal/v1/calls/cancel`.
2. The request must have no `Origin`, JSON content type, and the existing `X-EZERO-Call-Delivery-Internal` secret.
3. The exact request protocol is `EZERO-OFFLINE-CALL-CANCEL-1`, with call ID, nonce, caller fingerprint, relationship ID, and recipient installation ID.
4. The coordinator routes to the recipient-installation-scoped Queue DO using the private Queue secret.
5. The Queue checks the original call ID, nonce, caller fingerprint, and relationship ID before changing state.
6. A pending invite becomes `CANCELLED`; the call claim challenge and expiry alarm are cleared; the missed-call ledger is updated to `CANCELLED`.
7. A late cancel does not erase a missed call. If expiry already passed, the Queue records `MISSED` and returns conflict. A claimed, rejected, or already-cancelled call cannot be cancelled again.

## Security boundaries

- The endpoint is private service-to-service only. It is not a public browser API.
- The shared private caller secret authenticates the trusted call controller; the Queue independently matches all call bindings stored at creation.
- A caller cannot cancel a different call by changing only the call ID, nonce, caller fingerprint, or relationship ID.
- Cancellation never marks a call answered and never changes saved-friend trust.
- No FCM cancellation push is sent in this slice. An already-delivered Android ring may remain visible until the device receives a separate cancel signal or the invite expires. This remains a required integration task.

## Verification limits

- Unit tests cover Queue state transitions, mismatched caller bindings, late cancellation, and private coordinator authentication.
- These tests do not prove a deployed Worker, live Service Binding, browser call-controller integration, or physical Android notification dismissal.
- Caller cancellation is not complete end-to-end until the existing caller-side call controller invokes this private endpoint and the recipient device receives a signed cancel wake to stop native ringing.
- No deployment, secret provisioning, merge, or production change is authorized by this staging work.


## Later staging follow-up (2026-12-27)

A separate isolated branch adds the signed FCM cancellation stop-wake described in `ANDROID_SIGNED_CALL_CANCEL_WAKE_V1.md`. This does not change the original status of this backend-only PR. The caller/browser controller is still not connected to the private cancellation route, and no live FCM or physical-device proof is claimed.

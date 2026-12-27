# E-ZERO Caller Cancellation Gateway V1 — Staging

Status: isolated implementation in a Draft PR; not deployed, not wired into the a05 page, and not live.

## Browser contract

The browser helper is `js/ezero_call_cancellation_client_v1.js`. It exposes:

```js
await EZERO_CALL_CANCELLATION_V1.cancelPendingCall({
  signedInvite,
  relationshipId,
  recipientFingerprint,
  installationId
});
```

The helper:
- requires the caller's existing `EZERO_CONNECT_IDENTITY` identity and signing function;
- verifies that the signed invite belongs to the current caller identity before signing a cancellation proof;
- binds the proof to the exact original call ID, nonce, friend relationship, recipient fingerprint, and recipient installation ID;
- sends only to the same-origin `/v1/calls/cancel` endpoint;
- omits browser credentials and never accepts or transmits an internal Worker secret;
- reports FCM provider acceptance separately from proof that the recipient actually stopped ringing.

The caller controller must call this helper only when a pending invitation is explicitly cancelled or the caller ends the pending call. It must retain the exact signed invite and recipient installation binding from the same call-creation transaction. It must not synthesize those values from a UI label or another call.

## Public gateway

`POST /v1/calls/cancel` is an additive route on the isolated browser-signaling Worker.

The gateway:
1. Requires the exact configured browser Origin, JSON, bounded body size, exact fields, and an active invite expiry window.
2. Checks a separate caller-signed cancellation proof using the public key embedded in the original invite.
3. Re-authorizes the exact original signed saved-friend invite through the Friendship Registry. Registry idempotency permits the same invite already used to create the queued call; a different call, nonce, or signature is rejected.
4. Forwards the minimum cancel tuple through a private Service Binding to the Call Delivery Coordinator.
5. Adds the internal access secret only server-side. It is never read from the browser request.
6. Returns the coordinator's `SENT` or `FAILED` wake status without claiming device receipt.

## Required Worker configuration

The signaling Worker needs these server-side bindings:
- `FRIENDSHIP_REGISTRY` → `ezero-friendship-registry-staging-20261127`
- `CALL_DELIVERY_COORDINATOR` → `ezero-call-delivery-private-v1`
- secret `CALL_DELIVERY_INTERNAL_ACCESS_SECRET` — same value expected by the private coordinator
- variable `PUBLIC_ORIGIN` — exact approved site origin

The private coordinator separately requires its existing Registry, Enrollment Registry, Queue, FCM service-account, and ECDSA signing-key configuration. No secrets are included in source or config files.

## Critical integration boundary

The verified a05 browser signaling controller currently uses its existing WebSocket leave/close lifecycle. It does not hold this new saved-friend invite envelope, relationship ID, or recipient Android installation binding. Therefore this PR deliberately does not patch or replace the a05 page or its hangup code. A separate caller-flow integration must first establish the new signed invite + installation-binding contract, then invoke the helper from the pending-call cancel/end transition.

This helper is not loaded by the a05 HTML and is not active in production. It is a tested staging building block, not yet end-to-end caller UX.

## QA and evidence limits

Tests cover:
- browser identity binding and same-origin-only request;
- caller cancellation proof signature and installation binding;
- exact Registry re-authorization;
- server-only private Service Binding secret;
- coordinator failure reporting without claiming ringing stopped;
- Worker dry-run configuration.

No Worker deployment, secret provisioning, real FCM send, Android phone receipt, ringtone dismissal, or two-phone cancellation test is claimed. FCM HTTP acceptance alone does not prove that Android received or processed the stop-wake.

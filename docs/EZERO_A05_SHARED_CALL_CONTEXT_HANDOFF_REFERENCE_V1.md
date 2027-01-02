# a05 shared-call context and one-time FCM handoff — reference contract V1

**Status: DRAFT REFERENCE MODEL / TESTS ONLY / NOT CONNECTED / NOT DEPLOYED / NOT PHONE-VERIFIED.**

## Purpose

Define one call identity and one secure lifecycle spanning the existing a05 caller flow, foreground delivery, FCM wake, and authenticated Android Answer handoff. This is a reference contract only. It does not modify or load the a05 page, Trusted Inbox, Worker, Queue, Android app, or the WebRTC engine.

## Source facts this contract must respect

- The current a05 auto-signaling `start()` creates a room and host/guest capabilities, then `shareLink()` creates the existing a05 URL.
- The signed WebRTC Offer/Answer has its own SDP nonce. That nonce is not the cross-channel call ID.
- The Trusted Inbox foreground client currently creates a separate random `callId` inside `callSavedFriend()`.
- PR #391's adapter accepts a caller-supplied callId; it does not prove that this ID is the one used by the actual a05 call.
- The current FCM gateway and Queue carry a different Saved Calls envelope and must remain unchanged.

## Required identity model

1. The caller's a05 call-start context creates exactly one random 128-bit `callId` at the same time the actual outgoing call session is created.
2. The same immutable `callId` is passed to the foreground delivery adapter and the FCM wake adapter. Neither adapter may generate or replace it.
3. Keep the WebRTC SDP nonce, Trusted Inbox room, room capability, and `callId` as distinct values. Do not repurpose one as another.
4. Bind the caller fingerprint, recipient fingerprint, relationship, mode, canonical a05 invite digest, issue time, and wake expiry to the server record. Caller/relationship/key identity must be resolved from trusted registry state, not accepted as client authority.
5. The original a05 invite travels only over an authenticated caller-to-server request and is stored in a private per-call record. FCM contains only opaque wake metadata; never the room, guest token, raw invite, SDP, ICE, or reusable capability.
6. The server verifies the canonical descriptor signature using the public key resolved for the authenticated caller. A browser callback returning a string of plausible length is not signature verification.
7. Android Answer is a separate step from WebRTC acceptance. After device authentication, the exact enrolled installation may atomically claim the invite once; a05 then follows its existing user-approved invite acceptance path.
8. The wake/ringtone window is at most 120 seconds. Invite validity is separately checked. Cancel, Reject, Answer, Expiry, and Missed are terminal/idempotent lifecycle outcomes; claim-vs-cancel and claim-vs-expiry must be atomic.
9. Existing Saved Calls gateway/Queue, QR, a05 baseline, STUN/TURN, SDP/ICE, WebRTC, and working foreground call paths are preserved.

## Reference state machine

`PENDING -> ANSWERED | REJECTED | CANCELLED | EXPIRED`

- Only `PENDING` may transition.
- Answer requires the exact enrolled installation and consumes the invite once.
- A second claim, wrong installation, revoked relationship, invalid signature, digest mismatch, cancellation, or expiry fails closed.
- Offline delivery may produce a missed-call record after reconnect, but must not resurrect an expired invite.

## What the accompanying tests prove

The Node tests exercise a local in-memory reference model for shared callId propagation, P-256 signature verification against a supplied trusted-key record, exact invite digest binding, recipient-installation binding, 120-second wake limits, and one-time terminal-state transitions/races.

**They do not test or prove production source integration, the actual a05 runtime, Cloudflare Worker behavior, FCM delivery, Android lock-screen presentation, audible native ringtone, or physical WebRTC handoff.** The tests are an executable design gate, not implementation evidence.

## Next implementation gate

Before wiring anything, identify the actual caller identity/key and active relationship source, then connect the existing a05 call-start context to both foreground and wake adapters without generating a second call ID. Only after that source-level link is proven should a separate Worker/Coordinator implementation be proposed. No secrets, deployment settings, APK, production or baseline changes are included here.

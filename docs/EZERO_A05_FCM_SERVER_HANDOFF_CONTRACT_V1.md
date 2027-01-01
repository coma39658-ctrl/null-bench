# a05 -> FCM server-side handoff contract V1

**Status: STAGING DESIGN GATE / DOCUMENTATION ONLY / NOT IMPLEMENTED / NOT DEPLOYED / NOT PHONE-VERIFIED.**

This document records the minimum safe server integration contract discovered by inspecting the current a05 wake adapter and the existing FCM gateway, private delivery coordinator, recipient gateway, and Durable Object queue.

## Why this is documentation-only

The current adapter descriptor is not yet sufficient for the existing server authorization path. Its payload contains:

- protocol/version, origin;
- caller-supplied callId;
- recipient fingerprint and mode;
- SHA-256 digest of the original a05 link;
- issuedAt and wakeExpiresAt;
- a signature returned by an injected signer.

It does **not** contain a caller fingerprint, relationship ID, per-call nonce, or caller public-key identity. The signature is only length-checked by the browser adapter; the server has no defined trusted key-selection rule for verifying it. The adapter also accepts a caller-supplied callId, but current a05 foreground call creation and the a05 signed WebRTC Offer have not been proven to share that exact ID.

The current `/v1/calls/pending` gateway accepts `EZERO-CALL-PENDING-REQUEST-1` wrapping `E-ZERO-SAVED-FRIEND-CALL-1`. The private coordinator validates that envelope, authorizes it with the Friendship Registry, resolves the enrolled Android installation, stores the signed invite in the existing Queue, and sends an opaque signed FCM wake. The current Queue claim returns the stored invite, but that invite is the Saved Calls envelope expected by the current flow—not an a05 room link.

Therefore, accepting the current adapter descriptor at the existing endpoint, or merely relabelling it as a Saved Calls invite, would bypass or misrepresent required identity and authorization checks. No such change is made here.

## Required next implementation contract

A future separately reviewed server implementation must fail closed unless all of these are satisfied:

1. **Caller identity:** obtain caller fingerprint, relationship ID, and caller public-key identity from an authenticated a05 call context or a trusted server-side relationship binding. Never accept a client-selected relationship ID as authority.
2. **Shared call identity:** prove that the callId is created once in the caller's actual a05 call context and is the same identifier used by the foreground path and FCM wake. Do not generate a second ID in the adapter or coordinator.
3. **Cryptographic verification:** define a canonical byte representation and signature encoding, select the verification key from the trusted caller identity, and verify the descriptor server-side. Reject length-only signature checks.
4. **Invite binding:** receive the original a05 invite only over the authenticated caller-to-server request; recompute SHA-256 over its exact canonical URL and compare it to the signed descriptor digest. Validate exact origin, page path, mode, invite syntax, and expiry. Never put the raw invite or room capability in FCM.
5. **Recipient authorization:** verify the active friendship and resolve the exact active recipient Android installation through the existing Registry binding. Bind the pending call to that installation.
6. **Queue isolation:** store the original a05 invite only in a private, one-call, expiring server record. Do not overload the current Saved Calls Queue record or change its existing protocol. Persist only what is required for the one-time handoff and terminal-state tracking.
7. **FCM wake:** send only a signed opaque wake containing callId, mode, expiry and nonce to the exact enrolled installation. FCM is a wake signal, not an invitation or authorization proof.
8. **One-time Answer handoff:** after Android device authentication and atomic Answer claim, return the original a05 invite once over the authenticated recipient channel. Duplicate Answer, replay, wrong installation, revoked binding, cancellation, and expiry must fail closed. Do not persist the invite in Android SharedPreferences, logs, clipboard, analytics, or notification extras.
9. **Lifecycle:** caller cancel, recipient reject, Answer, expiry, and offline/missed-call state must be atomic and idempotent. Wake/ringtone lifetime is at most 120 seconds and is distinct from a05 invite validity.
10. **Preservation:** do not modify a05 baseline, QR flow, STUN/TURN, SDP/ICE, WebRTC engine, current Saved Calls protocol, or existing working foreground calling while developing the isolated adapter.

## Existing components inspected

- `signaling/cloudflare/src/call_pending_caller_gateway_v1.js`
- `signaling/cloudflare/src/call_delivery_private_worker_v1.js`
- `signaling/cloudflare/src/call_recipient_gateway_v1.js`
- `signaling/cloudflare/src/offline_call_queue_do_v1.mjs`
- `signaling/cloudflare/src/fcm_call_wake_sender_v1.js`
- `js/ezero_a05_call_wake_adapter_v1.js`

## Required tests before implementation can be called source-complete

- valid descriptor with trusted caller key;
- invalid/unknown/revoked caller key and signature tampering;
- wrong relationship, recipient, origin, mode, invite digest and invite expiry;
- callId equality across a05 caller context, foreground path, queue and FCM;
- exact installation binding and binding revocation;
- duplicate FCM wake and duplicate foreground delivery;
- atomic Answer-vs-Cancel and Answer-vs-Expiry races;
- single-use handoff, replay, wrong installation, and no invite leakage to FCM/logs;
- existing Saved Calls gateway and queue regression tests.

## Current evidence boundary

- Source inspection: completed for the listed components.
- Existing CI: does not prove this new integration contract.
- New implementation/tests: not included in this PR.
- Worker deployment, FCM delivery, Android lock-screen presentation, audible native ringtone, and physical a05 WebRTC handoff: **NOT VERIFIED**.

**Draft only. No merge, deployment, APK, secret/configuration changes, or production changes are authorized by this PR.**

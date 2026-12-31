# E-ZERO — 120s Pending Call / 30s WebRTC Invite Refresh Contract V1

Status: **DESIGN CONTRACT ONLY — NOT IMPLEMENTED, NOT DEPLOYED, NOT CONNECTED TO A05**.

Base reviewed: PR #326 head `c6c6c82a4151498b76281fa62ba09aa0210daadc`.

## 1. Objective

Separate the lifetime of an incoming-call request from the lifetime of a WebRTC invite:

- The incoming-call request may remain pending for at most **120 seconds** from its authenticated creation time.
- Every WebRTC invite remains independently signed and valid for at most **30 seconds**.
- A 120-second pending request MUST NOT make an expired 30-second invite acceptable.
- Answer MUST obtain a fresh, independently verified invite through the existing trusted a05 caller/call-controller path. This contract does not authorize a second invite creator or a new WebRTC engine.

## 2. Current-source facts

The reviewed PR #326 source currently:
- rejects coordinator requests whose invite expiry is more than 30 seconds ahead;
- passes the same invite expiry to the queue and FCM wake sender;
- stores the caller-signed invite in the queue;
- returns that stored invite from `/v1/claim`;
- has no defined authenticated fresh-invite renewal/exchange endpoint.

Therefore, changing `MAX_PENDING_MS`, FCM TTL, or a single `expiresAt` value is **not** a valid fix. It would permit a wake after the invite had expired without providing a valid invite for Answer.

## 3. Required conceptual separation

The implementation MUST use two distinct, non-interchangeable expiries:

1. `pendingExpiresAt`: server-enforced upper bound for the incoming-call request, no later than creation + 120 seconds.
2. `inviteExpiresAt`: expiry inside the current caller-signed WebRTC invite, no later than its creation + 30 seconds.

The FCM wake may carry only the existing opaque, signed wake metadata. It MUST NOT carry an invite, reusable room credential, guest token, SDP, ICE, or a bearer capability that can answer the call.

The queue may retain a pending-call record for the pending window, but MUST NOT return an expired invite as answerable. Any stale invite bytes MUST be treated as unusable and MUST NOT be revived by changing timestamps.

## 4. Answer / fresh-invite gate

A valid Answer flow requires all of the following:

1. Android verifies the signed wake, call ID, mode, nonce, and pending expiry.
2. Android submits an authenticated, installation-bound, one-use Answer claim.
3. The trusted call controller rechecks the original caller authorization, active saved-friend relationship, participant identities, recipient installation, call state, cancellation state, and replay state.
4. The existing a05 caller-side invite creation/signing path—not the queue, FCM sender, Android receiver, or a new server-side invite creator—must produce a fresh invite for this same authorized call context.
5. The fresh invite must pass the existing Friendship Registry and a05 validation rules, including exact origin, identity binding, mode, nonce/call binding, signature, and its own maximum 30-second expiry.
6. The fresh invite is delivered to Android only through an authenticated, one-use, non-cacheable exchange. It MUST NOT be stored in Android SharedPreferences, files, logs, analytics, clipboard, or notification extras.
7. Android opens only the exact approved a05 HTTPS page with the original validated invite URL. The browser's existing startup parser handles the invite. Android Answer MUST NOT auto-accept or grant microphone/camera permission; the user still uses the existing a05 Accept control and Android OS permission flow.

If the caller-side a05 controller is no longer available, cannot re-authorize the relationship, or cannot issue a fresh invite through its existing path, Answer MUST fail closed. The system must stop ringing and record the call as missed/ended as appropriate. It MUST NOT fall back to the expired invite.

## 5. State and terminal conditions

The implementation should enforce a single state transition path:

`PENDING (<=120s) → ANSWER_CLAIMED → FRESH_INVITE_ISSUED → HANDED_OFF`

Terminal states include `REJECTED`, `CALLER_CANCELLED`, `EXPIRED`, `CLAIM_FAILED`, and `MISSED`.

- Only one Answer claim may win.
- Reject, caller cancellation, claim failure, failed fresh-invite validation, or pending expiry must stop the native ringtone and invalidate the pending capability.
- A fresh invite's 30-second expiry begins when that fresh invite is created; it does not extend the 120-second pending-call deadline.
- The 120-second deadline is a hard upper bound, not a promise that an Answer can succeed at any time.
- Offline recipient reconnect after the pending deadline receives a missed-call indication through a separately authenticated sync path; it must not revive the call.

## 6. Security invariants

- No extension of an existing invite's signature or expiry.
- No acceptance of stale, replayed, mismatched, revoked, or caller-cancelled calls.
- No client-supplied relationship ID or installation identity trusted without Registry verification.
- No broad CORS, Origin, Root, enrollment, STUN, QR, saved-friend, or a05 baseline changes.
- No new WebRTC/SDP engine and no second invite creator.
- No invite or reusable call capability in FCM.
- No claim that provider acceptance equals device delivery, notification display, ringtone, or WebRTC success.
- Missing dependencies, secrets, public-key pin, caller availability, or live binding must fail closed.

## 7. Unresolved implementation prerequisites

This design is **not yet implementable as a small TTL-only patch**. Before writing runtime code, a separate read-only design review must establish:

1. The exact existing a05 caller-side function that can issue a fresh invite for the same still-authorized call context, without creating a parallel invite path.
2. How the trusted call controller can request that action while preserving caller consent and proof of caller availability.
3. The exact authenticated one-use service-binding exchange between controller, private coordinator/queue, and Android claim client.
4. How the Registry validates a 120-second pending-call authorization separately from the fresh 30-second invite, without weakening existing `/v1/authorize-call`.
5. Cancellation, replay, timeout, idempotency, and offline missed-call semantics across all participants.
6. Tests proving that an expired original invite is never returned or accepted, including boundary cases at 30 and 120 seconds.

If any prerequisite cannot be demonstrated from current source, mark it **UNKNOWN / BLOCKED** and do not invent an endpoint or alter the existing a05 invite path.

## 8. Required tests before any runtime implementation

- Pending request expires at or before 120 seconds; never beyond it.
- Original invite is invalid at its 30-second boundary and is never accepted after expiry.
- Fresh invite has a new signature/nonce as required by the existing a05 protocol and expires within 30 seconds of creation.
- Fresh invite is issued only by the existing authorized caller-side path.
- Caller offline/unavailable, revoked friendship, wrong identity, wrong installation, wrong origin, cancelled call, stale wake, and expired pending request all fail closed.
- One-use Answer claim rejects duplicates and replay.
- Reject/cancel/expiry stops native ringtone and invalidates the claim.
- FCM contains no invite or reusable capability.
- Android does not persist invite material or auto-accept.
- Existing foreground a05 two-phone calling remains unchanged.

## 9. Scope boundary

This document adds no runtime code, endpoint, Worker binding, secret, key, migration, workflow, deployment, Android behavior, or production change. PR #326 remains untouched. No merge or deployment is authorized by this contract.

**Evidence status:** SOURCE DESIGN ONLY. No CI, live Worker, Android device, physical ringtone, or two-phone result is claimed.

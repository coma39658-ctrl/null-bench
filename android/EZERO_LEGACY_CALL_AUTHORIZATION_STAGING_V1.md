# E-ZERO Legacy Cross-Certified Call Authorization — Staging V1

Status: **SOURCE CANDIDATE ONLY — CI PENDING — NOT DEPLOYED — NOT CONNECTED TO THE a05 CALL BUTTON — NOT PHONE-VERIFIED.**

## Purpose

Add a separate, fail-closed Registry authorization path for a Legacy saved-friend call after the same two participants have completed the existing dual-key Legacy-to-V2 cross-certification ceremony.

This does not replace the Legacy friend record, Legacy identity key, QR identity, V2 friendship, V2 key, a05 WebRTC engine, or the ordinary V2 call authorization route.

## Public endpoint

`POST /v1/authorize-legacy-call`

The request must use the exact configured `PUBLIC_ORIGIN`. The Registry adds `expectedOrigin` server-side before forwarding to the relationship Durable Object.

Protocol: `E-ZERO-LEGACY-SAVED-FRIEND-CALL-AUTH-1`.

Required fields:

- `relationshipId`: the server-derived V2 relationship ID.
- `callerLegacyFingerprint` and `recipientLegacyFingerprint`: the two exact Legacy fingerprints from the completed cross-certification.
- `callerFingerprint` and `recipientFingerprint`: the corresponding V2 fingerprints.
- Existing V2 signed invite fields: `callId`, `nonce`, `mode`, `expiresAt`, `signedInvite`.

The Registry accepts only when:

1. The V2 relationship is ACTIVE.
2. The separate Legacy cross-certification mapping exists and is ACTIVE.
3. Both Legacy fingerprints map to the exact V2 caller/recipient participants in that relationship.
4. The existing V2 signed invite has the exact origin, relationship, caller/recipient, call ID, nonce, mode and expiry.
5. The caller's V2 signature verifies against the Registry-stored participant SPKI.
6. The call ID and nonce do not conflict with the shared one-use replay ledger.

An exact retry of the same signed invite is idempotent. A different invite using an already-used call ID or nonce is rejected.

## Per-friend Block/Unblock authority

Public endpoint: `POST /v1/relationships/legacy-access`.

Each participant publishes their own signed state for the exact Legacy friend pair. The V2 identity signature is checked against the Registry-held participant SPKI, and the actor Legacy fingerprint must map to that same V2 participant in the ACTIVE cross-certification.

- The state is per directed actor/target Legacy fingerprint pair.
- Each update carries a strictly increasing sequence, nonce, issue/expiry bounds, relationship ID and cross-certification statement hash.
- Exact retry is idempotent; stale sequence is rejected.
- Both participants must have an explicit signed `blocked:false` state before Legacy call authorization is permitted.
- A `blocked:true` state from either side denies the call.
- Unblock requires a newer signed update from the same actor; another participant's state is not overwritten.
- The ledger is stored separately from the cross-certification record and is not erased by a cross-certification retry or revocation.

The staging implementation stores each directed participant state in a separate `EzeroLegacyFriendPair` Durable Object. Its deterministic name is derived from the sorted pair of Legacy fingerprints, not the V2 relationship ID. The pair object independently verifies the V2 signature and enforces a strictly increasing per-actor sequence. A recreated V2 relationship therefore resolves to the same pair object and cannot reset the sequence.

The Relationship Durable Object first verifies the current ACTIVE cross-certification and actor-to-Legacy mapping before forwarding a signed update. Legacy call authorization re-checks the current ACTIVE mapping, reads both directed states from the stable pair object, and requires each stored actor V2 fingerprint to match the current cross-certified V2 identity. Missing pair storage, missing participant state, changed V2 identity, or either blocked state fails closed.

The pair namespace is additive and requires the `v2` SQLite Durable Object migration. This is source/CI evidence only; it is not deployed or production-certified.

## Compatibility

- Ordinary `/v1/authorize-call` remains unchanged and does not require a Legacy mapping.
- Revoking the additive Legacy mapping blocks this new Legacy authorization path only.
- The V2 relationship and ordinary V2 calling remain ACTIVE after Legacy mapping revocation.
- No legacy or V2 local records are rewritten.

## Explicit remaining blockers

This Registry endpoint is one backend slice, not the completed adapter:

- The current a05 page does not load the V2 Identity/Trusted Contacts modules, and its old saved-friend records do not contain a Registry relationship ID.
- The existing a05 caller button still uses its foreground WebSocket call path. It does not yet invoke this endpoint or the pending-call FCM gateway.
- The FCM caller gateway and private Coordinator have not yet been updated to carry and verify the two Legacy fingerprints.
- The Android Answer action still has no proven handoff into the existing a05 `openInvite(link)` / `accept()` path.
- The Registry now has a stable pair-keyed Block/Unblock authority and fail-closed call enforcement in staging source. The client-side a05 Block/Unblock UI is still not connected to this authenticated synchronization path.
- Exact-origin compatibility between the a05 Render staging page and the Registry's configured public origin must be resolved without broadening CORS.

## Safety boundaries

- No Worker deployment, secrets, merge, Render change, APK installation, Root enrollment, friend reset, key migration, or STUN change.
- No FCM payload may contain room ID, guest token, SDP, ICE, or reusable invite URL.
- The original a05 WebRTC engine remains the media engine; no new peer connection or SDP implementation is allowed.
- No claim of real ringtone, lock-screen delivery, Answer handoff, or two-way media is made from these source tests.

## Required next work

1. Add per-friend server-side block/unblock synchronization using authenticated participant proofs, separate from Legacy cross-certification status; enforce it before authorization.
2. Extend the existing pending-call gateway and private Coordinator with the exact Legacy-to-V2 mapping tuple while keeping FCM wake data opaque.
3. Add the a05 call-button adapter only after proving the existing Legacy friend, V2 identity, server ACTIVE relationship, Android installation binding, and same-origin requirements.
4. Connect authenticated Android Answer to the exact staging page URL fragment and existing a05 invite acceptance flow.
5. Run CI on the exact head SHA, then perform two-phone locked-screen ringtone and two-way audio tests.

# E-ZERO a05 Saved-Friend Call Delivery Adapter Contract V1

Status: STAGING DESIGN / CONTRACT ONLY — NOT IMPLEMENTED, NOT DEPLOYED, NOT PHONE-VERIFIED.

Branch: `ezero-a05-call-delivery-adapter-contract-staging-20261227`
Base: PR #339 head `db625eef6fdabd1fe3387fdfb4085662c93b02f5`

## 1. Safety boundary

- Preserve the verified a05 browser WebRTC engine, saved friends, permanent QR identity, and current friend data.
- Do not replace the existing WebRTC engine or create a second media engine.
- Do not modify the a05 Render service, its active deployment, production Workers, secrets, or installed Android app.
- Do not merge, deploy, install an APK, migrate identity keys, clear app/browser storage, or reset friends as part of this staging work.
- FCM delivery, notification display, ringtone audibility, Answer action, browser launch, and two-way media are separate evidence gates. CI/source tests cannot claim real-phone PASS.

## 2. Verified existing a05 browser interfaces

The a05 page loads `js/ezero_trusted_stage_signaling_v0_1.js`, `js/ezero_saved_friend_stage_engine_v0_1.js`, and `js/ezero_signed_call_challenge_v2_staging_20261130.js`.

The signaling script exposes only this public incoming-call interface:

- `window.EZERO_AUTO_CALL.openInvite(link)`
- `window.EZERO_AUTO_CALL.accept()`
- `window.EZERO_AUTO_CALL.decline()`

The existing invitation parser accepts a same-origin, same-path URL with:

- fragment: `#room=<32-char-room>.<43-char-guest-token>`
- query parameter: `mode=audio|video`

On Accept, the existing signaling script connects the guest to the existing signaling Worker, then the existing signed signaling flow delivers SDP to `window.EZERO_SIGNED_SIGNAL_CONTROL.applyIncoming(type)`. The existing saved-friend engine verifies signed call challenge v2, peer fingerprint, block state, and media identity. This existing path must remain authoritative.

The existing API does NOT expose `EZERO_CONNECT_SAVED_CALLS.createCallInvite()`. Do not call or assume that function exists.

## 3. Verified delivery-gateway contract

The staging caller gateway expects a signed invitation envelope with fields including:

- `callerFingerprint`
- `callerPublicKeySpki`
- `callId`
- `expiresAt`
- `issuedAt`
- `mode`
- `nonce`
- `origin`
- `recipientFingerprint`
- `relationshipId`
- `protocol`
- `v`

The gateway checks the exact allowed Origin, calls Friendship Registry authorization, resolves the recipient's active Android installation through the Binding Worker, and forwards the pending call to the private Call Delivery Coordinator.

This signed gateway envelope is NOT the same object as the existing a05 room invitation. The existing a05 room fragment is a bearer capability and must not be placed in FCM data, public logs, analytics, or a long-lived URL.

## 4. Required adapter boundary

The adapter must bridge these two contracts without weakening either:

### Outgoing browser path

1. User selects an already-saved friend and explicitly starts Audio or Video call.
2. The adapter obtains the exact saved-friend relationship ID and recipient identity fingerprint from the authoritative saved-friend record. It must not infer either from display name, QR text supplied at call time, or an unverified fingerprint.
3. Existing a05 signaling creates the room and guest capability using its current random-token rules. The adapter receives the room invitation only through a narrow internal callback after the room is ready.
4. The caller signs the gateway's canonical invitation envelope using the existing installation identity key only after confirming that key's provenance and that it is the same identity used by the saved-friend relationship.
5. The adapter submits the signed envelope to the configured same-origin staging Caller Gateway. No private key is sent to the gateway.
6. The gateway/Coordinator stores the room capability as a short-lived, one-time claimable payload bound to call ID, relationship ID, caller fingerprint, recipient fingerprint, installation binding, mode, expiry, and nonce.
7. FCM wake contains only the minimum signed wake fields (`call_id`, `mode`, `expires_at`, `nonce`, server signature). It must never contain room ID, guest token, SDP, private key, or reusable invitation URL.

### Recipient Android path

1. Android verifies the server-signed wake and rejects expired, replayed, blocked, revoked, wrong-installation, or wrong-friend calls.
2. Answer claims the pending invitation exactly once through an authenticated Android-to-coordinator endpoint.
3. The claimed payload is checked against the enrolled installation, saved-friend relationship, caller fingerprint, mode, expiry, and call ID.
4. Android launches the exact a05 staging page using an explicit HTTPS ACTION_VIEW handoff. The short-lived room invitation is carried only in the URL fragment, not sent in the HTTP request. This is a candidate bridge, not yet implemented or proven.
5. The browser's existing `openInvite(link)` and user-consented `accept()` path must handle the room. The existing signed SDP challenge and WebRTC engine remain unchanged.
6. If the browser cannot be opened, the invite is expired, or the handoff fails, Android reports a bounded failure and must not claim that media is connected.

A WebView/JavaScript bridge, new peer connection, new SDP engine, or parallel media implementation is out of scope.

## 5. Blocking facts before adapter code can safely be implemented

- The exact saved-friend record schema and relationship-ID accessor used by the a05 call button must be traced. A display name or QR fingerprint alone is insufficient.
- The exact point where the existing signaling script creates and owns `room`, `guestToken`, `mode`, and the final share URL must be exposed through a minimal callback. No global token getter may be added.
- The current identity key used to sign the gateway envelope must be tied to the same fingerprint stored in the saved-friend relationship. The legacy Host alias and Enrollment key alias are different; do not silently substitute one.
- The Android one-time claim endpoint and Coordinator response schema must be finalized and contract-tested. FCM push is a wake-up only, not the delivery channel for room secrets.
- The a05 page's exact staging origin/path must be configured as an allowed gateway Origin. Do not widen CORS to arbitrary origins.
- Android must launch the exact staging URL on Answer and preserve the existing notification Reject/cancel/expiry semantics.
- The recipient browser's identity/friend access layer must verify the caller as the selected saved friend before the existing signed Offer is applied. If this proof cannot be maintained across the native-to-browser handoff, stop; do not bypass it.


## 5.1 Exact a05 local friend and identity storage findings

Read-only source inspection of the a05 staging branch confirms:

- `js/ezero_saved_friend_stage_people_v0_1.js` reads localStorage key `ezero_secure_connect_staging_fingerprints_v0_1`. Each accepted record requires `fp` and `name`; optional `spki` is allowed. The record reader preserves future metadata, but the current saved-friend model has no required `relationshipId`, server account ID, or installation binding.
- The friends() projection exposes only `{fp, name}` to the current UI. A nickname and fingerprint are therefore not enough to authorize a server-side call delivery request.
- `js/ezero_secure_connect_device_identity_v0_1.js` stores the browser's non-extractable P-256 CryptoKey in origin-scoped IndexedDB database `ezero_secure_connect_device_identity_staging_v0_1`, object store `device`, key `current`. This is not the Android Keystore identity alias and is not automatically the same as the native Enrollment installation key.
- The browser identity module explicitly treats this as a local trusted-device prerequisite, not a remote call inbox. The local friend list and local identity key do not independently establish a server Friendship Registry relationship.

Consequently, the existing a05 saved friend cannot yet be passed to the pending-call gateway as an authorized `relationshipId`. A deliberate, authenticated account/friendship-linking step is required before server-side delivery can target that friend. Do not fabricate a relationship ID from a fingerprint or silently equate the browser IndexedDB key with an Android Keystore key.

## 6. Required tests before any deployment request

1. Reject unknown, blocked, deleted, inactive, or mismatched relationship IDs.
2. Reject caller/recipient fingerprint mismatch and installation-binding mismatch.
3. Reject wrong Origin, malformed signature, replayed nonce, expired invitation, and duplicate call ID.
4. Prove FCM payload contains no room ID, guest token, SDP, or reusable URL.
5. Prove the pending invitation can be claimed once only by the bound recipient installation.
6. Prove the one-time claim returns the exact staging page URL plus room fragment only to the authenticated recipient.
7. Prove `openInvite(link)` accepts the returned URL and rejects wrong origin/path, malformed room, malformed guest token, and invalid mode.
8. Prove the existing signed SDP challenge still checks the expected saved-friend fingerprint and block status.
9. Prove Answer/Reject/caller-cancel/expiry are idempotent and stop the native ringtone.
10. Prove failure at every bridge step does not mutate saved friends, identity keys, a05 browser storage, or existing WebRTC state.
11. Only after CI passes: real Android tests for locked-screen FCM delivery, audible ringtone, Answer handoff, two-way audio, Reject, caller cancel, expiry, and offline/reconnect behavior.

## 7. Evidence labels

- Source/API shape: may be PASS after exact code and tests are inspected.
- Contract/CI: PASS only for the executed tests and exact commit SHA.
- Worker deployment/configuration: separate evidence; source bindings are not deployment proof.
- FCM provider acceptance: not device delivery proof.
- Android notification/ringtone: requires real-device evidence.
- WebRTC connected/media: requires actual two-way audio/video evidence.

## 8. Current status

This document records the adapter boundary and its blockers. It intentionally adds no runtime code. The next implementation unit is a small, test-first a05 signaling callback plus a signed-envelope builder, but only after the saved-friend relationship schema and identity-key continuity are confirmed from source. The callback must never expose room secrets outside the one-time pending-call flow.

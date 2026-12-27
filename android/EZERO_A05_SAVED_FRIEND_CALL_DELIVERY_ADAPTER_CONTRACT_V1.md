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


## 5.2 Corrected Registry and trusted-contact compatibility audit

Further read-only inspection on the exact PR #339 source commit `db625eef6fdabd1fe3387fdfb4085662c93b02f5` found an existing, separate trusted-contact V2 implementation. This refines (but does not remove) the blockers above:

- `js/ezero_connect_trust_v1.js` builds an `E-ZERO-TRUST-2` transcript from the inviter identity and verified peer handshake, then derives a deterministic 64-character SHA-256 `relationshipId`. It persists the contact in its own encrypted IndexedDB store `ezero-connect-trusted-contacts`. It exposes `getTrustedPeerForCall()` and related APIs.
- The current a05 HTML page does NOT load `ezero_connect_trust_v1.js`, `ezero_connect_identity_v1.js`, or `ezero_connect_root_signer_v1.js`. It instead loads the legacy saved-friend engine and the localStorage friend-card script described above. The stores and APIs are not interchangeable.
- Even in the separate V2 module, `saveVerifiedPeer()` verifies the peer handshake and saves the contact locally; it does not POST the transcript/handshakes to the Friendship Registry. Local `status: TRUSTED` is not proof of a server-side ACTIVE relationship.
- The Friendship Registry source does expose `POST /v1/relationships/register-v2`. It validates the canonical transcript and both host/guest signed handshakes, derives the relationship ID itself, and persists an ACTIVE record. Its source also exposes `POST /v1/bindings/resolve-participant` and `POST /v1/authorize-call`.
- The Registry Wrangler config is `workers_dev:false` and sets `PUBLIC_ORIGIN=https://coma39658-ctrl.github.io`. This is source configuration only. The a05 Render page origin is different, so its browser request would not satisfy the current exact-origin registration contract without an explicitly reviewed staging-origin configuration.
- The V2 transcript's participant identity is tied to the `EZERO_CONNECT_IDENTITY` key in IndexedDB database `ezero-connect-device-identity`. The a05 legacy device-identity module uses a different database/key schema. No migration or key-equivalence proof exists, and none should be assumed.

Therefore the accurate status is: a server-generated, mutually authenticated `relationshipId` mechanism exists in a separate code path, and the Registry source has a registration route; however, neither is wired into the current a05 page or the current local friend list, and no live Registry deployment has been verified. The next safe code unit is not a fingerprint-to-ID shim. It is a separately reviewed compatibility integration that preserves the current a05 engine and local data, or an explicit user-approved friend re-pairing flow using the already existing V2 handshake. No automatic destructive migration is allowed.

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


## 5.3 Legacy-to-V2 identity compatibility: additive cross-certification only

A further source trace confirms that the two browser identity systems are independent key stores, not just different fingerprint formatting:

- The legacy a05 key is stored in IndexedDB database `ezero_secure_connect_device_identity_staging_v0_1`, object store `device`, key `current`. Its public API is `EZERO_DEVICE_IDENTITY_STORE.read/save/forget`.
- The legacy call engine loads that key when present and uses it to sign its existing SDP envelope. The saved-friend flow explicitly persists that key only after the user clicks Save Friend while the verified WebRTC peer is connected.
- The V2 identity module stores a different CryptoKey record in database `ezero-connect-device-identity`, object store `device-keys`, key `primary-device`. The V2 Trusted Contacts module reads this identity through `EZERO_CONNECT_IDENTITY`.
- The legacy saved-friend fingerprint is lowercase hexadecimal SHA-256; V2 fingerprints are uppercase colon-separated bytes. Formatting can be normalized for comparison, but matching format alone does not prove the public keys are the same.
- No source path migrates, aliases, or proves equivalence between these two non-extractable private keys. Do not copy, export, overwrite, or silently substitute either key.

A safe compatibility candidate is an additive, explicit, two-device cross-certification ceremony, not an automatic import:

1. Each device first confirms that the legacy friend record exists and that the currently stored legacy public key still matches the peer fingerprint from the existing saved-friend record. If this check fails or the legacy key is absent, stop without changing anything.
2. Each user separately opts in to create/use a V2 identity. No existing legacy key or saved friend is deleted or replaced.
3. Over the already authenticated a05 peer session, each device exchanges a short-lived, nonce-bound cross-certification statement containing both public-key fingerprints, the intended peer fingerprint, protocol/version, and expiry.
4. Each device signs the same canonical statement with both its legacy a05 identity key and its V2 identity key. The peer verifies the legacy signature against the already-saved legacy fingerprint and verifies the V2 signature against the V2 public key in the mutually authenticated V2 handshake.
5. Both sides explicitly approve the exact pair. The server independently verifies both sides' proofs, derives the new relationship ID from the V2 transcript, and records an additive mapping from the legacy peer fingerprint to that relationship ID. The client must never choose or fabricate the server relationship ID.
6. The adapter stores only a separate mapping/status record. It must not rewrite the old localStorage friend entry, old identity database, old QR identity, block state, or saved-friend order. Unlink/revoke disables the mapping without deleting the legacy friend.
7. Outgoing delivery is enabled only when the server relationship is ACTIVE, the cross-certification is valid and current, the Android installation binding is ACTIVE, and the saved friend is not blocked/revoked on either side.

This cross-certification is a proposed protocol, not an implemented feature. The current a05 WebRTC DataChannel can be considered only as a transport for the ceremony; transport presence alone is not proof. The ceremony still needs canonical payload/version definitions, replay protection, server storage/API contracts, dual-key signature tests, block/revoke semantics, and a two-phone staging QA plan. No code or runtime behavior is authorized by this design note.

## 5.4 Explicit stop conditions

- If either phone cannot prove possession of the legacy key corresponding to the already-saved friend fingerprint, do not link that friend automatically.
- If either side lacks consent, if either signature is missing/invalid, or if the peer key differs, abort the link and leave both legacy friend records untouched.
- If the two devices cannot reach the exact same canonical statement and server-derived relationship ID, do not create a partial ACTIVE relationship.
- A local mapping or V2 `TRUSTED` status must never be treated as server Registry `ACTIVE`.
- No bulk migration, all-friends reset, key rotation, storage clearing, or replacement of the a05 friend UI is part of this work.


## 5.5 Exact client-side dual-key proof boundary (read-only audit, 2026-12-27)

A deeper source trace on this staging branch confirms why a dual-signature implementation cannot safely be added as a detached helper yet:

- The legacy a05 engine keeps its loaded identity and private CryptoKey inside the engine's closure. Its public `EZERO_DEVICE_IDENTITY_CONTROL` surface currently exposes only `saveAfterConsent()`; it does not expose a consent-gated method to sign a cross-certification statement.
- The legacy engine's current `EZERO_PEER_PROFILE_TRANSPORT` exposes connection state and peer fingerprint, but no cryptographic signing/verification ceremony API. A DataChannel being connected is transport evidence only; it is not sufficient proof that the two legacy friend records mutually authorize the same statement.
- The legacy identity record is persisted only after the user explicitly saves the identity during the verified connected-peer flow. The saved-friend record stores the peer fingerprint/name, while the local identity key is a separate record. A future adapter must check that the active peer fingerprint exactly matches the saved friend and that the local key's public fingerprint still matches the local saved identity before any signature is produced.
- The V2 identity module can sign canonical payloads, and V2 Trusted Contacts retain the transcript and peer handshake locally. However, the V2 contact save path is separate from the legacy engine, and no current client call posts the transcript plus both V2 handshake proofs to the Registry.
- The current Registry `/v1/relationships/register-v2` route verifies only the two V2 handshake signatures. It does not validate any legacy key, does not create a legacy-to-V2 mapping, and does not provide mapping revocation semantics.

### Safe implementation order

1. Add a narrowly scoped, explicit-consent legacy signing capability inside the existing legacy engine closure. It must refuse unless the peer is currently connected, the peer fingerprint matches an already-saved friend, and the persisted local legacy key validates against its own public fingerprint. It must sign only a strict versioned statement with short expiry and nonce; never return a private key or a generic arbitrary-payload signing oracle.
2. Add the matching V2 signing capability using the already-existing V2 identity module, requiring the exact same canonical statement and a locally saved, non-blocked V2 peer transcript.
3. Define server-side mapping persistence and revocation separately from the existing V2 relationship record. The server must validate both legacy and both V2 signatures, exact participant/key binding, active V2 relationship, consent, nonce/replay, and atomic two-sided completion.
4. Add executable tests against those exact APIs and Worker routes. Verify byte-for-byte that legacy friend records, legacy identity key, QR identity, block state, and existing call state are unchanged.
5. Only then add a user-visible per-friend linking flow. No bulk migration or automatic linking.

Until steps 1–3 exist, adding a detached test helper or pretending the existing Registry route performs cross-certification would be unsafe and misleading. This audit adds no runtime code and does not change any existing browser or phone data.


## 2026-12-27 staging implementation update — dual-signature cross-certification

Status: **STAGING SOURCE CANDIDATE ONLY — NOT CI-VERIFIED, NOT DEPLOYED, NOT PHONE-VERIFIED.**

The isolated branch now contains:
- Legacy signer: `EZERO_DEVICE_IDENTITY_CONTROL.signLegacyCrossCertificationStatement(statement, true)`.
- V2 signer: `EZERO_CONNECT_TRUST.signLegacyCrossCertificationStatement(statement, true)`.
- Both signers require a live browser user activation, exact statement fields, same-origin binding, a 32-hex nonce, a 30-second issue-time window, and a maximum two-minute lifetime.
- Legacy signer additionally requires an open DataChannel, connected RTCPeerConnection, exact remote fingerprint match to a pre-existing saved Legacy friend, and the persisted Legacy key pair.
- V2 signer additionally requires the local V2 identity and the remote V2 identity to match the existing non-blocked trusted relationship.
- Both signers use the same sorted-key canonical JSON statement encoding.
- Legacy proof carries the Legacy public SPKI and Legacy signature; V2 proof carries the V2 signature. A later reviewed client orchestrator must combine the two halves per participant into the Registry proof object.
- Registry candidate endpoint: `POST /v1/relationships/cross-certify`. It is origin-gated and requires an already ACTIVE V2 relationship, exact participant/key bindings, both participants' Legacy and V2 signatures, and replay/conflict-safe idempotent storage of `record.legacyBinding`.

Combined Registry proof schema per participant:
`{protocol, signerLegacyFingerprint, signerLegacyPublicKeySpki, signerV2Fingerprint, statementHash, legacySignature, v2Signature}`.

Safety limits:
- The endpoint does not activate a new V2 relationship; it only attaches a verified Legacy mapping to an existing ACTIVE V2 relationship.
- The mapping is not yet consumed by the call authorization route.
- An authenticated unlink/revocation endpoint and mapping revocation propagation are NOT IMPLEMENTED.
- The a05 Render origin differs from the Registry's current Pages `PUBLIC_ORIGIN`; the exact-origin gate must remain strict. No CORS widening is authorized.
- The current a05 page does not load the V2 identity/trust modules. The signers therefore fail closed until a separately reviewed, origin-compatible integration is designed.
- No Worker deployment, secret change, branch merge, APK, phone data change, or production change was made.
- No real two-phone cross-certification test exists.

Required next gates: run Node syntax/source-contract QA; add cryptographic positive/negative tests for both signature halves; implement authenticated unlink/revocation; review mapping consumption before any call path uses it; then separately plan a05-compatible staging integration and real-device verification.

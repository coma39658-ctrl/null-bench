# E-ZERO Origin-Scoped Mutual Consent Enrollment V1

Status: **DRAFT STAGING DESIGN / NO RUNTIME IMPLEMENTATION.** This document records the approved direction for a separately enrolled Origin-scoped relationship. It does not authorize deployment, merge, secret changes, live Registry writes, or changes to the a05 baseline.

## Owner-approved direction

Proceed with an additive, mutual-consent Origin enrollment rather than changing the shared canonical Origin or adapting/forwarding browser Origin headers.

The new Origin relationship is a separate relationship. It must never silently migrate, clone, overwrite, or auto-activate the existing saved-friend relationship.

## Goal

Allow two already-known E-ZERO participants to explicitly establish a second, independently authorized relationship for one exact HTTPS staging Origin, while preserving their original relationship and its working foreground call path.

This is not a CORS workaround, relationship migration, account merge, or alternate identity system.

## Immutable safety invariants

1. The existing a05 baseline commit, page, WebRTC engine, saved-friend record, QR record, identity keys, transcript, relationship ID, and current Origin remain unchanged.
2. Existing Block/Unblock state is never cleared, weakened, or bypassed by creating the new Origin relationship.
3. No wildcard CORS, suffix matching, forwarded-Origin trust, client-supplied expected Origin, or Origin rewriting.
4. No signed invite, relationship ID, room capability, guest token, SDP, ICE, or FCM token is rewritten or transferred between Origins.
5. The new relationship is additive and has a distinct transcript and distinct relationship ID cryptographically bound to the exact new Origin.
6. Both participants must independently sign the same canonical enrollment transcript. One signature, a browser prompt, or possession of the old relationship ID is insufficient.
7. The old relationship remains usable only under its original Origin and its existing authorization rules.
8. Unknown, expired, replayed, ambiguous, blocked, revoked, or partially completed enrollment fails closed.
9. No new WebRTC engine, signaling protocol, QR identity format, Root trust anchor, or STUN/TURN configuration is introduced.
10. No capability-bearing invite is stored in Android SharedPreferences, logs, analytics, clipboard, notification extras, or FCM.

## Canonical enrollment model

The Registry, not the browser, creates the challenge and computes the new relationship ID.

A proposed canonical transcript contains:

- protocol identifier: `E-ZERO-ORIGIN-SCOPED-RELATIONSHIP-1`;
- server-generated, one-use enrollment ID and nonce;
- exact canonical HTTPS Origin (scheme + host + effective port; no path, query, fragment, user-info, or wildcard);
- the two existing participant public-key fingerprints, sorted deterministically;
- the initiating participant fingerprint and the responding participant fingerprint;
- the exact old relationship reference as an authorization context only (not as the new relationship ID);
- server-issued creation and expiry times;
- protocol version and signature algorithm.

The Registry must validate that the referenced old relationship is ACTIVE, that both proposed participants are its exact participants, and that neither is blocked or revoked under the authoritative friend-pair policy. The old relationship reference does not grant automatic consent.

Each participant signs the same canonical transcript with their existing non-exportable identity key after seeing the exact new Origin and explicitly approving it. The second participant must independently approve; no silent background approval or prechecked consent.

The Registry verifies both signatures against the public keys already held by the authoritative Friendship Registry. It then derives a distinct relationship ID from the canonical transcript and stores a separate ACTIVE relationship record with its own exact Origin and replay state. Retries are idempotent only for the exact same enrollment ID, transcript hash, participants, Origin, and signatures.

Do not assume that this protocol is already implemented. Endpoint names, storage layout, signature encoding, transcript serialization, and relationship-ID derivation require a separate implementation contract and cryptographic test vectors before code is written.

## Authorization and isolation

Every call on the new Origin must be authorized against the exact tuple:

`new relationship ID + exact Origin + caller fingerprint + recipient fingerprint + signed invite + one-use call ID/nonce`.

The browser Gateway and Friendship Registry independently enforce the same Origin and relationship binding. The invite's signed Origin must equal the stored new relationship Origin. A call signed for the old Origin or old relationship must fail on the new Origin, and vice versa.

There is no fallback from new-Origin authorization failure to the old relationship, unauthenticated WebSocket signaling, or a permissive Origin route.

The new relationship has independent call replay state and revocation state. The server must re-check authoritative block/revocation state before each authorization; a stale local cache is not sufficient.

## Block / Unblock continuity

The new relationship must use the authoritative stable friend-pair Block/Unblock policy, not a relationship-ID-local copy that can disappear when a relationship is recreated.

- A block by either participant denies calls on both the old and new Origin relationships as required by the existing friend-pair policy.
- Unblock requires the authoritative signed actions required by that policy; a new-Origin enrollment cannot imply unblock.
- Missing, stale, conflicting, or unverifiable state fails closed.
- Revoking the new-Origin relationship does not delete or revoke the old relationship.
- Revoking the old relationship or blocking the friend must be reflected by the authoritative pair policy and deny new-Origin calls too.

The existing PR #345 pair-ledger candidate is source-only and not yet proven deployed or connected to the client UI. This design must not claim that cross-Origin Block continuity is already live.

## Client and UX requirements

Before implementation:

1. The existing saved-friend card must clearly distinguish the original relationship from the separately approved staging-Origin relationship.
2. The user must see the exact new Origin and the identity/fingerprint of the friend before signing.
3. Consent must be explicit and independent on both devices; decline, timeout, or app closure leaves the new relationship inactive.
4. The old friend card, QR, identity, Block/Unblock controls, and call buttons remain available and unchanged.
5. No extra global reset, re-pairing, QR replacement, or broad permission prompt is allowed.
6. The new relationship must not become the default call route until both participants have completed enrollment and the owner has separately approved client integration.
7. Revocation must be available for the new relationship without deleting the original friend.

No UI change is included in this design commit.

## Required implementation and test gates

### Registry / cryptography

- Both valid signatures over the exact same canonical transcript activate one new relationship.
- Missing, wrong-key, wrong-participant, altered-Origin, altered-nonce, altered-old-reference, expired, or malformed signatures are rejected.
- The new relationship ID differs from the old relationship ID and is deterministically bound to the new transcript.
- A participant cannot enroll a third party or substitute a caller-supplied participant fingerprint.
- Duplicate enrollment is idempotent only for the exact same signed transcript; conflicting replay is rejected.
- Revocation is scoped to the new relationship unless the authoritative friend-pair Block policy requires broader denial.

### Origin and call authorization

- Exact approved Origin succeeds; scheme, host, port, or Origin mismatch fails.
- Old-Origin invite + new-Origin request fails.
- New-Origin invite + old-Origin request fails.
- Old relationship ID + new Origin fails.
- New relationship ID + old Origin fails.
- The WebSocket, pending-call Gateway, and Registry all enforce the same exact Origin.
- No CORS-only or forwarded-header bypass exists.
- Existing canonical-Origin foreground WebSocket and saved-friend authorization remain unchanged.

### Block / revocation

- A block from either participant denies calls on both Origin relationships.
- New-Origin enrollment cannot clear a block or synthesize signed unblock state.
- Missing or conflicting pair-ledger state denies calls.
- Revoking the new relationship leaves the old relationship and its record byte-for-byte unchanged.
- Recreating the new relationship cannot erase a prior friend-pair block.

### Android / a05 integration

- Android Answer handoff remains blocked until the exact live a05 Origin/path and the new relationship authorization are independently verified.
- The one-use claimed invite remains transient; no persistent SharedPreferences invite capability.
- Android opens only the exact allowlisted original HTTPS invite URL through ACTION_VIEW.
- The existing a05 startup parser and explicit browser Accept gesture remain authoritative.
- No auto-accept, WebView bridge, second peer engine, or media permission bypass.
- Physical two-device tests separately verify locked-screen ringing, Answer, Reject, caller cancellation, expiry, and two-way media.

## Explicitly deferred

- No endpoint or Worker implementation.
- No Registry schema or Durable Object migration.
- No Android manifest, Kotlin, Gradle, Firebase, or FCM changes.
- No a05 HTML/JS or Render changes.
- No Cloudflare or Pages deployment.
- No secrets, keys, or endpoint values provisioned.
- No merge or physical-device PASS claim.

## Current decision

**IMPLEMENT NOW:** review this design and derive a separate cryptographic/API implementation contract with canonical serialization and test vectors.

**DEFER:** runtime endpoints, client UI, Android handoff, and deployment until the implementation contract passes review and the exact staging Origin is verified.

**REJECT:** mutating the old relationship, changing shared `PUBLIC_ORIGIN` in place, reusing the old relationship ID, broad CORS, rewriting signed invites, or silently migrating saved friends.

## Evidence boundary

This is a design artifact only. It is not proof of live Registry behavior, live Worker configuration, deployed pair-ledger enforcement, FCM delivery, Android ringing, or WebRTC completion.

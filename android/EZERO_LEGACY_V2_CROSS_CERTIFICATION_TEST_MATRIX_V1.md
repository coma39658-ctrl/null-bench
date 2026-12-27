# E-ZERO Legacy a05 ↔ V2 Cross-Certification Test Matrix V1

Status: STAGING TEST SPECIFICATION ONLY — NOT EXECUTABLE TESTS, NOT IMPLEMENTED, NOT DEPLOYED, NOT PHONE-VERIFIED.

Scope:
- Preserve the legacy a05 saved-friend records, legacy non-extractable identity key, QR identity, block state, and existing WebRTC engine.
- Define the minimum negative and positive test gates before implementing a cross-certification protocol.
- This document does not authorize runtime changes, friend re-pairing, migration, merge, deployment, secrets, or device changes.

## 1. Current implementation boundary

The current a05 legacy identity module stores a non-extractable P-256 key in IndexedDB database `ezero_secure_connect_device_identity_staging_v0_1`, object store `device`, key `current`. The legacy saved-friend records are stored separately in localStorage key `ezero_secure_connect_staging_fingerprints_v0_1`.

The V2 identity module uses a different IndexedDB database/object store/key. V2 Trusted Contacts can derive a server-compatible relationship ID from a V2 transcript, but local save does not itself register the relationship with the server.

The current Friendship Registry `register-v2` route validates V2 transcript and host/guest V2 handshake proofs. It does not validate a legacy a05 signature, does not establish a legacy-to-V2 key mapping, and does not implement unlink/revoke semantics for such a mapping.

Therefore the tests below cannot honestly be run against current production code. They become executable only after a versioned canonical cross-certification payload, dual-signature API, server persistence schema, mapping lookup/revocation endpoints, and error contract are implemented in an isolated staging candidate.

## 2. Required protocol object (proposal; not an API contract yet)

A future versioned statement must bind, at minimum:
- protocol and version;
- unique ceremony ID and cryptographically random nonce;
- issued-at and short expiry;
- exact allowed origin and intended peer identity;
- both participants' legacy fingerprints and V2 fingerprints;
- both participants' legacy public keys and V2 public keys (or exact references whose key ownership is independently verified);
- the V2 transcript digest and server-derived V2 relationship ID;
- explicit per-side consent/approval;
- purpose limited to additive legacy-to-V2 call-delivery linking.

Both devices must sign the exact same canonical byte representation with both their legacy key and V2 key. Server must verify all four signatures (two keys × two participants) against independently bound public keys. Client-supplied relationship IDs or key mappings must never be trusted as authoritative.

Do not place private keys, room IDs, guest tokens, SDP, FCM tokens, or reusable invitation URLs in this statement.

## 3. Positive-path contract tests (must pass)

1. Two real participant fixtures with valid legacy and V2 P-256 keypairs sign the same canonical statement; server verifies all signatures.
2. Server derives relationship ID from the validated V2 transcript itself and returns the same ID to both participants.
3. Server stores an additive mapping from each participant's legacy fingerprint to the exact V2 relationship ID and counterpart; legacy records remain byte-for-byte unchanged.
4. A mapping is eligible for call delivery only when both approvals, both legacy proofs, both V2 proofs, V2 Registry ACTIVE state, and recipient installation binding ACTIVE are present.
5. A repeated identical request is idempotent and does not create a second mapping.
6. Both sides can read the same mapping status without receiving private key material.
7. Explicit unlink/revoke disables the mapping for future call authorization while leaving legacy friend and identity records untouched.

## 4. Mandatory rejection tests

- Missing either participant's consent.
- Missing any one of the four required signatures.
- Invalid signature, wrong algorithm, wrong curve, malformed SPKI, malformed signature encoding.
- Legacy signature verified against a key whose fingerprint differs from the already-saved friend record.
- V2 signature verified against a key that differs from the mutually verified V2 transcript.
- Crossed or swapped participant roles; caller and recipient identities reversed inconsistently.
- Statement digest differs between the two devices.
- Different canonicalization, unknown fields, duplicate fields, unsupported protocol version.
- Expired statement, future issued-at beyond allowed clock skew, reused nonce, reused ceremony ID with changed payload.
- Wrong Origin, wrong peer, wrong relationship ID, or relationship ID not derived by server.
- V2 relationship not ACTIVE, revoked, blocked, or participant not a member.
- Installation binding missing, inactive, revoked, or bound to another identity.
- Replay after unlink/revoke.
- Server timeout/partial write must not leave one-sided ACTIVE mapping.

## 5. Non-mutation and rollback tests

Before and after every success, rejection, timeout, retry, and unlink test, compare:
- exact legacy localStorage friend records and ordering;
- legacy identity IndexedDB record and key identity;
- existing block/unblock state;
- permanent QR identity material;
- existing a05 call/signaling state.

All must remain unchanged. Only a separate, versioned linking metadata record may be added or updated. If the browser cannot prove that this separate write is isolated, abort without writing.

Unlink/revoke must remove eligibility, not delete the legacy friend, legacy key, QR identity, or block state. A failed unlink must fail closed (no new outgoing delivery authorization).

## 6. Call-delivery integration tests (after protocol tests)

- Only the exact linked saved friend may be targeted.
- Changing display name does not change authorization.
- Fingerprint mismatch, blocked friend, revoked mapping, inactive Registry relationship, or inactive installation blocks delivery.
- FCM wake contains only minimal signed wake fields; no room ID, guest token, SDP, private key, FCM token, or reusable URL.
- One-time invitation claim is recipient-installation-bound and replay-resistant.
- Answer hands the short-lived invitation to the existing a05 `openInvite(link)` / consented `accept()` path; no second WebRTC engine or JavaScript bridge is introduced.
- Reject, caller cancel, expiry, failed browser launch, and claim failure stop the native ringtone and leave no active room capability.

## 7. Evidence gates

- Source implementation review: separate result.
- Executable cryptographic contract tests: PASS only when run on the exact implementation commit.
- Worker/Registry deployment and secret configuration: separate evidence.
- FCM provider acceptance: not device delivery proof.
- Locked-screen audible ringtone: real Android device evidence required.
- Answer handoff and two-way audio: real two-phone evidence required.

## 8. Stop conditions

Do not write executable tests against a guessed API or a test-only duplicate implementation. First implement and review the versioned canonical payload, dual-key proof verifier, server-derived mapping persistence, and revocation semantics in a separate staging-only unit. Until then this file is a test specification, not a test result.

# E-ZERO Legacy a05 ↔ V2 Cross-Certification Test Matrix V1

Status: PARTIAL IMPLEMENTATION — Registry verifier and Legacy signing primitive exist in staging source with CI contracts; end-to-end client ceremony/UI is NOT IMPLEMENTED, NOT DEPLOYED, NOT PHONE-VERIFIED.

Scope:
- Preserve the legacy a05 saved-friend records, legacy non-extractable identity key, QR identity, block state, and existing WebRTC engine.
- Define the minimum negative and positive test gates before implementing a cross-certification protocol.
- This document does not authorize runtime changes, friend re-pairing, migration, merge, deployment, secrets, or device changes.

## 1. Current implementation boundary

The current a05 Legacy identity module stores a non-extractable P-256 key in IndexedDB database `ezero_secure_connect_device_identity_staging_v0_1`, object store `device`, key `current`. Legacy saved-friend records remain separately stored in localStorage key `ezero_secure_connect_staging_fingerprints_v0_1`.

The Legacy saved-friend engine already contains an internal `signLegacyCrossCertificationStatement(statement, consentGranted)` primitive. It requires an explicit consent flag plus an active user gesture, validates the connected peer against the saved-friend fingerprint, verifies the persisted Legacy key pair, and checks the local and remote V2 identities against the V2 Trusted Contacts API. It returns the Legacy signature proof. This function is currently internal to the engine and is not exposed through a completed ceremony UI.

The V2 Trusted Contacts module already contains `signLegacyCrossCertificationStatement`, which independently requires explicit user gesture/consent, checks the local V2 identity and the exact trusted remote V2 peer/relationship, and returns the V2 signature portion. The two signing primitives are not by themselves a complete ceremony: the current a05 page does not load the V2 Identity or V2 Trusted Contacts modules, and no a05 UI/DataChannel flow currently gathers both proofs and submits them.

The Friendship Registry staging Worker already implements:
- `POST /v1/relationships/cross-certify` with exact configured Origin enforcement;
- relationship-DO `/cross-certify` validation of the canonical statement, active V2 relationship, participant V2 keys, both Legacy fingerprints, and two proof records;
- verification of each participant's Legacy signature and V2 signature over the same canonical statement;
- additive ACTIVE mapping persistence and exact-statement idempotency; and
- unilateral signed revocation at `POST /v1/relationships/cross-certify/revoke`.

The staging crypto test file exercises valid dual-signature registration, tampered Legacy/V2 signatures, missing proof, wrong/missing Origin, revocation by either participant, and preservation of ordinary V2 authorization. These are source/CI contract tests, not deployment or phone evidence.

Therefore, the cross-certification backend and signing primitives are partially implemented. The missing work is the integrated, two-device consent ceremony, secure exchange of the exact statement and both proof records, a05 page module loading under a reviewed compatibility plan, and end-to-end non-mutation/UI tests. No client should call the Registry with guessed or locally fabricated relationship data.

## 2. Implemented protocol contract (staging source; not an end-to-end client API)

The canonical statement is versioned as `E-ZERO-LEGACY-V2-CROSS-CERTIFICATION-1` and binds:
- protocol/version, exact origin, server-registered V2 relationship ID;
- a cryptographically random nonce and short issued/expiry interval;
- both participants' Legacy fingerprints;
- both participants' V2 fingerprints and exact V2 public SPKI values.

Each participant supplies one proof record binding their Legacy fingerprint and V2 fingerprint to the same statement hash, with both a Legacy signature and a V2 signature. The Registry independently checks the Legacy public-key fingerprint, V2 key against the ACTIVE V2 transcript, and both signatures over identical canonical bytes.

The Registry does not accept a client-supplied relationship ID as authority by itself: the relationship Durable Object must already hold the matching ACTIVE V2 relationship and its transcript. The exact public Origin is checked before forwarding. The mapping is additive and revocable; it does not rewrite Legacy friend or key records.

The contract is not yet an end-to-end UI/API flow. The client must use the existing signing functions and the server's exact registered relationship data, with each participant explicitly approving on their own device. Do not invent an alternate protocol or weaken the verifier.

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

## 8. Remaining stop conditions

- Do not connect the a05 UI until both signing modules, the exact Registry relationship lookup, and the two-device consent/exchange sequence are integrated and reviewed.
- Do not load the V2 modules into the a05 page as an isolated script-tag change: first verify script dependencies, initialization order, same-origin assumptions, CSP, and that no existing a05 control or WebRTC path is changed.
- Do not fabricate or accept a client-only relationship ID. The V2 relationship must already be ACTIVE in the Registry and its server-held transcript must match both devices.
- Do not call the Registry until both devices have independently approved and supplied valid Legacy+V2 proofs for the same canonical statement.
- Keep all integration tests additive and prove exact before/after equality for Legacy friend records, Legacy identity, QR material, block state, and a05 call state.
- Keep merge, deployment, secrets, Render changes, APK installation, and real-device testing as separate approval/evidence gates.
- Until the full ceremony is integrated, this document records a partial implementation and a remaining client integration task; it is not evidence of a completed ceremony or phone verification.

# E-ZERO Attested Enrollment — Security Audit Findings V1

Status: READ-ONLY FINDINGS / DESIGN ONLY / NOT IMPLEMENTED / NO DEPLOYMENT AUTHORIZATION

Base contract SHA: 579ceef1cd0832c5f5c1ec2e4c24d548220f35be

This document records five focused findings against Security API Contract Revision V1. It does not implement or authorize runtime changes.

## 1. Cross-object revocation is not atomic

The Enrollment Authority, FID Registry and Trusted Inbox may be separate Durable Objects or services. A transaction in one Durable Object cannot atomically mutate another object's private storage.

Required correction:
- The authoritative Enrollment Authority transaction changes the device to REVOKED, increments device_epoch, disables the authoritative send gate, invalidates local challenges and writes a durable outbox event.
- Do not claim that this same transaction releases a reservation in another object.
- Outbox consumers perform exact-tuple cleanup idempotently. Delivery remains denied if cleanup is delayed or unavailable.
- Every sender checks authoritative state and epoch immediately before dispatch. If authority cannot be checked, dispatch is denied.
- Already handed-off FCM messages cannot be recalled. On Accept, Android must fetch the exact pending invitation and the server must re-check enrollment status, epoch, expiry, cancellation, sender trust and replay before returning it.

Acceptance: revocation is effective at the authoritative send gate before asynchronous cleanup; duplicate or out-of-order events cannot reactivate or delete a newer binding.

## 2. FID registry HMAC key rotation can split uniqueness

If fid_key is recomputed under a new HMAC key without migration, the same FID can map to two registry keys and defeat uniqueness.

Required correction:
- Keep a dedicated stable registry-index key separate from encryption keys and Worker–Verifier HMAC keys. Store its key_id in registry metadata; never reuse it.
- Rotation is a controlled migration, not an instantaneous key swap. Freeze new reservations for the namespace or route them through one migration coordinator.
- Build and verify a complete new-key index from authoritative committed records; detect collisions and duplicate owners.
- During migration, lookups and reservations consult both old and new indexes under one coordinator and reject ambiguous ownership.
- Switch the namespace active index version only after reconciliation proves every committed record is represented exactly once. Keep the old index read-only for a bounded rollback window, then retire it.
- If dual-index coordination and reconciliation cannot be guaranteed, do not rotate the index key online. Keep the existing key and fail closed if key material is missing.
- Key loss is not repaired by silently creating a new key; restore from controlled backup or suspend FID binding.

Acceptance: concurrent reservations for the same FID across old/new key versions result in exactly one owner, including during restart and retry.

## 3. ECDSA low-S and wire canonicalization are incomplete

P-256 ECDSA can represent the same mathematical signature in high-S and low-S forms. Specifying 64-byte P1363 r||s alone does not remove malleability.

Required correction:
- Accept only exactly 64-byte P1363 signatures for P-256 at HTTP boundaries; reject DER and all other lengths.
- Require 1 <= r < n and 1 <= s <= n/2, where n is the P-256 group order. Reject high-S; do not silently normalize untrusted inbound signatures.
- Signers emit low-S signatures. Android/JCA DER-to-P1363 conversion parses strict DER, validates integer ranges, converts to fixed-width 32-byte r and s, and normalizes signer output to low-S.
- Add cross-platform vectors for low-S acceptance, high-S rejection, zero/out-of-range scalars, malformed/overlong DER, wrong width and transcript tampering.

Acceptance: every platform produces one canonical wire representation and verifiers enforce identical scalar and encoding rules.

## 4. Root approval timestamp semantics are ambiguous

The prior contract includes approved_at in the Root-signed transcript without defining whether it is client-claimed or server-issued.

Required correction:
- Server issues a fresh approval challenge containing approval_nonce, approval_issued_at, approval_expires_at, exact enrollment ID, owner ID, Root fingerprint, verified device fingerprint, package/certificate digest, capability and audience.
- Root signs those exact server-issued fields. Client cannot choose or extend either timestamp.
- After successful verification, server records a separate immutable accepted_at_server using its own clock. This receipt/audit timestamp is not supplied by the client.
- Replace ambiguous approved_at in the signed transcript with approval_issued_at and approval_expires_at.
- Server checks expiry and one-time nonce consumption atomically with the Root approval state transition.

Acceptance: modified client clocks and timestamps cannot extend approval validity or alter server-recorded acceptance time.

## 5. FID deletion, FCM unregister and E-ZERO revocation are different events

Firebase documents that FCM unregister() stops FCM delivery to the current installation registration but does not itself delete the Firebase Installation ID. With auto-initialization enabled, the SDK may register again on a later app launch. Deleting a Firebase Installation can take time across Firebase systems; some services may continue targeting the old FID for a period. Firebase-side deletion alone is not an immediate E-ZERO authorization boundary.

Required correction:
- E-ZERO Root revocation is authoritative and immediate for E-ZERO: mark device revoked and deny every wake dispatch regardless of Firebase state.
- Treat FCM unregister, Firebase Installation deletion and E-ZERO device revocation as three distinct lifecycle operations with separate status fields and audit events.
- If user disables wake delivery but keeps the E-ZERO device enrolled, call FCM unregister and disable auto-initialization as required by selected Android SDK behavior; do not infer that FID was deleted.
- If user requests Firebase installation deletion, invoke Firebase Installations delete separately and monitor SDK lifecycle callback. A replacement FID is a new routing identifier and requires a fresh approved binding challenge; never silently attach it to a revoked enrollment.
- On observed FID rotation, immediately disable dispatch for old binding, require a fresh signed binding challenge for new FID, and activate only after uniqueness reservation, encryption and authoritative commit succeed.
- Even after server-side Firebase deletion, treat queued or delayed FCM messages as untrusted hints. Android Accept must fetch from E-ZERO; E-ZERO authorization remains the final gate.

Acceptance: no old, deleted, unregistered, rotated or revoked FID can bypass current E-ZERO enrollment state or deliver an invitation after revocation.

## 6. Required static audit tests

Static tests must assert:
1. Cross-object revocation is non-atomic and uses authoritative send gate plus idempotent outbox cleanup.
2. FID index-key rotation has a stable dedicated key, dual-index migration, reconciliation and fail-closed behavior.
3. P-256 P1363 signatures require 64 bytes, scalar range checks and low-S rejection.
4. Root approval uses server-issued approval timestamps and a separate server acceptance timestamp; no client-controlled approved_at.
5. FCM unregister, Firebase Installation deletion and E-ZERO revocation are explicitly distinct.
6. A queued FCM hint never authorizes delivery; Accept fetches and re-authorizes the exact invitation.
7. The document remains design-only and does not claim runtime implementation, deployment or a05 changes.

These are document-consistency tests only. They do not prove distributed transaction behavior, cryptographic implementation, Firebase behavior in this app, FCM delivery, Android behavior or real-phone calling.

## 7. Remaining implementation blockers

Implementation remains blocked pending:
- verification of the real Root session issuer and key lifecycle from current source;
- chosen FID registry topology and demonstrated concurrency/recovery behavior;
- chosen KMS/HSM and key custody/rotation/recovery policy;
- chosen verifier hosting and authenticated ingress;
- privacy retention/deletion policy;
- independent cryptographic review and executable cross-platform vectors;
- separate authorization for implementation, secrets, Firebase configuration, Worker integration, service creation, PR, merge or deployment.

## 8. Scope protection

No Android runtime code, Worker, Durable Object, FID, Firebase project, FCM sender, verifier service, KMS key, Render service, domain, Access application, a05 page, active signaling/trusted-inbox Worker, saved friend, fingerprint, STUN/TURN setting, PR, merge or deployment is changed or created by this findings document.

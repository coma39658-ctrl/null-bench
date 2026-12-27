# E-ZERO Legacy-to-V2 Cross-Certification Revocation Contract V1

Status: STAGING CONTRACT — unilateral revocation rule approved. Isolated Registry route and executable tests are now a staging candidate; CI verification pending. Not deployed or phone-verified.

Branch: `ezero-a05-call-delivery-adapter-contract-staging-20261227`
Related: PR #340
Scope: revoke only the additive Legacy-to-V2 cross-certification mapping. This contract does not revoke a V2 friendship, delete a Legacy saved friend, alter QR identity, change block state, or modify the a05 WebRTC engine.

## 1. Safety invariants

- Preserve every existing Legacy saved-friend record, ordering, name, fingerprint, public key, block/unblock record, permanent QR identity, and Legacy private key.
- Preserve the V2 Trusted Contact and its V2 Registry relationship status.
- Revocation changes only the separate `legacyBinding` eligibility state.
- Never infer authority from a display name, QR payload, Legacy fingerprint alone, or a client-supplied relationship ID.
- No automatic key migration, friend reset, data deletion, APK, Worker deployment, secret change, or production change.
- A revocation failure must fail closed for Legacy-to-V2 call-delivery authorization; it must not silently restore an ACTIVE mapping.
- The existing a05 browser call path and ordinary V2 call authorization must not be gated by this Legacy mapping.

## 2. Proposed authority and consent semantics

Approved design rule for the staging candidate; not a deployed behavior:

1. Either participant may revoke the cross-certification mapping unilaterally. A participant is withdrawing their own consent to the additive identity link; the other participant cannot veto withdrawal.
2. The revoker must sign a fresh, canonical, short-lived revocation statement with the V2 identity key already bound to that participant in the ACTIVE Registry transcript.
3. The statement binds protocol/version, exact Registry origin, server-derived relationship ID, existing cross-certification statement hash, revoker V2 fingerprint, random nonce, issued-at, expiry, and a unique revocation ID.
4. The Registry derives the revoker's authority by matching the signing key/fingerprint to one of the two participants in the stored V2 transcript. It must not accept a client-selected participant role.
5. Successful revocation writes a durable tombstone to `legacyBinding` (status `REVOKED`, revocation ID, signer fingerprint, timestamp, and statement hash). It does not delete the mapping evidence or the V2 relationship.
6. Exact retry of the same revocation is idempotent. A different revocation statement after the mapping is already REVOKED returns the existing revoked state or a conflict; it never reactivates the mapping.
7. A later re-link requires a new ceremony ID/nonce, a new short-lived canonical statement, and fresh explicit consent plus both participants' Legacy and V2 signatures. Old proofs and old statement hashes cannot reactivate a revoked mapping.

## 3. Origin and request contract

Candidate public route: `POST /v1/relationships/cross-certify/revoke`.

- Require exact `Origin === env.PUBLIC_ORIGIN`; reject missing, malformed, or different Origin.
- Require POST only, bounded JSON body, exact object keys, supported protocol/version, and no unknown fields.
- Do not add wildcard CORS or accept the a05 Render origin unless a separate origin design is reviewed and configured deliberately.
- Route to the same relationship Durable Object selected by the server-validated relationship ID.
- Internal Durable Object route must not be publicly routable; it is invoked only by the Worker service code.
- Verify ECDSA P-256/SHA-256 over the exact canonical statement bytes using the revoker's V2 public key from the stored ACTIVE transcript.
- Reject replayed nonce/revocation ID with changed payload, expired/future statements, wrong origin, wrong relationship, nonparticipant signer, malformed key/signature, and a statement hash that does not match the currently stored ACTIVE Legacy binding.

## 4. Call-authorization boundary

Do not make `legacyBinding` a global prerequisite for all Registry calls. Existing V2 trusted-contact calls must continue to work under their current V2 relationship authorization rules.

Only the separately identified Legacy saved-friend call-delivery adapter path may require:
- Registry V2 relationship is ACTIVE;
- `legacyBinding.status === ACTIVE`;
- the exact caller and recipient Legacy fingerprints map to the corresponding V2 participants in that binding;
- the requested relationship ID and installation binding match the authenticated recipient;
- the friend is not blocked/revoked under the authoritative friend policy.

The adapter must identify this call path with a versioned, authenticated request contract. A client boolean such as `requireLegacyBinding: true/false` is not sufficient authority. If the request cannot be distinguished securely from ordinary V2 calls, stop and design a separate authorization endpoint rather than weakening the existing endpoint.

When the binding is REVOKED, reject only Legacy-adapter delivery. Do not reject normal V2 calls, delete friends, mutate blocks, or cancel unrelated active media sessions.

## 5. Required tests before implementation is considered complete

### Positive tests
1. Either stored participant can revoke with their own V2 key.
2. Revocation writes a durable REVOKED tombstone and retains the original mapping evidence.
3. Exact retry returns idempotent REVOKED without another state transition.
4. A fresh, fully consented ceremony can create a new mapping after revocation, without changing legacy friend/key/QR/block data.
5. Ordinary V2 call authorization remains unchanged by a Legacy mapping being absent or revoked.
6. A Legacy-adapter delivery request succeeds only while the exact mapping is ACTIVE and caller/recipient mapping is correct.

### Negative tests
- Missing or invalid signature; wrong key, curve, fingerprint, participant, or relationship ID.
- Missing/wrong Origin, non-POST method, oversized body, unknown fields, malformed canonical statement.
- Expired statement, excessive future issued-at, reused nonce/revocation ID with altered content, wrong statement hash.
- Mapping absent, already revoked with a different request, or mapping hash mismatch.
- Client attempts to revoke another relationship or names a signer not in the stored transcript.
- Attempt to reactivate using the old cross-certification statement or old signatures.
- Legacy-adapter delivery with absent/revoked/mismatched mapping is rejected.
- Ordinary V2 calls remain permitted under existing V2 policy when the Legacy mapping is revoked.
- Revocation does not mutate Legacy friend data, Legacy identity key, QR identity, V2 contact, V2 relationship status, or block records.

### Non-mutation assertions
Before and after successful revoke, rejected revoke, timeout, retry, and re-link:
- Legacy friend localStorage records remain byte-for-byte identical.
- Legacy identity IndexedDB record/key remains unchanged.
- Permanent QR identity and V2 identity remain unchanged.
- Existing block/unblock records remain unchanged.
- V2 Trusted Contact and Registry relationship remain ACTIVE unless independently revoked by its own authenticated process.
- Only the separate `legacyBinding` metadata may transition from ACTIVE to REVOKED or be replaced by a newly approved ceremony record.

## 6. Current implementation boundary\n\n- The isolated candidate route is `POST /v1/relationships/cross-certify/revoke`; it verifies the revoker's V2 signature against a participant key in the stored ACTIVE V2 transcript and the participant's ACTIVE/REVOKED cross-certification mapping.\n- Successful revocation writes a `REVOKED` tombstone while retaining the original mapping and relationship record. Exact signed retries are idempotent; a different revocation cannot overwrite the tombstone.\n- This route does not yet gate or authorize any call. The existing `/v1/authorize-call` behavior is intentionally unchanged. The Legacy call-delivery adapter discriminator and its authorization integration remain unimplemented and require separate review.\n- No client UI, client proof orchestration, a05 page module loading, Worker deployment, secret configuration, CORS widening, APK, or phone-data change is included.\n\n## 7. Evidence gates

- This document is a proposal, not an implementation or executable test result.
- Source implementation and executable crypto tests require a separate reviewed change.
- Worker deployment, secret configuration, and origin configuration are independent evidence gates.
- FCM provider acceptance is not device delivery proof.
- Locked-screen audible ringing and Answer-to-a05 two-way media require real Android/two-phone evidence.

## 8. Explicit stop conditions

Do not implement Legacy-adapter call-authorization integration until its authenticated request discriminator is reviewed. Do not change the existing `/v1/authorize-call` behavior globally. The isolated revocation route remains staging-only until CI, code review, and a separate deployment authorization. Do not merge or deploy this staging candidate as a production feature.

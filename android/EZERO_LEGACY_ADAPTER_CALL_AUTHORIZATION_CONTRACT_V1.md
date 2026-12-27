# E-ZERO Legacy Saved-Friend Call Authorization Contract V1

Status: STAGING DESIGN / TEST CONTRACT ONLY — NO LEGACY-ADAPTER AUTHORIZATION ROUTE IMPLEMENTED OR DEPLOYED.

Branch: `ezero-a05-call-delivery-adapter-contract-staging-20261227`
Related: PR #340
Purpose: Define a separate authorization boundary for calls initiated through an already cross-certified a05 Legacy saved friend. This contract does not change the existing V2 authorization route or a05 WebRTC/media code.

## 1. Non-negotiable safety boundaries

- Preserve the verified a05 WebRTC engine, saved friends, permanent QR identity, names, Legacy keys, and block/unblock records.
- Do not create a second WebRTC engine, replace the a05 invite/accept flow, or modify SDP/media handling.
- Do not make `legacyBinding` a prerequisite for ordinary V2 trusted-contact calls.
- Do not add a client boolean such as `requireLegacyBinding`, `legacyMode`, or `isLegacyFriend` as the authorization discriminator.
- Do not accept a display name, QR text, or caller-supplied Legacy fingerprint as proof of a saved-friend relationship.
- Do not widen CORS, change `PUBLIC_ORIGIN`, or expose internal Registry credentials.
- No Worker deployment, secrets change, merge, APK, phone data change, or production change is included.

## 2. Existing behavior that must remain unchanged

The current Registry `POST /v1/authorize-call` path validates the ACTIVE V2 relationship, caller/recipient V2 fingerprints, the signed invite, expiry, and replay state. It does not read `legacyBinding`.

This behavior is intentional:
- Ordinary V2 calls continue under existing V2 policy whether the Legacy mapping is absent, ACTIVE, or REVOKED.
- The existing `/v1/authorize-call` request schema and behavior must not be globally tightened to require Legacy proofs.
- The current public caller gateway and private Coordinator must not silently treat all calls as Legacy-adapter calls.

A dedicated executable regression test is required for both an absent Legacy mapping and a REVOKED mapping. These tests protect the existing V2 route; they do not claim that the Legacy adapter is implemented.

## 3. Proposed separate Legacy-adapter request path

Candidate public gateway path:

`POST /v1/calls/legacy-adapter/pending`

The public gateway must:
- Require exact configured Origin, POST, JSON content type, bounded body, and exact schema.
- Require the versioned protocol `E-ZERO-LEGACY-ADAPTER-CALL-1`.
- Validate the existing V2 signed invite without changing its a05/WebRTC use.
- Require a separate `legacyAdapterProof` envelope signed by the caller's Legacy private key.
- Forward the request only to the private Call Delivery Coordinator.
- Never forward a caller-selected boolean as the security discriminator.

The private Coordinator must independently re-authorize the request immediately before queue admission. It must not trust a prior public-gateway authorization result as sufficient, because revocation may occur between gateway admission and queue creation.

## 4. Proposed Registry authorization contract

Candidate private service-to-service Registry endpoint:

`POST /internal/v1/authorize-legacy-adapter-call`

This is a design proposal, not an existing route.

Transport requirements:
- POST only.
- Reject every request containing an `Origin` header.
- Require a service-to-service Registry secret in a dedicated header, compared in constant time.
- Require bounded JSON and exact object keys.
- Never expose this endpoint through browser CORS or a public route.
- The Coordinator's access to the required Registry secret/service binding is currently UNKNOWN and must be verified before implementation. Do not assume a secret is already configured.

The request must bind all of the following:
- protocol/version and exact Registry origin;
- server-selected relationship ID;
- V2 caller and recipient fingerprints;
- the existing caller-signed V2 invite, including call ID, nonce, mode, issue time and expiry;
- the exact Legacy cross-certification statement hash;
- caller and recipient Legacy fingerprints;
- a fresh short-lived Legacy-adapter statement and its Legacy signature.

Proposed Legacy proof statement fields:
- `protocol`, `version`, `origin`, `relationshipId`;
- `legacyBindingStatementHash`;
- `callerLegacyFingerprint`, `recipientLegacyFingerprint`;
- `callerV2Fingerprint`, `recipientV2Fingerprint`;
- `callId`, `nonce`, `mode`, `issuedAt`, `expiresAt`.

The Registry must independently:
1. Require the V2 Registry relationship to be ACTIVE.
2. Require `legacyBinding.status === "ACTIVE"`.
3. Require the proof's binding statement hash to equal the currently stored mapping hash.
4. Resolve the two Legacy-to-V2 mappings from stored Registry data; do not trust client-supplied mapping objects.
5. Require caller Legacy fingerprint to map to the exact V2 caller in the signed V2 invite, and recipient Legacy fingerprint to map to the exact V2 recipient.
6. Verify the Legacy signature with the caller's stored Legacy public key from the ACTIVE mapping.
7. Verify the V2 signed invite using the existing V2 transcript participant key and require every call field to match.
8. Reject unknown participants, duplicate/crossed mappings, wrong origin/relationship, invalid signatures, expired/future statements, replay, revoked mapping, and mapping-hash mismatch.
9. Record replay state so the same call cannot be admitted once through the Legacy adapter and again through a different authorization mode. Exact retry must be bound to the same authorization protocol and proof digest.

## 5. Block-state prerequisite — implementation blocker

The current Registry authorization record does not establish that the Legacy friend is unblocked. The a05 browser engine has local saved-friend/block behavior, but local browser state alone is not a server-authoritative answer for a locked-screen Android wake.

Therefore:
- Do not implement or enable Legacy-adapter ringing until the authoritative block-state source and its authenticated lookup are defined.
- If the server cannot prove that the exact Legacy relationship is not blocked, Legacy-adapter authorization must fail closed.
- Do not infer an unblocked state from a missing block record, display name, QR payload, or client boolean.
- Block/unblock and Delete remain separate per-friend operations; revoking cross-certification must not mutate them.

## 6. Revocation and race semantics

- Either participant may revoke the cross-certification mapping with their own authenticated V2 identity, as approved.
- Revocation changes only the mapping's eligibility state; it does not delete the Legacy friend, QR identity, keys, V2 contact, V2 relationship, or block records.
- The private Coordinator must check the mapping at queue admission, not rely solely on an earlier check.
- A revocation completed before queue admission must reject the Legacy adapter request.
- An already queued or ringing call requires a separately defined cancellation policy. Do not silently cancel unrelated V2 calls or active a05 media sessions.
- A new cross-certification ceremony must use fresh consent and fresh proofs; old proofs cannot reactivate a revoked mapping.

## 7. Required executable test matrix before implementation

Positive:
1. Exact ACTIVE mapping plus matching V2 invite and caller Legacy signature is authorized.
2. Caller and recipient Legacy-to-V2 mappings must match the exact V2 participants.
3. Coordinator re-checks Registry authorization immediately before queue admission.
4. Exact retry is idempotent only for the same protocol, call ID, nonce and proof digest.

Negative:
1. Missing, malformed, expired, replayed or tampered Legacy proof.
2. Wrong Legacy key, wrong V2 key, unknown signer, nonparticipant, crossed mapping or wrong recipient.
3. Missing/revoked mapping or mismatched mapping statement hash.
4. Wrong/missing Origin, non-POST, oversized body, unknown fields, public access to the private Registry endpoint, missing/wrong service secret.
5. Caller-supplied boolean or client-selected mapping cannot switch an ordinary V2 request into Legacy authorization.
6. A blocked Legacy friend is rejected; unknown block state is also rejected.
7. Revocation between public-gateway validation and Coordinator queue admission is rejected.
8. Legacy-adapter authorization does not change Legacy friend records, QR, keys, V2 relationship, or block records.

Compatibility regression:
1. Ordinary V2 authorization succeeds when no Legacy mapping exists.
2. Ordinary V2 authorization succeeds when `legacyBinding.status === "REVOKED"`.
3. Ordinary V2 authorization continues to use its existing V2 signature, relationship, expiry and replay checks.

## 8. Current evidence and stop conditions

- Existing Registry cross-certification and revocation code is a staging candidate. It is not deployed or phone-verified.
- This document defines a separate Legacy-adapter authorization contract only.
- The two ordinary-V2 compatibility tests are executable regression tests; they do not prove the proposed Legacy-adapter endpoint.
- No Legacy-adapter authorization endpoint, Coordinator integration, block-state service, or real-phone ringing path is implemented by this contract.
- Stop before implementing the adapter route until the authenticated internal request, block-state authority, and queue-admission race behavior are reviewed.

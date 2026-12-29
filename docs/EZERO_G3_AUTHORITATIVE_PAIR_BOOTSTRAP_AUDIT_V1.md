# E-ZERO G3 — Authoritative Pair Bootstrap and Membership Audit V1

Status: **READ-ONLY SOURCE AUDIT / DOCUMENTATION ONLY / NOT IMPLEMENTED / NOT DEPLOYED**
Scope: current Friendship Registry source, binding resolver, Wrangler bindings, PR #355 Pair Coordinator contract, and existing Registry resolver test.
Baseline: frozen a05, existing saved friends, QR, identity keys, Block state, foreground WebRTC, Android, and call delivery remain untouched.

## 1. Decision

**G3 status: PARTIAL — the Registry has an authoritative active-relationship read and participant SPKI lookup, but no Pair Coordinator bootstrap or pair-wide membership authority exists in the inspected source.**

Do not implement Pair Coordinator runtime yet. Do not initialize a new pair as CLEAR from a client assertion or from the presence of an active relationship alone. G4 Legacy Block reconciliation remains a separate hard gate; until it is complete, a newly derived pair must remain UNRECONCILED/deny.

This document records source-level findings and the exact acceptance requirements for a future isolated prototype. It does not authorize runtime changes.

## 2. Inspected source and evidence

Inspected:
- `signaling/ezero-friendship-registry-v1/worker.mjs`, blob `cdfd1d81e033b9c79a1d88ea77f5bf534227bd9e`, on the PR #355 contract branch.
- `signaling/ezero-friendship-registry-v1/wrangler.jsonc`, blob `e83284ae4b9372fe86c19c2f5618fd534227bd9e` is NOT asserted; exact inspected blob is `e83284ae4b9372fe86c19c2f5618fd4980c2bae7`.
- `tests/ezero_friendship_registry_binding_resolve_v1.test.mjs`, blob `b7530b551e58ff92d7ac97f631ab4c57652f7b12`.
- PR #355 `docs/EZERO_ORIGIN_SCOPED_FRIEND_PAIR_COORDINATOR_IMPLEMENTATION_CONTRACT_V1.md`, docs-only contract.

The inspected source is a branch/source artifact. This audit does not verify that these exact bytes are deployed to a live Worker or bound to a live Registry namespace.

## 3. What the current Registry does establish

### 3.1 Active relationship record

The existing Registry uses one `EzeroFriendshipRelationship` Durable Object per `relationshipId`, via the `RELATIONSHIPS` binding. Its `/internal-read` operation:
- loads the stored `relationship` record;
- requires exact relationship ID equality;
- requires `status === "ACTIVE"`;
- requires a transcript with a participant array;
- returns the stored relationship ID, status, transcript Origin, and participant fingerprint/SPKI pairs.

The outer private `POST /internal/v1/relationships/read` route requires the Registry internal secret, rejects a browser Origin header, validates the relationship ID, and reads the relationship DO. This is a useful authoritative source-record primitive.

### 3.2 Participant key binding at V2 registration

The existing `POST /v1/relationships/register-v2` route:
- requires exact request Origin equality with configured `PUBLIC_ORIGIN`;
- requires transcript Origin to equal that configured Origin;
- validates exactly two sorted participants;
- recomputes each participant fingerprint from the submitted SPKI bytes;
- verifies both signed V2 handshake proofs against the transcript participant keys;
- derives the relationship ID from the canonical transcript;
- stores an ACTIVE relationship record, rejecting conflicting prior contents.

This is source evidence that the Registry has a server-verified active relationship record containing a fingerprint-to-SPKI binding. It does not prove a second Origin relationship or Pair Coordinator is implemented.

### 3.3 Private participant resolver

The private `POST /v1/bindings/resolve-participant` route:
- rejects a browser Origin header and requires the internal secret;
- reads the active relationship through the relationship DO;
- optionally requires the record Origin to equal configured `PUBLIC_ORIGIN`;
- selects the requested fingerprint from the stored participant list;
- returns the corresponding stored SPKI only when the participant exists.

The route does not accept a client-supplied SPKI as the answer. This is a useful building block for server-side membership verification.

## 4. What is absent or not proven

| Requirement | Source result |
|---|---|
| Authoritative active source relationship read | PRESENT in inspected Registry source |
| Stored participant fingerprint-to-SPKI binding | PRESENT; V2 registration recomputes fingerprint from SPKI |
| Private resolver checks active relationship and exact participant | PRESENT |
| Registry route that derives the domain-separated Pair ID from both authoritative participants | NOT PRESENT in inspected source |
| Pair DO binding/class or Pair ID namespace | NOT PRESENT in inspected Registry Wrangler config |
| Pair bootstrap/create-if-absent operation | NOT IMPLEMENTED |
| Pair DO membership revalidation on every mutation/read | NOT IMPLEMENTED |
| Multiple allowlisted Origins for the same verified pair | NOT IMPLEMENTED in current single-`PUBLIC_ORIGIN` route model |
| Registry revocation lifecycle for source relationships | NOT ESTABLISHED by the inspected routes; `/internal-read` rejects non-ACTIVE records, but this source inspection found no public/private relationship-revoke route |
| G4 Legacy Block reconciliation before new Pair CLEAR state | NOT IMPLEMENTED by this Registry resolver |
| Live Worker deployment and live Registry record verification | UNKNOWN_NOT_PROVEN |

The current Wrangler config declares only the `RELATIONSHIPS` Durable Object binding/class. It does not declare a Pair Coordinator binding or migration.

## 5. Test-quality boundary

The existing resolver test covers:
- correct private resolver response for an active stored participant;
- missing/wrong internal secret, browser Origin rejection, and malformed request rejection;
- unknown participant, inactive relationship, and missing relationship rejection.

However, the test constructs a JavaScript `Map`-backed fake storage and a no-op `blockConcurrencyWhile`. It uses placeholder SPKI strings in a synthetic record. It does not exercise V2 registration cryptography, a real Cloudflare DO runtime, two-party Pair ID derivation, Pair DO initialization, cross-Origin enrollment, revocation races, or Legacy reconciliation.

Therefore:
- **SOURCE:** Registry primitives present.
- **UNIT TEST:** resolver route behavior covered with a fake DO/storage adapter.
- **REAL LOCAL DO:** not established by this test.
- **PAIR BOOTSTRAP:** not implemented/tested.
- **STAGING WORKER / LIVE REGISTRY:** not verified.
- **PHYSICAL DEVICE:** not applicable to this G3 source audit.

## 6. Required G3 acceptance design before any runtime

A future isolated prototype must meet all of these conditions:

1. Accept a source `relationshipId` only as a lookup selector. Never accept client-supplied Pair ID, participant fingerprints, SPKI, relationship status, or Block state as authoritative.
2. Resolve the relationship through a private Registry service binding using the Registry's internal authentication. No browser Origin header or public route may expose raw SPKI records.
3. Require the Registry response to prove exact relationship ID, ACTIVE status, canonical source Origin, exactly two distinct sorted participants, and their stored SPKI values.
4. Independently recompute each SPKI fingerprint in the trusted server boundary and compare byte-for-byte with the Registry fingerprint. Reject malformed SPKI, malformed fingerprints, duplicate participants, changed keys, and any mismatch.
5. Resolve both participant identities from the same active source relationship. Do not combine one participant from one record and another from an unrelated record unless a separately reviewed cross-Origin consent protocol explicitly authorizes that binding.
6. Derive Pair ID only from the exact PR #355 domain-separated preimage and PR #366 fixed vector. Pair ID is a deterministic object name, not membership proof.
7. Persist the authoritative participant set, source relationship ID, source Origin, SPKI/fingerprint bindings, transcript/record digest, and protocol version in a create-if-absent Pair record. Re-read and compare these immutable bindings on every operation.
8. If a Pair record already exists with different participants, keys, source relationship evidence, or transcript digest, fail closed; never overwrite or silently rebind it.
9. Do not mark the new Pair CLEAR or activate a new Origin relationship until G4 Legacy reconciliation is completed. Missing, stale, revoked, unavailable, or conflicting Legacy evidence leaves the pair UNRECONCILED/deny.
10. Keep the prototype in a separate local-only test package with synthetic identities, no remote bindings, no production secrets, and actual Cloudflare local DO storage/serialization. Do not alter the existing Registry routes, binding, `PUBLIC_ORIGIN`, or deployed services for this test.

## 7. Open design decisions that remain separate

- Exact Registry-owned revocation/status lifecycle and how revocation invalidates bootstrap evidence.
- Whether a pair may be initialized from more than one source relationship; if so, the server-side proof linking both relationships must be specified.
- How Origin allowlist ownership and updates are authenticated without changing shared `PUBLIC_ORIGIN`.
- How pair bootstrap and Legacy reconciliation are serialized so concurrent bootstrap requests cannot create competing initial states.
- How key rotation creates a new identity/pair without inheriting old CLEAR state.

These are not solved by the existing participant resolver and must not be assumed solved.

## 8. Evidence disposition and safe next step

| Claim | Result |
|---|---|
| Existing Registry stores server-verified V2 relationship and participant SPKI binding | **SOURCE: VERIFIED** |
| Private Registry can return an exact active participant's stored SPKI | **SOURCE: VERIFIED** |
| Existing resolver test covers the private lookup contract | **UNIT TEST: VERIFIED, fake storage only** |
| Registry derives and initializes a stable Friend-Pair Coordinator | **NOT IMPLEMENTED** |
| Pair-wide membership is rechecked by an actual Pair DO | **NOT IMPLEMENTED** |
| Revocation and cross-Origin pair bootstrap are fully specified/implemented | **PARTIAL / UNKNOWN_NOT_PROVEN** |
| G4 Legacy reconciliation is satisfied | **NO — separate gate remains open** |
| Live Registry/Worker and physical devices | **UNKNOWN_NOT_PROVEN** |

**IMPLEMENT NOW:** retain this read-only G3 audit and use it to close the authoritative bootstrap contract.

**DEFER:** Pair Coordinator class, Pair DO binding/migration, Registry route changes, cross-Origin bootstrap runtime, call authorization integration, staging deployment, and production deployment.

No merge/deployment, secret/configuration operation, Registry/Worker/Android/a05/QR/FCM/WebRTC/STUN/Render/CORS/`PUBLIC_ORIGIN` change, or existing record mutation is authorized.

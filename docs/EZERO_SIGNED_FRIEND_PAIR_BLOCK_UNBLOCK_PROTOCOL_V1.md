# E-ZERO Signed Friend-Pair Block / Unblock Protocol — Design V1

Status: **PROPOSED SECURITY SPECIFICATION / DOCUMENTATION ONLY / NOT IMPLEMENTED / NOT DEPLOYED**
Parent review: PR #361 (Pair Coordinator pre-implementation safety audit).
Related design: PR #355 (Origin-scoped Friend-Pair Coordinator contract).
Compatibility reference: PR #345 Legacy Block ledger, protocol `E-ZERO-LEGACY-FRIEND-ACCESS-1`.

## 1. Purpose and hard boundaries

Define exact signed event semantics for a future pair-wide Block and Unblock authority. This document resolves only the signed-event portion of PR #361 gate G1/G2 and contributes to G4. It does not claim the remaining Pair Coordinator gates are resolved.

Non-negotiable:
- Preserve frozen a05, existing saved friends, QR identities, keys, local Block records, current foreground WebRTC, and ordinary V2 authorization.
- No current endpoint, Worker, Durable Object, schema, binding, Android app, HTML, FCM, WebRTC, STUN, Render, CORS, `PUBLIC_ORIGIN`, secret, or deployment changes.
- No merge or deployment is authorized.
- Pair-wide Block is a proposed authority for a future separately reviewed protocol. It is not active in the current system.
- Missing, invalid, stale, conflicting, unavailable, or un-reconciled state fails closed for the new Origin-scoped path.
- Block does not promise to terminate an already established WebRTC session. Active-session behavior remains a separate unresolved policy.

## 2. Trusted identity and pair resolution

A client must never choose or initialize a pair by supplying two fingerprints.

Before accepting any event, the future server must:
1. Resolve the active source relationship from the Registry using a server-held relationship reference.
2. Verify that the relationship is ACTIVE and not revoked.
3. Read exactly two participant fingerprints and public-key SPKIs from that authoritative relationship.
4. Recompute each fingerprint from its SPKI and verify the binding.
5. Derive the stable pair ID using PR #355's domain-separated algorithm:
   `SHA256(UTF8("E-ZERO-FRIEND-PAIR-COORDINATOR-V1\\n" + fpA + "\\n" + fpB))`
   where canonical fingerprints are sorted bytewise.
6. Verify that the authenticated signer is one of those exact participants.

The client may identify a source relationship to begin resolution, but may not supply authoritative participant keys, pair ID, membership, current state version, or Block status. Any mismatch, missing relationship, changed key, revoked relationship, or unavailable Registry rejects the operation.

A changed public key is a different identity/pair. Key rotation or identity migration is out of scope and must not silently alias old and new pairs.

## 3. Canonical encoding and signature profile

Protocol identifier: `E-ZERO-FRIEND-PAIR-ACCESS-1`, version `1`.

Canonical statement rules:
- UTF-8 JSON, no BOM.
- Exact property names and exact property sets defined below; reject unknown or missing fields.
- No duplicate JSON keys, non-finite numbers, floats, unsafe integers, or implicit type coercion.
- Strings use Unicode NFC; protocol identifiers and fingerprints are ASCII.
- Canonical serialization is the repository's reviewed deterministic canonical JSON function. Its exact implementation and fixed byte vectors must be added and reviewed before runtime work. Do not assume ordinary `JSON.stringify` is canonical.
- Digest: lowercase hex SHA-256 of the exact canonical UTF-8 bytes.
- Signature: ECDSA P-256 with SHA-256, verified against the SPKI already bound to the signer in the authoritative Registry relationship. Signature wire encoding is exactly 64-byte IEEE-P1363 `r || s`, base64url without padding. Reject DER signatures and all other lengths/encodings.
- Domain separation is provided by the signed `protocol`, `version`, and `purpose` fields; implementations must sign the complete canonical statement, not a subset.

The signing key must be the participant's existing non-exportable identity key. No private-key export, replacement, or new key enrollment is implied.

## 4. Block statement — one participant is sufficient

A Block is unilateral: either verified participant may Block the pair. A valid Block applies to every Origin relationship and every new-call authorization path governed by the future Pair Coordinator.

Exact statement fields (no extras):

| Field | Type / rule |
|---|---|
| `protocol` | Exact string `E-ZERO-FRIEND-PAIR-ACCESS-1` |
| `version` | Integer `1` |
| `purpose` | Exact string `BLOCK` |
| `pairId` | Lowercase 64-character hex; independently recomputed by server |
| `actorFingerprint` | Exact authoritative fingerprint of the signer |
| `sourceOrigin` | Exact canonical HTTPS Origin from which the actor initiated the action; must be allowlisted |
| `sourceRelationshipId` | Active server-resolved source relationship ID; never trusted from client as proof |
| `expectedStateVersion` | Safe integer equal to current Pair Coordinator state version at challenge issuance |
| `nonce` | 32 lowercase hex characters (16 cryptographically random bytes), unique for actor + pair + purpose |
| `issuedAt` | Safe integer Unix milliseconds; within 30 seconds of server time |
| `expiresAt` | Safe integer Unix milliseconds; after server time and no more than 120 seconds after `issuedAt` |

Request proof envelope:
- `statement`: the exact object above.
- `signature`: one signature by `actorFingerprint`.
- No client-supplied public key is accepted as authority.

The Coordinator verifies the signature and all bindings, then serializes the mutation in the Pair DO. The state version must still equal `expectedStateVersion`. If it differs, reject with a stale-state conflict and require a fresh challenge/signature. On acceptance, atomically set `blockState=BLOCKED`, increment `stateVersion` by one, and store the statement digest, actor, accepted time, and event nonce.

A second distinct valid Block while already BLOCKED may refresh the authoritative Block event and increment `stateVersion` again. This deliberately invalidates any Unblock proof prepared against an older state. An exact retry of the same digest returns the original result without another increment. A different event reusing a consumed nonce is rejected.

If two Block requests race from the same expected version, only the first mutation commits; the other receives stale-state conflict. The pair remains BLOCKED. Retrying requires a fresh challenge. A stale Block must never clear or weaken an existing Block.

## 5. Unblock statement — both participants must sign identical bytes

Unblock is bilateral. Both distinct participants must sign one server-issued, identical canonical statement. Two independently constructed statements, two different digests, one signature, duplicate signer identities, or a signature from a key not bound to the authoritative relationship are insufficient.

The Coordinator first issues an Unblock challenge only while the pair is BLOCKED. The challenge binds the current state version and current Block event digest. The challenge itself is not authorization.

Exact statement fields:

| Field | Type / rule |
|---|---|
| `protocol` | Exact string `E-ZERO-FRIEND-PAIR-ACCESS-1` |
| `version` | Integer `1` |
| `purpose` | Exact string `UNBLOCK` |
| `pairId` | Lowercase 64-character hex; independently recomputed |
| `participantFingerprints` | Exactly two distinct authoritative fingerprints, sorted bytewise |
| `sourceOrigin` | Exact canonical HTTPS Origin where the bilateral ceremony is coordinated; allowlisted |
| `sourceRelationshipId` | Active server-resolved relationship used for the ceremony |
| `expectedStateVersion` | Exact current Pair Coordinator state version |
| `blockedEventDigest` | SHA-256 digest of the current accepted Block event |
| `nonce` | 32 lowercase hex characters, unique for pair + purpose + challenge |
| `issuedAt` | Safe integer Unix milliseconds; within 30 seconds of server time |
| `expiresAt` | Safe integer Unix milliseconds; after server time and no more than 120 seconds after `issuedAt` |

Each participant signs the exact same canonical bytes. The proof set contains exactly two entries:
- `signerFingerprint`
- `signature`

The server requires exactly one valid proof for each of the two authoritative fingerprints. It verifies both signatures against the corresponding Registry-held SPKIs and verifies that both proof entries reference the same statement digest. Proof ordering is normalized by fingerprint before storage; duplicates and unknown signers are rejected.

Commit rule: inside the Pair DO's serialized critical section and one storage transaction, re-read the current state and require all of:
- state is still `BLOCKED`;
- current `stateVersion` equals `expectedStateVersion`;
- current Block event digest equals `blockedEventDigest`;
- both distinct signatures are valid and fresh;
- challenge nonce is unused and unexpired;
- authoritative participant keys and source relationship are unchanged and valid.

On success, atomically set `blockState=CLEAR`, increment `stateVersion` by one, and persist the exact Unblock statement digest, both signer fingerprints, signatures' verification result metadata, nonce, and accepted time.

A Block accepted after challenge issuance changes the state version and/or Block digest, so the old Unblock proof is rejected. If Unblock commits first, a subsequent valid Block commits against the new state version and sets BLOCKED again. The Pair DO serialization order is the linearization order; no cross-DO transaction is assumed.

## 6. Time, replay, idempotency, and retention

- Server time is authoritative. Client clocks are not authoritative.
- Signature freshness: absolute difference between `issuedAt` and server receipt time must be at most 30,000 ms.
- Statement lifetime: `expiresAt > now`, `expiresAt > issuedAt`, and `expiresAt - issuedAt <= 120,000 ms`.
- The 30-second signature-freshness window and 120-second maximum statement lifetime are separate limits.
- Nonces are cryptographically random and unique in their defined scope. Reuse with a different digest is always rejected.
- Exact retry of the same accepted digest is idempotent and returns the original outcome. Same nonce with changed bytes is a conflict.
- Stale expected state version is never silently rebased. The client must obtain a new challenge and collect new signatures.
- Replay/idempotency records must be retained for at least the maximum statement lifetime + freshness window + bounded retry horizon. The retry horizon and maximum storage budget must be chosen explicitly in the storage/retention review; exhaustion fails closed.
- Compaction must never remove the current Block event, current state version, or tombstone needed to reject replay. Exact retention/compaction limits remain a runtime design gate.

## 7. State machine and call authorization effect

Only two effective pair states exist for this protocol: `CLEAR` and `BLOCKED`. Unknown, corrupt, absent, stale, unavailable, or unreconciled is not CLEAR; it is deny.

| Current state | Valid event | Result |
|---|---|---|
| CLEAR | valid unilateral Block | BLOCKED; state version +1 |
| BLOCKED | exact retry of accepted Block | unchanged; idempotent |
| BLOCKED | new valid Block | BLOCKED; state version +1; prior Unblock challenges stale |
| BLOCKED | valid bilateral Unblock for current version/digest | CLEAR; state version +1 |
| CLEAR | Unblock | reject; no state change |
| any | invalid signature, replay, stale version, key mismatch, outage | reject / deny |
| any | missing or conflicting legacy reconciliation | not eligible for activation |

For a future integrated call path, each authorization boundary must obtain a fresh authoritative pair-state decision at the boundary or consume a durable authorization token whose semantics explicitly fence later Block events. An earlier Gateway check alone is insufficient because Block can occur after enqueue and before Queue Claim or final Answer.

A pair state of BLOCKED or UNKNOWN denies:
- new Origin-scoped relationship activation;
- new call authorization;
- pending queue claim;
- final Answer authorization, once a trusted server-side Answer boundary is identified.

This specification does not claim those integrations currently exist. Existing ordinary a05/V2 call authorization remains unchanged until a separate reviewed and explicitly approved integration.

## 8. Compatibility with PR #345 Legacy ledger

PR #345's `E-ZERO-LEGACY-FRIEND-ACCESS-1` is a separate existing source candidate. It stores directed per-actor Legacy pair states, each signed by the actor's V2 identity and protected by a per-actor monotonic sequence. It requires both participants to have explicit `blocked:false` states before its Legacy call authorization succeeds; either `blocked:true` denies. It is not the same wire protocol as this proposed pair-wide protocol.

Rules:
1. Do not rewrite, delete, reset, or automatically reinterpret PR #345 records.
2. Do not treat two old `blocked:false` records as a bilateral signature over the new Unblock transcript. They are evidence for reconciliation only, not new-protocol Unblock proof.
3. Do not treat an absent old record as an explicit clear state.
4. Before activating a new Origin relationship for a pair with Legacy history, obtain authoritative old-state evidence for both directions from the stable Legacy pair ledger and verify current Legacy↔V2 key mappings.
5. If either verified old direction is `blocked:true`, initialize the new pair state as BLOCKED. Clearing it later requires the new protocol's fresh two-signature Unblock.
6. If both directions are verified `blocked:false`, a separately versioned two-party reconciliation statement may establish the initial CLEAR state. Both participants must sign the exact same reconciliation transcript, which binds pair ID, both old record digests/sequences, both Legacy↔V2 mappings, source relationship evidence, and the new protocol version.
7. If either direction is missing, stale, relationship/hash-mismatched, key-mismatched, revoked, or unreadable, the pair is UNRECONCILED and the new Origin path remains denied. Do not silently carry a prior CLEAR state across a changed key or uncertain mapping.
8. A legacy record tied to a prior V2 relationship ID or cross-certification statement hash is not silently rebound to a recreated relationship. Any rebinding requires an explicit, separately reviewed proof of the same two identities and both parties' consent.

The existing PR #345 tests include source-text checks and fake in-memory storage. They do not prove live Durable Object concurrency, multi-instance behavior, or crash recovery. This document makes no stronger claim.

## 9. Origin and privacy constraints

- `sourceOrigin` is a canonical HTTPS Origin exactly equal to a separately configured allowlist entry. Reject HTTP, paths, query, fragment, userinfo, explicit ports, whitespace, trailing slash, trailing dot, IP literals, suffix matches, sibling origins, forwarded-Origin, and Origin rewriting.
- Origin allowlist ownership, review, rotation, removal, and rollback are still unresolved in PR #361; this document does not resolve those lifecycle controls.
- Do not change shared `PUBLIC_ORIGIN`; do not widen CORS.
- Do not put room IDs, guest tokens, reusable invites, SDP, ICE, FCM tokens, private keys, or secrets into Block/Unblock statements or logs.
- Logs and diagnostics expose only opaque event IDs/digests, state version, result code, and timestamps; never signatures, key material, call capabilities, or secret values.

## 10. Required deterministic vectors and local runtime tests

Before runtime implementation, add independent fixed test vectors for:
- canonical Block bytes, digest, and valid signature;
- canonical Unblock bytes, digest, and two distinct valid signatures;
- unknown/missing/extra fields and duplicate JSON keys;
- Unicode normalization and noncanonical serialization;
- wrong key, altered pair ID, altered Origin, altered source relationship, participant substitution;
- malformed base64url, padded base64url, DER signature, wrong signature length;
- stale/future issue time, expired statement, >120-second lifetime;
- duplicate nonce, same nonce/different digest, exact idempotent retry;
- Block vs Finalize race; Block vs Unblock challenge/commit race; Unblock then new Block;
- two concurrent Block requests at the same expected state version;
- DO eviction/reconstruction and storage transaction failure;
- legacy state both-clear, either-blocked, missing, stale, mismatched, revoked, and unavailable;
- unrelated pair isolation and fail-closed coordinator outage.

The future test harness must use the actual pinned Cloudflare-compatible local Durable Object runtime and real storage transaction APIs. A Map mock or source-text assertion is insufficient for serialization/recovery claims. Local emulator tests remain local evidence only, not deployed Worker or phone proof.

## 11. Remaining PR #361 gates — explicitly NOT resolved here

This specification does not close:
- G3 authoritative pair bootstrap implementation and evidence;
- G4 actual old-state reconciliation protocol implementation, evidence collection, and migration behavior;
- G5 complete call-authorizer inventory and Queue Claim/final Answer trusted-boundary integration;
- G6 active established-call semantics;
- G7 full Pair DO schema, transaction/retention/compaction/recovery acceptance criteria;
- G8 Origin allowlist ownership and lifecycle;
- G9 duplicate Gateway/Coordinator authorization and one-use invite/replay policy.

It also does not resolve the separate 30-second vs 120-second branch ancestry mismatch recorded in PR #359.

## 12. Acceptance and evidence labels

This artifact is a proposed design only.

| Evidence layer | Status |
|---|---|
| Source: specification text added | DOCUMENTED |
| Source: implementation | NOT IMPLEMENTED |
| Local DO harness: Block/Unblock protocol | NOT RUN |
| CI: canonical vectors / crypto tests | NOT RUN |
| Staging Worker | NOT DEPLOYED |
| Live Registry / pair records | NOT VERIFIED |
| Physical devices / Block UI / calls | NOT VERIFIED |

**Decision:** review this specification against PR #345 and PR #355 before creating protocol helpers or a Pair Coordinator runtime. Keep PR #361 Draft. No merge, deployment, secrets, production changes, or a05 changes are authorized by this document.

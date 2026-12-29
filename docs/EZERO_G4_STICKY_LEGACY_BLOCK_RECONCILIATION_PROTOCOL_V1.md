# E-ZERO G4 — Sticky Legacy Block Reconciliation Protocol Design V1

Status: **PROPOSAL ONLY — DOCUMENTATION — NO RUNTIME — NOT DEPLOYED — NOT PHONE-VERIFIED.**

## 1. Purpose and decision

This document defines the next design gate after the G4 read-only audit (PR #372). It specifies how historical Legacy Block evidence should be inventoried and reconciled into a stable Friend-Pair authority before a new V2 relationship can become callable.

It does not implement a parser, endpoint, Durable Object, migration, database schema, client sync, or call-path integration.

**Decision: G4 remains PARTIAL / BLOCKED FOR RUNTIME.** The current PR #345 source stores directed Legacy access states under a stable Legacy fingerprint pair, but each state is still bound to a particular V2 relationship ID and cross-certification statement hash. New relationship state therefore fails closed until both directions are freshly issued. No automatic historical reconciliation is proven.

## 2. Non-negotiable safety invariants

1. A verified historical `blocked:true` is sticky across V2 relationship recreation, cross-certification renewal, key rotation, Origin-scoped relationship creation, and Pair Coordinator recovery.
2. Missing, stale, conflicting, incomplete, revoked, or unverifiable historical evidence is never converted to `blocked:false`.
3. A historical `blocked:false` is evidence of an old access state only; it is not consent to activate a new relationship or authorize a new identity mapping.
4. A Block may be initiated by either participant. A Block takes effect as a pair-wide deny once its signed evidence is accepted by the authoritative Pair Coordinator.
5. A Block may be cleared only by the current bilateral Unblock ceremony. A directed Legacy `blocked:false` update is not equivalent.
6. An old or delayed Unblock must never clear a newer Block. Unblock must bind the exact current state version and Block digest.
7. Pair membership and key mappings come from Registry-held, server-verified relationship/cross-certification records. Client-supplied fingerprints or relationship IDs are not authority.
8. Pair reconciliation and relationship activation must serialize at the same stable pair authority. There is no "activate first, reconcile later" interval.
9. Revocation of a cross-certification must not erase, downgrade, or clear a previously verified Block.
10. No destructive migration: preserve all local Legacy friend, QR, non-exportable key, V2 friendship, Block/Unblock, and existing call records. No global reset.

## 3. Historical-state inventory — read-only inputs

Before reconciliation, the server must build a non-mutating inventory for the exact canonical pair. Each input is classified independently; no source is silently treated as a complete inventory.

| Evidence source | Required fields/evidence | Authority and treatment |
|---|---|---|
| Legacy Pair DO directed state | actor/target Legacy fingerprints, `blocked`, sequence, statement hash, signature, recorded SPKI, old relationship ID, old binding hash, timestamp | Verify original statement bytes/signature and sequence history. Preserve verified Block. Old clear never grants new consent. |
| Legacy Registry relationship record | old relationship ID, exact Origin/transcript, status, participant SPKIs, Legacy binding statement/hash, mapping participants | Registry is authoritative for what it recorded. Verify the exact old mapping; do not accept client claims. |
| Cross-certification lifecycle | signed statement/hash, participant Legacy↔V2 mapping, activation/revocation evidence and time | Revocation prevents new use of the mapping but does not delete historical Block evidence. |
| New V2 Registry relationship | new relationship ID, exact Origin, two active participants, SPKIs and status | May establish current identity mapping only after server verification and pair membership check. |
| Existing Pair Coordinator record, if any | stable Pair ID, state/version, Block digest, evidence references, challenge/replay records | Pair Coordinator is the serialization authority once implemented; do not infer absent runtime. |
| Existing local a05 saved-friend/Block records | local pair identity and locally recorded Block/Unblock facts, with owner-authenticated export/attestation if supported | Current server coverage is UNKNOWN_NOT_PROVEN. Do not claim this inventory is complete until the client sync path and signatures exist. Never rewrite local records. |
| Pending/active call records | call ID, pair identity, lifecycle status and authorization evidence | Used only for call-path enforcement/revocation semantics. This protocol does not claim Block terminates an already established WebRTC session. |

### Inventory outcomes

- **VERIFIED_BLOCK:** at least one authentic, correctly mapped, historically valid signed Block event is verified. Pair state must be BLOCKED.
- **VERIFIED_CLEAR_HISTORY:** all available evidence is verified and no Block exists, but this is not permission to activate or call. New relationship enrollment and current consent are still required.
- **UNKNOWN_OR_INCOMPLETE:** missing source, absent local sync, missing historical SPKI/mapping, unverifiable signature, incomplete sequence, unavailable Registry, or ambiguous pair identity. Pair remains DENY / QUARANTINED.
- **CONFLICT:** contradictory sequence, same-sequence different statement, identity mismatch, invalid signature, inconsistent pair membership, or ambiguous event ordering. Pair remains DENY / QUARANTINED and requires explicit safe resolution; never pick the permissive value.

No inventory outcome may be manufactured from the absence of a row in one database.

## 4. Proposed server-issued reconciliation ceremony

This is a protocol proposal, not a live endpoint contract.

### Phase A — discover and freeze the pair

1. Derive the stable Pair ID from the canonical sorted pair fingerprints using the exact PR #355 Pair ID byte grammar. Do not use a client-supplied Pair ID as authority.
2. Resolve both participants and their current/previous relationship mappings from Registry-held records.
3. Acquire the pair-level serialization boundary before reading evidence or changing relationship activation state.
4. Read the historical inventory without mutation and produce a deterministic evidence manifest. The manifest records evidence source identifiers, hashes, classification, and missing-source reasons; it must not contain private keys or reusable call capabilities.
5. If the inventory is UNKNOWN or CONFLICT, keep the pair DENY / QUARANTINED. Do not create a callable relationship.

### Phase B — establish sticky state

6. If any verified historical Block exists, create or retain a pair-level sticky Block tombstone independent of any one V2 relationship ID or cross-certification statement hash.
7. The tombstone binds the stable Pair ID, monotonic pair state version, canonical Block event digest, actor identity, verified historical key/mapping evidence references, and reconciliation manifest digest.
8. A new relationship may be recorded as pending, but it must not become callable while the pair is BLOCKED or QUARANTINED.
9. If historical evidence is VERIFIED_CLEAR_HISTORY, initialize a non-callable pending pair state. Require fresh current relationship enrollment and consent before activation. Do not convert old clear records into current `blocked:false` authorization.
10. If a previously revoked mapping was the only route to verify the old Block, retain the historical proof and deny. Revocation must not erase the proof or make the pair clear.

### Phase C — fresh bilateral Unblock, only if needed

11. If and only if the pair is BLOCKED, the server issues a one-use Unblock challenge over the exact current pair state. The challenge binds:
   - protocol/version and purpose;
   - stable Pair ID;
   - the two participants in canonical order;
   - each participant's authoritative current source Origin and active source relationship ID;
   - the coordination Origin (relay only);
   - current pair state version;
   - exact current Block event digest;
   - unique nonce and issue/expiry times.
12. Each participant signs the identical canonical transcript using their own non-exportable key at their own approved source Origin. The coordination Origin only relays the challenge and proofs; it cannot replace either participant's source Origin.
13. Require both signatures, current Registry SPKI matches, unchanged relationship/mapping state, exact Origin binding, unused nonce, and the defined freshness/expiry windows.
14. Commit Unblock atomically at the Pair Coordinator only if the state version and Block digest still match. Increment the state version and consume the challenge nonce in the same serialized operation.
15. If a new Block arrives before commit, the expected state version/digest no longer matches; reject the stale Unblock. The new Block remains active.
16. A one-sided `blocked:false`, old Legacy clear statement, old challenge, or replayed signature never clears a sticky Block.

The exact canonical field list and byte-level transcript must be reconciled with PR #362/#364 and PR #365 before code is written. This document does not supersede those normative specifications.

## 5. Atomicity and call-path requirements

A single pair-level authority must serialize:
- historical evidence reconciliation;
- pair Block and bilateral Unblock;
- new relationship activation;
- Legacy cross-certification renewal/revocation effects;
- caller Pending Gateway authorization;
- private Call Delivery Coordinator authorization;
- queue claim;
- final Android Answer authorization.

Every boundary must re-check the authoritative pair state or use a single-use authorization artifact whose issuance is serialized against the pair state. The current source audit found relationship-scoped authorization in the Registry, duplicate relationship checks in Gateway and private Coordinator, no Pair Coordinator runtime, no pair check at Queue Claim, and no proven server-side pair check at final Android Answer.

A Block racing with any call transition must win or cause the transition to fail closed. A check performed only at invite creation is insufficient.

This protocol does **not** assert that Block automatically terminates an already established WebRTC call. Active-call termination semantics remain a separate explicit design gate.

## 6. Required deterministic test matrix

Before runtime implementation, an isolated Cloudflare Durable Object harness must test:

1. Historical verified Block + new relationship => still BLOCKED.
2. Historical verified Block + cross-certification renewal => still BLOCKED.
3. Historical verified Block + V2 key rotation => still BLOCKED.
4. Historical verified Block + revoked old cross-certification => still BLOCKED.
5. Historical clear only + new relationship => PENDING / not callable until fresh consent.
6. Missing local Block inventory => UNKNOWN / DENY, not clear.
7. Missing historical SPKI or incomplete event chain => UNKNOWN / DENY.
8. Conflicting directed Block states => CONFLICT / DENY.
9. Same sequence with different statement hash => CONFLICT / DENY.
10. Lower sequence replay => reject.
11. Exact idempotent replay => idempotent with no state regression.
12. One-sided Unblock => reject.
13. Unblock signed against old relationship/Origin/key mapping => reject.
14. Unblock with stale pair version or Block digest => reject.
15. New Block racing with Unblock => Block remains active.
16. Reconciliation racing with relationship activation => no callable gap.
17. Block racing with Pending Gateway => deny.
18. Block racing with private Coordinator => deny.
19. Block racing with Queue Claim => deny.
20. Block racing with final Answer => deny.
21. Pair DO eviction/reconstruction => tombstone and version persist.
22. Duplicate/reordered retries => no state regression.
23. Pair Coordinator outage => fail closed.
24. Unrelated friend pair => no state change.
25. Ordinary V2 call authorization => unchanged unless the same pair is explicitly subject to the pair policy.
26. Local Legacy friend, QR, keys, Block records and existing call state => byte-for-byte unchanged by server-side reconciliation.

Tests must use real local Cloudflare DO storage/serialization and deterministic concurrency barriers. A Map mock or source-text assertion alone is not sufficient. Keep the harness isolated with `remoteBindings:false`, synthetic keys, no secrets, no service bindings and no deployment.

## 7. Evidence status

| Layer | Status | What it proves |
|---|---|---|
| PR #345 Legacy Pair source | PARTIAL | Stable pair-keyed storage; states remain relationship/binding-bound. |
| PR #345 tests | PARTIAL | Synthetic reissue/fail-closed cases; not complete migration proof. |
| PR #360 local DO harness | NOT COVERED | Tests Queue DO, not Legacy Pair DO or reconciliation. |
| PR #369 harness design | DESIGN ONLY | Defines local harness approach; no Pair runtime test yet. |
| PR #372 G4 audit | DOCUMENTED | Records the stale-state and local-sync gaps. |
| This PR | DESIGN ONLY | Defines inventory classifications and sticky reconciliation proposal. |
| Hosted Worker / DO | UNKNOWN_NOT_PROVEN | No hosted deployment evidence. |
| Physical Android / locked-screen call | UNKNOWN_NOT_PROVEN | No phone evidence added. |

## 8. Scope and decision

**IMPLEMENT NOW:** no runtime changes. Review this protocol against PR #362, #364, #365 and the exact PR #355 Pair ID grammar; then translate the accepted invariants into deterministic local DO tests.

**DEFER:** Pair Coordinator runtime, Registry migration, local a05 Block synchronization, Gateway/Coordinator/Queue/Answer integration, deployment and physical device tests.

**REJECT:** stale-state-to-clear fallback; unilateral Unblock; client-supplied pair membership; activation before reconciliation; deleting/re-writing local Legacy records; wildcard CORS or shared Origin changes; broad reset; any change to a05 QR/WebRTC/STUN or existing working foreground call path.

No merge, deployment, secret, settings, CORS, Origin, Render, Android, a05, QR, FCM, WebRTC or STUN action is authorized by this design document.


## 9. Normative bilateral Unblock compatibility addendum (PR #364 / #365)

This section narrows Phase C above. It is a compatibility requirement, not an implementation and does not supersede the normative protocol documents.

### 9.1 Exact Unblock statement shape

The new-protocol Unblock statement must use the exact PR #365 field set:

- `protocol`
- `version`
- `purpose`
- `pairId`
- `participantSources`
- `coordinationOrigin`
- `expectedStateVersion`
- `blockedEventDigest`
- `nonce`
- `issuedAt`
- `expiresAt`

`participantSources` contains exactly two entries, sorted by the canonical participant fingerprint order. Each entry contains exactly:

- `fingerprint`
- `sourceOrigin`
- `sourceRelationshipId`

Do not add top-level `sourceOrigin`, `sourceRelationshipId`, or `participantFingerprints` fields to this Unblock statement. Do not substitute a single shared Origin for the two participant source Origins.

### 9.2 Origin and signer binding

Each participant signs the identical canonical statement bytes with that participant's existing non-exportable V2 identity key, at that participant's own source Origin. Each proof submission's authenticated HTTP Origin must exactly equal the submitting signer's `sourceOrigin` in the statement.

`coordinationOrigin` is only the separately allowlisted challenge/consent relay. It is not either participant's signing Origin and cannot stand in for one. The server must resolve participant membership, active source relationships, and verification SPKI from authoritative Registry records; client-supplied values are not authority. No cross-Origin IndexedDB access, key export, wildcard CORS, shared `PUBLIC_ORIGIN`, or forwarding that changes the authenticated Origin may be assumed.

The proof array must contain exactly two entries, sorted by `signerFingerprint`; each entry has exactly `signerFingerprint` and `signature`. There must be exactly one valid proof for each authoritative participant, and both proofs must cover the identical canonical Unblock statement bytes and digest. Use the PR #362 signature profile without alteration: ECDSA P-256 with SHA-256, exactly 64-byte IEEE-P1363 `r || s`, base64url without padding, verified against the Registry-held participant SPKI. Reject missing, extra, duplicate, unknown, wrong-key, malformed, or differently ordered proof entries.

### 9.3 Canonical bytes and validation order

Before signature verification, the implementation must apply the PR #364 boundary in this order: strict UTF-8 decoding (reject invalid sequences and BOM); duplicate raw JSON key rejection before ordinary parsing; exact schema validation; reject non-NFC strings without normalization; safe-integer-only numeric validation (reject floats, negative zero, unsafe integers, and coercion); then RFC 8785 JCS canonicalization. Both participants sign the same resulting canonical statement bytes. Hash exactly those bytes for the statement digest.

The Pair ID must use the exact PR #355 preimage: UTF-8 bytes for `E-ZERO-FRIEND-PAIR-COORDINATOR-V1\n` + the two canonical uppercase colon-delimited fingerprints sorted by ASCII byte order and separated by one LF byte. The displayed `\n` is one backslash followed by `n` and denotes exactly one LF byte (hex `0A`), not the two literal bytes backslash and `n`. Legacy pair namespace derivation remains a separate domain and must never be reused as the V2 Pair ID.

### 9.4 One coherent server-time window

The server assigns `issuedAt` when creating the immutable challenge. Clients cannot choose or rebase it.

- Both participant signatures must be received within 30,000 ms of `issuedAt`.
- The final serialized Pair Coordinator state commit must also complete within that same 30,000 ms window.
- Both signatures and commit share the same freshness window; the second signature does not restart the clock.
- `expiresAt` is only the outer challenge lifetime and must be later than server time and no more than 120,000 ms after `issuedAt`. It never extends signature or commit freshness.

Required boundary tests: 29,999 ms may pass if all other checks pass; 30,001 ms must fail as stale; 119,999 ms must still fail as stale even if the outer expiry has not elapsed; 120,001 ms must fail as expired and stale. A failed ceremony requires a new server-issued challenge and new signatures over its new immutable bytes.

### 9.5 Atomic commit and stale-Unblock rejection

The Pair Coordinator must, within the same serialized operation, verify both distinct participant signatures against current Registry-held SPKIs, exact per-signer Origin, unchanged active source relationship/key mappings, current `expectedStateVersion`, exact current `blockedEventDigest`, unused nonce, and the 30-second freshness deadline; then consume the nonce and commit the state-version increment and Unblock. If a new Block changes the version or digest before commit, reject the Unblock without clearing or downgrading that Block.

A historical Legacy `blocked:false` record, two old directed false records, one participant's signature, a replay, or a proof from the coordination Origin is never a valid substitute for this bilateral ceremony.

### 9.6 Required harness cases before runtime

The isolated real local Cloudflare DO harness must add cases for: exact field-set acceptance; missing/extra fields; exactly two sorted participant entries; duplicate or unsorted participants; missing participant Origin or relationship ID; top-level forbidden legacy fields; proof submitted from the wrong Origin; coordination Origin used as signer Origin; different bytes signed by the two participants; changed Registry SPKI or relationship between signatures; 29,999/30,001 ms freshness; 119,999/120,001 ms expiry; state-version or Block-digest race; nonce replay; and Block racing the final commit.

These are future acceptance tests. PR #360 currently exercises the Queue DO only; it does not establish Pair Coordinator atomicity, Unblock behavior, or any hosted/phone evidence.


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

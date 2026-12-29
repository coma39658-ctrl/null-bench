# E-ZERO G7 Pair Coordinator Durable Object Schema and Recovery Audit V1

Status: **DOCUMENTATION ONLY / PROPOSED DESIGN / NOT IMPLEMENTED / NOT DEPLOYED**
Related: PR #361 G7 gate; PR #369 local DO harness design; PR #360 Queue DO local runtime harness; PR #362–#368 signed protocol and offline vectors; PR #373 sticky Legacy Block reconciliation.
Baseline: preserve frozen a05 and all existing saved-friend, QR, identity-key, foreground WebRTC, Android and call-delivery behavior.

## 1. Purpose and decision

This document defines the storage, serialization, recovery and retention decisions required before a Pair Coordinator Durable Object (DO) runtime can be implemented.

The inspected repository does not yet contain a Pair Coordinator runtime class, Pair DO namespace/binding, durable schema, or live migration. Every schema below is a proposal, not a description of deployed state.

**G7 status: PARTIAL / BLOCKED FOR RUNTIME.** Required invariants can be specified, but no production-ready storage implementation or end-to-end recovery proof exists.

## 2. Authority and isolation

- Exactly one Pair Coordinator DO identity is derived from the normative PR #355 Pair ID, based only on authoritative Registry-resolved participant fingerprints.
- The DO name is the deterministic Pair ID; callers cannot select an alternate DO name or supply authoritative state.
- All pair transitions (Block, bilateral Unblock, reconciliation, relationship activation/revocation and authorization-version changes) serialize through this pair authority.
- Missing, corrupt, unavailable, partially migrated or unreadable state must never be interpreted as CLEAR.
- Local harnesses use a separate nested Wrangler config, test-only namespace/migration and synthetic identities. No root, staging or production binding is reused.
- Pair Coordinator outage or unknown state at a required authorization boundary means deny/fail closed.

## 3. Proposed durable record model

The runtime design must choose and version an exact schema before implementation. Minimum logical records:

| Record | Required fields / invariant |
|---|---|
| pairState | schemaVersion, pairId, status (UNINITIALIZED, CLEAR, BLOCKED, UNRECONCILED, QUARANTINED), monotonic stateVersion, current blockEventDigest when blocked, updatedAt, authoritative participant fingerprint set. |
| participantBindings | Exactly two authoritative fingerprints and Registry-resolved active source relationship/key bindings; source Origin, relationship ID, key/SPKI digest and revocation/version evidence. Client-asserted replacements are never authority. |
| blockEvents | Immutable accepted Block event digest, signer fingerprint, source Origin/relationship binding, expected and committed versions, nonce digest, issued/expiry timestamps and commit time. Never store private keys or reusable credentials. |
| unblockIntents | Challenge/intent ID, expected current state version and Block digest, exact PR #365 transcript digest, two signer identities/source bindings, expiry and terminal outcome. One signature alone cannot clear Block. |
| reconciliation | Legacy inventory digests, directed states/sequences, old relationship IDs, cross-certification hashes/status, target Pair ID, two-party proof digest and outcome. Old CLEAR is not new consent. |
| relationshipIntents | Immutable origin-enrollment/finalization intent, idempotency-key digest, source/target relationship references, consent transcript digest, phase and outcome. Target relationship cannot become active merely because it was created. |
| replayLedger | Scoped nonce/idempotency digests, operation type, statement digest, committed result/version and expiry/retention class. Exact retry is idempotent; changed bytes under the same key conflict. |
| activeSessions | Separate future subsystem only if separately reviewed. Session identity, pair/version, lifecycle and revocation outcome. G6 is not implemented by the Pair state record alone. |

This is a logical minimum, not an instruction to store all records in one object or persist sensitive raw material. Exact serialization, privacy minimization and record-size limits require a separate implementation review.

## 4. State invariants

1. UNINITIALIZED is not permission. Initialization requires G3 authoritative bootstrap and verified membership.
2. CLEAR is allowed only after authoritative initialization or valid bilateral Unblock committed against the exact current Block version and digest.
3. A valid unilateral Block transitions the pair to BLOCKED at a strictly greater state version.
4. Once BLOCKED, retries, stale Gateway authorization, queued invites, delayed FCM, old cross-certification records or old Unblock proofs cannot restore CLEAR.
5. Missing, corrupt, conflicting or unreadable state means deny/quarantine, never CLEAR.
6. Legacy VERIFIED_BLOCK reconciliation creates a sticky pair-level Block independent of old relationship ID or cross-certification hash. Historical CLEAR is evidence only, not new consent.
7. Unblock is valid only when both authoritative participants sign identical normative bytes under their own source Origins, and the transaction still matches the current version and Block digest.
8. Every state-changing operation is idempotent under an exact request digest; changed requests reusing a nonce/idempotency key are rejected.
9. Unrelated Pair IDs have isolated state.
10. State version never decreases or resets on DO reconstruction, relationship renewal, key rotation or reconciliation.

## 5. Transaction and linearization requirements

The future implementation must identify one explicit linearization point for each transition. Recommended design: a single DO storage transaction validates the expected current state/version and writes all state required for that transition atomically.

- Validate canonical bytes/signatures before mutation; re-check state/version inside the serialized transaction.
- Block atomically writes the new BLOCKED state, immutable Block event reference and replay/idempotency result.
- Unblock atomically verifies current version, current Block digest, both signatures and unused nonce, then writes CLEAR and replay result. A concurrent newer Block makes an older Unblock stale.
- Reconciliation atomically records historical evidence digest and sticky BLOCKED/UNRECONCILED result. Never partially migrate old state.
- Cross-Origin relationship activation uses immutable intent plus two-phase semantics: persist intent, create target relationship idempotently, then commit the exact matching reference in Pair DO. A created target lacking the matching Pair commit remains inactive/unreachable.
- Revoke, Block and finalize serialize against the same pair authority; stale finalize cannot activate after a later Block/revoke.
- Multi-record writes must use the actual Cloudflare DO storage transaction API. Independent put calls are not an atomicity claim.
- Network calls and FCM delivery must not occur inside a storage transaction. Persist an outbox/intent first, deliver idempotently outside the transaction, then record outcome. Provider acceptance is not device acknowledgement.

The precise API and transaction boundaries must be confirmed against the selected Cloudflare compatibility/runtime version before implementation.

## 6. Crash and recovery matrix

| Failure point | Required recovery |
|---|---|
| Before validation completes | No durable mutation; retry starts from authoritative inputs. |
| After validation, before transaction | No durable mutation; request may be retried. |
| During transaction / abort | No partial state; old committed state remains authoritative. |
| After commit, before response | Exact retry returns original committed result; no second version increment. |
| After intent commit, before target creation | Resume only the same immutable intent; infer no new consent. |
| After target creation, before Pair commit | Target remains inactive/unreachable; retry checks exact intent and commits only if proofs and state remain valid. |
| After Pair commit, before response | Exact retry returns committed activation result. |
| DO eviction/reconstruction | Durable storage and replay fencing remain authoritative; memory caches are not authority. |
| Alarm delayed or repeated | Handler is idempotent; duplicate execution cannot clear Block or duplicate a transition. |
| Storage missing/corrupt/unreadable | Deny/quarantine; never initialize CLEAR. |
| Capacity or retention limit reached | Reject safely; preserve current Block and unexpired replay fences. |

No recovery path may default to CLEAR, reconstruct consent from a client request, or accept stale cached state.

## 7. Alarm, retention and compaction

The current Queue DO harness demonstrates local eviction/reconstruction and alarm execution for the Queue class only. It does not establish Pair Coordinator retention policy.

Before Pair runtime, define and test:

- Maximum replay/idempotency retention at least as long as every accepted invite, challenge, cancellation, retry and reconciliation replay window that can refer to it.
- Separate retention classes for immutable Block history, current Block digest, bilateral Unblock proof digests, reconciliation evidence, relationship intents and short-lived challenges.
- No TTL deletion of the current Block tombstone or evidence needed to prevent stale Unblock/replay from restoring CLEAR.
- Compaction may remove expired non-authoritative metadata only after proving no accepted request, retry, relationship intent or challenge can reference it.
- Alarm scheduling is durable and idempotent; correctness cannot depend on an alarm firing exactly once or on process memory.
- Preserve PR #364/#365's distinct 30-second proof freshness and 120-second outer challenge lifetime. This does not resolve PR #359's 30s/120s call-lifecycle ancestry mismatch.
- Storage exhaustion, oversized records, serialization errors and alarm failures deny safely without deleting the latest Block or replay fences.

Exact numeric retention durations and maximum record sizes remain OPEN. Derive them from approved protocol/replay horizons and Cloudflare platform limits, not guesswork.

## 8. Local DO harness acceptance requirements

A future separate tests/pair-coordinator-do-harness/ package must:

- Pin exact direct and transitive dependencies and commit a lockfile; CI uses frozen installation.
- Use the reviewed Cloudflare Vitest plugin/local workerd runtime with remoteBindings false, one isolated test-only DO binding and no remote services/secrets.
- Import the actual Pair Coordinator class under test, not a Map fake, custom mutex or no-op blockConcurrencyWhile.
- Use real DO stubs/storage transactions and deterministic barriers for race tests.
- Test restart/eviction after every durable phase, transaction abort, response loss after commit, duplicate alarms, replay after compaction, storage corruption and capacity exhaustion.
- Assert both action outcomes and durable storage after every race.
- Test two independent Pair IDs concurrently to prove isolation.
- Keep downstream Gateway/Coordinator/Queue/Final Answer tests separate as required by G5; Pair DO-only pass cannot establish call-path enforcement.

The existing PR #360 Queue harness has four local-runtime tests for the Queue class: concurrent one-use Claim, eviction/reconstruction persistence, real alarm handler, and rejection of unauthenticated internal create. Its test Wrangler manifest binds only Queue. This is useful harness precedent, not Pair DO schema/recovery proof. Its audited branch has no committed transitive lockfile.

## 9. G7 open decisions / blockers

| Item | Status | Required before runtime |
|---|---|---|
| Exact schema version and record encoding | OPEN | Normative schema, validation and migration rules |
| State transition/transaction linearization | PARTIAL | Exact atomic transaction API and race semantics |
| Replay/idempotency retention | OPEN | Approved time horizons and safe compaction proof |
| Corruption/restore behavior | PARTIAL | Quarantine/deny recovery and operator evidence model |
| Alarm/outbox lifecycle | OPEN | Durable idempotent delivery/recovery protocol |
| DO size/capacity limits | OPEN | Platform limit review and fail-closed capacity tests |
| Pair identity/bootstrap | BLOCKED by G3 | Authoritative Registry-backed initialization |
| Legacy continuity | BLOCKED by G4 | Sticky Block reconciliation protocol and verified evidence |
| Downstream call enforcement | BLOCKED by G5 | Actual Gateway, Coordinator, Queue Claim and Final Answer suites |
| Active WebRTC teardown | BLOCKED by G6 | Separate verified session/revocation design |
| Origin lifecycle | BLOCKED by G8 | Exact allowlist ownership and revocation semantics |
| Authorization/replay/time lineage | BLOCKED by G9 | One-use authorization and 30s/120s reconciliation |

## 10. Required G7 test cases

Actual local DO runtime tests must cover at minimum:

1. Fresh DO with no authoritative bootstrap is denied, not CLEAR.
2. Atomic Block transition increments version once and persists event digest.
3. Simultaneous Blocks serialize; stale expected version cannot overwrite committed state.
4. Exact Block retry returns same result without another version increment.
5. Same nonce with changed canonical bytes is rejected.
6. Bilateral Unblock commits only against exact current Block digest/version.
7. Block racing Unblock is linearizable; stale Unblock cannot clear newer Block.
8. Eviction/reconstruction preserves BLOCKED and replay fences.
9. Transaction abort leaves no partial Block/Unblock/reconciliation state.
10. Response loss after commit plus exact retry returns original result.
11. Missing/corrupt storage is quarantined/denied, never interpreted as CLEAR.
12. Duplicate/delayed alarms do not mutate current Block or replay state incorrectly.
13. Retention compaction cannot delete active Block tombstones or required replay fences.
14. Capacity exhaustion rejects safely and preserves existing Block state.
15. Relationship intent recovery cannot activate an orphan or stale target relationship.
16. Revoke/Block/finalize races obey serialized order and exact intent binding.
17. Legacy blocked history remains sticky across relationship recreation; old clear does not create new consent.
18. Two unrelated Pair IDs remain isolated under concurrent transitions.
19. Restart after each two-phase activation step resumes only the same immutable intent.
20. No test passes solely through source-text assertions, a Map mock or a fake mutex.

These tests are not implemented by this document.

## 11. Evidence classification

| Layer | Evidence available / possible | Limitation |
|---|---|---|
| SOURCE | G7 design requirements and inspected Queue implementation/harness | No Pair DO implementation or schema exists |
| LOCAL DO HARNESS | PR #360 Queue local runtime: four tests passed in CI | Queue-only; not Pair state, Pair transactions or Block |
| CI | Reproducible Queue harness run | Not hosted Worker, FCM or phone evidence |
| PAIR LOCAL DO HARNESS | Not available | No Pair Coordinator class/test package |
| STAGING WORKER | Not verified | No Pair Coordinator deployment/binding |
| PHYSICAL DEVICE | Not applicable to storage proof; locked-screen calling remains UNKNOWN_NOT_PROVEN | No G7 phone proof |

## 12. Disposition and non-actions

**IMPLEMENT NOW:** retain this G7 schema/recovery audit as documentation and use it to close design decisions before runtime work.

**DEFER:** Pair Coordinator class, production parser/canonicalizer/signature helpers, DO namespace/binding/schema/migration, alarms/outbox, cross-Origin relationship runtime, Gateway/Queue/Answer integration, Android integration and deployment until G3–G9 and protocol/time-lineage blockers are individually closed and reviewed.

**REJECT:** treating Queue DO persistence tests as Pair Coordinator persistence proof; defaulting missing state to CLEAR; independent non-transactional writes as atomic; deleting Block tombstones during compaction; or claiming an alarm/FCM provider acceptance proves device action.

No runtime, Worker route, DO binding/namespace/migration, secrets, CORS, PUBLIC_ORIGIN, Render, Cloudflare deployment, Android, a05, QR, WebRTC, STUN, existing relationship or Block record is changed. No merge or deployment is authorized. PR #369 remains Draft and unmerged.

# E-ZERO Pair Coordinator Harness Design — Compatibility Audit V1

Status: **READ-ONLY DESIGN AUDIT / DOCUMENTATION ONLY / NOT IMPLEMENTED / NOT DEPLOYED**
Target: PR #369, `docs/EZERO_PAIR_COORDINATOR_LOCAL_DO_HARNESS_TEST_DESIGN_V1.md`.
Compared designs/source: PR #345, #355, #361–#368.
Baseline: frozen a05, saved friends, QR, existing keys, foreground WebRTC, Android, call delivery, and existing Block state remain untouched.

## 1. Executive decision

PR #369 is directionally safe as a design-only artifact: it keeps the Pair Coordinator runtime deferred, requires a separate local Cloudflare Durable Object harness, rejects Map/mutex/source-text substitutes, requires synthetic identities, and records that CI/local evidence is not hosted or physical-device proof.

**Disposition: KEEP PR #369 Draft. Do not merge or deploy it yet.**

The design is not yet a complete acceptance specification for the PR #355 Coordinator contract. Before any future Pair DO implementation, clarify the test-layer boundary and add explicit tests for Origin relationship enrollment/finalization, revoke, Legacy reconciliation bindings, and the exact 30s/120s clock boundaries.

This audit creates no runtime code, tests, bindings, migrations, routes, secrets, or deployments.

## 2. Compatibility matrix

| Reference | Required invariant | PR #369 coverage | Audit result |
|---|---|---|---|
| PR #345 | Legacy pair namespace is distinct from V2 Pair ID | §4 and test 6 | ALIGNED |
| PR #345 | Old directed states bind relationship ID, cross-cert statement hash, actor/target, V2 identity, and sequence | Tests 29–32 mention stale relationship/hash and identity | PARTIAL — exact reconciliation transcript inputs need explicit enumeration |
| PR #355 | One authoritative Pair DO serializes enrollment, pair Block state, idempotency, and Origin relationship references | §2, §3, tests 1–6 | PARTIAL — lifecycle tests are underspecified |
| PR #355 | Two-phase activation: immutable finalize intent, idempotent target create-if-absent, then Pair DO commit | Tests 25 and 33–35 | PARTIAL — no explicit step-by-step crash/race assertions |
| PR #355 | Finalize must re-read active source relationship and CLEAR pair state; Block/revoke race is serialized | Tests 19, 25, 33 | PARTIAL — no named finalize-vs-Block/revoke cases |
| PR #362 | BLOCK is unilateral; exact challenge-bound statement and one authoritative signature | Tests 7–12 | ALIGNED AT CONCEPT LEVEL |
| PR #362 + #364 | Server-issued challenge, Registry-held SPKI, signer source Origin, server time | §4, §5, §6 | PARTIAL — challenge issuance and proof verification need explicit end-to-end vector composition |
| PR #364 + #365 | UNBLOCK exact participantSources schema, separate coordinationOrigin, two proofs over identical bytes | §4, tests 13–21, 42–43 | PARTIAL — exact proof envelope cardinality/order and signer-to-Origin binding should be asserted explicitly |
| PR #364 | 30s signature/commit freshness and separate 120s outer expiry | §4 says separate checks | PARTIAL — boundary values are not enumerated |
| PR #366–#368 | Pair ID, synthetic signatures, strict JSON boundary, JCS | §4 | ALIGNED AS INPUT REFERENCES; integrated pipeline test is missing |
| PR #361 | Gates G3–G9 remain hard prerequisites | §3 | ALIGNED |
| PR #359 | 30s/120s branch ancestry mismatch is unresolved | §3, §8 | ALIGNED; do not silently choose a TTL lineage |

## 3. Required design clarifications before a runtime prototype

### C1 — Separate Coordinator tests from call-path integration tests (BLOCKER)

PR #369 §5.F cases 33–39 discuss caller Gateway admission, Queue Claim, final Android Answer, FCM, Reject/Cancel, expiry, and missed-call synchronization. Those are not behaviors that a Pair Coordinator Durable Object alone can prove.

Keep these as a **separate downstream integration acceptance suite**, not as tests counted toward the isolated Pair DO harness result. They require their own actual component/harness evidence after G5 is closed:
- Gateway and private Coordinator tests for authorization-to-admission races;
- Queue DO + Coordinator boundary tests for Block-before-Claim;
- final Answer authority tests for Block-after-Claim;
- Android/device tests for Answer and call lifecycle behavior.

A Pair DO harness may expose deterministic test-only state operations to those suites, but it must not claim that testing the Coordinator alone proves Gateway, Queue Claim, or Android Answer enforcement. A mock of those components is not integration proof.

### C2 — Add explicit PR #355 Origin relationship lifecycle cases (BLOCKER)

The Coordinator contract owns pair enrollment and Origin relationship references, not only Block/Unblock state. Add explicit acceptance cases for:
1. challenge binds authoritative source relationship, source Origin, target Origin, pair ID, nonce, and expiry;
2. one consent proof is insufficient; duplicate signer and altered transcript are rejected;
3. exactly two distinct participants sign identical canonical bytes at their own source Origins;
4. finalize is denied if pair state is BLOCKED, source relationship is revoked, allowlist entry is removed, or either signature/challenge is stale;
5. finalize creates immutable intent, invokes idempotent target create-if-absent, and only then atomically activates the relationship reference in Pair DO;
6. a target relationship created before Pair DO commit remains unreachable/inactive until the exact intent is completed;
7. changed retry under same idempotency key conflicts; exact retry is idempotent;
8. Block racing challenge, consent, and finalize always prevents activation if Block linearizes first;
9. revoke racing finalize and Block is serialized with documented outcomes;
10. restart after every finalize phase recovers only the same immutable intent; no replacement transcript or inferred consent.

These tests must be run against the actual local Pair DO and an explicitly isolated test target-relationship DO. No deployed Registry or production binding is involved.

### C3 — Make Legacy reconciliation transcript inputs exact (BLOCKER)

PR #345 source stores each directed Legacy state in the stable Legacy pair DO, but each state is bound to:
- actor and target Legacy fingerprints;
- actor V2 fingerprint;
- directed sequence and signed state digest;
- V2 relationship ID;
- Legacy cross-certification statement hash.

PR #364 explicitly says stable storage does not equal semantic continuity. Old state may remain stored but be rejected when relationship ID or binding hash changes.

Before any reconciliation implementation, define and test one canonical transcript binding:
- both old directed record digests and sequence numbers;
- both Legacy fingerprints and their authoritative V2 mappings;
- Registry-held V2 SPKI fingerprints/identity binding;
- old and new V2 relationship IDs;
- old and new Legacy↔V2 cross-certification statement hashes;
- new V2 Pair ID, protocol/version, nonce, server issue/expiry times;
- exact outcome rule: either verified old BLOCKED direction => new pair BLOCKED; old CLEAR never silently initializes CLEAR; both participants must sign the exact new reconciliation transcript before CLEAR can be established.

Missing, stale, conflicting, revoked, changed-key, or unavailable evidence must remain UNRECONCILED and deny. Two old `blocked:false` records are not new bilateral Unblock signatures.

### C4 — Explicit clock boundary tests

PR #364 separates 30,000 ms signature/commit freshness from the 120,000 ms outer challenge expiry. Add exact cases:
- 29,999 ms: freshness may pass if all other conditions pass;
- 30,000 ms: specify and test the inclusive/exclusive boundary consistently;
- 30,001 ms: reject as stale even if outer expiry remains open;
- 119,999 ms: reject as stale despite the outer challenge still being open;
- 120,000 ms: specify the expiry boundary;
- 120,001 ms: reject as expired.

Use server-assigned `issuedAt`; no client clock rebasing or signature refresh is permitted. Keep the cancellation-proof freshness clock separate from call TTL. Do not select 30s or 120s call TTL lineage in this audit; PR #359 remains unresolved.

### C5 — Test the complete byte-to-signature pipeline

PR #366–#368 are deliberately separate offline references. A future implementation acceptance suite should test the composed pipeline:
1. raw request bytes -> strict UTF-8/BOM/duplicate-key/NFC/surrogate/integer boundary;
2. exact schema and field-set validation;
3. JCS canonical bytes without Unicode normalization;
4. SHA-256 digest of those exact bytes;
5. P-256/SHA-256 IEEE-P1363 signature verification against Registry-derived SPKI;
6. challenge freshness, Origin, pair membership, state version, nonce/replay, and final transaction.

Include the PR #365 Unblock exact proof-set rules: exactly two entries, sorted by signer fingerprint, one proof per authoritative participant, no duplicate/unknown signer, each proof submission Origin equals that signer's participantSources sourceOrigin, both signatures over identical bytes, and coordinationOrigin used only for relay.

The PR #367 and #368 helpers remain test-only references; they are not production parsers/canonicalizers and must not be imported as a security implementation without separate code review.

## 4. Test harness technical constraints

- Keep the package under `tests/pair-coordinator-do-harness/`, separate from PR #360 Queue harness and all root/deployed Wrangler manifests.
- Pin direct dependencies and commit the lockfile before CI is treated as reproducible.
- Use the Cloudflare local runtime with `remoteBindings: false`, a test-only Wrangler config, no service bindings, no secrets, no remote resources, and no production identifiers.
- Use the actual Pair DO class and storage transaction API. Do not substitute Map storage, a JavaScript mutex, or a no-op `blockConcurrencyWhile`.
- Deterministic races must use explicit barriers and assert both responses plus durable post-race state.
- Crash/eviction tests may claim reconstruction evidence only if the selected local runtime exposes a supported way to evict/reconstruct the object and preserve its durable storage. If it cannot reliably inject a crash at a requested point, mark that case UNSUPPORTED/UNKNOWN_NOT_PROVEN; do not simulate a crash with a mock and call it runtime recovery proof.
- Failure injection must be limited to test-only adapters at documented boundaries and must not alter production behavior.
- Local workerd/Miniflare behavior is LOCAL DO HARNESS evidence only, never hosted Worker or physical-device proof.

## 5. Evidence and disposition

| Item | Status after this audit |
|---|---|
| PR #369 as a safe documentation-only direction | VERIFIED |
| PR #369 complete compatibility with PR #355 lifecycle | PARTIAL |
| Legacy reconciliation exact transcript | NOT SPECIFIED IN FULL |
| Gateway / Queue Claim / final Answer proof inside Pair DO suite | NOT POSSIBLE; separate suites required |
| 30s/120s exact boundaries | PARTIAL |
| PR #366–#368 offline reference vectors | CI PASS per their workflows; not production crypto implementation |
| Pair Coordinator runtime / DO schema / routes | NOT IMPLEMENTED |
| Hosted Worker / live Registry | NOT VERIFIED |
| Locked-screen ringtone / Answer handoff / physical WebRTC | UNKNOWN_NOT_PROVEN |

## 6. Safe next step

Amend the **documentation only** in PR #369 (or add a clearly linked follow-up document) to incorporate C1–C5. Keep PR #369 and this audit Draft. After that, review G3–G9 individually and only then decide whether an isolated Pair DO runtime prototype is justified.

No merge, deployment, secret/configuration change, Queue/Gateway/Registry/Android/a05/QR/WebRTC/STUN/Render change, or existing Legacy/V2 record mutation is authorized by this audit.

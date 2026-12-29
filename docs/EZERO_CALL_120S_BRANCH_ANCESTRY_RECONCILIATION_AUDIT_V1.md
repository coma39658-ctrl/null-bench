# E-ZERO 120-second Call Lifecycle Branch Ancestry Reconciliation Audit V1

**Status:** Read-only branch/source audit; documentation only  
**Date:** 2026-12-29  
**Scope:** PR #353 (120-second lifecycle) compared with the PR #356 lineage. No runtime integration is performed.

## 1. Finding

The 30s/120s mismatch is real in the inspected branch tips, and the two branches have diverged from a shared ancestor. This is not a simple fast-forward or safe whole-branch merge.

GitHub compare result:

- Base: `ezero-pair-block-call-lifecycle-contract-staging-20261228`
- Head: `ezero-call-120s-lifecycle-staging-20261228`
- Status: `diverged`
- PR #356 lineage is 9 commits ahead of the common ancestor.
- PR #353 branch is 17 commits ahead of the common ancestor.
- Merge base: `3b06af47d6bfd0854db20f2d49335b89f3de41f0`.
- PR #356-lineage tip: `a93eb32f0b31691141dd9cf735675119e29cd036`.
- PR #353 tip: `d920ad8033245260b4cff1f2cd271a09863b0103`.

The PR #353 branch includes 13 changed files relative to the PR #356 lineage, including gateway/client changes and tests. Therefore merging the whole PR #353 branch would bring unrelated changes and is not recommended as a narrow TTL repair.

## 2. Exact source mismatch

File: `signaling/cloudflare/src/offline_call_queue_do_v1.mjs`

- PR #356-lineage source inspected in the previous audit: `MAX_PENDING_MS = 30_000`.
- PR #353 source: `MAX_PENDING_MS = 120_000`.

This conflicts with the PR #356 contract wording that the 120-second ceiling is preserved. The contract is not proof that the runtime source actually has that limit.

## 3. Relevant changes in the divergent comparison

The compare reports 13 changed files:

- `.github/workflows/ezero-call-120s-lifecycle-staging-qa.yml` — new lifecycle QA workflow.
- `.github/workflows/ezero-connect-clean-build-qa.yml` — build QA adjustment.
- `js/ezero_call_cancellation_client_v1.js`
- `js/ezero_connect_saved_calls_v1.js`
- `signaling/cloudflare/src/call_cancellation_caller_gateway_v1.js`
- `signaling/cloudflare/src/call_delivery_private_worker_v1.js`
- `signaling/cloudflare/src/call_pending_caller_gateway_v1.js`
- `signaling/cloudflare/src/offline_call_queue_do_v1.mjs`
- `tests/ezero_call_120s_lifecycle_contract_v1.test.mjs` — new.
- `tests/ezero_call_cancellation_caller_gateway_v1.test.mjs`
- `tests/ezero_call_pending_caller_gateway_v1.test.mjs`
- `tests/ezero_offline_call_queue_claim_missed_sync_v1.test.mjs`
- `tests/ezero_private_call_delivery_coordinator_v1.test.mjs`

The queue constant is only one part of the 120-second lifecycle. Gateway/coordinator validations, client timeouts, cancellation freshness, expiry alarms, and tests must be checked together before declaring the end-to-end ceiling consistent.

## 4. Safe reconciliation strategy

**Do not merge PR #353 wholesale into PR #356. Do not cherry-pick blindly.**

Recommended review-only sequence:

1. Keep PR #353 and PR #356 branches unchanged.
2. Fetch exact diffs for all 13 files and classify each change as TTL-critical, test-only, build-only, or unrelated.
3. Trace every TTL constant and boundary across caller gateway, private Coordinator, queue, client timeout, cancellation proof freshness, alarm/expiry, and tests.
4. Confirm which timeout is intended to be 120 seconds and which proof freshness limits intentionally remain shorter (for example, cancellation proof freshness).
5. Prepare a separate isolated reconciliation branch based on the current PR #356 lineage only after the complete diff review.
6. Port only the minimum coherent TTL changes and their tests; preserve all PR #356 docs and all unrelated a05 behavior.
7. Run existing source/unit QA first. Do not call this a real Durable Object concurrency test; the existing queue test uses Map-backed mock storage and a no-op `blockConcurrencyWhile`.
8. Do not claim full 120-second behavior until a real supported DO harness and later staging/device evidence exist.

No merge, deployment, secret change, public Origin/CORS change, Android change, a05 change, QR/WebRTC/ICE/STUN change, or Render change is authorized by this audit.

## 5. Required review questions before any implementation

- Are the 120-second limits applied consistently to caller gateway, private Coordinator, queue, and client?
- Does queue admission reject an expiry beyond the exact allowed TTL?
- Does the queue alarm transition pending calls to MISSED at the expected boundary?
- Are cancellation signatures intentionally limited to 30 seconds, independently of the 120-second call TTL?
- Do duplicate/retry paths preserve the same absolute expiry instead of extending the call?
- Are delayed/offline Claim and reconnect paths denied after absolute expiry?
- Do tests use a controlled clock and cover 119,999 ms, 120,000 ms, and 120,001 ms boundaries?
- Is any user-facing timer or wake window inconsistent with server expiry?

## 6. Evidence classification

- **VERIFIED — Git graph:** branches diverged, merge base and ahead/behind counts recorded above.
- **VERIFIED — Source snapshot:** inspected queue source has 30,000 ms on PR #356 lineage and 120,000 ms on PR #353 branch.
- **UNKNOWN_NOT_PROVEN — End-to-end lifecycle:** not established by this audit.
- **UNKNOWN_NOT_PROVEN — Durable Object concurrency/recovery:** current Map/no-op mock does not prove it.
- **UNKNOWN_NOT_PROVEN — Physical Android ringing:** no phone test performed.

**Decision:** retain the mismatch as an explicit blocker. Continue with a full 13-file read-only diff review before proposing a narrow source reconciliation.

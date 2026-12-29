# E-ZERO Pair-Wide Block: Durable Object Harness Feasibility Audit V1

**Status:** Read-only source audit / documentation only  
**Date:** 2026-12-29  
**Purpose:** Establish whether the current repository can truthfully run the PR #357 race matrix against a real Cloudflare-compatible Durable Object harness.

## 1. Executive finding

**Decision: DO NOT CLAIM CONCURRENCY/RECOVERY PASS YET.**

The repository has useful Node.js unit tests for the call queue and gateways, but the inspected queue test uses a hand-written in-memory Storage class and sets `blockConcurrencyWhile: fn => fn()`. This is a no-op serialization stub, not Cloudflare Durable Object runtime behavior. It does not establish concurrent request serialization, storage transaction semantics, hibernation/restart behavior, or alarm recovery.

The current root `package.json` declares `wrangler` and `esbuild`, but no explicit `@cloudflare/vitest-pool-workers`, Miniflare test harness, or Vitest configuration was found in the inspected package manifest. This audit does not infer that no such tooling exists anywhere in the wider repository; the checked package manifest does not declare it.

## 2. Read-only evidence inspected

### A. Existing queue test

File: `tests/ezero_offline_call_queue_claim_missed_sync_v1.test.mjs`  
Blob SHA: `94e4741b2075ad8e3fd7655c0e3a6a0e7e4f03cf`

Observed:
- Imports the production `EzeroOfflineCallQueue` class.
- Implements a local in-memory `Storage` backed by a JavaScript `Map`.
- Uses `blockConcurrencyWhile: fn => fn()`, which immediately executes the callback and adds no lock/serialization.
- Tests valid claim, reject, expiry/missed-call sync, invalid device proof, and cancellation.
- Does not exercise actual Durable Object runtime scheduling, storage transactions, concurrent requests, or crash recovery.

Classification: **LOCAL NODE TEST / MOCK STORAGE**, not **LOCAL DO RUNTIME HARNESS**.

### B. Queue implementation in the PR #356 base branch

File: `signaling/cloudflare/src/offline_call_queue_do_v1.mjs`  
Blob SHA: `d0e2f26f2971e6950522d7efaec6e1675783ac11`

Observed:
- Wraps request processing in `this.ctx.blockConcurrencyWhile(...)`.
- Stores a single pending call and related challenge/replay/missed-call state in Durable Object storage.
- The `/v1/claim` path validates device proof and replay state, then returns the stored invite.
- No Friend-Pair Coordinator check is present before returning the invite.
- Current base-branch `MAX_PENDING_MS` is **30,000 ms**.

Classification: **SOURCE REVIEW**. No deployed runtime or race proof.

### C. 120-second lifecycle branch comparison

File: `signaling/cloudflare/src/offline_call_queue_do_v1.mjs` on branch `ezero-call-120s-lifecycle-staging-20261228`  
Blob SHA: `bfb56090356f5cc054f5ed9dd7295c702604082a`

Observed:
- The same queue file on the PR #353 120-second branch sets `MAX_PENDING_MS = 120_000`.
- The PR #356 lineage inspected here instead contains `MAX_PENDING_MS = 30_000`.

**Important mismatch:** PR #356's contract says the 120-second ceiling is preserved, but its current base-branch queue source does not contain the PR #353 120-second change. Do not claim the 120-second lifecycle is carried into PR #356 until the branch ancestry/source is reconciled and the exact final queue file is verified. Do not silently copy or merge the 120-second change as part of this audit.

### D. Current dependency manifest

File: root `package.json`  
Blob SHA: `ea9b1026e0ca8fc8cfd9168072787ffc9ae063a3`

Observed declared development dependencies:
- `esbuild`
- `wrangler`

No explicit Vitest, Cloudflare Workers Vitest pool, or Miniflare test dependency appears in this manifest. No dependency was added by this audit.

### E. Gateway tests

Inspected:
- `tests/ezero_call_pending_caller_gateway_v1.test.mjs`
- `tests/ezero_android_call_recipient_gateway_v1.test.mjs`
- `tests/ezero_call_cancellation_caller_gateway_v1.test.mjs`

These tests use fake service bindings and verify request shape, signatures, and fail-closed behavior. They are useful unit tests but do not prove cross-Worker/DO atomicity or a shared pair-level linearization point.

## 3. Harness capability matrix

| Capability | Current evidence | Result |
|---|---|---|
| Node unit test runner | Existing `node:test` tests | PASS — unit-test capability only |
| Queue storage mock | In-memory Map | PASS — mock only |
| DO request serialization | `blockConcurrencyWhile: fn => fn()` | FAIL — no serialization simulation |
| Real Cloudflare-compatible DO runtime | Not declared/proven in inspected manifest | UNKNOWN_NOT_PROVEN |
| Storage transaction behavior | No transaction test in inspected queue test | UNKNOWN_NOT_PROVEN |
| Concurrent Block vs Claim | No pair authority integration; no race test | BLOCKED_NOT_TESTABLE |
| Restart/crash recovery | No real DO lifecycle test | BLOCKED_NOT_TESTABLE |
| Queue Claim pair-state recheck | Absent from inspected queue source | FAIL — source gap |
| 120-second queue TTL on PR #356 lineage | 30-second constant found | FAIL — branch mismatch |

## 4. Safe next technical sequence

1. **Resolve the 30s/120s ancestry mismatch first.** Compare PR #353 and PR #356 merge-base/branch ancestry and identify the intended source branch. Do not change runtime files in this audit.
2. Select a pinned, supported Cloudflare-compatible test runtime and version, with a minimal isolated test configuration. Confirm it can load the existing Queue DO without changing deployed Worker configuration.
3. Create a separate test-only harness branch. Do not add test dependencies to the main/a05 baseline or modify existing production build scripts.
4. Test one queue DO in isolation: real serialization, one-use claim, alarm expiry, restart/recovery, and storage transaction semantics.
5. Only after isolated DO behavior is proven, introduce a test-only fake Pair Coordinator binding and exercise Block-vs-Claim fencing. The fake must model the documented linearization protocol and must not be described as production Pair Coordinator evidence.
6. Test caller gateway and private Coordinator separately with deterministic service-binding fakes; later integration requires the actual pair authority and all call authorizers.
7. Keep final a05 Answer authorization **BLOCKED_NOT_TESTABLE** until the real existing final authorization boundary is identified.
8. No deployment, secret changes, shared PUBLIC_ORIGIN/CORS edits, merge, Android, a05, QR, WebRTC, ICE/STUN, or Render changes without separate review and explicit approval.

## 5. Required acceptance evidence for a real DO harness

- Pinned runtime/tool versions and exact test command.
- Actual Cloudflare-compatible DO execution, not a Map-only storage mock.
- Two or more overlapping requests with controlled barriers proving serialized outcomes.
- Tests for Block-before-Claim and Claim-before-Block, with final Answer recheck modeled separately.
- Restart/recovery after each durable mutation boundary.
- Alarm expiry and idempotent retries.
- Explicit proof that no invite is returned after Block linearizes.
- Captured test output and commit/run identity.
- Separate labels for local harness, CI, staging Worker, and physical phone evidence.

## 6. Safety boundary

This audit adds no runtime code, test dependency, workflow, Worker binding, Durable Object migration, secret, environment variable, deployment, merge, or physical-device action. It does not change the frozen a05 baseline.

**Final decision:** existing tests are valuable Node unit tests, but they are not a Durable Object concurrency/recovery harness. Resolve the 30s/120s branch mismatch before implementing or claiming the next-stage harness.

# E-ZERO G9 Replay Ledger Safety Policy V1

Status: implementation design only; no production/runtime code is changed by this document.

## 1. Verified source defects

The audited Friendship Registry Relationship Durable Object currently:
- stores call replay fences in one `usedCalls` array;
- filters expired entries, then writes `used.slice(-256)`;
- can therefore evict an unexpired callId/nonce fence when more than 256 authorizations occur inside the invite validity window;
- accepts only a 30-second signed invite (`CALL_TTL_MS = 30_000`).

The audited Queue Durable Object currently:
- stores create replay fences in one `createdCalls` array;
- writes `replay.slice(-256)`, silently evicting unexpired fences;
- checks an active `pending` record before looking up the replay fence, so an exact retry while the original call is pending returns `RECIPIENT_BUSY` instead of an idempotent result;
- stores device claim proof nonces in a second capped array with the same silent-eviction risk;
- independently caps missed-call display history at 100. That history cap is not an authorization replay ledger and must remain semantically separate.

The local Cloudflare Vitest/workerd harness reproduced the 256-entry eviction behavior for both Registry and Queue. It also verified the Queue exact-retry response is currently `RECIPIENT_BUSY`.

## 2. Required invariant

**No unexpired replay fence may be silently evicted, overwritten, or forgotten.**

A capacity limit may reject a new operation, but must never weaken replay protection for an earlier operation. Any corrupt, ambiguous, partially migrated, or unavailable ledger state must fail closed.

A replay fence is distinct from:
- pending-call UI state;
- missed-call display history;
- FCM provider delivery status;
- the Queue's one-active-call-per-installation rule.

## 3. Proposed storage model

Use one durable record per security identifier, not a bounded array:

- Registry call fence: `replay:call:<callId>`
- Registry nonce fence: `replay:nonce:<nonce>`
- Queue create fence: `create:call:<callId>`
- Queue create nonce fence: `create:nonce:<nonce>`
- Queue device-proof fence: `device-proof:nonce:<nonce>`

Each record stores only the minimum immutable binding needed to compare a retry safely:
- protocol/version;
- identifier(s);
- canonical signed-invite or create-envelope digest where applicable;
- expiry timestamp;
- creation timestamp;
- terminal/current outcome reference where required for idempotent Queue response.

The callId and nonce indexes must be written atomically in one Durable Object Storage transaction. They must never point to different calls. Existing DO serialization remains in place; a storage transaction is still required so crash/reconstruction cannot leave only one half of the pair.

The exact storage API and SQLite transaction semantics must be validated in the isolated Cloudflare runtime before implementation.

## 4. Capacity and cleanup

- Do not solve the issue by increasing 256 to an arbitrary larger number.
- Define an explicit maximum number of simultaneously unexpired records per DO namespace, based on measured storage and expected request volume.
- At capacity, reject the new operation with a stable retryable capacity error (HTTP 503 or a specifically reviewed 429); do not delete a live fence.
- Cleanup may delete only records whose signed expiry is strictly in the past, with the existing clock-skew policy accounted for.
- Cleanup must be bounded and resumable; a partial cleanup must remain safe.
- Alarm/retry failures must not cause the system to fall back to a capped array or admit calls without a fence.
- A full/corrupt/unavailable ledger blocks new calls; it must not block safe read/cancel/reject paths unnecessarily.

## 5. Legacy array migration

Before using the new key layout:
1. Read the old array record and validate its complete shape, uniqueness and safe expiry values.
2. Copy every still-live entry into the new keyed records in one atomic transaction.
3. Verify callId and nonce indexes agree.
4. Write a versioned migration-complete marker in the same transaction.
5. Only then admit new authorizations/creates.

If any record is malformed, duplicated, conflicting, or cannot be copied atomically, leave the old data intact and fail closed. Never mark migration complete after a partial copy. Do not delete the old array until a later separately reviewed cleanup release.

Previously evicted records cannot be reconstructed. Their exposure is bounded by their signed invite expiry; do not claim migration repairs already-lost fences. Before release, account for the maximum old invite TTL and clock-skew window so pre-migration invites cannot be accepted after the cutover window.

## 6. Queue exact-retry behavior

For `/internal/v1/create`, calculate a stable digest over the validated canonical create envelope. Then:

1. Look up both callId and nonce fences before the active-pending busy check.
2. If neither exists, proceed only if the recipient has no other live pending call and capacity is available.
3. Atomically persist both replay fences and the pending record (and the required history state) before returning success.
4. If both fences exist and match the same callId, nonce, envelope digest, installation, relationship and expiry, return an idempotent response describing the existing outcome. Never recreate or extend the call, reset its expiry, or send a second FCM wake.
5. If only one fence exists, the two fences disagree, or any binding differs, return a replay conflict and fail closed.
6. If the matching call is already CLAIMED, REJECTED, CANCELLED or MISSED, return that terminal state; never resurrect it.
7. If another call is live for the recipient, return `RECIPIENT_BUSY` only after the exact-retry lookup has been completed.

The gateway/private Coordinator must treat this as an idempotent Queue result, not as permission to send a duplicate wake. The FCM side-effect must remain outside the storage transaction and use a separately persisted, idempotent outbox/dispatch state before any retry policy is designed.

## 7. Device proof nonce ledger

Claim/reject and missed-call-sync proof nonces are a separate security namespace. They must receive the same no-live-eviction policy. A consumed challenge nonce remains fenced for at least the challenge's maximum validity plus accepted clock skew. One challenge must not be reusable after a failed or retried HTTP response unless the protocol explicitly provides a safe exact retry response.

Do not merge device-proof nonces into call-create replay records.

## 8. Required local DO regression suite

Use the actual production Registry and Queue Durable Object classes in the isolated local Cloudflare Vitest/workerd runtime. Required cases:

- 255, 256, 257 and 512 unexpired Registry authorizations: no live fence disappears; new work fails closed at capacity.
- Same cases for Queue create fences and device-proof nonces.
- Exact retry at active pending state returns the same call outcome without creating a second pending record.
- Exact retry after CLAIMED, REJECTED, CANCELLED, MISSED and expiry never resurrects or extends the call.
- Same callId/different nonce; same nonce/different callId; same IDs/different digest; partial index; corrupt record all reject.
- Concurrent exact retries produce one stored call and one logical outcome.
- Crash between validation and commit, commit response loss, DO eviction/reconstruction and alarm retry preserve both indexes.
- Migration from valid, expired, duplicated, malformed and partially written legacy arrays.
- Capacity reached: old live records remain verifiable; new call rejected.
- Cleanup removes expired records only and is idempotent.
- No external Worker binding, FCM secret, deployment, or production data in this suite.

## 9. Timing compatibility gate

The current Registry and Queue accept only 30 seconds. PR #353's 120-second path is not end-to-end: both Registry and Queue still reject a 120-second invite in this audited source lineage.

Do not change TTL in this replay-ledger work. First finish replay safety and retry semantics at the current 30-second limit. A later separate change must reconcile every signed invite validator, Gateway, Coordinator, Queue, browser client and Android ringtone lifetime, with explicit 29,999/30,000/30,001 and 119,999/120,000/120,001 boundary tests. Cancellation proof freshness remains a separate 30-second rule.

## 10. Evidence and release gates

- SOURCE: current array cap and retry ordering are verified in source.
- LOCAL DO: the harness reproduces the two 256-entry eviction defects and Queue busy response.
- CI: run 52551897209 passed 10/10 tests on the corrected harness commit.
- STAGING Worker: UNKNOWN_NOT_PROVEN.
- Physical Android: UNKNOWN_NOT_PROVEN.
- Production integration: BLOCKED until implementation, lockfile, review, migration tests, and all relevant downstream idempotency behavior pass.

This design does not authorize merge, deployment, secrets, environment changes, CORS/PUBLIC_ORIGIN changes, Pair Coordinator work, a05/Android/QR/WebRTC/STUN changes, or Render changes.

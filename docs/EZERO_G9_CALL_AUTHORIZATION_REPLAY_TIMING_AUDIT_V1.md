# E-ZERO G9 Call Authorization, Replay, and Timing Audit V1

Status: DOCUMENTATION ONLY / READ-ONLY SOURCE AUDIT / PROPOSED DESIGN / NOT DEPLOYED

Related: PR #353 120-second lifecycle; PR #359 branch ancestry audit; PR #360 Queue DO local harness; PR #361 G3–G9 pre-implementation audit; PR #369 Pair Coordinator local DO harness design. Preserve frozen a05, saved-friend records, QR, identity keys, foreground WebRTC, and existing call behavior.

## 1. Decision

G9: PARTIAL / BLOCKED FOR RUNTIME.

The inspected source has two material unresolved issues:

1. The 120-second lifecycle in PR #353 is not end-to-end consistent with the Friendship Registry. The PR #353 caller Gateway, private Coordinator, and Queue accept up to 120,000 ms, but the Registry Worker remains at 30,000 ms and rejects a 120-second invite. The existing browser saved-call client also remains at 30,000 ms on the inspected Android-answer branch.
2. Replay protection is bounded by fixed 256-entry arrays in the Registry and Queue. Each path filters expired entries, then truncates to the newest 256. Under more than 256 relevant events during the retention window, an unexpired replay fence can be evicted. The browser's in-memory duplicate set also clears wholesale above 256 and is not a durable security boundary.

The Gateway and private Coordinator both call the Registry authorization endpoint. The second call is deliberately accepted only for an exact retry of the same callId, nonce, and signed-invite digest. This supports transient dependency retries, but it is not a Pair-wide authorization lease and does not bind authorization to a Pair state version. Pair Block enforcement at Queue Claim and final Answer remains a separate G5 integration blocker.

No runtime change is authorized by this audit.

## 2. Exact source inspected

Frozen-source candidate branch: `ezero-a05-android-answer-handoff-contract-staging-20261228`

- `signaling/ezero-friendship-registry-v1/worker.mjs` — blob `cdfd1d81e033b9c79a1d88ea77f5bf534227bd9e`
- `signaling/cloudflare/src/call_pending_caller_gateway_v1.js` — blob `1e0a2d20f406c0db24d48f3677791dba6fb2b30c`
- `signaling/cloudflare/src/call_delivery_private_worker_v1.js` — blob `954aadc784a23b46f36e92e22631375ed2540c86`
- `signaling/cloudflare/src/offline_call_queue_do_v1.mjs` — blob `d0e2f26f2971e6950522d7efaec6e1675783ac11`
- `js/ezero_connect_saved_calls_v1.js` — blob `4aa36e3d953cd918f26f9c99c839a755e617869a`
- `js/ezero_call_cancellation_client_v1.js` — blob `8a1770d888d3c29ff3c1cb653894cff013d1c827`

PR #353 branch: `ezero-call-120s-lifecycle-staging-20261228`

- `signaling/cloudflare/src/call_pending_caller_gateway_v1.js` — blob `21df2d2279e2c502c67612284e1cb36b76fe539e`
- `signaling/cloudflare/src/call_delivery_private_worker_v1.js` — blob `44b0dc7297f7acc1dc4e453af7884ffe281a89bf`
- `signaling/cloudflare/src/offline_call_queue_do_v1.mjs` — blob `bfb56090356f5cc054f5ed9dd7295c702604082a`
- Registry Worker on that branch is still blob `cdfd1d81e033b9c79a1d88ea77f5bf534227bd9e`.

These are repository source observations, not deployed Worker or phone evidence.

## 3. Authorization path and duplicate Registry checks

Observed source flow:

1. Public Caller Gateway validates exact request Origin and signed-invite field shape, then calls Registry `/v1/authorize-call`.
2. Gateway resolves the enrolled recipient installation binding.
3. Gateway calls the private Call Delivery Coordinator.
4. Private Coordinator independently calls Registry `/v1/authorize-call` again.
5. Private Coordinator resolves the enrolled installation and creates the Queue record.
6. Private Coordinator sends an opaque signed FCM wake; the invite remains in the Queue.
7. Queue Claim verifies a recipient-installation challenge/signature and changes the pending call state to CLAIMED.

The Registry's `usedCalls` logic stores callId, nonce, expiry and signed-invite digest. An exact repeat of all three identifiers/digest returns `authorized:true, idempotent:true`; changed callId/nonce/digest combinations are rejected as replay. This is the explicit compatibility mechanism for the Gateway-to-Coordinator second authorization and retry after transient downstream failure.

Security limits:

- There is no signed, short-lived authorization receipt passed from Gateway to Coordinator. The Coordinator revalidates the original signed invite against the Registry, which is preferable to trusting a caller-supplied authorization flag.
- The exact-retry exception is scoped to the same relationship DO's usedCalls record. It is not a reusable general bearer token.
- No Pair Coordinator state/version is checked by either Registry call in the inspected source. Therefore the repeated relationship authorization does not close a Block race between Gateway authorization, Coordinator admission, Queue Claim, and final Answer.
- Queue Claim's installation signature proves control of the enrolled recipient installation; it does not prove current Pair CLEAR state.
- The inspected Queue Claim path has no Pair Coordinator lookup. A final server-side Pair authorization at Answer was not established in the G5 audit.

G9 disposition: retain the two independent Registry checks until a separately reviewed Pair-aware authorization boundary exists. Do not remove either check or replace it with a client-supplied boolean. Define exact retry semantics and Pair-state revalidation at each downstream boundary before runtime integration.

## 4. 30-second / 120-second mismatch

| Component | Inspected branch | Limit | Finding |
|---|---|---:|---|
| Browser saved-call invite creation and verification | Android-answer branch | 30,000 ms | SOURCE VERIFIED |
| Registry `/v1/authorize-call` | both branches | 30,000 ms | SOURCE VERIFIED |
| Caller Gateway | Android-answer branch | 30,000 ms | SOURCE VERIFIED |
| Private Coordinator request validation | Android-answer branch | 30,000 ms | SOURCE VERIFIED |
| Queue pending record | Android-answer branch | 30,000 ms | SOURCE VERIFIED |
| Caller Gateway | PR #353 branch | 120,000 ms | SOURCE VERIFIED |
| Private Coordinator | PR #353 branch | 120,000 ms | SOURCE VERIFIED |
| Queue pending record | PR #353 branch | 120,000 ms | SOURCE VERIFIED |
| Registry `/v1/authorize-call` | PR #353 branch | 30,000 ms | BLOCKER: unchanged |
| Browser saved-call invite client | inspected Android-answer branch | 30,000 ms | BLOCKER: unchanged in inspected source |
| Cancellation proof freshness | inspected client contract | 30,000 ms | SEPARATE clock; preserve unless separately redesigned |
| Android ringtone/pending-call lifecycle | prior source audit | 120,000 ms | SOURCE CANDIDATE; no device proof |

Consequently, PR #353's 120-second Gateway/Coordinator/Queue changes do not establish a functioning 120-second end-to-end call authorization path: the unchanged Registry rejects `expiresAt > now + 30,000` and rejects an invite whose signed lifetime exceeds 30,000 ms. The browser client on the inspected a05-answer branch also creates a 30-second invite.

Required resolution: one explicitly versioned call-lifetime contract must be used by the browser signer/verifier, Registry, Gateway, private Coordinator, Queue create/claim/expiry, FCM wake validation, and Android ringtone policy. If the intended incoming-call lifetime remains 120 seconds, all invite validators must agree on the same absolute signed `issuedAt`/`expiresAt` interval and each stage must reject expired calls. Do not extend cancellation proof freshness as a side effect; it remains a separate 30-second anti-replay clock unless separately reviewed.

## 5. Replay and idempotency findings

### 5.1 Registry call replay ledger

The Registry filters `usedCalls` to unexpired entries, checks callId/nonce and invite digest, appends a new record, then persists only `used.slice(-256)`. Exact matching retry is allowed; changed reuse is rejected.

Risk: if more than 256 distinct call authorizations for one relationship occur within the still-valid invite window, an earlier unexpired replay record can be evicted. A replay of that still-valid signed invite may then be accepted again by Registry. Queue-level deduplication may still reject an already-created call, but Registry's own one-use guarantee is no longer complete.

### 5.2 Queue call-creation replay ledger

Queue DO filters `createdCalls` by expiry, rejects a reused callId or nonce, then appends and stores only the newest `MAX_REPLAY=256` entries. The PR #353 branch retains this 256-entry bound while extending pending lifetime to 120 seconds.

Risk: more than 256 Queue creations within the retention window can evict an unexpired callId/nonce replay fence. Queue's single pending-call record and recipient-busy rule provide additional limits, but they are not a substitute for a durable replay ledger with a defined retention/capacity policy.

### 5.3 Queue device-proof nonce ledger

After verifying the recipient installation signature, Queue checks `deviceProofNonces`, deletes the one active claim challenge, appends the proof nonce with a 120-second expiry, and stores only the newest 256 entries. The current claim state transition to CLAIMED and deletion of the challenge provide important one-use behavior for the same pending call. Nevertheless, the bounded nonce ledger needs an explicit load/capacity argument and must not silently evict an unexpired replay fence.

### 5.4 Browser duplicate set

The browser client tracks incoming callId and nonce in an in-memory Set. When the Set exceeds 256, it clears the entire Set. It is reset on page reload and is therefore only a user-interface duplicate guard, not authoritative replay protection. Server-side Registry and Queue enforcement must remain authoritative.

### 5.5 Retention and storage requirements

Before runtime, define for each ledger:

- replay key scope (relationship, recipient installation, call, or Pair);
- exact tuple/digest bound to the replay record;
- earliest expiry and clock-skew policy;
- retention through the full signed invite lifetime plus approved processing/retry margin;
- behavior at capacity (deny new work or safely compact only expired entries; never evict unexpired fences);
- idempotent retry result for byte-identical requests;
- conflict result for same ID/nonce with changed bytes;
- crash/reconstruction behavior using actual Durable Object storage;
- migration/version behavior that cannot turn missing replay state into CLEAR or unused.

Do not solve this by an arbitrary larger array. Use a durable indexed/partitioned ledger or a proven bounded rate/capacity contract with fail-closed behavior.

## 6. Required timing and replay test matrix

Tests must use the real selected local Cloudflare Worker/DO runtime and production validation helpers once implemented. Source-text assertions and Map-backed mocks are insufficient.

1. Invite lifetime 29,999 ms, 30,000 ms, and 30,001 ms against every component.
2. Invite lifetime 119,999 ms, 120,000 ms, and 120,001 ms against every component after the chosen 120-second contract is implemented.
3. Registry rejects expired invite at each boundary and rejects an invite whose lifetime exceeds the single normative limit.
4. Cancellation proof freshness at 29,999 ms, 30,000 ms, and 30,001 ms remains independently enforced.
5. Gateway authorization followed by Coordinator exact retry with identical callId, nonce and invite digest is idempotent and creates at most one Queue record.
6. Same callId with changed nonce, same nonce with changed callId, or same identifiers with changed signed bytes is rejected.
7. Coordinator retry after installation lookup failure, Queue failure, or FCM failure follows a documented result; no duplicate pending record or second active wake is created.
8. Block after Gateway authorization but before Coordinator admission prevents admission or invalidates the authorization.
9. Block after Queue insertion but before Claim prevents Claim.
10. Block after Claim but before final Answer prevents Answer.
11. Pair Coordinator unavailable, stale, corrupt, or unknown at a required boundary denies the operation.
12. Registry ledger with 256, 257, and more than 256 still-unexpired calls does not permit replay by eviction.
13. Queue createdCalls ledger with 256, 257, and more than 256 still-unexpired calls does not permit replay by eviction.
14. Device-proof nonce ledger capacity and concurrent claim behavior are tested without evicting unexpired replay fences.
15. Exact retries survive DO reconstruction and response loss without duplicate queue admission.
16. Expired records can be compacted; unexpired records cannot be removed by capacity pressure.
17. Independent relationships/installations do not share replay namespace or affect each other.
18. Reject, caller Cancel, timeout, missed-call sync and FCM cancel retry remain idempotent and do not clear Block.
19. FCM provider acceptance is not reported as phone delivery or audible ringing.
20. Final Answer requires the exact current Pair authorization and the same call/recipient binding; Android installation proof alone is insufficient.

## 7. Evidence classification

| Layer | Finding | Status |
|---|---|---|
| SOURCE | Gateway and private Coordinator each call Registry `/v1/authorize-call` | VERIFIED in inspected source |
| SOURCE | Registry exact retry requires matching callId, nonce and invite digest | VERIFIED in inspected source |
| SOURCE | Registry replay list truncates to 256 | VERIFIED in inspected source |
| SOURCE | Queue createdCalls and deviceProofNonces lists truncate to 256 | VERIFIED in inspected source |
| SOURCE | Browser duplicate Set clears above 256 and is in-memory | VERIFIED in inspected source |
| SOURCE | PR #353 Gateway/Coordinator/Queue use 120 seconds | VERIFIED in PR #353 branch |
| SOURCE | Registry remains 30 seconds on PR #353 branch | VERIFIED; 120-second path BLOCKED |
| SOURCE | Cancellation proof 30 seconds is a separate clock | VERIFIED in client source |
| SOURCE | Pair Block check at Queue Claim | NOT IMPLEMENTED in inspected source |
| SOURCE | Pair Block check at final Android Answer | UNKNOWN_NOT_PROVEN |
| LOCAL DO | Queue runtime harness | PR #360 4 tests previously passed; Queue only, not Pair or replay-capacity proof |
| LOCAL DO | Replay capacity/eviction stress suite | NOT IMPLEMENTED |
| CI | G9-specific CI | NOT RUN; this document is an audit |
| STAGING WORKER | Live Registry/Gateway/Coordinator/Queue consistency | UNKNOWN_NOT_PROVEN |
| PHYSICAL DEVICE | 120-second locked-screen audible ring and Answer handoff | UNKNOWN_NOT_PROVEN |

## 8. Disposition

IMPLEMENT NOW:
- Keep the duplicate Registry checks until a reviewed Pair-aware authorization design replaces them.
- Preserve exact idempotent retry only for identical callId + nonce + signed-invite digest.
- Define one normative 120-second invite lifetime across all validators if 120 seconds remains the intended product behavior.
- Keep cancellation proof freshness as a separate 30-second rule.
- Replace silent 256-entry eviction with a durable replay-retention/capacity policy that fails closed.

DEFER:
- Registry/Gateway/Coordinator/Queue runtime changes;
- Pair-aware authorization receipts or Pair DO checks;
- Queue Claim and final Answer Pair enforcement;
- FCM/device/Android integration and deployment;
- any production data migration or replay-ledger compaction.

REJECT:
- Treating PR #353's partial 120-second changes as end-to-end proof;
- removing either Registry authorization check without a reviewed replacement;
- treating browser memory or provider-accepted FCM as authoritative replay/delivery proof;
- silently evicting unexpired replay fences;
- broad Origin/CORS/PUBLIC_ORIGIN changes or any STUN changes.

No runtime code, Worker route, DO binding, secret, CORS, PUBLIC_ORIGIN, deployment, Render service, Android, a05, QR, WebRTC, STUN, existing relationship, or Block record is changed. No merge or deployment is authorized. Keep PR #369 Draft and unmerged.

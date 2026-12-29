# E-ZERO Pair-Wide Block: Call Lifecycle Test Matrix V1

**Status:** Draft test specification / staging only  
**Parent:** PR #356 — Pair-Wide Block Call Lifecycle Enforcement Contract V1  
**Evidence boundary:** This matrix defines tests and expected outcomes. It is not runtime code, test execution, deployment evidence, or proof of device behavior.

## 1. Test oracle and terminology

- **Pair authority:** the single serialized Friend-Pair Coordinator for the canonical, server-resolved pair ID.
- **Block linearization point:** the durable coordinator transaction that advances the pair Block sequence and commits `BLOCKED`. A request merely received or validated is not yet an effective Block.
- **Call admission:** the serialized coordinator decision that authorizes a specific call operation against the current pair sequence and state. A gateway's earlier cached decision is never sufficient.
- **Invite release:** any operation that returns the invite/capability to the recipient, including Queue Claim. FCM wake metadata alone must not contain the invite.
- **Final Answer authorization:** the last trusted authorization check before the existing a05 path can proceed to media establishment. It is not equivalent to notification display or Claim success.
- **Cleanup-only operations:** exact-call Reject, caller Cancel, and missed-call metadata sync. They must not create, return, or authorize an invite.
- **Unrelated pair:** a pair with a different verified canonical pair ID and no shared participant-pair authority.

**Global safety oracle:** after Block linearizes at sequence N, no new call admission, invite release, or final Answer authorization for that pair may succeed using sequence N-1 or any older state. A successful response code alone is not proof; inspect durable state and returned payloads.

If a call operation linearizes before Block, the test must still prove that every later invite-release/final-Answer boundary rechecks current state and denies after Block. Do not silently treat an earlier gateway check as a permanent authorization.

## 2. Deterministic race matrix

| ID | Initial state / interleaving | Expected result |
|---|---|---|
| R01 | Pair is already BLOCKED; caller submits new call | Deny admission; no queue item; no FCM wake |
| R02 | Gateway validates call; Block commits before private Coordinator admission | Private Coordinator recheck denies; no queue item/wake |
| R03 | Private Coordinator authorizes; Block commits before queue admission is committed | Fenced/serialized admission denies; no queue item |
| R04 | Queue item exists; Block commits before FCM dispatch | No invite-bearing wake is dispatched; item is made non-claimable or marked blocked |
| R05 | FCM wake dispatched; Block commits before Claim | Claim returns no invite; stale wake is harmless |
| R06 | Claim challenge issued; Block commits before Claim response | Claim recheck denies; no invite bytes/capability returned |
| R07 | Claim response wins serialization before Block; Block commits before final Answer | Final Answer recheck denies; no media authorization |
| R08 | Block and Claim are concurrent | One deterministic serialization order; if Block linearizes first, Claim denies; if Claim linearizes first, final Answer still rechecks and denies if Block then commits |
| R09 | Block and final Answer authorization are concurrent | One deterministic serialization order; if Block linearizes first, Answer denies; if Answer linearizes first, record that authorization preceded Block and separately test active-call policy (Section 7) |
| R10 | Block and caller Cancel are concurrent | Block remains committed; exact Cancel remains idempotently usable; neither operation clears the other |
| R11 | Block and Reject are concurrent | Block remains committed; Reject can clear/reject exact pending call; no invite is returned |
| R12 | Block occurs, then duplicate/late FCM wake arrives | Wake cannot bypass Claim recheck; no invite released |
| R13 | Duplicate Claim with same challenge/nonce | At most one successful claim before Block; replay denied; after Block all later claims deny |
| R14 | Pair Coordinator unavailable, timeout, malformed response, stale sequence, or conflicting state at admission/release/Answer | Fail closed; no new admission or invite/media authorization |
| R15 | Pair A is blocked while unrelated Pair B calls | Pair A denied; Pair B behavior unchanged |
| R16 | Call reaches 120-second expiry while offline or delayed | No claim/Answer after expiry; missed-call metadata may sync later without invite |
| R17 | Caller Cancel after Block | Exact call cancellation succeeds when proof is valid/fresh; no new call authorization |
| R18 | Recipient Reject after Block | Exact pending call can be rejected/cleared; no invite or media capability returned |
| R19 | Missed-call sync after Block | Only allowed metadata returned after installation proof; no invite, room, guest token, or reopen action |
| R20 | One-sided, stale, replayed, or wrong-sequence Unblock | Pair remains BLOCKED |
| R21 | Both participants sign current Block sequence; exact valid Unblock | Pair becomes CLEAR only at coordinator commit; only new calls may proceed after fresh checks |
| R22 | Legacy Block state is missing, stale, conflicting, or cannot be bound to canonical pair identity | Reconciliation fails closed; no automatic CLEAR or new Origin call/enrollment |
| R23 | Duplicate/retried admission with same idempotency key and identical digest | Same deterministic result; no duplicate queue item or wake |
| R24 | Same idempotency key reused with changed call/pair/transcript digest | Conflict; no second admission |
| R25 | Coordinator restart after Block commit but before caller receives response | Durable state remains BLOCKED; retry cannot create an allowed call |
| R26 | Coordinator restart during admission/Claim/finalize intent | Recovery follows the exact durable intent; never infers CLEAR or repeats invite release |
| R27 | Block commits after a queued invite is created but before recipient installation is available | Later reconnect/Claim denies invite; permitted missed-call metadata can still sync |
| R28 | Block commits between a05 page opening and user pressing existing Accept | Final trusted authorization denies; UI must not imply connected/accepted media |

## 3. Pair Coordinator concurrency and recovery tests

The harness must exercise the actual Durable Object implementation or a supported Cloudflare-compatible DO test runtime. A plain in-memory mock or source-text assertion is insufficient for concurrency claims.

Required tests:

1. Many concurrent Block, Unblock, admission, Claim, and Answer-authorization operations for one pair; verify a single monotonically increasing Block sequence and deterministic serialization.
2. Two simultaneous Blocks from either participant; both idempotently observe BLOCKED without losing the event or decreasing sequence.
3. Block racing with two-party Unblock; Unblock must bind to the exact current sequence and cannot clear a later Block.
4. Two concurrent claims for one call; only one one-use claim can win, and neither can bypass a later Block.
5. Restart/recreate the DO after each durable write boundary; verify BLOCKED and replay state survive.
6. Inject failure before and after queue creation, wake scheduling, claim-state update, and coordinator commit; recovery must not release an invite from a partial/unknown state.
7. Fill bounded idempotency/replay storage; exhaustion fails closed rather than evicting unexpired security state.
8. Verify pair ID and participant membership from trusted signed source records at every private boundary; reject caller-supplied pair IDs and cross-pair substitution.

For every race, capture the operation order, coordinator sequence, durable state before/after, response classification, and whether invite bytes were returned. Avoid logging keys, signatures, tokens, invites, or other reusable capabilities.

## 4. Boundary-specific assertions

### Caller gateway and private Coordinator
- Both resolve the same canonical pair ID from trusted records.
- Both consult the same pair authority; the private Coordinator does not trust the gateway's cached allow decision.
- The final queue-admission decision is fenced against concurrent Block.
- Failure to resolve or verify pair state means no queue admission and no wake.

### Queue Claim
- The current installation proof and one-use nonce checks remain necessary but are not sufficient.
- A current pair-state check must occur before any invite/capability is returned.
- No arbitrary direct cross-DO call is introduced without a reviewed service-binding/authentication and ordering design.
- If the authoritative check cannot be performed, Claim returns no invite.

### Final Answer
- Claim success never grants lasting media permission.
- A current pair-state decision is required at the final trusted authorization boundary.
- If the exact existing a05/Android handoff and final authorization boundary cannot be identified and tested, mark this suite **BLOCKED / NOT TESTABLE**, not PASS.
- Do not invent a public JavaScript API or modify a05 to make the test pass.

### Cleanup-only paths
- Reject and Cancel must be bound to the exact original call and remain idempotent.
- Neither path may create or release an invite, change pair Block state, or authorize media.
- Missed-call sync returns metadata only and cannot reopen a call.

## 5. Legacy reconciliation tests

1. Legacy and Origin pair identifiers are never assumed equal because their formats or source records appear similar.
2. Verify both participant fingerprints against authoritative signed identity bindings before mapping.
3. Legacy BLOCKED + Origin CLEAR/missing => remain blocked pending reviewed reconciliation.
4. Legacy missing/stale/conflicting relationship ID or cross-certification hash => UNKNOWN, fail closed.
5. Recreated V2 relationship and rotated/revoked cross-certification must not erase a prior Legacy Block.
6. Partial migration/retry is idempotent; crash recovery cannot turn unknown state into CLEAR.
7. Unblock requires the reviewed two-party proof over the current canonical pair Block sequence; no automatic import of one-sided Unblock.
8. A pair reconciliation failure does not affect another pair and does not rewrite/delete Legacy friend, QR, key, or V2 relationship records.

## 6. Evidence and reporting format

Each test result must identify the layer and exact artifact:

- **SOURCE:** static contract or implementation review only.
- **LOCAL DO HARNESS:** deterministic local concurrency/recovery result.
- **CI:** workflow result and run ID, with test count and failures.
- **STAGING WORKER:** deployed Worker/DO identity and read-only evidence; only after separate deployment approval.
- **PHYSICAL DEVICE:** device model/Android version, app build, network state, lock state, action, and observed result.

Use one of: **PASS**, **FAIL**, **PARTIAL**, **UNKNOWN_NOT_PROVEN**, **BLOCKED_NOT_TESTABLE**. A test cannot be PASS if its required boundary is absent or mocked. CI success cannot be relabelled as staging or physical-device PASS.

Suggested per-case record:

```text
Case ID:
Layer:
Source commit / build:
Pair state and sequence:
Operation order:
Expected:
Observed:
Invite returned: YES / NO / UNKNOWN
Media authorization: ALLOWED / DENIED / UNKNOWN
Result: PASS / FAIL / PARTIAL / UNKNOWN_NOT_PROVEN / BLOCKED_NOT_TESTABLE
Evidence reference:
```

## 7. Explicit non-claims and unresolved policy

- This matrix does not define termination of a media session that was already fully established before Block linearized. Existing contracts specify denial of new calls/authorization; active-session termination needs a separate product/security decision and reviewed signaling path. Do not claim Block ends an already active call until verified.
- It does not prove FCM provider acceptance, device receipt, Android full-screen intent eligibility, native ringtone audibility, or 120-second physical ringing.
- It does not solve the missing a05 final Answer authorization/handoff integration.
- It does not migrate or reconcile PR #345 Legacy state.
- It does not authorize runtime changes, new secrets, broad CORS, shared PUBLIC_ORIGIN changes, deployment, merge, or phone testing.

## 8. Exit criteria before implementation

Do not start runtime enforcement until all are true:

1. Queue Claim has an identified, authenticated, fail-closed pair-state boundary.
2. Final Answer has an identified existing authorization boundary and safe recheck design.
3. Pair Block vs call admission/release has a documented linearization/fencing mechanism.
4. Legacy reconciliation semantics preserve every prior Block and fail closed on ambiguity.
5. A real DO concurrency/recovery harness passes the race and fault-injection cases.
6. Every existing call authorizer is inventoried and assigned a test.
7. A separate reviewed implementation plan and explicit approval exist for any runtime/deployment work.

**Decision:** test specification only. No runtime code or deployment is authorized by this document.

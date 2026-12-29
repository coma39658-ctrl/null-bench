# E-ZERO Pair Coordinator Pre-Implementation Safety Audit V1

Status: **READ-ONLY SOURCE AUDIT / NO RUNTIME IMPLEMENTATION / NOT DEPLOYED**
Scope: PR #354/#355 Origin-scoped relationship design, current Friendship Registry, Call Delivery Gateway/Coordinator, Queue DO, and existing call authorization boundaries.
Baseline: preserve frozen a05 and every existing saved-friend/QR/foreground WebRTC path.

## 1. Executive decision

**Decision: DEFER Pair Coordinator runtime prototype until the contract gaps in this audit are resolved.**

A local Durable Object harness now exists for the Queue DO (PR #360), but a Queue test passing does not validate a new Pair Coordinator protocol. The current contract is a useful architecture proposal, not a complete implementation-ready security protocol.

This audit intentionally changes no runtime, schema, Worker route, Android, HTML, QR, FCM, WebRTC, STUN, Render, CORS, `PUBLIC_ORIGIN`, secrets, or deployment configuration.

## 2. Existing source boundaries verified

### 2.1 Friendship Registry

The existing Registry Worker has one `EzeroFriendshipRelationship` Durable Object per `relationshipId`. Its relationship object serializes its own requests with `blockConcurrencyWhile` and stores a relationship record plus `usedCalls`.

The existing call authorization operation is `/authorize` inside that relationship DO, exposed through Registry `POST /v1/authorize-call`. The Worker resolves the DO using the supplied relationship ID, then the DO verifies the saved-friend invite, participant keys, expiry, and replay state.

**Important:** this is relationship-scoped authorization. It does not read a stable pair-wide Coordinator state.

### 2.2 Incoming-call gateway and private delivery coordinator

The current caller gateway `POST /v1/calls/pending` verifies exact `PUBLIC_ORIGIN`, then calls Friendship Registry `/v1/authorize-call` before invoking the private Call Delivery Coordinator.

The private Call Delivery Coordinator `POST /internal/v1/calls/pending` independently calls Friendship Registry `/v1/authorize-call` again, resolves the enrolled installation, creates the pending Queue record, and sends the opaque FCM wake.

This gives at least two current authorization checks in the pending-call path, but both remain relationship-scoped. A future pair-state integration must define which check is authoritative and ensure no alternate route can bypass it. Do not infer that these two calls already enforce pair-wide Block.

### 2.3 Queue claim and Android Answer

The Queue Durable Object owns pending-call claim/cancel/expiry state. The inspected Queue implementation does not itself consult a Friend-Pair Coordinator.

The existing Android-to-a05 final Answer boundary has not been established as a server-side pair authorization check. The documented Android Answer handoff remains unproven; current a05 page has no verified public native handoff API. Therefore the full path from initial authorization through final Answer cannot yet be certified as pair-wide Block protected.

### 2.4 Legacy Block path

The separate PR #345 Legacy authorization candidate uses a Legacy pair ledger, but the inspected contract lineage ties stored Block state to a current V2 relationship ID and binding-statement hash. Relationship recreation can therefore make prior state stale/unknown and fail closed rather than transparently preserve the intended Block continuity. This needs explicit reconciliation semantics before a unified pair authority is enabled.

## 3. Contract gaps that block runtime work

### G1 — Signed Block event protocol is underspecified

The design says either participant may Block, but it does not yet define the exact canonical Block statement, signer identity/key source, signature encoding, timestamp/nonce/expiry rules, idempotency key, event digest, or replay-retention rule. "Valid Block" is not implementable until these bytes and verification rules are fixed.

### G2 — Unblock protocol needs exact proof format

The design requires two signatures over the current Block sequence, but does not define the complete canonical transcript, distinct-signer collection semantics, signature freshness, nonce ownership, retry rules, or how concurrent Block events supersede an in-flight Unblock. The required outcome should be linearizable: a later Block must never be cleared by an older Unblock proof.

### G3 — Pair identity bootstrap and membership proof need a concrete trusted input

The stable pair ID is derived from sorted fingerprints, which is suitable as a deterministic lookup key. However, the runtime must never create or initialize pair state from client-provided fingerprints alone. The authoritative source relationship read, participant public-key binding, revocation status, Origin, and source relationship version must be verified on every bootstrap/reconciliation path. Missing or inconsistent evidence must leave the pair unavailable/blocked.

### G4 — Old Block reconciliation is not yet operationally specified

The contract correctly refuses silent import/clear of old local Block state, but no deterministic two-party reconciliation statement, evidence source, conflict resolution, migration ledger, or "not reconciled" state transition is defined. Until this exists, the new Origin relationship must remain inactive for any pair whose prior Block state cannot be verified.

### G5 — Pair-wide call-authorizer inventory is incomplete

At minimum the source paths identified in this audit are:
1. Public Registry `/v1/authorize-call` -> relationship DO `/authorize`.
2. Caller Pending Gateway -> Registry `/v1/authorize-call`.
3. Private Call Delivery Coordinator -> Registry `/v1/authorize-call`.
4. Queue claim operation -> currently no pair Coordinator lookup identified.
5. Android Answer/final WebRTC acceptance -> trusted server-side pair check not yet identified.
6. Separate Legacy `/authorize-legacy-call` candidate -> Legacy pair ledger, with relationship-binding continuity issue noted above.

Before claiming pair-wide enforcement, every path must be classified as: must check coordinator, safely unreachable without an earlier durable authorization, or explicitly outside scope. Queue claim and final Answer cannot be waived merely because the initial Gateway checked Block; Block can occur after enqueue and before claim/Answer.

### G6 — Block semantics for already established calls are undefined

The contract currently governs new calls/enrollment. It does not state whether Block terminates an already established WebRTC session. Do not claim that Block ends an active call. Define this separately before user-visible promises are made.

### G7 — Storage transaction and crash protocol needs executable acceptance criteria

The two-phase activation concept is sensible, but the implementation contract must identify exactly which keys are mutated in each Durable Object transaction, which operations are idempotent, what is the linearization point for Block vs Finalize, and how alarm/restart recovery behaves after every crash point. A local workerd test must exercise actual Durable Object storage and concurrent requests, not a Map mock. Cross-DO atomicity must never be assumed.

### G8 — Origin allowlist lifecycle and configuration ownership need definition

The design requires exact HTTPS allowlisting but does not yet define who owns updates, how entries are reviewed/rotated, how removal affects active Origin relationships, and how a misconfigured/missing allowlist fails closed. Do not reuse or modify shared `PUBLIC_ORIGIN`; do not add wildcard CORS.

### G9 — Existing call-path duplication and idempotency require a single policy

The Gateway and private Coordinator both call Registry authorization. The implementation must explain how one-use call authorization interacts with this duplicate check, retries, replay storage, and later pair-state checks. A second check must not accidentally consume or bypass an invite, and exact retries must not revive a call after Block.

## 4. Required decisions before a Coordinator runtime prototype

1. Freeze canonical signed Block and Unblock payload schemas, including domain separation, exact keys, signer verification source, sequence, nonce, expiry, freshness, replay, and idempotency.
2. Define authoritative pair bootstrap and two-party legacy Block reconciliation. Unknown/conflicting state remains denied.
3. Complete call-path inventory, including Queue Claim and final Android Answer; define the exact pair-state check at each boundary and race outcome.
4. Define whether active established calls are out of scope or terminated by a separate protocol.
5. Specify pair DO storage schema, transaction boundaries, bounded retention/compaction, and recovery invariants.
6. Specify exact Origin allowlist ownership and fail-closed lifecycle.
7. Only then create a separate local-only Coordinator DO prototype and workerd harness. Keep it disconnected from all production/staging Worker bindings and do not add call authorizer integration in that prototype.

## 5. Test requirements after the gates are resolved

The future local harness should cover:
- same pair ID regardless of participant ordering; changed key creates a different pair;
- reject client-created/unknown pair and key/fingerprint substitution;
- concurrent Block and Finalize: Block wins or Finalize is rejected according to one documented linearization point;
- concurrent Block and Unblock: stale Unblock cannot clear newer Block;
- duplicate/replayed Block and Unblock are idempotent or rejected deterministically;
- two distinct valid Unblock signatures required;
- pair state persists across DO eviction/reconstruction;
- crash after each finalize-intent / subordinate-create / coordinator-commit boundary;
- Coordinator unavailable, missing, corrupt, or capacity exhausted => deny;
- Queue Claim after Block => deny;
- final Answer after Block => deny;
- unrelated pairs remain unaffected;
- old Block reconciliation absent/conflicting => no activation;
- exact Origin allowlist and malformed/sibling/HTTP/port/path/forwarded-Origin rejection.

The harness must use the actual Cloudflare local Durable Object runtime and real storage transaction APIs. It is local emulator evidence only, not production or phone evidence.

## 6. Evidence and safety classification

| Layer | Current result |
|---|---|
| Source: relationship-scoped Registry authorization | VERIFIED |
| Source: Gateway and private Coordinator both call Registry authorization | VERIFIED |
| Source: Queue Claim checks pair Coordinator | NOT PRESENT IN INSPECTED SOURCE |
| Source: final Android Answer checks pair Coordinator | UNKNOWN_NOT_PROVEN |
| Source: Pair Coordinator runtime/routes/schema | NOT IMPLEMENTED |
| CI: Queue DO local harness | 4 tests PASS in PR #360 |
| CI: Pair Coordinator runtime tests | NOT RUN / NOT IMPLEMENTED |
| Deployed Worker / live Registry | NOT VERIFIED BY THIS AUDIT |
| Physical phones / locked-screen ringing / WebRTC | NOT VERIFIED BY THIS AUDIT |

## 7. Explicit non-actions

No production or staging Worker changes; no Durable Object namespace or migration; no route or binding; no secret or Firebase change; no CORS or Origin change; no deployment; no merge; no a05/Android/QR/WebRTC/STUN/Render change; no old Block state import/reset; no destructive cleanup.

**Decision:** keep PR #354/#355 as design-only. Resolve the above protocol and authorization-boundary decisions before writing Coordinator runtime code.
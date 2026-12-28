# E-ZERO Pair-Wide Block: Call Lifecycle Enforcement Contract V1

**Status:** Draft design / staging contract only  
**Scope:** Documentation only. No runtime implementation, deployment, secret/configuration change, Android change, a05 HTML/JavaScript change, or production action is authorized by this document.

## 1. Purpose

Define the fail-closed enforcement points needed for pair-wide Block to prevent a previously authorized or queued call from bypassing a later Block. This contract builds on the Origin-scoped Friend-Pair Coordinator design. It does not claim that pair-wide Block is implemented.

The existing a05 saved-friend and foreground WebRTC path remains the compatibility baseline. Existing QR records, keys, friendship records, Block state, call authorization, WebRTC/SDP, ICE/STUN, and user-facing flows must not be rewritten as part of this contract.

## 2. Hard invariants

1. Pair identity is derived only by the reviewed canonical, domain-separated Friend-Pair ID protocol. Do not equate it implicitly with a Legacy pair key, V2 relationship ID, or cross-certification hash.
2. Every new call authorization and every release of a queued invite must consult the authoritative pair state.
3. Missing, unavailable, stale, conflicting, malformed, or unverifiable pair state fails closed for new calls and invite release.
4. A Block from either participant denies new calls across all relationships covered by that canonical pair.
5. Unblock requires both participants' fresh signatures over the current pair Block sequence/version. A stale signature or replay cannot clear a later Block.
6. Reject, caller Cancel, and missed-call metadata synchronization remain available after Block as cleanup/control operations. They must not release an invite or authorize media.
7. Unrelated pairs remain unaffected.
8. No wildcard CORS, forwarded Origin, shared PUBLIC_ORIGIN change, key export, invite rewriting, reusable capability, or new WebRTC engine.
9. The 120-second call lifetime/ringing ceiling is an upper bound, not a promise of delivery. Expiry, cancellation, rejection, or Block must stop further invite release. The existing 30-second cancellation-proof freshness rule remains separate and unchanged unless separately reviewed.
10. CI and local harness results are not proof of deployed Worker behavior, FCM delivery, Android lock-screen behavior, audible ringtone, or physical-device WebRTC.

## 3. Required enforcement boundaries

### A. Caller pending gateway — before queue admission

Before accepting a new pending call, the gateway must:
- authenticate the caller and validate the existing signed invite/saved-friend authorization;
- resolve the canonical pair identity from trusted Registry/certification records, not caller-supplied IDs;
- obtain an authoritative current pair-state decision from the Pair Coordinator;
- require pair state ACTIVE and unblocked at the point the queue admission is committed.

If the Pair Coordinator cannot be reached or its response cannot be verified, reject the new call. Do not create a queue item or send an FCM wake.

### B. Private delivery Coordinator — immediately before queue creation and FCM wake

The private Coordinator must independently verify the same canonical pair identity and current pair state. It must not rely solely on the caller gateway's earlier decision. Queue creation and wake scheduling must be ordered so a Block cannot be silently bypassed between authorization and admission.

The implementation must specify an idempotent operation/version token and a concurrency strategy. A check-then-write sequence without a serialized Pair Coordinator decision or equivalent fencing is insufficient.

### C. Recipient claim boundary — before returning the invite

The current queue Claim path can return the stored invite after installation proof and nonce validation. That is not sufficient once pair-wide Block exists.

Before Claim returns any invite capability, a trusted recipient-side claim gateway or a deliberately designed Queue-to-Pair authorization boundary must revalidate:
- canonical pair identity;
- current pair Block sequence/version;
- relationship/call status and expiry;
- one-use claim challenge and replay state.

Do not add an arbitrary direct cross-Durable-Object call or assume cross-DO transactions. The architecture must identify the authenticated service binding, failure behavior, ordering, and recovery semantics. If this boundary cannot be made authoritative, keep invite Claim disabled for pairs subject to the new protocol.

### D. a05 final Answer / media authorization boundary

A successful claim is not equivalent to permission to establish media. Before final acceptance, the existing call authorization boundary must prevent a stale claimed invite from proceeding if Block occurred after Claim.

The current a05 page's public Android handoff API and the exact same-origin integration are not yet proven. Therefore this contract does not authorize adding a URL handler, JavaScript bridge, new Accept API, or changing the a05 page. The exact existing authorization boundary and a safe recheck mechanism must be identified and reviewed before implementation.

Until that is proven, report the final-Answer race as an open blocker; do not claim complete pair-wide enforcement.

### E. Reject, Cancel, and Missed-call synchronization

- Recipient Reject must be able to mark the pending call rejected and clear/stop incoming-call presentation even when the pair is blocked.
- Caller Cancel must be able to cancel the exact existing call and its wake/queue state after Block. It must remain authenticated, idempotent, and bound to the original call.
- Missed-call synchronization may return only the permitted missed-call metadata after the existing signed installation proof. It must not return an invite or reopen a call.
- These cleanup paths must never weaken Block or create a new call authorization.

## 4. Ordering and race requirements

The implementation must define a linearization point for Block relative to call admission and invite release. Pair-wide Block must serialize against all operations that can create, wake, claim, or finally authorize a call for that pair.

At minimum, tests must cover:

1. Block already active before caller gateway authorization.
2. Block after gateway authorization but before private Coordinator admission.
3. Block after queue admission but before FCM wake dispatch.
4. Block after FCM wake dispatch but before recipient Claim.
5. Block after Claim but before a05 final Answer.
6. Simultaneous Block and Claim.
7. Simultaneous Block and final Answer authorization.
8. Simultaneous Block and caller Cancel.
9. Repeated/duplicate FCM wake, Claim, Reject, and Cancel requests.
10. Pair Coordinator timeout, unavailable binding, malformed response, stale sequence, and conflicting state.
11. Expiry at the 120-second ceiling, including delayed/offline delivery.
12. Unblock signed by only one participant, stale signatures, replay, and valid two-party Unblock.
13. A Block for one pair does not affect a different pair.
14. Existing ordinary a05 calls and existing relationships remain unchanged unless the pair has explicitly opted into the new enforcement protocol.

For each race, assert the exact winner/linearization result and that no invite or media authorization escapes after Block has taken effect. “Request returned 200” alone is not a sufficient assertion.

## 5. Legacy Block reconciliation gate

PR #345's Legacy pair ledger currently associates stored state with a V2 relationship ID and binding-statement hash. The proposed Origin-scoped Pair Coordinator uses a separately derived canonical pair identity. These identifiers must not be silently treated as interchangeable.

Before enabling enforcement for a pair:
- prove both identities map to the same two participants using signed, verifiable identity bindings;
- preserve any existing Legacy Block as blocked until a reviewed two-party reconciliation proves otherwise;
- do not reset, overwrite, or infer Unblocked from missing/stale Legacy state;
- define idempotent migration and recovery behavior for partially completed reconciliation;
- test relationship recreation, cross-certification rotation/revocation, and conflicting Legacy/Origin state.

If reconciliation is unresolved, the pair remains fail-closed and new Origin-scoped enrollment/calls remain disabled. No Legacy friend, QR, key, or V2 relationship record may be deleted or rewritten by this contract.

## 6. Test evidence requirements

A meaningful test suite must include:
- deterministic unit tests for canonical pair resolution, Block sequence/version, signature freshness, replay, expiry, and idempotency;
- a Durable Object harness that exercises serialized concurrent operations and restart/recovery, not only source-text assertions or a single in-memory fake;
- fault injection for Coordinator/Registry/Queue unavailability and partial completion;
- integration tests proving the actual gateway, private Coordinator, queue Claim boundary, and final Answer authorization all consult the same pair authority;
- negative tests proving Reject/Cancel/Missed-call sync remain cleanup-only;
- regression tests showing unrelated pairs and non-opted-in a05 calls are unchanged.

CI passing means only that the tested source/harness contracts passed. It does not prove Cloudflare deployment, FCM provider acceptance/device receipt, Android full-screen permission, lock-screen display, native ringtone audibility, or physical two-phone calling.

## 7. Rollout gates

1. **Design review:** resolve the open architecture questions in Sections 3C, 3D, and 5.
2. **Pure contract tests:** deterministic identity, signature, version, expiry, and replay tests.
3. **DO concurrency/recovery harness:** prove serialization and crash recovery.
4. **Isolated staging implementation:** separate approval required; no shared PUBLIC_ORIGIN or broad CORS changes.
5. **Read-only diagnostics:** prove the same canonical pair identity and state are seen at every boundary.
6. **Call-path integration review:** explicitly review each authorizer and the final Answer boundary.
7. **Deployment:** requires separate explicit approval.
8. **Physical device verification:** separately prove Block during locked-screen ringing, queued wake, Claim, and Answer; separately prove ringtone/Answer/Reject/Cancel/expiry behavior.

No gate is satisfied merely because this document exists or its documentation checks pass.

## 8. Explicitly out of scope

- No runtime Worker, Durable Object, Registry, gateway, queue, FCM, Android, or a05 code changes.
- No changes to frozen a05 baseline, QR enrollment, saved-friend data, keys, foreground WebRTC, SDP, ICE/STUN, or existing call UI.
- No secrets, Firebase configuration, PUBLIC_ORIGIN, CORS, Render, Cloudflare, or production setting changes.
- No merge, deployment, or physical-device PASS claim.

## 9. Current known blockers to carry forward

- The caller gateway and private delivery Coordinator currently authorize through the existing relationship Registry path and do not yet consult the proposed Friend-Pair Coordinator.
- The Queue Claim path currently returns the invite after installation/nonce checks and does not recheck current pair Block state.
- The a05 final Answer/WebRTC authorization boundary and Android handoff remain unproven.
- Legacy PR #345 state reconciliation to the canonical Origin-scoped pair identity remains unresolved.
- Existing CI/source checks do not prove real Cloudflare DO concurrency, FCM delivery, or phone behavior.

**Decision:** Documentation contract only. Pair-wide Block must not be described as complete until every applicable authorization/release boundary is integrated, tested, and independently verified.

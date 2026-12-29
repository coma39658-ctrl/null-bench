# E-ZERO Pair Coordinator Local Durable Object Harness — Test Design V1

Status: **TEST DESIGN ONLY / DOCUMENTATION ONLY / NOT IMPLEMENTED / NOT DEPLOYED**
Related reviews: PR #361 pre-implementation safety audit; PR #362 signed Block/Unblock protocol; PR #363 compatibility audit; PR #364 normative clarifications; PR #365 bilateral Unblock Origin-binding schema; PR #366–#368 offline crypto/parser/JCS vectors; PR #360 isolated Queue DO harness.
Baseline: preserve frozen a05 and all existing saved-friend, QR, identity-key, foreground WebRTC, Android, and call-delivery behavior.

## 1. Decision and scope

This document defines the acceptance design for a future **separate, local-only Friend-Pair Coordinator Durable Object harness**.

It does not add a Pair Coordinator class, protocol helper, Worker route, Durable Object binding, migration, storage schema, or production/staging integration. It is intentionally a design artifact because PR #361 gates G3–G9 remain open and the current signed protocol is still a proposed specification.

The future harness must test an actual Coordinator Durable Object implementation under the Cloudflare local runtime. It must not substitute a JavaScript Map, a hand-written mutex, source-text assertions, or mocked blockConcurrencyWhile for the Durable Object runtime.

**No runtime implementation is authorized by this document.** A later implementation requires a separate review of the remaining gates and an explicitly scoped test-only change.

## 2. Isolation architecture

Create a separate nested package, for example:

tests/pair-coordinator-do-harness/

It must not modify or share runtime configuration with:

- root wrangler.jsonc;
- production/staging Worker manifests or environments;
- tests/cloudflare-do-harness/ Queue harness;
- Friendship Registry bindings or namespaces;
- Call Delivery Gateway or private Call Delivery Coordinator;
- FCM, Android, Render, Cloudflare deployed services, or Pages.

Required package shape (future implementation only):

- package.json: private ESM package; exact pinned direct dependencies matching the reviewed Queue harness toolchain unless a compatibility review justifies a change.
- committed package lockfile: exact transitive dependency graph; CI must use frozen/locked installation.
- vitest.config.mjs: Cloudflare Vitest plugin with remoteBindings false, explicit isolated Wrangler config, one worker for deterministic race tests.
- wrangler.jsonc: one test-only Worker entrypoint and only the test Coordinator Durable Object binding; test-only migration tag; no service bindings, remote bindings, secrets, or production identifiers.
- worker.mjs: test-only entrypoint; no public API except a 404 fallback; exports the actual Coordinator DO class under test.
- pair-coordinator-runtime.test.mjs: tests through the real local Durable Object stub and storage APIs.
- README.md: exact local/CI evidence limits and instructions.

Use synthetic identities and fixed test-only keys. Never import or read a production/private identity key, FCM credential, API token, or user call capability. Test fixture secrets must be conspicuously marked as non-secret and must never be reused outside this package.

## 3. Implementation prerequisites — hard stop gates

Do not create the Coordinator class or run concurrency assertions until all of the following are reviewed and closed:

| Gate | Required evidence before runtime |
|---|---|
| G3 — authoritative pair bootstrap | Server-side Registry relationship/key resolution, key-to-fingerprint verification, active/revoked checks, and pair initialization rules. Client-supplied fingerprints alone must never initialize state. |
| G4 — Legacy reconciliation | Exact two-party reconciliation transcript, source record digests/sequences, mapping checks, and fail-closed outcomes for missing/stale/conflicting/revoked records. |
| G5 — call-path inventory | Written decision for Registry, caller Gateway, private Coordinator, Queue Claim, final Android Answer, and Legacy path; no bypass after a later Block. |
| G6 — active call semantics | Explicitly state whether an established WebRTC session is outside scope or handled by a separate protocol. |
| G7 — DO schema and recovery | Exact storage keys/records, transactional writes, linearization point, retention/compaction bounds, alarm/recovery behavior, and idempotency. |
| G8 — Origin allowlist lifecycle | Exact ownership, review, rotation, removal, and fail-closed behavior; no shared PUBLIC_ORIGIN or CORS change. |
| G9 — authorization/replay policy | Resolve duplicate Gateway/Coordinator checks, one-use call authorization, retries, nonce replay, and Block between enqueue/claim/Answer. |
| Protocol compatibility | PR #362, #364, and #365 schemas reconciled; PR #363 blockers closed; canonical bytes/signature profile match PR #366–#368 vectors. |
| Time lineage | Resolve PR #359's 30-second/120-second branch ancestry mismatch without changing cancellation freshness by accident. |

Until all gates are closed, the only allowed work in this package is this design document. No fake Pair DO should be added just to make a green test run.

## 4. Protocol inputs the harness must consume

The test implementation must consume the reviewed normative schemas, not invent a parallel schema.

- Pair ID: exact PR #355 domain-separated byte preimage and fixed vector from PR #366.
- BLOCK: one verified participant signature, authoritative Registry identity/key binding, expected state version, nonce, timestamp, expiry, and exact Origin/source relationship binding.
- UNBLOCK: PR #365 exact participantSources schema, exactly two sorted participant source entries, separate coordinationOrigin, no top-level single-source fields, and two distinct participant signatures over identical canonical bytes.
- JSON boundary: PR #367 fatal UTF-8, BOM, duplicate-key, NFC, surrogate, safe-integer, malformed escape, and trailing-data rules.
- Canonicalization: PR #368 RFC 8785 JCS vectors; E-ZERO NFC precondition remains a separate input-boundary rule. Do not normalize text inside JCS.
- Timing: apply the reviewed 30-second signature freshness and 120-second outer statement lifetime as separate checks; test exact boundaries.
- Legacy records: treat PR #345 evidence only according to the approved reconciliation protocol; two old blocked:false records are not new bilateral Unblock signatures.

No test should use a generic JSON.stringify helper as a substitute for the reviewed strict parser plus JCS canonicalizer.

## 5. Required runtime test matrix

Every test below must execute against the actual Coordinator Durable Object using the Cloudflare local runtime and real storage transactions.

### A. Pair identity and trusted bootstrap

1. Same two authoritative fingerprints in either input order resolve to one Pair ID.
2. A changed participant key/fingerprint resolves to a different pair and cannot inherit old CLEAR state.
3. Client-supplied Pair ID, fingerprint, SPKI, relationship ID, state version, or Block status cannot override Registry-derived values.
4. Unknown, inactive, revoked, mismatched, or unavailable source relationship cannot initialize or activate a pair.
5. Two different Origin relationships for the same verified pair resolve to the same pair authority only after the approved cross-Origin consent protocol.
6. Pair ID namespace cannot collide with the Legacy pair namespace.

### B. Block state and serialization

7. One valid participant signature changes CLEAR to BLOCKED and increments the version exactly once.
8. Exact retry of the accepted Block digest returns the original result without a second increment.
9. Same nonce with changed statement bytes is rejected.
10. Two distinct Block requests with the same expected version race: only one commits; the other receives a stale-state result; state remains BLOCKED.
11. A later valid Block while already BLOCKED follows the documented refresh/version rule and invalidates earlier Unblock challenges.
12. Invalid signer, wrong key, wrong pair, altered Origin, altered relationship, altered digest, malformed signature, or stale timestamp is rejected without state mutation.

### C. Bilateral Unblock and stale-proof fencing

13. Unblock challenge is issued only for a BLOCKED pair and binds current state version plus current Block digest.
14. One signature is insufficient.
15. Two signatures from the same participant are insufficient.
16. Two signatures over different bytes/digests are insufficient.
17. Two distinct authoritative participants signing the same exact canonical bytes can clear BLOCKED only once.
18. A Block accepted after Unblock challenge issuance makes the old Unblock proof stale.
19. Race Block vs Unblock commit is linearizable: the final state matches the serialized commit order and a stale Unblock never clears a newer Block.
20. Unblock followed by a new Block ends BLOCKED at the later version.
21. Duplicate/replayed Unblock nonce or exact retry follows the documented idempotency rule and cannot produce a second state transition.

### D. Persistence, crash recovery, and retention

22. Pair state survives Durable Object eviction and reconstruction.
23. Crash/failure before transaction commit leaves no partial state transition.
24. Crash/failure after commit but before response allows exact retry to return the committed result.
25. Every finalize/activation phase recovers idempotently after restart; no orphaned active relationship may bypass a missing pair commit.
26. Replay records remain effective through the full approved retention horizon.
27. Capacity/retention exhaustion fails closed and does not delete the current Block event or replay tombstones.
28. Missing, corrupt, or unreadable storage is not interpreted as CLEAR.

### E. Legacy reconciliation

29. Either authoritative old Legacy direction BLOCKED initializes new pair state as BLOCKED.
30. Both verified old CLEAR records do not silently clear the new pair; the exact new two-party reconciliation proof is required.
31. Missing, stale relationship ID, stale binding hash, changed key, revoked cross-certification, conflict, or Registry outage yields UNRECONCILED/deny.
32. Reconciliation retry is idempotent and cannot rebind a changed identity silently.

### F. Call-boundary race contract

These tests are not permission to integrate the Coordinator into call delivery. They define the later acceptance requirement after G5 is closed.

33. Block after caller Gateway authorization but before private Coordinator admission must prevent admission or make the durable authorization unusable.
34. Block after Queue insertion but before Queue Claim must prevent Claim.
35. Block after Claim but before final Answer must prevent final Answer.
36. Pair Coordinator outage or unknown state at a required boundary denies the operation.
37. A previously issued authorization cannot be replayed after a newer Block event.
38. Reject, caller Cancel, expiry, and missed-call synchronization remain idempotent and do not clear Block.
39. Unrelated pair state and calls remain unaffected.

### G. Origin and isolation

40. Exact allowlisted HTTPS Origin accepted only in the defined role.
41. HTTP, path, query, fragment, userinfo, explicit port, trailing slash/dot, IP literal, sibling/suffix match, malformed Origin, and forwarded-Origin substitution rejected.
42. A participant signature submitted under the other participant's source Origin is rejected.
43. Coordination Origin cannot replace either participant's source Origin.
44. No wildcard CORS, shared PUBLIC_ORIGIN mutation, or Origin rewriting occurs.

## 6. Deterministic race and failure methodology

- Use explicit barriers/promises in test code to make interleavings reproducible; do not rely on arbitrary sleeps.
- Submit competing requests through separate Durable Object stubs for the same deterministic pair name.
- Assert both response outcomes and persisted state after every race.
- Where the runtime exposes alarms, trigger the real alarm handler and inspect durable storage.
- Inject failures only through test-only adapters at documented transaction boundaries; do not monkey-patch production behavior.
- For crash/restart, evict/reconstruct the Durable Object and re-read storage through the real test runtime.
- Each test must assert no partial or contradictory state remains.
- A test that only checks a helper function or a mock is not evidence for DO serialization.

## 7. Evidence labels and release boundaries

| Evidence layer | What it can establish | What it cannot establish |
|---|---|---|
| SOURCE | Reviewed schemas and implementation shape | Runtime serialization or recovery |
| LOCAL DO HARNESS | Local workerd Durable Object behavior, real storage API behavior, controlled races | Hosted Cloudflare production behavior |
| CI | Reproducible execution of the local harness on the CI runner | Deployed Worker, live Registry, FCM delivery, Android ringing |
| STAGING WORKER | Exact deployed Worker behavior after separate deployment approval and live verification | Physical phone behavior unless tested on device |
| PHYSICAL DEVICE | Observed device notification/ringtone/Answer behavior under recorded conditions | General behavior on every OEM/device/network |

A green local harness is not a physical-device PASS and is not a production PASS.

## 8. Current evidence snapshot

| Item | Status |
|---|---|
| PR #360 Queue-only local DO harness | 4 tests PASS in CI; isolated Queue evidence only |
| PR #366 synthetic Pair ID / Block / Unblock crypto vectors | Push and PR tests PASS |
| PR #367 strict JSON boundary vectors | Push and PR tests PASS |
| PR #368 JCS canonicalization vectors | Push and PR tests PASS |
| PR #368 Evidence Registry Validator, including Android enrollment tests and isolated staging debug APK build | Push and PR jobs PASS |
| Pair Coordinator runtime class | NOT IMPLEMENTED |
| Pair Coordinator local DO tests | NOT RUN |
| Pair-wide Queue Claim / final Answer enforcement | NOT IMPLEMENTED / UNKNOWN_NOT_PROVEN |
| Hosted Worker / live Registry / production records | NOT VERIFIED |
| Locked-screen ringing / physical phone / WebRTC | UNKNOWN_NOT_PROVEN |

PR #360's Queue harness is based on a 30-second Queue source lineage. The separate 120-second PR #353 ancestry mismatch remains a distinct issue; this Pair Coordinator design must not silently choose or port either lifecycle.

## 9. Explicit non-actions

This document makes no changes to:
- a05 HTML, JS, WebRTC, ICE/STUN, saved friends, QR, identity keys, or existing Block UI;
- Android source, ringtone service, CallStyle notification, Answer handoff, or FCM;
- Queue DO runtime, Queue manifest, existing Queue harness, or its dependencies;
- Friendship Registry, Gateway, private Coordinator, any deployed Worker, DO namespace, schema, migration, route, or binding;
- CORS, PUBLIC_ORIGIN, Origin allowlists, secrets, Firebase configuration, Render, Cloudflare deployments, or Pages;
- existing Legacy/V2 Block records or relationships.

No merge, deployment, secret operation, production configuration change, or physical-device claim is authorized.

## 10. Decision

**IMPLEMENT NOW:** keep this as the test design and review it against PR #361–#368.

**DEFER:** Pair Coordinator class, protocol runtime helpers, DO binding/schema/migration, call-path integration, Android integration, staging deployment, and production deployment until all prerequisite gates are closed and separately reviewed.

**Acceptance rule:** do not mark Pair Coordinator runtime ready until the complete local DO matrix passes against the actual implementation, the lockfile is committed, and all source-level security gates are closed.
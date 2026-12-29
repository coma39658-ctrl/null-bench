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

Pair-state and Origin-lifecycle cases in sections A–E, G, and H must execute against the actual Coordinator Durable Object using the Cloudflare local runtime and real storage transactions. Section F is explicitly a separate downstream integration acceptance suite; it must not be counted as Pair-DO-only evidence.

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

### F. Separate downstream call-path integration acceptance suite — NOT Pair DO-only evidence

These cases cannot be proved by the Pair Coordinator Durable Object alone and must not be counted toward the isolated Pair DO harness result. They are later acceptance requirements after G5 is closed, using the actual Gateway/private Coordinator, Queue DO, and final Answer authority in separate component/integration suites. Mocks of these components are not integration proof. These requirements are not permission to integrate the Coordinator into call delivery.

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

## 11. Normative compatibility amendments from PR #370

This section is a required clarification to sections 4–7 and supersedes any less-specific wording above. It incorporates PR #370 C1–C5 without changing runtime scope.

### 11.1 Evidence boundary for call-path cases (C1)

Section 5.F cases 33–39 are downstream integration acceptance requirements, not Pair DO-only tests:
- Gateway/private Coordinator admission races require the actual Gateway and private Coordinator component suites.
- Block-before-Claim requires the actual Queue DO plus the defined Coordinator authorization boundary.
- Block-after-Claim/before-Answer requires the actual final Answer authority.
- Android Answer, notification, ringtone, Reject/Cancel, and missed-call delivery require their own Android/device and call-lifecycle evidence.
- Pair DO tests may establish only the Pair DO state/serialization contract. A fake Gateway, Queue, or Android receiver cannot establish downstream enforcement.

The later integration suites remain blocked until G5 and the relevant authorization-boundary design are closed. No call-path integration is implemented by this document.

### 11.2 Origin relationship enrollment/finalization/revoke acceptance cases (C2)

Add the following cases to the actual Pair DO plus isolated test target-relationship DO suite. The target DO must be test-only and use the same local Cloudflare runtime; it must not bind to the live Registry or deployed services.

45. A challenge binds the authoritative source relationship ID, source Origin, target Origin, Pair ID, nonce, server issue time, and expiry. Client-supplied identity or relationship fields cannot override Registry-derived values.
46. One consent proof is insufficient; duplicate signer, unknown signer, altered transcript, wrong source Origin, and stale proof are rejected.
47. Exactly two distinct authoritative participants sign identical canonical bytes at their respective source Origins; each proof submission Origin equals that signer's sourceOrigin.
48. Finalize is denied if pair state is BLOCKED, source relationship is revoked/inactive, an allowlist entry is removed, either proof is stale, or the challenge has expired.
49. Finalize records an immutable intent before target creation. Target relationship creation is idempotent create-if-absent; only the exact matching intent may activate the relationship reference in the Pair DO.
50. A target relationship created before Pair DO commit remains unreachable/inactive until the matching Pair DO commit succeeds; an orphan is never inferred to be active.
51. Exact retry with the same idempotency key and identical intent is idempotent; changed intent under the same key conflicts and cannot replace the original.
52. If Block linearizes before challenge, consent, or finalize activation, activation is denied. If finalize commits first, the subsequent Block is reflected according to the Pair DO's serialized order; no stale finalize may clear or bypass it.
53. Revoke racing finalize and Block is serialized with explicit, asserted outcomes; revoked source/target relationships cannot remain newly activated.
54. Restart/reconstruction after each finalize phase resumes only the same immutable intent. No replacement transcript, inferred consent, or client-selected relationship ID is accepted.

The test suite must assert both response outcomes and durable state after each race/restart. The exact linearization points and target-create/Pair-commit ordering must be specified in the future runtime design before these cases are implemented.

### 11.3 Exact Legacy reconciliation transcript inputs (C3)

Before implementation, the reconciliation transcript and verifier must bind all of the following authoritative values:
- both old directed Legacy record digests and sequence numbers;
- both Legacy fingerprints and both authoritative Legacy-to-V2 identity mappings;
- Registry-held V2 SPKI fingerprints and identity/key binding evidence;
- old and new V2 relationship IDs;
- old and new Legacy-to-V2 cross-certification statement hashes;
- the new V2 Pair ID and protocol/version;
- a fresh nonce and server-assigned issue/expiry times;
- the exact reconciliation outcome and current Pair state version.

Either verified old directed BLOCKED state initializes the new pair as BLOCKED. Old CLEAR/blocked:false records must never silently initialize the new pair as CLEAR. Establishing CLEAR requires both participants to sign the exact new reconciliation transcript under the approved V2 identity keys. Old Legacy signatures are evidence for validating the old records, not substitutes for the new two-party reconciliation signatures.

Missing, stale, conflicting, revoked, changed-key, unavailable, or relationship/hash-mismatched evidence remains UNRECONCILED and denies activation/calls. Stable Legacy DO storage alone is not proof of semantic continuity. Reconciliation retries must be idempotent and must not silently rebind an identity or relationship.

### 11.4 Exact 30-second and 120-second clock boundaries (C4)

Use server-assigned issuedAt; do not rebase timestamps using a client clock and do not refresh signatures to extend an existing challenge. Test these elapsed-time values explicitly:
- 29,999 ms: signature/commit freshness may pass if every other condition passes.
- 30,000 ms: define one inclusive/exclusive rule in the normative protocol and assert it consistently at proof verification and final commit.
- 30,001 ms: reject as stale, even while the outer challenge expiry remains open.
- 119,999 ms: reject as stale if the 30-second freshness limit has elapsed, even though the outer expiry remains open.
- 120,000 ms: define and test the outer-expiry boundary consistently.
- 120,001 ms: reject as expired.

The 30-second freshness clock and 120-second outer challenge lifetime are separate checks. Cancellation-proof freshness remains a separate protocol clock. This test design does not select or port a 30s/120s call TTL lineage; PR #359's ancestry mismatch remains unresolved until separately reconciled.

### 11.5 Composed strict-byte-to-signature pipeline (C5)

The future integration acceptance suite must test the complete sequence, not isolated helper success alone:
1. Raw request bytes are decoded with fatal UTF-8 and the PR #367 boundary rules: reject BOM, raw or escaped duplicate keys, non-NFC strings, unpaired surrogates, unsafe integers, negative zero where the E-ZERO boundary requires rejection, malformed escapes, and trailing data.
2. Validate the exact protocol schema and exact field set; reject unknown, missing, duplicate, or wrongly typed fields.
3. Apply RFC 8785 JCS to the validated data without Unicode normalization; NFC rejection occurs at the input boundary, not inside JCS.
4. Compute SHA-256 over the exact canonical UTF-8 bytes.
5. Verify P-256/SHA-256 signatures in 64-byte IEEE-P1363 r||s form against Registry-derived authoritative SPKI, never client-selected keys.
6. Verify challenge freshness, exact signer/source-Origin binding, Pair membership, relationship status, expected state version, nonce/replay state, and the final durable transaction.

For PR #365 UNBLOCK, require exactly two sorted participantSources entries, exactly one proof per authoritative participant, no duplicate or unknown signer, each proof submission Origin equal to that signer's sourceOrigin, both signatures over byte-identical canonical statements, and coordinationOrigin used only for challenge/consent relay. Any changed byte, signer, key, Origin, relationship, state version, nonce, or proof count must reject without mutation.

PR #366–#368 helpers and fixtures remain offline test references only. They are not production parser/canonicalizer/verifier implementations and must not be imported as such without a separate implementation review.

### 11.6 Updated evidence classification

| Suite | What a passing result can establish | What it cannot establish |
|---|---|---|
| Pair DO local runtime suite | Pair DO state, serialization, Origin lifecycle, and durable storage behavior under the selected local runtime | Gateway, Queue Claim, final Answer, FCM, Android ringtone, hosted Cloudflare behavior |
| Gateway/private Coordinator integration suite | Actual admission and authorization boundary behavior in the tested code/runtime | Queue Claim, final Answer, phone delivery |
| Queue + Coordinator boundary suite | Actual Block-before-Claim behavior in the tested local integration | Final Answer or physical device behavior |
| Final Answer authority suite | Server-side final Answer authorization boundary in its tested environment | Android lock-screen notification/ringtone or WebRTC media |
| Physical Android device test | Observed lock-screen notification/ringtone/Answer behavior on the recorded device/configuration | General behavior on all OEMs/networks or production-wide guarantee |

A green Pair DO harness is not evidence that the Gateway, Queue Claim, final Answer, FCM, Android ringtone, or WebRTC path is protected.

## 12. Updated disposition

**IMPLEMENT NOW:** retain this document-only design, including the C1–C5 amendments above, for further review.

**DEFER:** Pair Coordinator runtime, parser/canonicalizer/signature production helpers, DO schema/binding/migration, Origin lifecycle runtime, Gateway/Queue/Answer integration, Android integration, staging deployment, and production deployment until G3–G9 and the protocol/time-lineage blockers are individually closed and separately reviewed.

No merge, deployment, secret/configuration operation, production setting change, a05/QR/WebRTC/STUN change, or existing Legacy/V2 record mutation is authorized. PR #369 remains Draft and unmerged.

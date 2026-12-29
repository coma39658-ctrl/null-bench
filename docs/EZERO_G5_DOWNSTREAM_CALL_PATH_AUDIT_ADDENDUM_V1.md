# E-ZERO G5 Downstream Call-Path Audit Addendum V1

Status: **DOCUMENTATION ONLY / SOURCE AUDIT / NOT IMPLEMENTED / NOT DEPLOYED**
Related: PR #361, #369, #372, #373; Queue local DO harness PR #360.
Baseline: frozen a05 and existing call delivery behavior remain unchanged.

## 1. Purpose

This addendum maps the read-only G5 source findings to the downstream integration requirements already listed in PR #369 section 5.F. It closes no runtime gate. It defines separate acceptance suites and evidence boundaries for the actual call path.

## 2. Source-audit findings

Audited source branch: `ezero-a05-android-answer-handoff-contract-staging-20261228`.

| Boundary | Source finding | G5 status |
|---|---|---|
| Friendship Registry | `/v1/authorize-call` checks a relationship Durable Object and exact configured Origin; no Pair-wide state check in this path | Relationship-scoped only |
| Caller Pending Gateway | Calls Registry `/v1/authorize-call`, then private Coordinator; no Pair Coordinator lookup | Pair check absent |
| Private Coordinator | Independently calls Registry `/v1/authorize-call` again before installation resolution, Queue creation and opaque FCM wake | Pair check absent; duplicate relationship-scoped check |
| Queue Claim | `/v1/claim` verifies recipient installation challenge/signature and one-use claim; no Pair state lookup | Pair check absent |
| Android Answer | Android retrieves a signed invite and launches MainActivity; source explicitly says WebRTC handoff is not enabled | Final Answer not implemented/proven |
| Legacy authorization | PR #345 defines a separate `/v1/authorize-legacy-call` candidate; the audited Registry worker exposes only `/v1/authorize-call`; Legacy route is not shown wired into this delivery chain | Integration absent / unknown |
| a05 handoff | No public `window.EZERO_AUTO_CALL.openInvite/accept/decline` API; startup invite parsing and existing explicit Accept remain the candidate path | Android-to-a05 handoff unproven |

These are source-level findings only. They do not establish deployed Worker behavior or physical-device behavior.

## 3. Required separate downstream integration suites

The following tests must run against the actual relevant components and their real local runtime. Pair DO-only tests or mocks cannot satisfy these cases.

### A. Registry and Caller Gateway

1. Valid active relationship and CLEAR pair state permits pending-call admission.
2. BLOCKED, missing, stale, conflicting, revoked, or unavailable pair state denies admission.
3. Block linearized after Registry relationship authorization but before Gateway admission prevents admission.
4. Client-supplied Pair ID, fingerprints, relationship IDs, Block status, or state version cannot override authoritative Registry/Pair data.
5. Exact Origin mismatch denies without forwarding or rewriting Origin.

### B. Private Coordinator

6. A second relationship-scoped Registry check cannot substitute for Pair-wide authorization.
7. Block between Gateway authorization and private Coordinator admission denies Queue creation and FCM wake.
8. Coordinator outage or unknown Pair state fails closed.
9. Replayed or stale Gateway authorization cannot be used after a newer Block version.
10. Retries are idempotent and do not create duplicate Queue records or FCM wake requests.

### C. Queue Claim

11. Block after Queue insertion but before Claim denies Claim.
12. Block racing Claim has a defined linearization point; no Claim succeeds after Block has linearized.
13. Pair state is revalidated by an authoritative server boundary at Claim; recipient installation signature alone is insufficient.
14. Pair authority unavailable, stale, or conflicting at Claim denies Claim.
15. A previously issued challenge cannot bypass a newer Block.
16. Reject, caller Cancel, expiry, and missed-call synchronization remain idempotent and do not clear Block.

### D. Final Answer and Android handoff

17. Block after Claim but before final Answer denies final Answer at a server-side authoritative boundary.
18. Claim success is not treated as final Answer authorization.
19. A stale or replayed invite/claim cannot bypass a newer Block.
20. Android opens only the exact allowlisted HTTPS invite URL; it does not reconstruct, rewrite, persist, or expose reusable call capability.
21. Existing a05 validation, explicit Accept, and media permission flow remain in force.
22. Android lock-screen notification/ringtone, Answer/Reject and caller cancellation require separate physical-device evidence; local Worker tests cannot pass these criteria.

### E. Legacy authorization path

23. Legacy call authorization is explicitly routed through the approved Legacy authorization boundary; absence of that route denies Legacy call admission.
24. Active Legacy-to-V2 cross-certification, authoritative mapping, exact Origin, signed invite and one-use callId/nonce are all verified server-side.
25. Either historical directed Block, unknown reconciliation, stale relationship/hash, revoked mapping or conflict denies Legacy call admission.
26. Legacy authorization is checked at the relevant Gateway, private Coordinator, Queue Claim and final Answer boundaries; a one-time initial check is not sufficient.
27. Legacy Block/Unblock cannot be inferred from V2 CLEAR or from old directed `blocked:false` records; the approved bilateral reconciliation/Unblock protocol is required.
28. Legacy path failure does not alter ordinary V2/a05 relationship, QR, keys, Block records or unrelated friends.

## 4. Required race cases

At minimum, the integration suites must deterministically test:

- Block between Gateway authorization and private Coordinator admission.
- Block between Queue creation and Queue Claim.
- Block between Queue Claim and final Answer.
- Block racing each boundary's authorization commit.
- Pair DO outage or state corruption at each required boundary.
- Legacy cross-certification revoke racing pending admission, Claim and Answer.
- Reject/Cancel/expiry/missed-call sync racing Block.
- Unrelated pair remains unaffected.

Each test must assert both the returned result and durable state. Use the actual Queue DO and actual Pair authority integration; no Map-only mock or source-string assertion may be counted as runtime evidence.

## 5. Evidence boundary

| Evidence | Can establish | Cannot establish |
|---|---|---|
| SOURCE | Routes, checks and missing integration in reviewed source | Runtime serialization or deployed behavior |
| LOCAL DO HARNESS | Actual local DO state/storage/claim behavior | Gateway-to-Queue integration unless actual components are composed |
| LOCAL COMPONENT INTEGRATION | Tested Gateway/Coordinator/Queue/Answer authorization boundary behavior | Hosted deployment or physical phone behavior |
| CI | Reproducible execution of the above on CI runner | FCM device delivery, lock-screen ringtone, WebRTC media |
| STAGING WORKER | Exact deployed Worker behavior after separate approval and verification | Physical phone behavior |
| PHYSICAL DEVICE | Observed device ringtone, lock-screen controls and Answer handoff under recorded conditions | Universal OEM/network guarantee |

PR #360's four passing Queue tests establish only Queue DO local runtime behavior for the tested source lineage. They do not establish Pair-wide Block enforcement, Gateway/Coordinator integration, final Answer authorization, FCM delivery or Android ringing.

## 6. Disposition

- **G5: FAIL / RUNTIME INTEGRATION BLOCKED** until the actual downstream suites above pass.
- **IMPLEMENT NOW:** retain this audit addendum as test-design documentation only.
- **DEFER:** Pair Coordinator runtime integration, Gateway/Coordinator/Queue/Answer runtime changes, Legacy route wiring, Android handoff and deployments until G3–G9, protocol compatibility and 30s/120s time lineage are individually closed and separately reviewed.
- **REJECT:** treating the initial Gateway authorization, Queue installation signature, or a green Pair DO-only harness as proof of pair-wide Block enforcement.

No runtime, Worker route, DO binding/schema/migration, secrets, CORS, PUBLIC_ORIGIN, Render, Cloudflare deployment, Android, a05, QR, WebRTC, STUN, existing relationship or Block record is changed. No merge or deployment is authorized.

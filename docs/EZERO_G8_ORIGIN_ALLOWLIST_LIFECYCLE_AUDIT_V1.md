# E-ZERO G8 Origin Allowlist Lifecycle and Configuration Ownership Audit V1

Status: **DOCUMENTATION ONLY / READ-ONLY SOURCE AUDIT / PROPOSED DESIGN / NOT DEPLOYED**
Related: PR #354 Origin-scoped mutual consent; PR #355 Pair Coordinator contract; PR #361 pre-implementation audit; PR #364/#365 signed protocol clarifications; PR #369 local DO harness design.
Baseline: preserve frozen a05, existing saved-friend relationships, QR, identity keys, foreground WebRTC and current call delivery.

## 1. Decision

**G8: PARTIAL / BLOCKED FOR RUNTIME.** Existing Registry source enforces exact equality against one configured `PUBLIC_ORIGIN`. It does not implement a reviewed multi-Origin allowlist lifecycle, enrollment ownership, rotation, revocation, or active relationship shutdown semantics.

The current staging manifest sets `PUBLIC_ORIGIN` to `https://coma39658-ctrl.github.io`. This is a source/config observation only; it does not prove live deployed configuration.

Do not change shared `PUBLIC_ORIGIN`, broaden CORS, add wildcard origins, or deploy a second Origin during this audit.

## 2. Verified current source boundary

Inspected:
- `signaling/ezero-friendship-registry-v1/worker.mjs` (blob `cdfd1d81e033b9c79a1d88ea77f5bf534227bd9e`)
- `signaling/ezero-friendship-registry-v1/wrangler.jsonc` (blob `e83284ae4b9372fe86c19c2f5618fd4980c2bae7`)

Findings:
1. Registry has a single `PUBLIC_ORIGIN` configuration value in the inspected manifest.
2. Existing V2 transcript validation requires `transcript.origin === publicOrigin`; it is not a multi-Origin allowlist.
3. Existing Worker routes and relationship DO authorization are scoped to existing relationship IDs. They do not establish an Origin-scoped Pair Coordinator runtime.
4. Existing relationship DO records and key bindings are not automatically transferable to another Origin. A second Origin must not be treated as an alias for the first.
5. No live deployment, secret/configuration state, multi-Origin allowlist, or production revocation behavior was verified.

## 3. Normative Origin identity rules

A future allowlist must store canonical HTTPS Origins, not arbitrary URLs:
- Scheme must be exactly `https`.
- Host must be a valid canonical DNS name or explicitly approved IP literal if the product policy allows it; default policy should reject IP literals.
- No username/password, path other than empty or `/`, query, fragment, wildcard, opaque origin, or non-default port unless separately reviewed.
- Normalize using a single specified WHATWG URL parser and compare the serialized `URL.origin` byte-for-byte after validation. Reject non-canonical input rather than silently normalizing user input into a different authority.
- Reject duplicate entries after canonicalization and reject Unicode/IDNA ambiguity unless the canonical ASCII host is explicitly recorded.
- `http://localhost` and development origins are not production allowlist entries.
- A request Origin must be present where required and must exactly match the authorized Origin for that protocol action. Missing, `null`, malformed, multiple, or mismatched Origin is denied.
- Never accept `Origin` from a JSON body, forwarded header, query parameter or caller-selected value as a substitute for the browser's request Origin.
- CORS response headers are not authorization. Server-side Origin and relationship/key checks remain mandatory.

These are proposed requirements; they are not implemented by the inspected Registry Worker.

## 4. Configuration ownership and change control

The design must name one accountable configuration owner and a separate reviewer before runtime. A proposed safe process:
1. Maintain a versioned allowlist policy as reviewed source/configuration, not as a client-editable endpoint.
2. Every addition/removal/rotation is a separately reviewed change with an explicit change record: canonical Origin, business purpose, owner, approval, effective time, expiry/review date and affected relationship IDs.
3. Require two-person review for production allowlist changes. A user or relationship participant cannot unilaterally add a trusted server Origin.
4. Keep staging/test Origins in a separate environment and namespace. Never share staging allowlist state with production.
5. Do not update shared `PUBLIC_ORIGIN` to solve Render/Pages mismatch. Do not add wildcard CORS or Origin forwarding.
6. Configuration rollout must be read-only validated before activation; unknown config version or failed load means deny, not fallback to a permissive default.
7. Record a digest/version of the effective allowlist with each Origin-scoped relationship enrollment so future checks can detect policy drift.

Exact owner identity and deployment approval workflow remain OPEN; no owner is inferred here.

## 5. Enrollment and relationship binding

An Origin-scoped relationship is a distinct security relationship, not an alias:
- Each participant signs the same canonical enrollment statement on their own exact source Origin, using the existing non-exportable key bound to that source relationship.
- The target coordination Origin is explicitly bound in the signed transcript as a relay/coordinator, not as a participant's source Origin.
- Proof submission Origin must exactly equal the signer’s declared source Origin, as required by PR #364/#365.
- The Registry-held SPKI and active relationship/key state are authoritative. Client-supplied fingerprints or SPKI values alone cannot bootstrap membership.
- Both participants must consent to the same target Origin and transcript. One participant cannot silently move the other participant's relationship.
- New Origin relationship IDs and replay namespaces are distinct from existing a05/V2 relationships. Never reuse an old relationship ID or export/rebind private keys.
- Pair Coordinator bootstrap must use G3 authoritative membership and G4 historical Block reconciliation before the new relationship can become active.
- A relationship remains pending/inactive until the exact Pair Coordinator finalization commit is durably confirmed. A partial target record is not usable.

## 6. Rotation, removal and revocation semantics

The implementation contract must distinguish:
- **Allowlist removal:** stops new enrollment and new authorization from that Origin after the effective policy version.
- **Relationship revocation:** invalidates the specific Origin-scoped relationship and its authorization proofs; it must not delete or rewrite the original a05 relationship, saved friend, QR, keys, or Block history.
- **Key rotation:** requires fresh authoritative key binding and consent according to a separately specified ceremony; old signatures cannot authorize the new key.
- **Origin ownership/domain change:** treated as a new Origin and new consent ceremony, not as a silent redirect or DNS alias.
- **Pair Block:** remains pair-wide and survives Origin removal, relationship renewal and key rotation. Removing an Origin cannot clear Block.
- **Bilateral Unblock:** must use the current PR #365 transcript, current Block digest/version and both authoritative participant signatures. Origin allowlist changes cannot substitute for Unblock.
- **Active WebRTC sessions:** G6 semantics are a separate unresolved implementation boundary. G8 revocation must not claim remote media termination until a verified session-control path exists.

Revocation should be monotonic and fail closed. A stale cached allowlist or stale relationship authorization must not re-enable a revoked Origin. The exact propagation mechanism, cache TTL and online/offline behavior remain OPEN and must be tested.

## 7. Required failure behavior

| Condition | Required result |
|---|---|
| Origin missing, null, malformed or multiple | DENY |
| HTTP or wildcard Origin | DENY |
| Origin not in exact environment allowlist | DENY |
| Allowlist missing, corrupt, unavailable or version unknown | DENY / fail closed |
| Allowlist entry expired or revoked | DENY |
| Origin differs from signer source Origin | DENY |
| Coordination Origin confused with participant source Origin | DENY |
| Redirect or host alias used to change Origin | New consent required; no silent trust |
| Stale relationship/key binding or revoked SPKI | DENY |
| Pair state unknown, blocked or unreconciled | DENY |
| CORS preflight succeeds but server authorization fails | DENY; CORS is not authentication |
| Allowlist update races with enrollment/finalize | Serialize/revalidate policy version; stale finalize denied |
| Old Origin is removed while an existing relationship remains | Explicit revocation policy required; never silently transfer to another Origin |

## 8. Required local test plan

Before any runtime:
1. Canonical HTTPS Origin accepted exactly.
2. HTTP, credentials, path, query, fragment and non-approved port rejected.
3. Trailing-dot, case, IDNA and Unicode lookalikes handled deterministically.
4. Missing, `null`, malformed, comma-separated and mismatched Origin rejected.
5. JSON-body Origin and forwarded-header spoofing do not override request Origin.
6. Exact allowlist environment separation: staging entry is not accepted in production and vice versa.
7. Duplicate canonical entries rejected.
8. Unknown/corrupt allowlist version fails closed.
9. Add/remove/expiry policy version changes invalidate stale authorization.
10. Allowlist removal racing with enrollment/finalize cannot activate stale intent.
11. Source Origin and coordination Origin are distinct transcript fields and cannot be swapped.
12. Each participant proof is submitted from that participant's exact source Origin.
13. Both participants sign identical canonical transcript bytes and target Origin.
14. Revocation prevents new authorization and cannot clear pair Block.
15. Origin/domain rotation requires fresh mutual consent; no redirect alias.
16. Old a05 relationship, keys, QR and saved-friend records remain byte-for-byte unchanged.
17. Pair Coordinator outage or unknown pair state denies authorization.
18. CORS configuration alone never makes a request authorized.
19. Cross-Origin activation cannot complete if G3 bootstrap or G4 reconciliation is missing.
20. Unrelated pair and unrelated Origin state remain unchanged.

Tests must use the real selected local Worker/DO runtime and actual production validation helpers once implemented; source-text assertions alone are insufficient.

## 9. Evidence classification

| Layer | Finding | Status |
|---|---|---|
| SOURCE | Existing Registry exact-match check against single `PUBLIC_ORIGIN` | VERIFIED in inspected source |
| SOURCE | Multi-Origin allowlist lifecycle and revocation | NOT IMPLEMENTED in inspected source |
| SOURCE | PR #364/#365 source-Origin proof rules | Design contract, not runtime proof |
| CONFIG | Staging manifest value observed | SOURCE ONLY; live config UNKNOWN |
| LOCAL TEST | G8 test suite | NOT IMPLEMENTED |
| STAGING WORKER | Multi-Origin behavior | UNKNOWN_NOT_PROVEN |
| PHYSICAL DEVICE | Cross-Origin enrollment/call behavior | UNKNOWN_NOT_PROVEN |

## 10. Disposition

**IMPLEMENT NOW:** keep this audit as documentation and freeze exact Origin validation, configuration ownership, enrollment binding, revocation and failure semantics before runtime.

**DEFER:** allowlist service/config changes, additional Origin activation, Registry/Pair DO runtime, revocation propagation, Android/a05 integration and deployment until ownership and protocol gates are closed and reviewed.

**REJECT:** wildcard CORS, broadening shared `PUBLIC_ORIGIN`, treating redirects/DNS aliases as consent, trusting forwarded/body Origin, reusing old relationship IDs/keys, or treating CORS as authorization.

No runtime, Worker route, DO binding, secret, CORS, `PUBLIC_ORIGIN`, Render, Cloudflare deployment, Android, a05, QR, WebRTC, STUN, existing relationship or Block record is changed. No merge or deployment is authorized. PR #369 remains Draft and unmerged.

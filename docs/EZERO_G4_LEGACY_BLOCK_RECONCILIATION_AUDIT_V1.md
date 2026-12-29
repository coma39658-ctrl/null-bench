# E-ZERO G4 — Legacy Block Reconciliation Read-Only Audit V1

Status: **AUDIT ONLY — SOURCE REVIEWED — NO RUNTIME CHANGE — NOT DEPLOYED — NOT PHONE-VERIFIED.**

## 1. Decision summary

G4 is **PARTIAL / BLOCKED FOR RUNTIME**.

The PR #345 source introduces a stable Legacy-fingerprint-pair Durable Object ledger and monotonically increasing per-actor sequence numbers. That is a useful persistence primitive, but it does not yet establish safe end-to-end continuity of the existing Legacy Block state across a newly created V2 relationship or cross-certification.

The current implementation deliberately fails closed when stored access state is tied to an old V2 relationship ID, old cross-certification statement hash, or old V2 participant key. This prevents an unknown state from silently becoming callable, but it does not automatically migrate an existing Block decision into the new relationship. A fresh relationship requires new signed access-state updates before authorization can proceed. The current source does not prove that an existing local a05 Block is ever uploaded into this ledger.

Do not implement the Pair Coordinator or change call authorization until the reconciliation semantics and the complete old-state inventory are closed.

## 2. Read-only source evidence

Repository: `coma39658-ctrl/null-bench`

Reviewed source candidate:
- PR #345, branch `ezero-stable-legacy-block-ledger-staging-20261228`.
- `signaling/ezero-friendship-registry-v1/worker.mjs`, blob SHA `b273597603ce5547e86df38a5e9a1391c0ab26bb`.
- `signaling/ezero-friendship-registry-v1/wrangler.jsonc`.
- `tests/test_ezero_legacy_call_authorization_contract_20261227.cjs`.
- `android/EZERO_LEGACY_CALL_AUTHORIZATION_STAGING_V1.md`.

### G4-A — Stable pair storage exists in source

`legacyPairObjectName(a,b)` sorts the two Legacy fingerprints and derives a deterministic name from the `E-ZERO-LEGACY-FRIEND-PAIR-1:` domain prefix. `EzeroLegacyFriendPair` stores directed actor state in its `states` object. Each actor's state includes target Legacy fingerprint, actor V2 fingerprint, binding statement hash, Block value, sequence, signature/public key, relationship ID and update time.

The Pair DO rejects a sequence less than or equal to the stored sequence, except an exact idempotent retry. Its `blockConcurrencyWhile` serializes operations within that one Pair DO.

Classification: **SOURCE PASS for stable pair-keyed storage and per-actor monotonic sequence only.** This is not proof of migration, multi-object atomicity, hosted DO behavior, or phone behavior.

### G4-B — Current relationship binding makes old state unavailable

The Relationship DO's `/legacy-access/update` requires:
- an ACTIVE V2 relationship;
- an ACTIVE Legacy-to-V2 cross-certification;
- exact current relationship ID and Origin;
- the current cross-certification statement hash;
- actor and target Legacy-to-V2 mappings;
- actor V2 signature verified against the Registry relationship participant key.

The pair ledger stores the relationship ID and binding hash with each directed state.

The `/authorize-legacy-call` path then requires both directed states to match the current relationship ID, current binding statement hash, reverse target fingerprints, and current V2 participant fingerprints. Missing or stale values return `LEGACY_FRIEND_ACCESS_STATE_UNKNOWN`; a stored `blocked:true` returns `LEGACY_FRIEND_BLOCKED`.

Consequences:
1. The old pair ledger record is not erased when a new relationship is created.
2. The old record is not automatically accepted as current authorization state.
3. A newly certified relationship remains unable to call until both directed states are reissued under its current binding and participant mapping.
4. Until those states are present, the call path fails closed. This is safe denial, not successful state reconciliation.

Classification: **SOURCE PASS for fail-closed stale-state rejection; FAIL for automatic continuity/reconciliation.**

### G4-C — Existing local Legacy Block enrollment is not proven

PR #345 documentation states that the a05 Legacy saved-friend records are local and that the client-side Block/Unblock UI is not connected to the authenticated Registry synchronization route. The current a05 page is not connected to this backend path.

No reviewed source proves that every pre-existing local Block has been enumerated, authenticated by its owner, and written to the stable Pair ledger. Therefore the server ledger cannot be treated as a complete authoritative copy of all existing user Block decisions.

Classification: **UNKNOWN_NOT_PROVEN for migration of existing local Block state.**

### G4-D — Unblock protocol compatibility is unresolved

PR #345 Legacy access updates are directed, actor-signed updates with per-actor increasing sequence. The PR #362/#364 protocol line defines a bilateral Unblock over the current Block state/version and digest, with both participants signing the same challenge-bound statement. PR #363 identified the difference between directed Legacy Unblock and bilateral Pair Unblock as a compatibility blocker.

A unilateral `blocked:false` update in the old Legacy endpoint must not be treated as equivalent to the newer bilateral Unblock ceremony. A stale Unblock must never clear a newer Block.

Classification: **FAIL for protocol equivalence; BLOCKER before runtime integration.**

### G4-E — Test evidence is not a real Pair DO migration proof

The PR #345 tests include source-contract assertions and a test fixture whose Pair namespace is Map-backed. The relationship-recreation test directly reuses a fixture Pair object and submits a later sequence under a different relationship ID; this tests the Pair DO's sequence behavior but bypasses the full production relationship/cross-certification lifecycle.

The later fresh-binding test rotates V2 keys, registers a new binding, verifies that authorization fails with unknown access state, then explicitly reissues both directed states. It verifies that a reissued `blocked:true` state still denies a call until the test submits an explicit Unblock. This is useful synthetic evidence for the intended fail-closed/reissue path, not proof that a real historical local Block is automatically reconciled.

PR #360's Cloudflare local runtime harness covers the offline call Queue DO, not `EzeroLegacyFriendPair` or a cross-relationship Pair Coordinator. No reviewed evidence demonstrates real Pair DO concurrent update/read behavior, eviction/reconstruction, crash recovery, or atomic coordination with multiple Relationship DOs.

Classification: **PARTIAL for synthetic source tests; UNKNOWN_NOT_PROVEN for actual Pair DO runtime and cross-object races.**

## 3. Required G4 invariants before implementation

1. **Old Block is sticky:** any authenticated historical `blocked:true` remains an effective deny after relationship recreation, cross-certification renewal, or V2 key rotation. No new relationship may turn it into an allowed call.
2. **Unknown is deny:** missing, incomplete, conflicting, stale, or unverifiable historical state cannot be interpreted as clear.
3. **Old clear is not consent:** historical `blocked:false` must not silently authorize a new relationship or new identity mapping.
4. **Only bilateral Unblock clears a Block:** require the exact current pair state version/digest and two participant signatures; a stale or unilateral clear cannot win a race.
5. **Authoritative bootstrap:** derive Legacy/V2 identities and active relationship/key mappings from Registry-held records, not client-supplied fingerprints or relationship IDs.
6. **No destructive migration:** do not delete or rewrite Legacy saved friends, QR identity, non-exportable keys, V2 friendships, or existing local Block records.
7. **Pair-wide serialization:** reconciliation, Block, Unblock, relationship activation, queue claim and final Answer must share a reviewed pair-level serialization/authorization boundary. A check in one Relationship DO is not a cross-DO transaction.
8. **Revocation is not deletion:** cross-certification revocation must not erase the pair Block ledger or weaken a previously established Block.
9. **Auditable idempotency:** migration/reconciliation retries must be deterministic and must not lower sequence/version or overwrite a newer Block.

## 4. Safe reconciliation design to review — not implemented

Before any runtime code, define a versioned server-side reconciliation ceremony:

- Read the existing pair ledger and all available Legacy Block evidence without mutating it.
- Verify the active Registry relationship, participant SPKIs, Legacy-to-V2 mappings, prior binding digests, and source relationship IDs.
- Preserve any verified historical Block as a sticky pair-level deny/tombstone independent of a particular relationship ID or binding hash.
- If historical evidence is missing or conflicting, keep the pair in UNKNOWN/DENY; never infer clear.
- Bind the new relationship to the same stable pair authority before activation.
- Require fresh authenticated participant state for the new mapping. A historical clear cannot be carried forward as consent.
- Clear a sticky Block only through the current bilateral Unblock protocol, with both signatures over the exact current Block digest/version and a one-use challenge.
- Make activation and reconciliation atomic at the pair authority; do not activate a new relationship first and reconcile later.
- Keep ordinary V2 calling and unrelated friend pairs unchanged.

This section is a design proposal only. It is not permission to change Worker code, DO schema, migrations, secrets, Origin/CORS, deployment, a05, Android, FCM, or WebRTC.

## 5. Acceptance tests required before runtime

- Existing Legacy local Block is detected and cannot be bypassed by new V2 relationship creation.
- Existing server-side Block survives cross-certification renewal and V2 key rotation.
- Old `blocked:false` alone never activates a new pair.
- Missing/ambiguous/contradictory old records remain DENY.
- Both participants' bilateral Unblock signatures bind the exact current pair ID, state version, Block digest, source Origins/relationships, and one-use nonce.
- Stale Unblock racing with a newer Block cannot clear it.
- Block racing with relationship activation, pending gateway, private Coordinator, queue claim and final Answer is serialized or denied.
- Reconciliation retries are idempotent; replayed or lower sequence updates fail.
- Pair DO eviction/reconstruction preserves state; real local runtime harness uses Cloudflare DO storage/serialization rather than Map mocks.
- Revoking a Legacy cross-certification never deletes the pair Block tombstone.
- Unrelated friend pairs and ordinary V2 call authorization remain unchanged.
- Exact before/after equality proves no local Legacy friend, QR, key, or existing call state was rewritten.

## 6. Evidence ledger

| Layer | Result | Meaning |
|---|---|---|
| PR #345 source | PARTIAL | Stable Legacy Pair ledger exists; automatic cross-relationship reconciliation does not. |
| PR #345 tests | PARTIAL | Synthetic source/fixture cases only. |
| PR #360 local DO harness | NOT COVERED | Harness targets call Queue DO, not Legacy Pair DO. |
| PR #369 design CI | PASS | Design/evidence validation only; no runtime implementation. |
| PR #371 G3 audit CI | PASS | Evidence Registry and Android enrollment checks only. |
| Hosted Registry/Pair DO | UNKNOWN_NOT_PROVEN | No deployment evidence reviewed. |
| Physical phones / locked-screen call | UNKNOWN_NOT_PROVEN | No new phone evidence. |

## 7. Decision

- **IMPLEMENT NOW:** none. Close the protocol and evidence gaps first.
- **DEFER:** Pair Coordinator runtime, Registry schema/migration, a05 Block UI synchronization, gateway/queue/Answer integration, deployment and device tests.
- **REJECT:** automatic conversion of stale/missing state to `blocked:false`; unilateral Unblock as a substitute for bilateral Unblock; broad CORS or shared Origin changes; any destructive reset or local-record rewrite.

Next safe step: define the exact Legacy historical-state inventory and the server-side sticky-Block reconciliation transcript, then test it in an isolated local Pair DO harness before touching runtime integration.

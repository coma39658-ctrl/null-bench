# E-ZERO Signed Block/Unblock Protocol Compatibility Audit V1

Status: **READ-ONLY DESIGN AUDIT / DOCUMENTATION ONLY / NOT IMPLEMENTED / NOT DEPLOYED**
Compared artifacts:
- PR #362: `EZERO_SIGNED_FRIEND_PAIR_BLOCK_UNBLOCK_PROTOCOL_V1.md`
- PR #355: `EZERO_ORIGIN_SCOPED_FRIEND_PAIR_COORDINATOR_IMPLEMENTATION_CONTRACT_V1.md`
- PR #345: Legacy Block ledger source candidate and `android/EZERO_LEGACY_CALL_AUTHORIZATION_STAGING_V1.md`
- PR #361: Pair Coordinator pre-implementation safety audit

## 1. Executive decision

PR #362 has a sound high-level separation between unilateral Block and bilateral Unblock, but it is **not ready to serve as an implementation contract**. Several encoding and compatibility details need correction or explicit decisions before canonical vectors or runtime helpers are written.

Recommended status: keep PR #362 Draft; do not merge or deploy; resolve the findings below in a separate documentation revision. No runtime work is authorized by this audit.

## 2. Findings

### F1 — Pair ID canonical input is underspecified and its newline example conflicts with PR #355

**Severity: BLOCKER**

PR #355 defines participants as canonical uppercase colon-delimited SHA-256 fingerprints, sorts them bytewise, and computes:

`SHA256(UTF8("E-ZERO-FRIEND-PAIR-COORDINATOR-V1\n" + fpA + "\n" + fpB))`

PR #362 says fingerprints are sorted bytewise, but does not repeat the required uppercase colon-delimited fingerprint grammar. Its displayed formula uses escaped `\\n` sequences rather than PR #355's single newline escape `\n`. These are different byte strings if interpreted literally and therefore produce different Pair IDs.

Required correction:
- Copy PR #355's exact fingerprint grammar and exact byte-level formula without re-escaping.
- Define sorting as ASCII/bytewise comparison of the canonical uppercase colon-delimited ASCII strings.
- Add one fixed pair-ID vector with exact input fingerprints, exact UTF-8 preimage bytes (hex), and expected SHA-256 output.
- Add a negative vector proving that literal backslash+n does not equal LF.

Do not create Pair IDs or runtime code until the vector is independently checked.

### F2 — Legacy pair namespace is intentionally not the new Pair Coordinator namespace

**Severity: BLOCKER for migration / activation**

PR #345 derives its Legacy DO name from sorted lowercase Legacy fingerprints using the distinct domain prefix `E-ZERO-LEGACY-FRIEND-PAIR-1:`. PR #355 derives the new Coordinator Pair ID from sorted uppercase colon-delimited V2 fingerprints using `E-ZERO-FRIEND-PAIR-COORDINATOR-V1\n`.

These are different identity domains and must not be conflated or reused. A Legacy pair DO name is not the new Pair ID, and Legacy fingerprints must not be substituted for V2 fingerprints in the new Pair ID formula.

Required correction:
- Specify an explicit server-side mapping from the authoritative Legacy pair identity to the authoritative V2 pair identity, verified from the ACTIVE cross-certification record.
- Never accept either pair ID from a client as proof.
- Do not assume that equality of the two participants' count or their ordering proves identity continuity.
- Add fixed test vectors for two distinct identity domains and reject accidental cross-domain substitution.

### F3 — PR #345 stable DO naming does not by itself guarantee Block continuity after relationship recreation

**Severity: BLOCKER for legacy reconciliation**

PR #345's `EzeroLegacyFriendPair` storage namespace is independent of the V2 relationship ID, and per-actor sequence numbers are stored in that stable pair object. However, each directed state also records `relationshipId` and `legacyBindingStatementHash`. The Legacy call authorizer compares those stored values with the currently active relationship and cross-certification binding before allowing the call.

Consequently, the DO object and old state can persist across relationship recreation, while the old state is rejected as stale/mismatched when the new relationship ID or cross-certification hash differs. That is fail-closed behavior, not automatic continuity.

PR #362 correctly says relationship/hash-mismatched old state is UNRECONCILED and the new Origin path must remain denied. It must not claim that the old Block is automatically imported or that the old state is automatically usable.

Required correction:
- State explicitly that persistence of storage is not proof of semantic continuity.
- Require an auditable two-party reconciliation ceremony binding both old directed record digests/sequences, both Legacy↔V2 mappings, old and new relationship IDs, old and new cross-certification hashes, and the new Pair ID.
- If either record is missing, stale, mismatched, revoked, or unverifiable, preserve deny/UNRECONCILED.
- A prior `blocked:false` must never be silently carried forward. A prior `blocked:true` may conservatively initialize BLOCKED only after its signer and pair mapping are authoritatively verified.

### F4 — Existing Legacy Block/Unblock semantics differ from proposed pair-wide Unblock

**Severity: MAJOR**

PR #345 stores one signed directed state per actor. Each actor may publish a newer signed `blocked:false` state for their own direction; the Legacy call authorizer allows only when both directions have explicit false states. That is not the same wire protocol as PR #362's two signatures over one identical Unblock transcript.

PR #362 appropriately refuses to reinterpret two old false records as new-protocol Unblock signatures. Preserve that distinction.

Required correction:
- Keep old directed updates under `E-ZERO-LEGACY-FRIEND-ACCESS-1` and new pair events under `E-ZERO-FRIEND-PAIR-ACCESS-1`.
- Treat old records only as narrowly scoped reconciliation evidence, never as direct authorization for the new protocol.
- Require both parties to sign the same new reconciliation transcript before initializing CLEAR from old false records.

### F5 — Challenge issuance and signature freshness need one coherent clock model

**Severity: MAJOR**

PR #362 gives statements a maximum 120-second lifetime but also requires `issuedAt` to be within 30 seconds of server time. If a bilateral Unblock ceremony takes longer than 30 seconds, the second signature may arrive while the challenge is still within its 120-second expiry but the shared `issuedAt` has become stale. The document does not state whether freshness is evaluated at challenge issuance, at each signature receipt, or at final commit.

PR #345's existing verifier checks `issuedAt` freshness at the time the complete update is received, separately from the 120-second expiry. That is a concrete precedent but not automatically suitable for a two-party ceremony.

Required decision before vectors:
- Either require both signatures and final commit within a 30-second freshness window, and state that the 120-second expiry is only an outer bound; or
- Define a server-issued challenge time and per-signature receipt/consent proofs with independently bounded freshness, while preserving both signatures over the same immutable transcript.
- Never silently extend or rebase a signed statement.
- Add vectors at 29,999 ms, 30,001 ms, 119,999 ms, and 120,001 ms for the chosen model.

### F6 — Source relationship and Origin fields need a server-issued challenge envelope

**Severity: MAJOR**

PR #362 lists `sourceRelationshipId` and `sourceOrigin` inside the signed statements and says they are server-resolved/allowlisted, but does not define the exact challenge response that supplies these values to the participant before signing, or how a second participant on a different source Origin signs identical bytes without assuming cross-Origin storage access.

PR #355 already requires a server-issued canonical transcript, source and target Origin binding, and both participants signing identical bytes using their own existing non-exportable keys on their source-Origin page.

Required correction:
- Define the challenge response schema and exact canonical statement bytes as server-authored.
- Define how each participant receives the identical statement through the consent relay without trusting a client-supplied relationship ID or Origin.
- Distinguish the authenticated HTTP request Origin from the signed `sourceOrigin` and any target Origin.
- Bind both source Origins or define one canonical ceremony Origin with a separately authenticated consent relay. Do not imply that one participant can sign from the other participant's Origin.
- Preserve exact allowlist checks and do not modify shared `PUBLIC_ORIGIN` or CORS.

### F7 — Canonical JSON and Unicode normalization must be compatible with the actual signing primitives

**Severity: MAJOR**

PR #362 requires Unicode NFC and rejects duplicate JSON keys. The existing Registry canonicalizer in PR #345 sorts object keys and serializes values, but its JSON parser uses `JSON.parse`; duplicate raw JSON keys are not observable after ordinary parsing. The existing Legacy/V2 signing functions use their existing stable canonical serialization. The new protocol must not assume that merely naming a canonicalizer makes client and server byte-identical.

Required correction:
- Specify raw-body duplicate-key rejection before ordinary object parsing, or use a parser that detects duplicates.
- Define whether NFC is performed before constructing the statement or rejected when input is not already NFC. Prefer reject-non-NFC at protocol boundaries so signed bytes are not silently rewritten.
- Freeze exact canonical byte vectors for ASCII, non-ASCII NFC, decomposed Unicode rejection, nested arrays/objects, and integer boundaries.
- Do not change existing PR #345 signing/canonicalization behavior as part of this new protocol.

### F8 — Signature encoding aligns with current Registry verification, but key ownership needs to be explicit

**Severity: INFORMATIONAL / CONFIRM BEFORE IMPLEMENTATION**

PR #345's Registry verifier imports P-256 SPKI and verifies ECDSA/SHA-256 signatures as 64-byte raw signatures. This is consistent with PR #362's proposed IEEE-P1363 `r || s` 64-byte representation.

However, PR #362 must specify exactly which existing V2 identity key signs the new event, and how the Pair Coordinator obtains that key only from the authoritative active relationship/cross-certification record. Do not substitute the Legacy key, a client-supplied SPKI, or a new key without a separate protocol.

Required correction:
- Add a key-role table: V2 participant key signs new pair events; Registry-held SPKI is the verification authority; Legacy key is used only for validating existing Legacy cross-certification evidence.
- Add one positive and one wrong-key negative vector per signer.

## 3. Required fixed-vector set before runtime work

The next permitted technical step is a test-only, offline vector package after PR #362's document is revised. It must include:

1. Exact PR #355 Pair ID preimage and expected digest.
2. A different Legacy pair namespace vector proving domain separation.
3. Canonical Block statement bytes, digest, and valid V2 signature.
4. Canonical Unblock statement bytes, digest, and two distinct V2 signatures.
5. Wrong participant key, swapped participants, wrong Origin, changed relationship, altered Block digest, and altered state version.
6. Duplicate raw JSON keys, unknown fields, missing fields, non-NFC input, invalid UTF-8, and noncanonical encoding.
7. Nonce replay, same nonce/different digest, exact retry, stale state version, and Block/Unblock race outcomes.
8. Clock-boundary vectors for the selected freshness model.
9. Legacy reconciliation vectors: both false, one true, missing, stale relationship ID, changed binding hash, revoked mapping, changed V2 key, and unavailable ledger.
10. Cross-domain pair ID substitution rejection.

Vectors must be deterministic, fixed, and independently checked. Test fixtures must use synthetic keys only. No real user keys, friend records, secrets, or production data.

## 4. Evidence and disposition

| Item | Evidence status |
|---|---|
| PR #355 Pair ID formula | DOCUMENTED in source contract |
| PR #362 Pair ID byte equivalence | BLOCKED / NOT MATCHED |
| PR #345 Legacy pair namespace | SOURCE VERIFIED |
| PR #345 directed state relationship/hash binding | SOURCE VERIFIED |
| PR #345 live persistence/recreation behavior | NOT DEPLOYED / NOT PHONE-VERIFIED |
| PR #362 signature/canonical test vectors | NOT CREATED |
| New Pair Coordinator runtime | NOT IMPLEMENTED |
| Staging Worker / production | NOT DEPLOYED |
| Physical devices / Block UI / call authorization | NOT VERIFIED |

## 5. Safety boundary

This audit adds no runtime code, tests, routes, Durable Object schema/bindings, Android code, a05 HTML, QR, FCM, WebRTC, STUN, Render, Cloudflare deployment, CORS, `PUBLIC_ORIGIN`, secrets, or production settings.

No PR is merged or deployed. Keep PR #362 and PR #361 Draft. Do not start Pair Coordinator runtime work until the blockers above are resolved and separately reviewed.

**Decision: PR #362 is a useful proposal, but not yet implementation-ready.**

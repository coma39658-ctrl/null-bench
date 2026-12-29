# E-ZERO Signed Pair Block/Unblock Protocol — Normative Clarifications V1.1

Status: **DOCUMENTATION-ONLY ADDENDUM / PROPOSED / NOT IMPLEMENTED / NOT DEPLOYED**
Applies to PR #362. This addendum is intended to be read together with the PR #362 design. Where this addendum differs from an ambiguous or conflicting statement in PR #362, this addendum is the proposed normative interpretation. It does not authorize runtime work, merge, deployment, or changes to existing E-ZERO components.

## 1. Exact Pair ID bytes — BLOCKER resolved at specification level only

The PR #355 Pair Coordinator contract is authoritative for the new V2 Pair ID input:

- Each participant fingerprint is exactly 32 uppercase hexadecimal byte pairs separated by colons.
- Sort the two complete canonical ASCII fingerprint strings by unsigned bytewise/ASCII order.
- Let the sorted values be fpA and fpB.
- The exact preimage is the UTF-8 encoding of:

`E-ZERO-FRIEND-PAIR-COORDINATOR-V1\n` + fpA + `\n` + fpB

Each displayed `\n` means exactly one LF byte (hex `0A`). It does not mean two literal bytes, backslash and n (hex `5C 6E`). The Pair ID is lowercase hexadecimal SHA-256 of those exact preimage bytes.

No implementation may infer a different separator, normalize the fingerprints, lowercase them, or use JSON serialization for this Pair ID input.

**Required before implementation:** a fixed vector with exact fingerprints, sorted order, preimage hex bytes, and expected digest; a negative vector for literal backslash+n; and a separate Legacy namespace vector.

## 2. Legacy namespace is a different identity domain

PR #345 derives the Legacy pair Durable Object namespace from sorted lowercase 64-character Legacy fingerprints using the distinct prefix `E-ZERO-LEGACY-FRIEND-PAIR-1:` and a colon separator.

That Legacy namespace is not the V2 Pair ID. Do not:
- reuse the Legacy object name as Pair ID;
- insert Legacy fingerprints into the V2 Pair ID formula;
- accept a client-supplied mapping or Pair ID as proof.

The only permitted bridge is a server-verified mapping from an ACTIVE Legacy↔V2 cross-certification record, checked against authoritative Registry relationship participants and keys. This mapping must be included in the later reconciliation evidence.

## 3. Legacy persistence is not automatic continuity

PR #345 stores directed Legacy state in a stable pair object, but each directed record also binds the V2 relationship ID and Legacy binding statement hash. The Legacy call authorizer compares those fields with the currently active relationship and cross-certification binding.

Therefore:
- the old record may remain physically stored after relationship recreation;
- the old record may nevertheless fail authorization because its relationship ID or binding hash is stale;
- this is fail-closed behavior, not automatic continuity of Block state.

A new Origin relationship must remain UNRECONCILED and denied until a separately reviewed two-party reconciliation statement binds, at minimum:
1. both old directed record digests and sequence numbers;
2. both authoritative Legacy↔V2 identity mappings and key fingerprints;
3. old and new V2 relationship IDs;
4. old and new cross-certification statement hashes;
5. the new V2 Pair ID and protocol version.

Both participants must sign the same reconciliation transcript using their existing non-exportable V2 identity keys. A verified old BLOCKED direction conservatively initializes the new pair as BLOCKED. Old CLEAR/false evidence cannot initialize CLEAR without the two-party reconciliation signatures. Missing, stale, mismatched, revoked, or unavailable evidence remains UNRECONCILED and denied. No silent rebind or automatic CLEAR migration is permitted.

## 4. Legacy Unblock is not new-protocol Unblock

PR #345 stores separate signed directed updates under `E-ZERO-LEGACY-FRIEND-ACCESS-1`. Two historical `blocked:false` records are not two signatures over one new Unblock statement.

Keep the protocols separate:
- Legacy records are evidence for reconciliation only.
- New pair-wide events use `E-ZERO-FRIEND-PAIR-ACCESS-1`.
- New Unblock requires both participants to sign the identical canonical new-protocol transcript.
- Old false states must never be silently translated into a new CLEAR event.

## 5. Canonical JSON and input parsing

The new protocol's input boundary must:

- Decode raw request bytes as strict UTF-8; reject invalid sequences and BOM.
- Detect and reject duplicate JSON property names before ordinary object parsing. A post-parse check using only JSON.parse cannot detect duplicate raw keys.
- Reject any string that is not already Unicode NFC. Do not silently normalize signed input.
- Apply RFC 8785 JSON Canonicalization Scheme after strict schema and NFC validation.
- Restrict numbers to safe integers; reject floats, negative zero, unsafe integers, non-finite values, and implicit type coercion.
- Sign the complete canonical statement bytes and hash those same bytes.

Fixed vectors must include ASCII, NFC non-ASCII, decomposed/non-NFC rejection, nested arrays/objects, duplicate raw keys, invalid UTF-8, and integer boundaries. No runtime helper is authorized until the vectors are independently reviewed.

## 6. Server-issued challenge and per-Origin signing

### 6.1 Block

The server resolves the active relationship, pair membership, signer key, source Origin, and current state version. It issues the exact immutable canonical Block statement. The participant signs those exact bytes on the participant's own source-Origin page. On submission, the authenticated HTTP Origin must exactly equal the statement's sourceOrigin. The server re-resolves all bindings; client-supplied identifiers are not authoritative.

### 6.2 Unblock

The server resolves both participants, both active source relationships, and both source Origins. It creates one immutable canonical statement containing:
- exactly two participant-source entries sorted by fingerprint, each with fingerprint, sourceOrigin, and sourceRelationshipId;
- one separately allowlisted coordinationOrigin for the challenge/consent relay;
- the Pair ID, current state version, current Block digest, nonce, and timestamps.

The same statement bytes are delivered to each participant's own source-Origin page through an authenticated relay. Each participant signs those identical bytes with their own existing non-exportable V2 key. Each proof submission's authenticated HTTP Origin must equal that signer's sourceOrigin in the statement. The coordination Origin is not a substitute for either participant's source Origin. No cross-Origin IndexedDB access is assumed.

The relay must not trust client-selected pair IDs, participant keys, relationship IDs, or Origins. The server verifies the proof against Registry-held SPKI for the authoritative participant. Exact Origin allowlists remain isolated; no shared PUBLIC_ORIGIN or CORS change is permitted.

## 7. One coherent time model

Server time is authoritative. The server assigns issuedAt when creating the immutable challenge; clients cannot choose or rebase it.

- Every required signature must be received no later than 30,000 ms after issuedAt.
- The final state mutation/commit must also occur no later than 30,000 ms after issuedAt.
- For bilateral Unblock, both signatures and commit must complete inside the same 30-second freshness window.
- expiresAt is an outer challenge lifetime only: expiresAt must be after now and no more than 120,000 ms after issuedAt.
- The 120-second expiry never extends the 30-second signature freshness window.

Boundary expectations:
- 29,999 ms: freshness may pass if every other check passes.
- 30,001 ms: reject as stale, even if expiresAt has not passed.
- 119,999 ms: reject as stale; the outer expiry may still be open.
- 120,001 ms: reject as expired and stale.

A rejected ceremony requires a new server challenge and new signatures. Do not silently rebase or extend signed bytes.

## 8. Key ownership

- New Block, Unblock, and reconciliation statements are signed by the participants' existing non-exportable V2 identity keys.
- The Registry-held SPKI bound to the active authoritative relationship is the verification authority.
- Legacy keys are used only to verify existing Legacy cross-certification evidence.
- A client-supplied SPKI, a different participant key, or an unverified replacement key is never an authority.
- No key export, key rotation, or identity migration is included.

## 9. Required offline vector package before runtime

Use synthetic test keys only. The deterministic package must cover:
1. Exact PR #355 Pair ID preimage/digest and Legacy namespace domain separation.
2. Literal backslash+n versus LF.
3. Block canonical bytes, digest, and valid V2 signature.
4. Unblock canonical bytes, digest, and two distinct V2 signatures.
5. Wrong key, swapped participant order, wrong Origin, changed relationship, changed Block digest, and stale state version.
6. Duplicate raw JSON keys, unknown/missing fields, invalid UTF-8, non-NFC input, and noncanonical bytes.
7. Nonce replay, same nonce/different digest, exact retry, and Block/Unblock races.
8. 29,999/30,001 ms freshness and 119,999/120,001 ms expiry boundaries.
9. Legacy both-false, either-blocked, missing, stale relationship ID, changed binding hash, revoked mapping, changed V2 key, unavailable ledger, and two-party reconciliation.
10. Cross-domain Pair ID substitution rejection.

These vectors are not yet created or passed. Source documentation is not crypto proof. Local emulator tests are not deployed Worker evidence or physical-phone evidence.

## 10. Unresolved gates remain unresolved

This addendum does not implement or close:
- authoritative pair bootstrap;
- Legacy reconciliation runtime and proof collection;
- full call-authorizer inventory, Queue Claim, or final Answer integration;
- active established-call semantics;
- Pair DO schema, transaction, retention, compaction, and recovery;
- Origin allowlist ownership and lifecycle;
- duplicate Gateway/Coordinator authorization and one-use invite/replay policy;
- the separate 30-second/120-second branch ancestry mismatch recorded in PR #359.

## 11. Safety boundary and evidence

Documentation only. No tests, runtime, Worker routes, Durable Object schema/bindings, Android, a05 HTML, QR, FCM, WebRTC, STUN, Render, Cloudflare deployment, CORS, PUBLIC_ORIGIN, secrets, or production settings are changed.

| Evidence layer | Status |
|---|---|
| Pair ID and namespace rules | CLARIFIED IN PROPOSED DOCUMENTATION |
| Crypto vectors | NOT CREATED |
| Runtime / Pair Coordinator | NOT IMPLEMENTED |
| CI crypto validation | NOT RUN |
| Staging / production | NOT DEPLOYED |
| Physical devices / Block UI / calls | NOT VERIFIED |

**Decision:** this addendum is a proposed correction to PR #362. Keep PR #362, PR #361, and PR #363 Draft. Do not start runtime work until this addendum is reviewed, incorporated into the normative specification, and the deterministic offline vectors pass independent review.

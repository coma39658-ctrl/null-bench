# E-ZERO Origin-Scoped Mutual Consent — Cryptographic/API Contract V1

Status: **DRAFT STAGING CONTRACT / NO RUNTIME IMPLEMENTATION / NO DEPLOYMENT.**

Related design: `docs/EZERO_ORIGIN_SCOPED_MUTUAL_CONSENT_ENROLLMENT_V1.md` (PR #354).

This contract defines a separate enrollment ceremony for a second exact HTTPS Origin. It is deliberately not the Legacy-to-V2 cross-certification protocol. It does not change the a05 baseline, the existing friendship, QR identity, keys, Block/Unblock state, WebRTC, FCM, Android, Worker configuration, secrets, or deployment.

## 1. Critical compatibility finding

The existing Legacy-to-V2 cross-certification implementation is **not reusable unchanged**:

- Its protocol identifier and statement schema are fixed to `E-ZERO-LEGACY-V2-CROSS-CERTIFICATION-1`.
- Its validation binds `statement.origin` to the existing V2 relationship transcript's Origin.
- Both current browser signing primitives require the statement Origin to equal the executing page's `location.origin`.
- The Registry stores a Legacy-to-V2 identity mapping; it does not create a second Origin-scoped friendship.

A new-Origin page cannot simply access the old Origin's IndexedDB-held non-exportable keys. Same-origin storage isolation prevents that. Therefore both consent signatures must be produced in a deliberately opened, already-authorized **source-Origin** context (the original relationship's exact Origin), while the signed statement separately names the proposed **target Origin**. The source page must display the exact target Origin and require a fresh user gesture for each participant. No private key is exported or transferred.

This requires a new narrow signer operation and a separate Registry enrollment protocol. Do not weaken the existing signer check or alter the old cross-certification statement to make it fit.

## 2. Protocol and exact data model

Protocol identifiers:

- Enrollment statement: `E-ZERO-ORIGIN-SCOPED-RELATIONSHIP-1`
- Register request: `E-ZERO-ORIGIN-SCOPED-RELATIONSHIP-REGISTER-1`
- Per-participant proof: `E-ZERO-ORIGIN-SCOPED-RELATIONSHIP-PROOF-1`
- Revoke statement: `E-ZERO-ORIGIN-SCOPED-RELATIONSHIP-REVOKE-1`

The server, not either browser, creates the enrollment ID, nonce, issue time, expiry, participant set, and old relationship reference. The server must load participant public keys and fingerprints from the ACTIVE old Registry relationship. It must not accept client-supplied public keys as authoritative.

Exact statement keys (no unknown or omitted keys):

```json
{
  "protocol": "E-ZERO-ORIGIN-SCOPED-RELATIONSHIP-1",
  "version": 1,
  "enrollmentId": "<32 lowercase hex chars>",
  "nonce": "<32 lowercase hex chars>",
  "sourceOrigin": "https://original.example",
  "targetOrigin": "https://new-staging.example",
  "oldRelationshipId": "<64 lowercase hex chars>",
  "participants": [
    {"fingerprint": "<uppercase colon-separated SHA-256>", "publicKeySpki": "<base64url SPKI>"},
    {"fingerprint": "<uppercase colon-separated SHA-256>", "publicKeySpki": "<base64url SPKI>"}
  ],
  "issuedAt": 0,
  "expiresAt": 0,
  "signatureAlgorithm": "ECDSA-P256-SHA256",
  "purpose": "additive-origin-enrollment"
}
```

Participants are sorted lexicographically by their canonical uppercase colon-separated fingerprints. The two fingerprints must be distinct and must exactly equal the two participants in the old ACTIVE relationship. Each SPKI must byte-for-byte equal the Registry's stored key for that participant, and its SHA-256 fingerprint must recompute to the stated fingerprint.

The source Origin must exactly equal the stored old relationship Origin. The target Origin must be an independently approved, canonical HTTPS Origin and must differ from the source Origin. The old relationship ID is authorization context only; it is never the new relationship ID.

## 3. Origin canonicalization

Origin comparison is exact, not suffix-based and not a substring check.

For enrollment input, parse with the platform URL parser, then require all of the following:

1. Scheme is exactly `https:`.
2. Host is present and valid; user-info is absent.
3. Path is exactly `/`; query and fragment are absent.
4. No wildcard, opaque origin, IP-literal exception, or non-default port exception is silently introduced. If an explicit port is present, it must be preserved as the effective port and separately approved.
5. Serialize as `https://` + lowercase ASCII/punycode hostname + optional non-default port. Default HTTPS port 443 is omitted.
6. Reject trailing-dot aliases, percent-encoded host tricks, control characters, whitespace, backslashes, and parser-repaired malformed input rather than normalizing them into acceptance.

The resulting serialized string must equal the server-approved target Origin byte-for-byte. The Registry must independently repeat validation. Browser-supplied `Origin` is checked against the configured source Origin on the source ceremony endpoint; target Origin comes only from the server-issued challenge and is included in the signed transcript.

Do not change shared `PUBLIC_ORIGIN`, add wildcard CORS, trust forwarded Origin headers, or route one Origin as another.

## 4. Canonical bytes and signatures

Use the same narrow JSON canonicalization semantics already present in the Registry, but under this new protocol only:

- Accept only JSON null, strings, booleans, finite safe integers, arrays, and plain objects.
- Reject undefined, NaN, Infinity, unsafe integers, non-plain objects, duplicate keys at parsing boundaries, and unknown fields.
- Serialize strings/booleans/null/numbers using ECMAScript `JSON.stringify`.
- Serialize arrays in original order with commas and no whitespace.
- Serialize object keys in ascending JavaScript string order; serialize each key with `JSON.stringify`, then colon, then its canonical value; no whitespace.
- Encode the resulting string as UTF-8.
- Compute `statementHash = lowercaseHex(SHA-256(canonicalBytes))`.

Each participant signs the **same exact canonical statement bytes** using that participant's existing non-exportable P-256 ECDSA private key, with SHA-256. Browser WebCrypto ECDSA signature output is the 64-byte IEEE-P1363 `r || s` representation used by the existing Registry verification path; encode as unpadded base64url. Do not DER-wrap it. Public SPKI is base64url and is always compared with the already stored Registry key; a proof cannot introduce or replace a key.

Proof object exact keys:

```json
{
  "protocol": "E-ZERO-ORIGIN-SCOPED-RELATIONSHIP-PROOF-1",
  "signerFingerprint": "<one of the two Registry fingerprints>",
  "statementHash": "<64 lowercase hex chars>",
  "signature": "<base64url of exactly 64 bytes>"
}
```

There must be exactly two proofs, one for each distinct participant fingerprint. A signature from the same participant twice is not two-party consent. The signer must verify the local key's fingerprint and the peer relationship against the existing trusted-friend record before signing. A signer operation must require `consentGranted === true` and an active user gesture; it must show source Origin, target Origin, friend identity, and the fact that a separate relationship will be created.

## 5. Time, challenge, and replay rules

- Enrollment ID: 16 cryptographically random bytes, lowercase hex (32 chars).
- Nonce: 16 cryptographically random bytes, lowercase hex (32 chars).
- `issuedAt` and `expiresAt`: integer Unix milliseconds from the Registry clock.
- Maximum statement lifetime: 120,000 ms.
- Maximum accepted clock skew at submission: 30,000 ms.
- Reject future-issued, expired, reused, malformed, or mismatched challenges.
- The Registry stores challenge state before returning it and atomically transitions it from `PENDING` to `ACTIVE` only after both valid signatures and all policy checks succeed.
- Exact retry is idempotent only when enrollment ID, nonce, canonical statement hash, both participant fingerprints, target Origin, and both proof bytes are identical.
- Reuse of the enrollment ID or nonce with any changed field/proof returns conflict and never changes an existing relationship.
- A partial first signature does not activate a relationship. It may be held only in short-lived server challenge state until expiry; never log or expose the signature as a bearer capability.
- Decline, timeout, tab closure, failed verification, or missing second signature leaves the new relationship inactive.

## 6. Relationship ID derivation and persistence

The Registry derives the new ID; clients never choose it. Proposed derivation:

```
relationshipId = lowercaseHex(
  SHA-256(
    UTF8("E-ZERO-ORIGIN-RELATIONSHIP-ID-1:") ||
    0x00 ||
    raw32Bytes(statementHash)
  )
)
```

The Registry must confirm this ID differs from the old relationship ID and any existing record. A collision or existing conflicting record fails closed. The stored record is separate and contains at least:

- new relationship ID;
- protocol/version;
- exact source and target Origin;
- old relationship ID as provenance only;
- exact two participant fingerprints and Registry-held public-key references;
- statement hash and immutable signed transcript;
- status `ACTIVE` or `REVOKED`;
- created/expiry metadata for the enrollment ceremony;
- independent call replay namespace and revocation tombstone.

The new record must not overwrite, mutate, re-key, or copy the old relationship record. No old invite, room ID, guest token, QR, key, SDP, ICE, FCM token, or call replay state is copied.

## 7. Proposed API surface (not implemented)

All endpoints below are proposals. Names and request shapes must be reviewed against the current Worker routing/topology before implementation.

### A. Create challenge

`POST /v1/origin-relationships/challenge`

Source-Origin browser request. Require exact `Origin === stored/configured source Origin`, POST, JSON, bounded body, authentication to the existing ACTIVE relationship, and an exact schema containing only `oldRelationshipId` and canonical `targetOrigin`. The Registry resolves participants and keys itself, creates the challenge, and returns the exact statement plus a short-lived enrollment handle. No relationship is created.

### B. Submit one participant's proof

`POST /v1/origin-relationships/consent`

Require exact source Origin, challenge handle, exact statement hash, one proof, and authenticated source relationship context. The Registry validates the signer is one of the two stored participants and verifies the signature. It records one proof against the challenge. A repeated identical proof is idempotent; a different proof for the same signer/challenge is conflict. The endpoint returns only pending/complete status and no other participant's private data.

### C. Finalize / read status

`POST /v1/origin-relationships/finalize`

Require the same source-Origin authentication context and challenge handle. Atomically re-check old relationship ACTIVE status, both participants unchanged, both valid signatures, exact Origin, and authoritative pair Block/Unblock state. Only then derive and persist the separate relationship ID. Exact retries return the same new ID/status; conflicting retries fail closed.

### D. Revoke new relationship

`POST /v1/origin-relationships/revoke`

Either participant may revoke the new relationship using a fresh signed statement bound to the new relationship ID, exact target Origin, statement hash, revoker fingerprint, nonce, issuedAt, expiresAt, and unique revocation ID. The Registry derives the participant from the stored key and writes a durable `REVOKED` tombstone. Revocation of the new relationship alone must not mutate the old relationship. Authoritative friend-pair Block state still denies calls across both relationships according to existing policy.

These API names are candidates, not a promise that matching routes exist. No public endpoint may accept a client-selected participant role, relationship ID as authority, caller-provided key mapping, or `forwarded-Origin` substitute.

## 8. Block / Unblock and authorization

Before challenge creation and again before final activation, the Registry must query the authoritative stable friend-pair ledger. Missing, unavailable, stale, conflicting, or unverifiable state fails closed. A block by either side denies activation and calls on both Origin relationships. A new-Origin ceremony never implies unblock.

PR #345's stable pair ledger is a source/CI candidate only in the current evidence; it is not proven deployed or integrated into live UI. The new protocol must not claim live cross-Origin Block continuity until the pair ledger is deployed, bound, and independently verified.

Every call under the new relationship must bind the new relationship ID, exact target Origin, caller and recipient fingerprints, signed invite, call ID, nonce, and one-use replay state. The Registry and public gateway independently enforce the same exact target Origin. Old-Origin invite/relationship material must fail under the target Origin and vice versa. No fallback to the old relationship or permissive WebSocket route.

## 9. Required test vectors and negative tests

The implementation PR must include executable tests using fixed test-only P-256 key pairs and fixed canonical statement fixtures. Never use production keys in fixtures.

### Canonicalization vector

Fixture values:

- protocol: `E-ZERO-ORIGIN-SCOPED-RELATIONSHIP-1`
- version: `1`
- enrollmentId: `00112233445566778899aabbccddeeff`
- nonce: `ffeeddccbbaa99887766554433221100`
- sourceOrigin: `https://old.example`
- targetOrigin: `https://new.example`
- oldRelationshipId: `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`
- participants: two fixed test fingerprints in ascending order with fixed test-only SPKI values
- issuedAt: `1700000000000`
- expiresAt: `1700000120000`
- signatureAlgorithm: `ECDSA-P256-SHA256`
- purpose: `additive-origin-enrollment`

The test must assert exact canonical UTF-8 bytes (no whitespace, sorted object keys, participant array order retained), exact SHA-256 hash, and that both test signers verify the same bytes. The test must pin the computed hash and 64-byte signature encodings from fixed test keys in the implementation PR; do not invent expected digests or signatures in this design document.

### Required positive tests

1. Two distinct valid participant signatures over the same statement create exactly one new ACTIVE relationship.
2. Exact retry of the same complete request returns the same relationship ID and does not create a second record.
3. New relationship ID is deterministic for the same statement and differs from the old ID.
4. Both signatures are verified against Registry-stored SPKIs, not proof-supplied keys.
5. Source-Origin ceremony can sign a target-Origin transcript without exporting keys; target Origin is displayed before each explicit consent gesture.

### Required rejection / isolation tests

1. Missing first or second signature; duplicate signer; wrong participant; wrong key; altered signature; altered statement hash.
2. Altered target Origin, source Origin, old relationship ID, participant order, fingerprint, SPKI, enrollment ID, nonce, issue time, expiry, protocol, version, or purpose.
3. HTTP, wildcard, user-info, path, query, fragment, malformed host, trailing-dot alias, unapproved port, missing Origin, wrong Origin, or forwarded-Origin-only request.
4. Expired/future challenge; nonce or enrollment replay; same enrollment ID with changed proof; conflicting concurrent finalization.
5. Old relationship inactive/revoked; pair ledger missing/unavailable; either participant blocked; stale or conflicting pair state.
6. New relationship ID presented under old Origin; old relationship ID presented under target Origin; old signed invite replayed on target Origin.
7. Revoking new relationship leaves old relationship record, QR, keys, Block/Unblock records, and foreground call behavior unchanged.
8. Revoking old relationship or blocking the pair prevents new-Origin authorization according to authoritative policy.
9. No private key, room capability, guest token, invite URL, SDP, ICE, FCM token, or reusable claim is placed in logs, analytics, notification extras, FCM, or persistent Android preferences.
10. Existing ordinary V2 call authorization and existing a05 foreground call tests remain unchanged and passing.

## 10. Implementation gates and evidence labels

- **IMPLEMENT NOW:** review this contract, build deterministic test fixtures, and implement isolated Registry logic only after source-Origin key access and exact Origin are proven.
- **DEFER:** client consent UI, a05 module loading, Android Answer integration, FCM gateway integration, and deployment until the Registry contract tests pass and the exact live target Origin is verified.
- **REJECT:** reusing the Legacy-to-V2 statement as-is; loosening `location.origin` checks globally; moving private keys across Origins; wildcard CORS; forwarded-Origin trust; old relationship ID reuse; automatic migration; or changes to a05 WebRTC/QR/STUN.

Evidence status:
- Existing Legacy-to-V2 signer primitives: **SOURCE-VERIFIED**, but they are not compatible unchanged with this protocol.
- Existing Registry cross-certification and revocation: **SOURCE/CI CANDIDATE**, not deployed proof.
- New Origin-scoped API, signature protocol, relationship derivation, and storage: **NOT IMPLEMENTED**.
- Exact live source/target Origin compatibility: **UNKNOWN_NOT_PROVEN**.
- Android, FCM, ringing, Answer handoff, and physical two-phone behavior: **NOT TESTED BY THIS CONTRACT**.

No merge, deployment, secrets, schema migration, Android change, HTML change, Worker runtime change, or physical-device PASS is authorized by this document.

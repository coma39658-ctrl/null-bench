# E-ZERO Root Session and Attested Android Enrollment — API Contract Design V1

Status: PROPOSED API CONTRACT / DESIGN ONLY / NOT IMPLEMENTED / NO DEPLOYMENT AUTHORIZATION

Review basis:
- Root Session Issuer Security Review: `0ccbe99ec394101d42bf672a2f5e310082df0e20`
- Root Session Issuer Source Map: `56b7a369b1b50e90f15ad27fc8263de61317af1b`
- Root-approved Android Enrollment Protocol V2: `e62ec30874750d3c1c1c6d156f95b3f100b5c1ee`
- Runtime architecture proposal: `891d629834ac0bd312f7aee8c8f7767510c3f088`
- Security audit findings: `459bc10c8b05d8b803f01ad1b866b2406da6d3b6`

This document defines the intended API boundary and security contract for future review. It deliberately leaves the real Root Session Issuer **BLOCKED / NOT IDENTIFIED**. It does not create an issuer, select an account-authentication provider, create secrets, configure Cloudflare, implement endpoints, or authorize deployment.

## 1. Decision summary

### Current decision

- Root Session Issuer: **UNKNOWN_NOT_PROVEN**.
- Account-owner authentication source: **UNKNOWN_NOT_PROVEN**.
- Authoritative Root public-key registry/provisioning source: **UNKNOWN_NOT_PROVEN**.
- V1 candidate Worker: **DO NOT DEPLOY**.
- V2 enrollment sequence: retained as the normative target sequence.
- Proposed API below: **contract design only**; no endpoint is currently claimed to exist.

### Separation of authority

The future system must keep these roles distinct:

1. **Account Authentication Authority** — authenticates the account owner using an already-established E-ZERO mechanism. Its current implementation has not been identified.
2. **Root Registry Authority** — establishes the owner-to-Root-public-key binding and Root lifecycle. Its current active implementation has not been proven.
3. **Root Session Issuer** — issues short-lived Root sessions only after the Account Authentication Authority and Root proof-of-possession checks succeed. This is not currently identified.
4. **Enrollment Authority** — owns Android enrollment challenges, state transitions, Root approval acceptance, FID binding authorization, and revocation.
5. **Attestation Verifier** — separate trusted service running the pinned Kotlin/JVM verifier. It returns a bounded verification verdict; it cannot issue Root sessions or approve enrollment.
6. **FID Registry / Wake Sender** — future delivery-routing components. FID is not identity, friendship, Root authorization, or attestation evidence.

These may be logical services, but their trust boundaries and authority must remain explicit. No component may claim authority merely because it has a secret or a Durable Object binding.

## 2. Contract vocabulary

- All endpoints are proposed under a versioned staging origin that is not selected yet. Do not copy the current signaling origin or the a05 Render URL into this contract as an issuer.
- All API requests use HTTPS only.
- JSON request/response bodies are bounded, schema-validated, and reject unknown security-critical fields.
- Responses carrying credentials or enrollment material use `Cache-Control: no-store`, `Pragma: no-cache`, `X-Content-Type-Options: nosniff`, and an explicit content type.
- Credentials, signatures, FIDs, attestation chains, challenges, and invitation material must not appear in URL paths, query strings, QR codes, analytics, crash reports, or logs unless the specific protocol explicitly requires a short-lived challenge QR. Root Session tokens are never placed in QR codes.
- Server time is authoritative for issuance, expiry, replay windows, and revocation. Client timestamps are evidence fields, never the sole expiry authority.
- Identifiers are opaque. Do not infer identity or authorization from a Firebase Installation ID, package name, display name, client-supplied fingerprint, or URL.
- Every state-changing endpoint is authenticated, authorized, replay-protected, rate-limited, and idempotent where safe.

## 3. Root Session API

### 3.1 Issuer blocker — mandatory precondition

Before any Root Session endpoint is implemented, a separate decision must identify:

- the existing trusted account-authentication authority;
- the actual Root enrollment/provisioning authority;
- the source of the authoritative owner ID;
- the server-side Root public-key record and revocation state;
- the authorized issuer runtime and key custody;
- the staging and production separation model.

If no existing authority satisfies these requirements, a new Root Session Issuer is a new security-sensitive component and requires its own approval. Do not quietly reuse `ROOT_SESSION_HMAC_KEY`, `ROOT_BOOTSTRAP_SECRET`, a browser signature, or a Cloudflare secret as a substitute for that authority.

### 3.2 Proposed endpoint: obtain a Root-session challenge

`POST /v2/root/sessions/challenges`

**Authentication:** requires a valid session from the already-established account authentication authority. This prerequisite is currently **BLOCKED / NOT IDENTIFIED**.

Request fields:
- `root_key_id`: opaque ID referring to an already-enrolled Root key. The server resolves its owner and public key from the authoritative registry; the client cannot create the binding by supplying a fingerprint.
- `purpose`: fixed enum `ANDROID_ENROLLMENT_ADMIN`.
- `client_request_id`: unique opaque request ID for idempotency.

Server behavior:
1. Authenticate the account owner using the existing trusted authority.
2. Load the Root record for that authenticated owner; require ACTIVE state and current Root epoch.
3. Generate a cryptographically random, one-time challenge (minimum 32 random bytes) and challenge ID.
4. Bind the challenge to server-derived owner ID, Root key ID/fingerprint, purpose, audience, environment, current Root epoch, and server issue/expiry times.
5. Set a short challenge lifetime; proposed maximum 60 seconds.
6. Store challenge state server-side; return only the challenge ID, nonce, audience, issued-at, expiry and canonicalization version.
7. Do not accept Android SPKI, Android package/certificate claims, attestation chain, FID, FCM token, Room, Guest Token, invite URL, SDP or contact information at this endpoint.

Success response (illustrative schema, not a literal token or live endpoint):
```json
{
  "challenge_id": "opaque-id",
  "nonce": "base64url-random",
  "purpose": "ANDROID_ENROLLMENT_ADMIN",
  "audience": "environment-specific-root-session-issuer",
  "issued_at": "server-time",
  "expires_at": "server-time",
  "canonicalization": "EZERO_ROOT_SESSION_CHALLENGE_V1"
}
```

### 3.3 Proposed endpoint: prove Root possession and issue session

`POST /v2/root/sessions`

**Authentication:** same existing account-authentication session as the challenge request. It must still be valid at issuance.

Request fields:
- `challenge_id`
- `root_proof`: signature over the exact server-issued challenge transcript using the enrolled Root private key.
- `proof_format`: fixed, versioned signature format.
- `client_request_id`

The client must not be allowed to replace owner ID, Root fingerprint, public key, audience, purpose, Root epoch, issue time or expiry.

Server behavior:
1. Re-authenticate account owner.
2. Load the challenge and Root record from authoritative server state.
3. Check exact owner, Root key ID/fingerprint, environment, purpose, audience, Root epoch, issue/expiry and ACTIVE status.
4. Verify Root signature using the already-enrolled Root public key.
5. Atomically consume the challenge and create a new session record. Duplicate challenge use must fail; retries with the same idempotency key may return only the same already-created result to the same authenticated owner without minting another session.
6. Bind the session to the Root public-key thumbprint so a copied token alone is insufficient if sender-constraining is adopted.
7. Do not issue a session if the account or Root status cannot be checked.

**Credential model — decision gate:**
- Preferred option for review: opaque high-entropy server-side session credential, stored server-side only as a one-way verifier/hash; session metadata remains in the authoritative session store.
- A JWT is not selected by this contract. If later chosen, it requires a separate signed-token profile with explicit `typ`, fixed algorithm allowlist, exact `iss` and `aud`, mutually exclusive purpose, `sid`/unique identifier, Root epoch, `iat`, `nbf`, `exp`, key ID, revocation behavior and cross-service validation rules. RFC 8725 must be followed.
- No shared HMAC secret may be distributed to every verifier by default. Key custody and whether asymmetric signing is required remain an explicit architecture/security decision.

Illustrative response:
```json
{
  "token_type": "DPoP",
  "access_token": "opaque-one-time-issued-secret",
  "expires_at": "server-time",
  "session_id": "opaque-id",
  "root_key_thumbprint": "server-derived-thumbprint",
  "scope": ["android.enrollment.start", "android.enrollment.review"]
}
```

The example's `token_type` is illustrative of a sender-constrained profile; the final credential scheme must be selected and reviewed before implementation. Do not store a bearer credential in localStorage or IndexedDB. Prefer memory-only handling and a re-authentication challenge after expiry. Browser XSS can still invoke a non-extractable signing key; CSP/XSS review is a release gate.

### 3.4 Root Session server-side record

Required authoritative fields:
- `session_id`: random opaque identifier.
- `token_verifier`: one-way verifier/hash of the opaque credential; never store the raw token.
- `owner_id`: server-derived authenticated owner.
- `root_key_id` and `root_fingerprint`: server-derived enrolled Root identity.
- `root_epoch`: Root lifecycle epoch at issuance.
- `purpose`: exactly `ANDROID_ENROLLMENT_ADMIN`.
- `audience`: exact environment-specific Enrollment Authority.
- `environment`: staging or production.
- `cnf.jkt` or equivalent: Root public-key thumbprint if a DPoP-bound token profile is selected.
- `issued_at_server`, `last_seen_at_server`, `absolute_expires_at_server`.
- `revoked_at_server`, `revocation_reason`, `status`.
- `issuer_key_id` only if a signed-token profile is later selected.

Proposed initial staging policy for review: maximum absolute lifetime 5 minutes, no refresh token, and a shorter idle timeout. This is a conservative proposal, not a final value. Expiry must be enforced server-side; the client clock cannot extend it. Any renewal requires a fresh account-authentication check and Root proof-of-possession.

### 3.5 Sender constraint and request proof

A plain bearer session is replayable if stolen. The preferred design to evaluate is standard DPoP (RFC 9449), bound to the Root key, rather than inventing a custom request-signature protocol.

If DPoP is adopted:
- each protected request has a unique proof JWT;
- require `typ=dpop+jwt`, an allowed asymmetric algorithm, public JWK only, unique `jti`, `htm`, `htu`, `iat`, and `ath` bound to the access token;
- require server nonce for high-value enrollment transitions;
- verify proof key thumbprint matches the session binding;
- reject reused proof IDs during the acceptance window;
- DPoP supplements HTTPS and does not replace account authentication, Root enrollment, or XSS defenses.

The exact DPoP profile, library support and browser key compatibility must be tested before selecting this option. Do not claim DPoP support until all RFC 9449 validation rules are implemented.

### 3.6 Proposed session status and revocation endpoints

`GET /v2/root/sessions/current`
- Requires valid session and sender proof.
- Returns only session ID, purpose, scope, Root key ID/fingerprint, issue/expiry, and active status.
- Never returns the token or secret verifier.

`POST /v2/root/sessions/revoke`
- Requires a valid Root session or stronger account re-authentication for self-revocation.
- Revokes the exact session ID; idempotent.
- Does not revoke the Root key itself.

`POST /v2/root/sessions/logout`
- Invalidates the current session server-side and clears the client credential.
- Logout is not Root-key revocation.

Root-key revocation is a separate authoritative lifecycle operation. It increments the Root epoch, blocks new sessions, invalidates all sessions bound to the old epoch, and prevents new enrollment operations immediately at the authoritative gate. Asynchronous cleanup is not the authorization gate.

## 4. Android Enrollment API

These endpoints preserve Protocol V2 ordering. They remain unavailable until the Root Session Issuer blocker is resolved.

### 4.1 Issue Android attestation challenge

`POST /v2/android/enrollments/challenges`

Authentication: active Root Session plus valid sender proof; purpose and scope must permit `android.enrollment.start`.

Request:
- `client_request_id`
- `requested_capabilities` (allowlisted enum; server may narrow it)

Server derives owner, Root fingerprint, Root key ID, environment and Root epoch from the verified session. It must ignore or reject client-supplied owner/root fingerprints.

Server:
1. checks active Root session and Root epoch;
2. derives package name and signing-certificate digest from server allowlist, not from the client;
3. generates challenge ID and a random 32-byte attestation challenge;
4. binds challenge to owner, Root, Android package/cert policy, capability set, environment, audience, and expiry <=60 seconds;
5. stores one-time challenge state;
6. returns challenge data for Android to use with `KeyGenParameterSpec.Builder.setAttestationChallenge()`.

No FID, FCM token, Room, Guest Token, invite URL, SDP, contact list, caller alias or media data is accepted.

### 4.2 Submit Android attestation

`POST /v2/android/enrollments/{enrollment_id}/attestation`

Authentication: Android installation proof-of-possession using the key associated with the submitted attestation, and challenge binding; Root session is not used as a substitute for Android proof.

Request:
- challenge ID
- Android SPKI
- leaf-first X.509 attestation certificate chain
- bounded proof-of-possession
- client request ID

Server:
1. checks challenge is pending, unexpired, correct audience/environment and not consumed;
2. applies strict request and chain size limits;
3. calls the separate trusted JVM Attestation Verifier using authenticated service-to-service transport;
4. verifies Google trust chain, revocation, attestation challenge, package/certificate digest, public-key equality, security level, locked boot and verified boot under the reviewed policy;
5. fails closed if verifier is unavailable, revocation status is unavailable/stale, challenge mismatches or any required policy fact is unknown;
6. atomically consumes the challenge and records `ATTESTED_PENDING_ROOT_APPROVAL` only for a valid verdict.

The verifier does not issue Root sessions, approve a device, bind FID, or dispatch FCM.

### 4.3 Read verified enrollment details

`GET /v2/android/enrollments/{enrollment_id}`

Requires the same active Root owner and Root epoch that initiated enrollment. Returns only server-verified details needed for informed approval: device fingerprint, package/certificate identity, attestation security level, boot state, capability set, challenge expiry and current state. No private key or raw FID is returned.

### 4.4 Root approves exact attested device

`POST /v2/android/enrollments/{enrollment_id}/root-approval`

Requires active Root Session, sender proof and the same Root identity/epoch as the enrollment.

Before approval, the server issues or returns a one-time approval challenge containing:
- approval ID and nonce;
- enrollment ID and device fingerprint;
- Root key ID/fingerprint and Root epoch;
- exact package/certificate digest and verified attestation facts;
- capability set, audience/environment, issue and expiry times.

Root signs the exact canonical server-issued transcript. The server verifies signature against the enrolled Root public key, checks expiry and nonce, and atomically consumes the approval challenge. Successful state becomes `APPROVED_PENDING_FID`. No client-provided `approved_at` is trusted; server records `accepted_at_server`.

### 4.5 Issue FID-binding challenge

`POST /v2/android/enrollments/{enrollment_id}/fid-challenges`

Requires Android proof from the approved Android key and a valid signed Root approval receipt. Only state `APPROVED_PENDING_FID` may proceed.

Server issues a fresh one-time FID-binding challenge bound to enrollment ID, Android device fingerprint, approval receipt hash, audience/environment and expiry. FID is not included in attestation or Root approval.

### 4.6 Bind FID

`POST /v2/android/enrollments/{enrollment_id}/fid-binding`

Android submits FID plus a Keystore signature over the exact fresh FID-binding transcript. Server verifies approved Android key, receipt hash, nonce, expiry, audience and FID uniqueness under the authoritative registry coordinator. It stores FID encrypted at rest, with key version, and never logs or places it in URLs/QR/analytics/crash reports.

FID is routing only. It never becomes Root identity, device proof, friendship, consent or permission.

### 4.7 Refresh and revoke

`POST /v2/android/enrollments/{enrollment_id}/fid-refresh`
- Requires Android key proof and active enrollment.
- Uses a fresh single-use challenge.
- Atomically replaces the binding; old FID is disabled at the authoritative send gate before asynchronous cleanup.

`POST /v2/android/enrollments/{enrollment_id}/revoke`
- Requires authorized Root session or stronger owner re-authentication.
- Atomically changes authoritative state to REVOKED, increments device epoch and disables the send gate.
- Writes a durable outbox event for idempotent downstream cleanup.
- Downstream delivery checks authoritative status/epoch immediately before sending and fails closed if authority is unavailable.
- Already delivered FCM hints cannot be recalled. Android Accept must fetch the exact invitation and re-check current enrollment state, epoch, sender trust, block status, expiry, cancellation and replay before opening the existing a05 Guest path.

## 5. Canonical signing and transcript requirements

No canonical transcript may be inferred from the old historical Root signer or V1 Worker candidate. Their domain tags and field sets are incompatible.

Before implementation, publish one versioned canonical specification defining:
- UTF-8 encoding and normalization rules;
- domain separation tag;
- exact field order and field types;
- length framing (no ambiguous delimiter concatenation);
- base64url rules and padding policy;
- ECDSA P-256 signature representation (fixed-width P1363 64 bytes, strict scalar ranges, low-S policy);
- server-issued timestamps, nonce and audience;
- exact positive and negative test vectors shared across browser, Worker and Android.

A signature must bind the exact operation, HTTP/environment audience, Root key, owner, challenge ID, nonce, expiry, and relevant enrollment/device data. Never accept a signature over a subset of fields for a different operation.

## 6. Error contract

Use stable machine-readable error codes without leaking secret or cryptographic internals.

| HTTP | Code | Meaning |
|---|---|---|
| 400 | `INVALID_REQUEST` | malformed, unknown or oversized fields |
| 401 | `AUTHENTICATION_REQUIRED` | no valid owner/Root session |
| 403 | `ROOT_NOT_AUTHORIZED` | Root inactive, wrong owner, wrong scope, wrong epoch or wrong environment |
| 404 | `RESOURCE_NOT_FOUND` | unknown or intentionally concealed resource |
| 409 | `STATE_CONFLICT` | already consumed, wrong state, duplicate or stale transition |
| 410 | `CHALLENGE_EXPIRED` | challenge expired or revoked |
| 413 | `PAYLOAD_TOO_LARGE` | body/certificate chain exceeds limit |
| 422 | `VERIFICATION_FAILED` | signature, attestation or policy verification failed |
| 429 | `RATE_LIMITED` | request ceiling exceeded |
| 503 | `AUTHORITY_UNAVAILABLE` | Root registry, session authority or verifier cannot be safely checked |

Do not distinguish cryptographic sub-failures in public responses where that would aid probing. Internal audit events may use bounded reason codes, never raw tokens, private material, FID, full attestation chain or signatures.

## 7. State machine and transaction boundaries

Enrollment states:
`CHALLENGE_ISSUED → ATTESTATION_SUBMITTED → VERIFYING → ATTESTED_PENDING_ROOT_APPROVAL → APPROVED_PENDING_FID → ACTIVE_FID_BOUND → REVOKED`

Terminal failure states include expired, rejected, revoked and verification-failed. No failure state can be revived by replaying an old challenge or receipt.

Root Session states:
`ACTIVE → EXPIRED` or `ACTIVE → REVOKED`; Root epoch mismatch makes all older sessions unusable immediately.

Transaction rules:
- One authoritative Enrollment Authority owns the enrollment state transition and its local challenge/session/approval records.
- A Durable Object transaction is local to that object's storage; it does not atomically update other objects.
- Global FID uniqueness needs a dedicated authoritative coordinator/index and explicit key-rotation migration.
- Cross-object cleanup uses a durable outbox and idempotent consumers.
- Authorization checks consult the authoritative status/epoch at the send/accept gate; delayed cleanup must never grant access.
- Alarms are cleanup triggers, not the source of truth for expiry or revocation.

## 8. Required security and acceptance tests before implementation

### Root Session
- No session without a currently authenticated account owner.
- No session without an already-enrolled active Root key.
- Wrong owner, Root key, signature, challenge, nonce, purpose, audience, environment or Root epoch rejected.
- Challenge expiry, duplicate use and replay rejected atomically.
- Session expires server-side; client clock cannot extend it.
- Logout and explicit session revocation invalidate server state.
- Root revocation increments epoch and immediately denies every old session.
- Stolen token without matching sender proof is rejected if sender-constrained profile is selected.
- JWT profile, if ever selected, passes RFC 8725 validation and explicit token-type separation.

### Android enrollment
- No Android attestation challenge before Root authentication.
- No FID before signed Root approval receipt and fresh FID-binding challenge.
- Wrong package/certificate, attestation challenge, SPKI, chain, boot state, security level, revocation or verifier result rejected.
- Verifier outage and revocation outage fail closed.
- Root approval binds every required field and is one-time.
- FID duplicate reservation, key rotation, crash recovery and concurrent registration are tested.
- Revocation immediately denies send/accept even if downstream cleanup is delayed.
- A stale FCM hint cannot bypass a05 invitation fetch/consume and current trust/block/expiry checks.
- No automatic answer and no second in-app confirmation after the single native Accept.
- No change to a05 signaling/Guest flow until a separate isolated integration test passes.

### Operations and privacy
- Staging and production keys, audiences, registries, Root records and endpoints are separate.
- Secret values never enter source control, issue text, chat, logs or build artifacts.
- Session/token/FID/attestation retention and deletion policy is documented.
- Rate limits and abuse ceilings are shared across all relevant endpoints, not merely per Durable Object.
- Key backup, rotation, recovery, compromise response and incident audit are reviewed.
- Security tests include race, retry, reordering, partial outage and cross-object failure injection.
- Independent review of browser XSS/CSP and Root-key signing UI is complete.

## 9. External standards and platform references

Checked for this design on 2026-12-21:

- IETF RFC 8725 — JWT Best Current Practices: algorithm verification, issuer/audience validation and explicit typing / mutually exclusive validation rules.
  https://datatracker.ietf.org/doc/html/rfc8725
- IETF RFC 9700 — OAuth 2.0 Security Best Current Practice: sender-constrained access tokens and refresh-token replay controls.
  https://datatracker.ietf.org/doc/html/rfc9700
- IETF RFC 9449 — DPoP: proof-of-possession token binding, request method/URI, timestamp, unique ID, access-token hash and replay controls.
  https://datatracker.ietf.org/doc/html/rfc9449
- OWASP Session Management Cheat Sheet: server-side expiry, idle/absolute timeouts and server-side invalidation.
  https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
- Android `KeyGenParameterSpec.Builder.setAttestationChallenge()`: challenge is included in the attestation certificate so a relying party can verify that the key was generated for a specific request.
  https://developer.android.com/reference/android/security/keystore/KeyGenParameterSpec.Builder
- Cloudflare Workers Secrets: encrypted secret bindings; source names do not prove account-side secret configuration.
  https://developers.cloudflare.com/workers/configuration/secrets/
- Cloudflare Durable Objects SQLite Storage: strongly consistent transactional storage private to each object instance; no implicit cross-object transaction.
  https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/

## 10. Implementation decision gates

| Gate | Current status | Required evidence |
|---|---|---|
| Existing account authentication authority identified | BLOCKED | Exact active source, owner binding, session lifecycle |
| Root registry authority identified | BLOCKED | Active source and verified Root provisioning/revocation |
| Root Session Issuer selected | BLOCKED | Explicit architecture/security approval |
| Session credential and sender-binding profile selected | PROPOSED | Threat model, browser key compatibility, independent review |
| Root API contract approved | DESIGN ONLY | Owner review and security sign-off |
| Canonical Root transcript vectors | NOT IMPLEMENTED | Shared browser/server positive and negative vectors |
| Android V2 API implementation | NOT IMPLEMENTED | Separate isolated implementation authorization |
| Runtime verifier service | NOT PROVISIONED | Provider, protected ingress, operational ownership |
| FID binding / FCM delivery | NOT IMPLEMENTED | Explicit privacy, lifecycle and delivery authorization |
| Real phone attested enrollment | NOT PROVEN | Physical Android test evidence |

**Final decision:** IMPLEMENT NOW = none. DEFER = Root Session Issuer and all API runtime work until its real authority is identified and approved. REJECT = deploy V1 candidate, reuse bootstrap secret, assume browser signature equals Root Session, or put any Root Session/FID/call material into a QR code.

## 11. Scope protection

This document is documentation only:
- no Worker or Durable Object code/configuration changed;
- no Cloudflare account settings or secrets inspected/created/rotated;
- no Firebase/FID/FCM registration or delivery;
- no verifier service created or deployed;
- no Android runtime/APK changes;
- no Render service/domain/Access changes;
- no a05, saved friends, fingerprints, STUN/TURN, public calling or active signaling/inbox changes;
- no PR, merge, deployment or production authorization.

No CI result is claimed for this document unless a later workflow is explicitly observed and verified.

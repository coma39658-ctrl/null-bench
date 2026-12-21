# E-ZERO Attested Android Enrollment — Security and API Contract Revision V1

Status: DESIGN / STATIC CONTRACT ONLY / NOT IMPLEMENTED / NO DEPLOYMENT AUTHORIZATION

Base architecture commit: `891d629834ac0bd312f7aee8c8f7767510c3f088`

This revision resolves the seven review blockers before any runtime implementation is considered. It is normative for a future isolated staging implementation, subject to a later implementation RFC and security review. It does not alter V2's trust model, implement endpoints, create credentials, configure Firebase, upload FIDs, or change Android runtime code.

## 1. Non-negotiable boundaries

- The existing a05 page, signaling Worker, trusted-inbox Worker, Render preview, saved friends, fingerprints, STUN/TURN and deployment configuration are out of scope and must remain unchanged.
- Root browser identity and Android Keystore identity remain distinct. FID is a routing address only, never an identity or authorization factor.
- Attestation, Root approval and FID binding are separate state transitions. FID is rejected by every endpoint before `APPROVED_PENDING_FID`.
- The Android private key never leaves Android Keystore. No fallback to software-only or unattested enrollment is permitted.
- The Kotlin/JVM verifier remains behind a dedicated authenticated server-to-server adapter. No ad-hoc JavaScript reimplementation is permitted.
- All security decisions use server time and authoritative server-side state. Client timestamps, fingerprints, package claims and certificate claims are not authoritative.
- Any cross-service partial failure fails closed for delivery and is reconciled; it must never reactivate a revoked device.

## 2. Seven blocker resolutions

### 2.1 Global FID uniqueness — deterministic registry with reservation

Define the uniqueness namespace as the Firebase project/application identity configured by the server, not a client-provided value. The FID remains opaque: do not assume a character set, fixed length or semantic content. Apply only a transport byte limit (maximum 1,024 UTF-8 bytes) and reject empty, malformed UTF-8 or over-limit values.

Use a dedicated FID Registry Coordinator with deterministic partitioning:
- Compute `fid_key = HMAC-SHA-256(server_registry_key, firebase_app_namespace || 0x00 || exact_fid_bytes)`. Do not store the raw FID in the registry key.
- Route the key to exactly one registry partition by a stable prefix of `fid_key`. That partition is the single serialization point for reserve/commit/release of that FID.
- Reservation record: `RESERVED`, owner ID, enrollment ID, device fingerprint, request ID, expiry, and opaque reservation ID. No raw FID in logs or key names.
- Reserve atomically before committing the enrollment's FID binding. A reservation is valid only for the exact owner + enrollment + device fingerprint + request ID and is short-lived (proposed 120 seconds).
- Commit is idempotent for the same reservation tuple. A different owner/device/request receives a conflict; never silently reassign.
- The enrollment record may become `ACTIVE_FID_BOUND` only after the registry confirms `COMMITTED`. Until then, FCM dispatch is disabled.
- If the registry commit succeeds but the enrollment write fails, retry/reconcile using the same reservation ID. If the outcome is uncertain, keep delivery disabled; do not release a possibly committed reservation until authoritative reconciliation proves it is unused.
- Rotation reserves the new FID first, commits the new binding, then releases the old FID. At no point may two devices own one FID or a partially completed rotation enable delivery to the wrong device.
- FID deletion/unregister releases only the exact matching namespace + FID key + owner + enrollment + device tuple.

This is a two-phase, idempotent cross-object protocol, not a claim of a cross-Durable-Object atomic transaction. The per-FID registry partition is authoritative for uniqueness. Add concurrent race tests for two owners attempting the same FID.

### 2.2 Revocation propagation — authoritative send gate plus tombstone/outbox

The Enrollment Authority is the source of truth for device state and a monotonically increasing `device_epoch` / revocation version.

On Root revocation, in one transaction in the authoritative enrollment record:
1. Set state to `REVOKED`.
2. Increment `device_epoch`.
3. Disable the FID binding for dispatch.
4. Write an idempotent revocation-outbox event containing only opaque enrollment/device references and the new epoch.
5. Invalidate outstanding challenges and pending FID reservations owned by that enrollment.

Every wake-dispatch path MUST perform a fresh authorization check against the authoritative enrollment state immediately before sending. The check must require `ACTIVE_FID_BOUND`, exact current `device_epoch`, exact enrollment/device reference and a current FID registry commitment. If the authority is unavailable, dispatch is denied. A queued wake item is never itself proof of authorization.

The outbox consumer then idempotently:
- marks matching pending wake references cancelled;
- removes or tombstones exact queue items for that enrollment/device/epoch;
- releases only exact FID registry reservations/bindings;
- records completion by event ID.

This gives immediate dispatch denial through the authoritative gate, while queue deletion is asynchronous cleanup. A queued notification that was already handed to FCM cannot be recalled; the Android client must still fetch the invitation after explicit Accept and re-check current server authorization, expiry, cancellation, sender trust and replay status before opening a05. No automatic answer.

### 2.3 Separate deadlines for attestation and Root review

Use distinct server-issued deadlines:
- Attestation challenge: 60 seconds maximum from server issue time; one-use. Expiry is checked on every request, independent of alarms.
- Root review: after successful attestation, create a separate `approval_expires_at` with a proposed default maximum of 10 minutes from `ATTESTED_PENDING_ROOT_APPROVAL`. It is not the expired attestation challenge and cannot be extended by the client.
- Root approval signs the approval record's own fresh `approval_nonce`, `approval_expires_at`, exact enrollment ID, owner, Root fingerprint, verified device fingerprint, package/certificate, capability and audience.
- Expired review returns to a terminal `ROOT_APPROVAL_EXPIRED`; it does not silently reopen the consumed attestation challenge. A new enrollment and fresh attestation challenge are required.
- FID-binding challenge: separate, single-use, maximum 60 seconds; issued only after Root approval. FID reservation may live 120 seconds, but it does not extend the signed FID-binding challenge.
- Every endpoint checks the relevant deadline against server time. Alarms perform cleanup only.

The 10-minute Root review period is a proposed staging policy value; it must be confirmed in the implementation RFC and must never exceed the configured server-side maximum.

### 2.4 Canonical proof-of-possession and signature encoding

All signatures use a versioned, domain-separated, byte-exact transcript. Do not concatenate arbitrary values with commas or accept client-supplied canonical bytes.

Canonical transcript encoding V1:
1. ASCII domain tag ending in LF, e.g. `EZERO-ANDROID-ENROLL-POP-V1\n`.
2. Fields appear in the exact order defined by the relevant transcript schema below.
3. Each field is encoded as: ASCII field name, `=`, base64url-without-padding of the field's exact UTF-8 bytes, then LF.
4. Binary fields (challenge bytes, body digest, receipt hash) are base64url-encoded directly, not converted to text first.
5. Strings are UTF-8, must be valid Unicode, and are not silently trimmed, case-folded or normalized. Protocol identifiers that require canonical spelling are restricted to ASCII by schema.
6. Optional fields are not allowed in a V1 transcript. A new field set requires a new domain tag/version.

Attestation proof-of-possession field order:
`enrollment_id, challenge_id, challenge_nonce, challenge_bytes_sha256, device_spki_sha256, audience, package_name, cert_sha256, issued_at, expires_at`.

The Android key signs the transcript with ECDSA P-256 / SHA-256. The proof proves possession of the submitted key only; it does not establish that the key is hardware-attested. The server must still verify the certificate chain and match the leaf attested public key to the exact submitted SPKI.

Root approval field order:
`enrollment_id, approval_nonce, owner_id, root_fp, device_fp, package_name, cert_sha256, capability, audience, approved_at, approval_expires_at`.

FID-binding field order:
`enrollment_id, fid_challenge_id, approval_receipt_sha256, fid_exact_bytes, device_fp, nonce, audience, issued_at, expires_at`.

Worker-to-verifier HMAC field order:
`domain, key_id, request_id, timestamp, nonce, method, fixed_path, audience, body_sha256`.

ECDSA wire encoding is fixed to IEEE P1363 raw `r||s` (exactly 64 bytes for P-256) at all HTTP boundaries. Android/JCA DER signatures must be converted to/from P1363 in a separately tested adapter. Reject DER at an API boundary, wrong lengths, high-S if the selected policy requires low-S, invalid points, unknown key IDs and any non-canonical encoding. Cross-platform vectors must prove Android and WebCrypto produce/verify the same transcript and signature representation.

### 2.5 Attestation request size and streaming limits

The previous 4 KiB candidate limit is not compatible with the documented certificate-chain allowance.

Set explicit application-level limits:
- Root challenge, Root approval, status and revoke JSON: 16 KiB maximum.
- FID bind/refresh JSON: 16 KiB maximum, including the FID transport envelope.
- Attestation JSON: 160 KiB maximum.
- Certificate chain: 2–8 leaf-first DER certificates, each at most 16 KiB, aggregate DER bytes at most 96 KiB. The base64/JSON envelope must still fit the 160 KiB request cap.
- SPKI: 256 decoded bytes maximum.
- Proof/signature fields: fixed decoded sizes as defined by their algorithm.
- Reject declared Content-Length above the endpoint cap before reading; also enforce the same cap while streaming when Content-Length is absent or untrusted. Cancel the reader on overflow.
- Decode UTF-8 with fatal error handling; reject duplicate JSON keys, invalid JSON, unexpected fields, excessive nesting and non-finite numeric values. The parser must not silently accept ambiguous duplicate keys.
- Apply Cloudflare account/domain request-body limits as an additional outer limit, never as a replacement for application limits.

The 160 KiB value is an application contract limit, not a statement about Cloudflare's platform maximum. Current Cloudflare documentation says inbound Worker body limits depend on the zone plan; enforce the smaller application limit regardless.

### 2.6 SPKI semantics — submitted key, verified against attestation leaf

Rename the verifier input conceptually to `submittedDeviceSpkiBase64`. It is not a pre-approved key.

Sequence:
1. Android generates a fresh Keystore key after receiving the server challenge.
2. Android submits SPKI, leaf-first certificate chain and proof-of-possession.
3. The Worker loads the challenge and package/certificate policy from server state.
4. The verifier checks the Android attestation extension, challenge, package/certificate digest, certificate path, revocation, TEE/StrongBox policy and verified boot.
5. The verifier compares the leaf attested public key's encoded SPKI byte-for-byte with the submitted SPKI.
6. Only after successful verifier response does the server compute the device fingerprint as SHA-256 of the verified SPKI and store it.

No client-supplied fingerprint, package name, certificate digest, security level or boot state becomes trusted by being signed by the submitted key. The V2 protocol's phrase “previously approved Android SPKI” must be interpreted as “SPKI submitted for this challenge and subsequently verified by attestation”; future code must use the renamed concept to avoid confusion.

### 2.7 FID encryption at rest

Use envelope encryption:
- Generate a unique random 256-bit data-encryption key (DEK) per FID binding or per bounded record group.
- Encrypt exact FID bytes with AES-256-GCM and a fresh random 96-bit nonce. Never reuse a nonce with the same DEK.
- Associated authenticated data binds `firebase_app_namespace, owner_id, enrollment_id, device_fp, fid_key_version, record_version`. Do not include raw FID in AAD.
- Wrap the DEK using a server-managed KMS/HSM key-encryption key (KEK); store only ciphertext, nonce, wrapped DEK and key-version metadata.
- Decrypt only inside the authorized FCM sender path after the authoritative send gate passes. Never return FID to Root UI, Android API responses, logs or diagnostics.
- KEK rotation re-wraps DEKs; DEK rotation decrypts/re-encrypts the FID under a fresh DEK/nonce. Both operations are versioned, idempotent and auditable without recording plaintext.
- KMS outage, authentication failure, invalid tag, missing key version or uncertain ciphertext state fails closed; do not fall back to plaintext or a previous revoked key.
- Tests must prove tampering fails authentication, nonce generation is fresh, key rotation preserves only the exact binding, and plaintext FID never appears in logs or test output.

The exact KMS provider, key custody, backup, recovery and operator roles remain open implementation-RFC decisions. No key or provider is selected or provisioned by this document.

## 3. API contract additions

The existing proposed V2 routes remain proposals. The following fields and semantics are mandatory before implementation:

| Route | Additional mandatory semantics |
|---|---|
| `POST /v2/android/enrollments/challenges` | Root session verified by the real existing issuer; server allowlist only; idempotent client request ID; 32-byte random challenge; 60-second maximum |
| `POST /v2/android/enrollments/{id}/attestation` | 160 KiB cap; challenge ID + submitted SPKI + chain + canonical PoP; no FID; one-use state transition |
| `GET /v2/android/enrollments/{id}` | Root owner-scoped; returns verified facts only; no FID |
| `POST /v2/android/enrollments/{id}/root-approval` | New approval nonce and separate review expiry; canonical P1363 signature; one-time atomic consume |
| `POST /v2/android/enrollments/{id}/fid-challenges` | Only `APPROVED_PENDING_FID`; fresh 60-second challenge |
| `POST /v2/android/enrollments/{id}/fid-binding` | Opaque FID within 1,024 UTF-8 bytes; canonical device signature; registry reservation/commit; encryption before activation |
| `POST /v2/android/enrollments/{id}/fid-refresh` | Same attested key; new challenge; reserve new FID, commit, then release old |
| `POST /v2/android/enrollments/{id}/revoke` | Root session + signature; atomic tombstone/epoch/outbox; dispatch gate denies immediately |

All mutating routes require an idempotency `request_id`. Same request ID + same canonical body digest returns the stored result. Same request ID + different digest is a conflict. All route responses use `Cache-Control: no-store`; error bodies expose coarse codes only.

## 4. Worker-to-verifier request authentication

- HTTPS with normal certificate validation; redirects disabled.
- Dedicated Cloudflare Access Service Auth token on a dedicated verifier ingress. Client ID and secret are secrets, never source code or ordinary variables.
- Independent HMAC-SHA-256 key with explicit `key_id`, separate from Access credentials.
- Timestamp skew maximum: 30 seconds either side of verifier time.
- Nonce: at least 128 cryptographically random bits; one-time per key ID and audience.
- Verifier stores nonce/request ledger in durable shared storage with uniqueness enforced transactionally. Process memory alone is prohibited.
- Request body is hashed from the exact bytes sent; verifier recomputes the digest before parsing.
- Fixed method/path/audience allowlist; no caller-selected arbitrary URL, redirect, host or verifier operation.
- Same request ID + same digest may return the same bounded cached verdict; same ID + different digest is rejected. Replayed nonce is rejected even if request ID differs.
- Response is bound to request ID, request digest and key ID using a verifier response MAC or signature. Worker verifies it before state transition.
- Rotate Access token and HMAC keys independently. During rotation, allow a bounded overlap with explicit key IDs, then revoke the old credential. No secrets in Git, APK, CI output, logs or browser.
- Verifier remains stateless for enrollment state but is not stateless for anti-replay: the durable nonce/idempotency ledger is mandatory.

## 5. State machine and cross-service transaction rules

Required enrollment states:
`CHALLENGE_ISSUED → ATTESTATION_SUBMITTED → VERIFYING → ATTESTED_PENDING_ROOT_APPROVAL → APPROVED_PENDING_FID → FID_RESERVING → ACTIVE_FID_BOUND → REVOKED`.

Terminal states include `CHALLENGE_EXPIRED`, `ATTESTATION_REJECTED`, `VERIFIER_UNAVAILABLE`, `ROOT_APPROVAL_EXPIRED`, `ROOT_APPROVAL_REJECTED`, `FID_BINDING_REJECTED`, and `REVOKED`.

- Each single-object state change uses a Durable Object storage transaction / compare-and-set.
- No claim of atomicity across separate Durable Objects or services is permitted.
- Cross-object work uses durable outbox/inbox events, stable event IDs, exact owner/enrollment/device/epoch binding, idempotent consumers and reconciliation.
- No delivery until FID registry commit, encryption-at-rest confirmation and enrollment activation all succeed.
- Every send checks authoritative active state and epoch at dispatch time. If that check fails or is unavailable, do not send.
- Alarms are at-least-once cleanup triggers only. Cleanup must be idempotent and safe to retry; API request checks enforce expiry.
- A verifier timeout leaves the enrollment non-active. Retry is permitted only with the same still-valid challenge and idempotency tuple; otherwise require a fresh challenge.

## 6. Required static and future runtime tests

This document's static contract test must check that all of the following clauses remain present and that forbidden implementation claims are absent:
1. FID registry namespace, HMAC-derived key, deterministic partition, reservation/commit/release and same-FID race handling.
2. Root revocation epoch/tombstone, outbox cleanup and authoritative pre-send gate; queue cleanup alone is insufficient.
3. Separate 60-second attestation, proposed 10-minute Root review and 60-second FID challenge deadlines.
4. Exact transcript field order, domain separation, base64url field encoding, P1363 64-byte signatures and Android DER conversion.
5. 160 KiB attestation request cap, chain limits, declared-length and streaming checks, duplicate-key rejection.
6. Submitted SPKI terminology and leaf certificate key equality before fingerprint creation.
7. AES-256-GCM envelope encryption, 96-bit nonce, AAD, KMS-wrapped DEK, rotation and fail-closed behavior.
8. Worker-verifier Access + HMAC, 30-second skew, nonce replay ledger and response binding.
9. Cross-object outbox/idempotency/reconciliation and active-state send gate.
10. No FID before approval; no a05, active Worker, Render, Firebase, secret, APK or deployment changes.

Future runtime tests must include concurrency races, process restart, duplicate delivery, outbox retries, KMS outage, registry partial commit, verifier timeout, request replay, tampered ciphertext, expired approval, Root revocation during dispatch, and physical two-phone proof. Static tests do not prove any runtime behavior.

## 7. Security review gates still open

The following remain BLOCKERS for runtime implementation and must be resolved in a later implementation RFC:
- Identify and verify the actual existing Root session issuer and Root-key lifecycle from source; do not assume the V1 candidate's HMAC JWT is production truth.
- Select the FID registry storage topology and prove race safety, recovery and backup under real account limits.
- Select the authoritative enrollment/revocation coordinator and define its availability/failure model.
- Select KMS/HSM provider, key ownership, rotation, recovery and access roles.
- Select verifier hosting, ingress ownership, monitoring, rate limits and incident response.
- Confirm the 10-minute Root review policy and endpoint body caps with test fixtures.
- Define privacy retention/deletion policy for certificate chains, attestation results, FID ciphertext and audit metadata.
- Complete independent review of cryptographic transcript implementations and cross-platform vectors.

No secrets, Firebase project, FID, Worker binding, verifier service, Render service, domain, Access application or KMS key may be provisioned before explicit separate authorization.

## 8. Explicit non-goals

No runtime endpoint, Android code, key generation, Root UI, Firebase configuration, FID retrieval/upload, FCM send, verifier adapter, Worker integration, KMS, service, domain, Access policy, a05/Render/active Worker change, merge, PR or deployment is implemented or authorized here.

## 9. Official references reviewed

- Cloudflare Durable Objects storage and strongly consistent transactions: https://developers.cloudflare.com/workers/platform/storage-options/
- Cloudflare Durable Objects transaction guidance: https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/
- Cloudflare Durable Object Alarms at-least-once execution: https://developers.cloudflare.com/durable-objects/api/alarms/
- Cloudflare Workers request body limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Access Service Tokens: https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/
- Cloudflare Service Bindings: https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/
- Firebase Installation ID lifecycle and rotation: https://firebase.google.com/docs/projects/manage-installations
- Android Key Attestation: https://developer.android.com/privacy-and-security/security-key-attestation


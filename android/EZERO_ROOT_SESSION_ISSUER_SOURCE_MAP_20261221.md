# E-ZERO Root Identity → Root Session → Android Enrollment: Source Map

Status: READ-ONLY SOURCE MAP / DESIGN EVIDENCE ONLY / NOT IMPLEMENTED / NO DEPLOYMENT AUTHORIZATION

Created from Security Audit Findings head:
`459bc10c8b05d8b803f01ad1b866b2406da6d3b6`

Main branch inspected:
`477b98aebb5b9a08aeadf57b386a161c42860aed`

This document maps the currently discoverable source evidence. It does not assert that a Cloudflare secret, deployed binding, dashboard setting, account-side identity record, or production service exists unless source evidence proves it. Secret values were not requested, read, changed, or exposed.

## 1. Executive finding

**The real E-ZERO Root Session Issuer is UNKNOWN_NOT_PROVEN.**

The repository contains a historical browser Root identity/signing implementation and an isolated Worker candidate that verifies a proposed HS256 Root Session JWT. The candidate explicitly says it depends on a trusted existing issuer, but the inspected repository history does not identify or implement that issuer.

The historical browser Root signer creates ECDSA signatures. It does not issue a server-authenticated Bearer session. The candidate Worker does not issue sessions or bootstrap its Root registry. Its `start` route also does not require the Root Session that its `root-approve` route requires.

There is also a concrete signed-transcript mismatch between the historical Root browser UI/signer and the Worker candidate. They cannot be treated as an integrated end-to-end flow.

Therefore:
- Do not create or configure `ROOT_SESSION_HMAC_KEY` as a substitute for a real issuer.
- Do not deploy the isolated Worker candidate.
- Do not treat a browser Root signature as a server-issued Root session.
- Do not implement Android attested enrollment until the actual Root authentication authority and exact protocol are established.

## 2. Branch and source provenance

| Evidence | Ref / SHA | What it proves |
|---|---|---|
| Main branch | `477b98aebb5b9a08aeadf57b386a161c42860aed` | Current main tree inspected; no Root signer, Root Session issuer, or Root enrollment source path was found in its recursive tree. |
| Audit findings branch | `459bc10c8b05d8b803f01ad1b866b2406da6d3b6` | Current isolated security findings and candidate sources used for this map. |
| Historical Root lifecycle branch | `ezero-enrollment-root-lifecycle-staging-20261127` | Contains old browser identity, Root signer and Root approval UI candidates; not evidence of current-main integration. |
| Historical Android FCM enrollment candidate | `ezero-android-fcm-token-registration-staging-20261127` | Contains a different bootstrap-secret candidate and token-registration code; not a Root Session issuer. |

The Root signer and approval UI files are historical branch-only sources. Their presence does not prove that the current public E-ZERO page loads them, that a Root key is currently provisioned, or that any deployed Worker accepts their messages.

## 3. Evidence map

### A. Browser Root identity

Historical source:
- `js/ezero_connect_identity_v1.js`
- Blob: `164b1571ab6fbef759f17417b70350f1d5a56d29`
- Branch: `ezero-enrollment-root-lifecycle-staging-20261127`

Observed behavior:
- Uses IndexedDB database `ezero-connect-device-identity`, object store `device-keys`, record `primary-device`.
- `createAfterConsent(true)` creates a non-extractable ECDSA P-256 key pair in the browser.
- Computes a SHA-256 fingerprint from the public SPKI.
- `getPublicIdentity()` returns the public SPKI and fingerprint.
- `signCanonical()` and protocol-specific helpers create browser ECDSA signatures.

Classification: **PARTIAL — historical browser identity/signing source exists.**

Not proven:
- Current-main inclusion or page loading.
- Server-side Root enrollment/registration of this public key.
- Server-issued session creation.
- Root session persistence, refresh, expiry or revocation.
- That IndexedDB browser identity is the authoritative Root identity used by the active E-ZERO service.

### B. Historical Root signer

Source:
- `js/ezero_connect_root_signer_v1.js`
- Blob: `58019f6283d173e0a12424f03adef8de5d7b7a77`
- Branch: `ezero-enrollment-root-lifecycle-staging-20261127`

Observed behavior:
- `signAndroidRootApproval()` signs with the local Root ECDSA P-256 private key.
- The signed transcript uses domain tag `EZERO_ANDROID_ROOT_APPROVAL_V1`.
- Its ordered signed fields are `root_fp`, `device_fp`, `challenge_id`, `nonce`, `audience`, and `expires_at`.
- Returns `root_fp` and a base64url signature.

Classification: **PARTIAL — Root ECDSA approval signer exists in a historical branch.**

It does not create an HS256 JWT, issue a Bearer session, authenticate a server-side Root session, or manage a server Root session lifecycle.

### C. Historical Root approval UI

Source:
- `js/ezero_android_root_approval_ui_v1.js`
- Blob: `2e64016d6e42d77d995318b31770ba31dc79100c`
- Branch: `ezero-enrollment-root-lifecycle-staging-20261127`

Observed behavior:
- Parses and verifies a device enrollment request and its device proof.
- Loads the existing browser Root identity.
- Builds a Root approval challenge object and calls `EZERO_CONNECT_ROOT_SIGNER_V1.signAndroidRootApproval()`.
- Returns a QR/text approval envelope with tag `EZERO_ANDROID_ENROLL_APPROVAL_V1`.
- The shown approval function does not issue or attach an `Authorization: Bearer` Root Session.

Classification: **PARTIAL — historical local approval UI exists; server session handoff is not shown.**

### D. Isolated Root-approved Enrollment Worker V1 candidate

Source:
- `signaling/cloudflare/src/root_approved_android_enrollment_v1.js`
- Blob: `4bae518df43428c361048491386cf56bddb5f17c`
- Branch: `ezero-attested-enrollment-security-findings-20261221`

Its own header says:
- Isolated candidate only; not in an active Wrangler entrypoint; do not deploy.
- Requires server-provisioned `ROOT_REGISTRY_JSON` and `ROOT_SESSION_HMAC_KEY` secrets.
- Uses an Android package allowlist.

Observed Root Session verifier:
- Accepts `Authorization: Bearer <JWT>`.
- Requires HS256 JWT.
- Checks `iss=ezero-root-session`, exact audience, `owner_id`, `root_fp`, `iat`, and `exp`.
- Enforces a maximum 15-minute session lifetime.
- Loads the matching active Root from `ROOT_REGISTRY_JSON`.
- Checks Root owner binding and that the SHA-256 of the registered SPKI equals the Root fingerprint.

Observed route behavior:
- `POST /v1/android/enrollment/start` does **not** call `verifyRootSession()`. It accepts client-supplied Root fingerprint and device/package/certificate claims, then checks the Root registry and package allowlist.
- `POST /v1/android/enrollment/submit-proof` verifies Android proof-of-possession against the stored challenge.
- `POST /v1/android/enrollment/root-approve` calls `verifyRootSession()`, checks session owner/fingerprint against the challenge, then verifies the Root ECDSA signature.
- Candidate routes are only `start`, `submit-proof`, and `root-approve`; no Root Session issuance route is present.
- The candidate's Root registry is read from a pre-provisioned secret; this source does not implement the trusted provisioning authority.

Classification:
- Session verification code: **PARTIAL**.
- Session issuer: **UNKNOWN_NOT_PROVEN**.
- Root bootstrap/provisioning authority: **UNKNOWN_NOT_PROVEN**.
- Start-route Root authentication: **FAIL** against the V2 requirement.
- Active deployment: **NOT PROVEN**; candidate notes explicitly say not active and not deployed.

### E. Candidate documentation

Source:
- `signaling/cloudflare/ROOT_APPROVED_ANDROID_ENROLLMENT_WORKER_V1_CANDIDATE.md`
- Blob: `94da8ba91c34e2678cd1e7762b9a34d914f463d0`

The document explicitly states that the HMAC Root Session format is only a candidate contract and is not connected to the actual E-ZERO Root authentication/session issuer. It says the trusted existing issuer must independently authenticate the owner and Root fingerprint before the route can be available.

This is direct repository evidence that the candidate authors did not establish the actual issuer.

### F. Older FCM enrollment candidate is not the issuer

Historical source:
- `signaling/cloudflare/src/android_enrollment_candidate_v1.js`
- Blob: `0174a54fc91535f3057f2d1158e300e1c52b2141`
- Branch: `ezero-android-fcm-token-registration-staging-20261127`

This candidate uses `ROOT_BOOTSTRAP_SECRET` for a separate administrative bootstrap path and has token-registration logic. It does not prove the current Root Session issuer:
- A bootstrap secret header is not a short-lived Root Session.
- Its code is another isolated candidate, not evidence of a current active entrypoint.
- No equivalence between `ROOT_BOOTSTRAP_SECRET` and `ROOT_SESSION_HMAC_KEY` is established.
- Do not reuse or promote it as the issuer without a separate security design and authorization.

## 4. Confirmed protocol incompatibility

The historical Root UI/signer and V1 Worker candidate do not sign and verify the same transcript.

| Item | Historical Root UI/signer | Worker candidate |
|---|---|---|
| Outer approval envelope tag | `EZERO_ANDROID_ENROLL_APPROVAL_V1` | Worker route accepts JSON body, not this QR envelope |
| ECDSA domain tag | `EZERO_ANDROID_ROOT_APPROVAL_V1` | `EZERO_ROOT_APPROVE_ANDROID_DEVICE_V1` |
| Signed fields | 6 fields: Root FP, device FP, challenge ID, nonce, audience, expiry | Full 12-field enrollment challenge, including owner, package, certificate, capabilities, client nonce and issue/expiry times |
| Root session | Not created or attached in the shown UI function | Required as Bearer JWT on `root-approve` |
| Start authentication | UI verifies device request locally | Candidate `start` does not verify a Root session |

**Result: FAIL — these historical components cannot be considered wired together.**

Do not “fix” this by changing one tag or adding a token header. The V2 contract and Security Audit Findings require one canonical, server-issued and owner-bound approval transcript, explicit session authority, one-time state transitions and replay/expiry enforcement. The exact end-to-end contract must be reconciled first.

## 5. Required Root Session issuer contract — unresolved questions

These are requirements for a future design review, not implementation instructions:

1. **Authority:** Which existing E-ZERO server component is allowed to issue Root sessions?
2. **Root enrollment:** How does that authority verify that a Root public key is legitimately bound to the account owner?
3. **Proof:** What fresh challenge and signature prove possession of the already-enrolled Root private key at session issuance?
4. **Session claims:** Exact issuer, audience, owner ID, Root fingerprint, issued-at, expiry, unique session ID and permitted purpose.
5. **Lifetime:** Short lifetime, clock-skew rules, refresh/re-authentication rules and replay handling.
6. **Revocation:** How does Root revocation immediately invalidate sessions and prevent new sessions?
7. **Key custody:** Where is the session signing key held, who can rotate it, how is key ID/version handled, and how is recovery performed?
8. **Isolation:** How are staging and production issuers, audiences, registries and keys separated?
9. **Audit:** What minimal non-secret event records prove issuance/rejection/revocation without logging bearer tokens, signatures, private keys or secret values?
10. **Compatibility:** One canonical signed transcript and executable positive/negative vectors shared by browser, Worker and Android implementations.

No answer to these questions should be guessed from the candidate's proposed secret names.

## 6. Target flow for review — not yet approved

The only safe conceptual sequence to evaluate is:

1. Existing Root identity is loaded from the established Root identity store.
2. A trusted server authority verifies Root ownership and proof-of-possession.
3. That authority issues a short-lived, audience-bound Root session.
4. Root-authenticated start request reaches the Enrollment Authority; server derives owner and Root fingerprint from verified session state, not client claims.
5. Server issues a one-time Android attestation challenge before Android creates its attested key.
6. Trusted verifier validates the Android attestation on the server.
7. Root explicitly reviews server-verified device facts and signs the exact server-issued approval challenge.
8. Enrollment Authority atomically accepts the approval and issues a server-authenticated receipt.
9. Only after that receipt may Android request a fresh FID-binding challenge.

Every step above remains **DESIGN / NOT IMPLEMENTED** until source and runtime evidence prove it.

## 7. External platform constraints checked

Official Cloudflare documentation checked 2026-12-21:

- Workers Secrets are encrypted bindings accessed through the Worker's `env` binding; sensitive values must not be placed in plaintext Wrangler `vars` or committed to Git. This does not prove any named secret is configured on this project.
- Durable Object storage is private to each object and provides transactional/strongly consistent operations within that object's own storage. It does not create an automatic cross-object transaction or prove a global Root/FID registry.

References:
- https://developers.cloudflare.com/workers/configuration/secrets/
- https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/
- https://developers.cloudflare.com/durable-objects/best-practices/access-durable-objects-storage/

## 8. Status and next gates

| Gate | Status |
|---|---|
| Historical browser Root key source identified | PARTIAL |
| Browser Root ECDSA signer identified | PARTIAL |
| Root UI → signer path identified | PARTIAL |
| Real Root Session issuer identified | UNKNOWN_NOT_PROVEN |
| Root registry provisioning authority identified | UNKNOWN_NOT_PROVEN |
| Worker start route authenticates Root session | FAIL |
| Browser approval transcript matches Worker verifier | FAIL |
| V2 server-challenge-before-key-generation flow implemented | FAIL / NOT IMPLEMENTED |
| Active Worker deployment/configuration proven | UNKNOWN_NOT_PROVEN |
| Real phone attested enrollment proven | NOT PROVEN |

**Decision: IMPLEMENT NOW = none. DEFER = Root Session issuer design and source verification. REJECT = deploying the current V1 candidate or treating bootstrap secret/browser signature as a Root Session.**

## 9. Scope protection

This map is documentation only. It does not:
- modify or deploy any Worker, Durable Object, Render service or Firebase project;
- read, create, rotate or expose any Cloudflare secret, key or token;
- implement Root Session issuance, Root registry provisioning, FID binding or FCM delivery;
- change Android runtime, APK, Attestation Verifier or a05;
- change saved friends, fingerprints, STUN/TURN, public calling or existing signaling;
- create a PR, merge code or alter active branch protection.

No CI run is claimed for this documentation-only file.

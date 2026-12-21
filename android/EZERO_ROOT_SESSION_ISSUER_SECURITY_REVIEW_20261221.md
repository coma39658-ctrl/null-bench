# E-ZERO Root Session Issuer — Independent Security Review

Status: READ-ONLY REVIEW / DOCUMENTATION ONLY / NO IMPLEMENTATION AUTHORIZATION

Review date: 2026-12-21

Reviewed Source Map commit:
`56b7a369b1b50e90f15ad27fc8263de61317af1b`

Reviewed repository:
`coma39658-ctrl/null-bench`

## 1. Executive decision

**STOP — do not implement or deploy the current Root-approved Android Enrollment Worker V1 candidate.**

The Root Session Issuer remains **UNKNOWN_NOT_PROVEN**. The historical Browser Root signer and V1 Worker verifier are not an end-to-end compatible protocol. The candidate's `start` route also does not authenticate a Root Session before issuing an Android challenge.

This review found one important completeness issue in the preceding Source Map: current `main` contains a separate browser device-identity storage helper and a permanent-identity QR test page. These sources are not a Root Session issuer and do not resolve the missing server authority, but they should be mentioned when describing all identity-related code in `main`.

No runtime code, secrets, Firebase, FID, Worker, Durable Object, Render service, Android APK, a05, saved friends, fingerprints, STUN/TURN or deployment settings were changed.

## 2. Repository state and provenance

Latest observed refs:
- `main`: `477b98aebb5b9a08aeadf57b386a161c42860aed`
- Source Map branch `ezero-root-session-issuer-source-map-20261221`: `56b7a369b1b50e90f15ad27fc8263de61317af1b`
- Source Map file blob: `7a0e0f21c7324eec1dda1e4fee64370f5756ead3`
- Current main Worker file blob: `eeccff56301b35b9c9e4422fe00774b50df19cc9`

Source Map branch is exactly one commit ahead of its base and zero behind; it adds only the 243-line Markdown Source Map. The commit is unsigned according to GitHub's commit verification field. This is a provenance note, not proof that the document is malicious or incorrect.

The Evidence Registry Validator workflow for the Source Map commit completed successfully:
- Run ID: `50867644872`
- Run number: `7089`
- Conclusion: SUCCESS
- Steps included evidence-registry validation and public AI/link checks.
- This is not a security test, runtime test, or Root Session Issuer test.

Related pull requests inspected:
- #211 Root and Device Lifecycle Security Specification — open, draft, unmerged.
- #217 Android wake/offline delivery — open, draft, unmerged.
- #227 Root device listing and revocation — open, draft, unmerged.
- #231 Android FCM token registration — open, draft, unmerged.
- #247 read-only Root public identity preview — open, draft, unmerged.

These PRs are historical/staging candidates. Their existence does not prove integration into `main` or an active deployment.

## 3. Identity sources: keep the identities separate

### A. Current-main browser device identity storage helper

File:
- `js/ezero_secure_connect_device_identity_v0_1.js`
- Blob: `fee835dc48f67d23819e8ac3e16a7275abd8791f`

Observed:
- Provides a browser-origin IndexedDB store named `ezero_secure_connect_device_identity_staging_v0_1`.
- Validates stored ECDSA P-256 CryptoKey objects and checks that the private CryptoKey is non-extractable.
- Exposes read/write storage operations through `window.EZERO_DEVICE_IDENTITY_STORE`.
- The helper itself does not create an identity key pair, issue a server session, enroll a Root, or perform Android Key Attestation.

The helper is included by the current-main trusted-friends staging HTML. A separate test page `ezero-permanent-qr-test-20261217.html` also loads it.

### B. Current-main permanent identity QR test page

Files:
- `ezero-permanent-qr-test-20261217.html`
- `js/ezero_permanent_identity_qr_v0_1.js`
- QR script blob: `ad37ff3b47912eb3d88b6b9b4d4f687a6717ed2d`

Observed:
- The QR script reads an already-saved local browser identity.
- It checks the public-key fingerprint and signs a self-contained permanent-identity payload locally.
- It does not create a Root Session, call a Root Session issuer, submit an Android attestation chain, or prove an account-owner binding to a trusted server.
- The page is a separate QR test page. Its presence in the main tree does not prove that it is the active Root enrollment UI or linked from the public app's main entry.

Classification: **PARTIAL — local persistent browser identity/QR test source exists; Root authentication and session issuance are not present.**

### C. Current-main temporary call identity

File:
- `js/ezero_secure_connect_live_p2p_v0_1.js`
- Blob: `0c20d214aa4b774d442a3cc8cf8bb19e3e10921a`

Observed:
- Creates a fresh ECDSA P-256 key pair for a page session.
- Describes the identity as temporary and not a registered account.
- Clears the in-memory identity on `pagehide`.

Classification: **NOT A ROOT IDENTITY OR ROOT SESSION.**

### D. Historical Root browser identity and signer

Historical branch:
`ezero-enrollment-root-lifecycle-staging-20261127`

Files:
- `js/ezero_connect_identity_v1.js`, blob `164b1571ab6fbef759f17417b70350f1d5a56d29`
- `js/ezero_connect_root_signer_v1.js`, blob `58019f6283d173e0a12424f03adef8de5d7b7a77`
- `js/ezero_android_root_approval_ui_v1.js`, blob `2e64016d6e42d77d995318b31770ba31dc79100c`

Observed:
- A separate browser IndexedDB record holds a non-extractable ECDSA P-256 private CryptoKey.
- The historical UI loads this local identity and asks its signer to sign a Root Android-device approval transcript.
- This is a browser-local ECDSA approval operation, not an HMAC Root Session issuer.
- It is not the same source as the current-main device identity storage helper unless a future explicit migration/binding protocol proves that relationship.

Security interpretation:
- `extractable=false` prevents ordinary WebCrypto key export; it does not make a browser key equivalent to an Android hardware-backed Keystore key.
- Same-origin malicious JavaScript, if it can execute in the page, may be able to invoke signing operations even without extracting the private key. A separate CSP/XSS review and user-presence design would be needed before relying on this browser identity for high-value Root authorization.
- No Android attestation can be inferred from a browser CryptoKey.

## 4. V1 Worker candidate: concrete blockers

File:
- `signaling/cloudflare/src/root_approved_android_enrollment_v1.js`
- Blob: `4bae518df43428c361048491386cf56bddb5f17c`
- Branch: `ezero-attested-enrollment-security-findings-20261221`

The candidate header explicitly says it is isolated, not in an active Wrangler entrypoint, and not to deploy.

### Finding 1 — Root Session Issuer absent

The code verifies a proposed HS256 Bearer JWT using `ROOT_SESSION_HMAC_KEY` and checks:
- `alg=HS256`, `typ=JWT`
- `iss=ezero-root-session`
- exact audience
- `owner_id` and `root_fp`
- `iat` and `exp`, with a maximum 15-minute lifetime
- active Root record in `ROOT_REGISTRY_JSON`, owner match, and Root SPKI fingerprint match

No session-issuing route or issuer implementation is present in this candidate. Its companion candidate notes explicitly say the HMAC session contract is not connected to the actual E-ZERO Root authentication/session issuer.

**Result: UNKNOWN_NOT_PROVEN — do not configure a secret and assume an issuer exists.**

### Finding 2 — Enrollment start does not authenticate Root

The candidate's `start(body)`:
- accepts client-supplied `root_fp`, device SPKI, package name, certificate digest, capabilities and client nonce;
- looks up the supplied Root fingerprint in the pre-provisioned registry;
- checks the package allowlist;
- creates an enrollment challenge.

It does not call `verifyRootSession()` and does not derive owner/root identity from a verified Root Session.

The Root Session is checked only later in `rootApprove()`.

**Result: FAIL against the V2 requirement that a Root-authenticated start request precedes server challenge issuance.**

This is a protocol-order/authentication blocker, not a reason to patch the route in isolation.

### Finding 3 — Browser approval and Worker verification transcripts do not match

Historical browser signer:
- domain tag: `EZERO_ANDROID_ROOT_APPROVAL_V1`
- fields: `root_fp`, `device_fp`, `challenge_id`, `nonce`, `audience`, `expires_at`

Worker candidate:
- domain tag: `EZERO_ROOT_APPROVE_ANDROID_DEVICE_V1`
- uses all 12 fields from `CHALLENGE_ORDER`: challenge ID, nonce, Root fingerprint, owner ID, device fingerprint, package name, certificate digest, capabilities, client nonce, audience, issued time and expiry.

The historical UI also returns a text/QR envelope tagged `EZERO_ANDROID_ENROLL_APPROVAL_V1`; the Worker route expects a JSON request containing `challenge_id` and `root_approval`, plus an Authorization Bearer Root Session.

**Result: FAIL — the historical browser signer/UI cannot satisfy the current Worker verifier as written.**

### Finding 4 — Root registry and session revocation lifecycle are not established

The candidate reads `ROOT_REGISTRY_JSON` from an environment secret. The source does not establish:
- which trusted authority provisions this registry;
- how owner-to-Root binding is verified initially;
- how Root key rotation is authenticated;
- how Root revocation updates this registry promptly and atomically;
- how a session is individually revoked or how session/key epochs are advanced;
- how issuer signing keys are rotated or recovered.

The candidate checks that the Root is currently marked active, which is useful, but the source does not provide a complete live registry/revocation authority.

**Result: PARTIAL — per-request active-root check exists; the authoritative lifecycle is UNKNOWN_NOT_PROVEN.**

### Finding 5 — JWT contract needs stricter application separation before implementation

The candidate fixes the cryptographic algorithm to HS256 and checks issuer and audience. That is better than accepting arbitrary JWT algorithms. However, the future contract must additionally define:
- a session-specific explicit token type, not only generic `typ=JWT`;
- an exact allowed claim set and a purpose/scope that limits the token to Root enrollment;
- a session identifier (`sid` or `jti`) and revocation/epoch semantics;
- `nbf`/clock-skew handling and exact expiry rules;
- key identifiers and a controlled rotation/recovery policy;
- a strict separation between Root ECDSA approval keys and server session-signing keys.

If an HS256 secret is shared with multiple verifiers/services, each holder can also mint sessions. The final architecture must decide whether an asymmetric issuer signature (private key held only by the issuer, public verification key at relying services) or a tightly isolated single authority is appropriate. This is a design decision, not authorization to generate or configure keys.

IETF RFC 8725 requires algorithm verification, issuer and audience validation, and recommends explicit typing / mutually exclusive validation rules to prevent token substitution. See Section 3: https://datatracker.ietf.org/doc/html/rfc8725

### Finding 6 — Browser non-extractability is not Android attestation

The historical Root key is a browser WebCrypto key. Android enrollment requires a separate Android Keystore key generated with a server-issued attestation challenge and verified on a trusted server. Android's `setAttestationChallenge()` binds the challenge into the generated key's certificate; Android Keystore keys may be hardware-backed, but this must be validated from the attestation chain and policy, not assumed.

Official references:
- Android Keystore: https://developer.android.com/privacy-and-security/keystore
- `KeyGenParameterSpec.Builder.setAttestationChallenge`: https://developer.android.com/reference/android/security/keystore/KeyGenParameterSpec.Builder#setAttestationChallenge(byte%5B%5D)

## 5. Platform and storage constraints

### Cloudflare secrets

Cloudflare documents that secrets are encrypted bindings and that plaintext environment variables are not encrypted. The presence of a name in source code does not prove that a secret is configured in a Cloudflare account. Do not ask the user to paste secret values into chat or commit them to Git.

Official reference:
https://developers.cloudflare.com/workers/configuration/secrets/

### Durable Object transaction scope

Cloudflare documents that each Durable Object's storage is private to its unique instance. Transactions are strong/atomic within that object's storage; this does not create a global transaction across multiple Durable Objects.

Official reference:
https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/

The V1 candidate's enrollment object may make its own challenge consume/approval transaction atomic. That does not solve global Root registry authority, cross-object device/FID uniqueness, or revocation coordination.

## 6. Source Map correction

The preceding Source Map is correct that no Root Session issuer or active Root-enrollment Worker was found in `main`. Its identity inventory was incomplete, however.

Add these distinctions to any future revision:
1. Current-main `EZERO_DEVICE_IDENTITY_STORE` is a browser IndexedDB persistence helper, not a Root Session issuer.
2. Current-main permanent identity QR is a local self-signed identity demonstration/test page, not account-owner authentication or Android attestation.
3. Current-main live P2P identity is explicitly temporary.
4. Historical Root identity/signer/UI are separate branch-only sources and are not proven integrated into current main.
5. None of these sources issues the required server-authenticated Root Session.

## 7. Required gates before writing the final Root Session API contract

The API contract must not hard-code an assumed issuer or a guessed secret. First settle:

1. **Authority selection:** name the existing E-ZERO component legally/operationally authorized to authenticate account owner and issue Root sessions. If none exists, explicitly classify the issuer as a new component requiring separate approval.
2. **Root binding:** define how the authority binds Root SPKI/fingerprint to owner using an existing trusted enrollment process. Do not silently bootstrap from client-supplied `root_fp`.
3. **Proof of possession:** use a server-issued, short-lived, one-time challenge and verify the signature with the already enrolled Root public key before issuing a session.
4. **Session token design:** choose opaque server-side session or signed token; define exact algorithm, key custody, audience, issuer, explicit type, purpose, owner/root binding, expiry, clock skew, session ID, revocation epoch and rotation.
5. **Request protection:** TLS only, no token in URL/QR/logs; strict Authorization handling, no-store responses, bounded request body, origin policy, rate limits and replay protection.
6. **Enrollment start:** require verified Root authentication before creating the Android attestation challenge; derive owner/root values from authenticated server state, never client claims.
7. **Transcript compatibility:** one canonical domain-separated Root approval message, one exact field order and encoding, and executable cross-platform positive/negative vectors shared by browser and Worker.
8. **Revocation:** authoritative Root revocation must invalidate sessions immediately; define race handling for in-flight requests and already-issued wake hints.
9. **Environment isolation:** separate staging/production issuers, audiences, Root registries, signing keys and revocation state.
10. **Independent review:** security review of XSS/CSP/browser signing, JWT/session implementation, Root lifecycle, key custody and operational recovery before any deployment.

## 8. Final verdict

| Area | Verdict |
|---|---|
| Current-main local device identity store | PARTIAL |
| Current-main permanent identity QR test | PARTIAL |
| Historical browser Root identity | PARTIAL |
| Historical Root ECDSA approval signer | PARTIAL |
| Real Root Session Issuer | UNKNOWN_NOT_PROVEN |
| V1 Worker Root Session verifier | PARTIAL |
| V1 Worker start-route Root authentication | FAIL |
| Historical Browser ↔ Worker approval transcript | FAIL |
| Root registry provisioning and revocation authority | UNKNOWN_NOT_PROVEN |
| Android Key Attestation in the V1 enrollment flow | NOT IMPLEMENTED |
| Active Root enrollment Worker deployment | NOT PROVEN |
| Physical Android Root enrollment | NOT PROVEN |

**Decision**
- IMPLEMENT NOW: none.
- DEFER: final Root Session API contract until the authoritative Root issuer and Root enrollment source are identified.
- REJECT: deploying the V1 Worker candidate, using `ROOT_BOOTSTRAP_SECRET` as a Root Session, or treating a browser ECDSA approval as a server-issued session.

## 9. Scope and evidence limits

This is a read-only source review. No secrets were inspected. No Cloudflare account configuration was inspected. No runtime endpoint was invoked. No live Worker, Durable Object, Firebase project, FCM delivery, Android device attestation, or phone-to-phone call was tested.

No code, configuration, secret, workflow, PR, merge, deployment, Render service, a05 baseline, saved friend, fingerprint, STUN or TURN setting was changed.

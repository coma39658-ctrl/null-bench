# E-ZERO Identity & Device Security Contract V2 — Design Only

**Date:** 2026-12-21  
**Status:** DESIGN / NOT IMPLEMENTED / NOT APPROVED FOR DEPLOYMENT  
**Base:** `main` at `477b98aebb5b9a08aeadf57b386a161c42860aed`  
**Branch:** `ezero-identity-security-contract-v2-docs-20261221`

## 1. Purpose and non-negotiable boundaries

This document replaces neither the current E-ZERO calling implementation nor its user-facing identity data. It defines a safer, simpler-to-operate target architecture for a future account, Root authorization, device enrollment, recovery and backup system.

This is a documentation-only proposal. It adds no runtime code, endpoint, database, secret, key, FID registration, push/FCM behavior, Android UI, QR behavior, Worker binding, Render setting or deployment.

Preserve the established a05 two-phone calling baseline and existing permanent friend QR, saved-friend, audio/video and block/delete behavior. Account identity work must be additive and independently tested. No migration or reset of existing friends, fingerprints, browser identity or phone state is authorized by this document.

The existing Cloudflare `signaling/cloudflare/src/worker.js` is a room-signaling relay. The current `wrangler.jsonc` binds `ROOMS` to `SignalRoom`; these files do not demonstrate an active Root Session issuer or account authority. A successful CI build, static test, branch, design or candidate Worker is not proof of an active issuer, deployed service, Android integration or real-phone behavior.

## 2. Findings and corrected design decisions

| Finding / risk | V2 decision |
|---|---|
| A single passkey can become a single point of failure. | Encourage at least two separately registered authenticators where possible; allow a compatible external FIDO security key as an alternative. Never silently remove the final usable authenticator. |
| A WebAuthn passkey is incorrectly treated as a general-purpose application signing key. | Use WebAuthn only through its defined registration/assertion ceremonies and server challenges. Do not extract, repurpose or assume access to its private key for arbitrary DPoP/JWT signing. |
| Browser IndexedDB non-extractable key is mistaken for hardware-backed storage. | Describe it only as a browser-managed non-extractable key. Do not claim hardware protection, backup resistance or recovery unless independently established. Same-origin script compromise/XSS may still invoke available cryptographic operations. |
| Root, account and device keys are conflated. | Define three distinct roles and separate lifecycle/revocation for each (Section 3). |
| Mandatory device attestation may exclude ordinary phones and expose unnecessary device data. | Apply risk-based, tiered attestation. Missing attestation must not silently become approval; provide an explicit restricted or alternate verification path. |
| Recovery can become a bypass around strong authentication. | Pre-enroll multiple recovery options, rate-limit and notify every recovery event, rotate consumed recovery material, and apply stronger review/delay to Root recovery. |
| Copying device private keys to cloud backup makes device revocation and device identity meaningless. | Never back up or clone Device private keys or Root signing keys. A restored installation creates a fresh Device Key and goes through enrollment. |
| Android Restore Credentials is mistaken for universal identity proof. | Treat it as optional Android convenience only; it is not Root authorization, device attestation or the sole recovery path. |
| QR is treated as a login or recovery secret. | Permanent friend QR remains a public identity/discovery artifact, not a bearer credential, account login, device enrollment approval or recovery code. |
| AI is allowed to make security decisions. | AI may explain signals and recommend investigation only. Deterministic policy and explicit authorized human action control approvals, revocation and recovery. |
| Session issuance is designed before the issuer and Root authority are known. | Block implementation until the authoritative Root identity, issuer, registry, session authority and revocation model are selected and reviewed. |

## 3. Three separate cryptographic roles

### 3.1 Account Authentication — Passkeys / WebAuthn

- The account authentication service owns WebAuthn registration and assertion verification.
- The server generates fresh, short-lived, single-use challenges and validates challenge, exact expected origin, RP ID hash, credential/account binding, user-presence/verification policy, signature and credential status.
- Credential IDs and public keys are server-owned records; clients cannot nominate or replace the authoritative account mapping.
- Require recent reauthentication before adding/removing authenticators, changing recovery routes, enrolling a new device, changing Root authority or performing other high-risk actions.
- Provide a credential-management view with user-chosen labels, creation/last-used information and revocation controls. Notify through an already trusted channel after credential changes.
- Support multiple passkeys/authenticators. Synced passkeys may improve usability, but their security and availability depend on the credential provider and sync account. A synced passkey is not proof that a particular phone is a trusted E-ZERO device.
- Do not require Google sign-in. Android Credential Manager can provide an implementation surface without making Google login a product requirement.

### 3.2 Root Authorization — E-ZERO Root Signing Key

- Root authority is distinct from account login and from every phone's Device Key.
- The Root signing key authorizes high-impact operations such as approving/revoking devices or changing Root recovery/authority.
- Root key custody, bootstrap, backup/recovery, rotation, quorum and emergency revocation must be explicitly designed before implementation. Do not assume a browser IndexedDB key is the Root key or that it is hardware-backed.
- A Root approval must be bound to a fresh server challenge, exact action, target account, target device public-key fingerprint, expiry and one-time transaction identifier.
- No Root action may be authorized by possession of a permanent friend QR, a call invite, an FCM token, an email address or an AI recommendation.
- Root recovery must not silently replace the Root key. Require a documented high-assurance recovery ceremony, user notification, a review/delay appropriate to risk, revocation of old Root credentials/sessions and an auditable transition.

### 3.3 Device Identity — per-installation Device Key

- Each app installation creates its own asymmetric Device Key, preferably using Android Keystore with hardware-backed protection when available and verifiable.
- Device private keys are non-exportable where the platform supports it and are never copied to another phone or cloud backup.
- A new phone or reinstall creates a new Device Key and must be enrolled as a new device; restoring account data does not restore device trust.
- Server records bind account ID, device ID, public-key fingerprint, enrollment state, key version, attestation evidence (if supplied), creation time and revocation state.
- Each sensitive device request proves possession against a fresh challenge or an appropriately reviewed standard protocol. Never trust a client-provided `verified:true`, public key, account ID or fingerprint without server-side registry binding and signature verification.
- Recheck device/account/Root revocation at the authorization boundary, including after asynchronous cryptographic verification and inside the state-changing transaction.

## 4. WebAuthn and proof-of-possession protocol choice

Do not use the WebAuthn private key as an arbitrary DPoP signing key. WebAuthn is a browser/authenticator ceremony with origin/RP/challenge semantics; it does not expose the private key for general JWT signing.

For step-up authorization, prefer a fresh WebAuthn challenge whose server-side challenge record is bound to the exact action and transaction. If a future API needs a separate proof-of-possession token, provision a separate application/device key and select a maintained, standard protocol after a dedicated threat review. Do not invent a custom signature envelope or reuse keys across roles.

A DPoP profile, token format, issuer/audience, key confirmation and nonce policy remain undecided until the real issuer and client trust boundaries are defined. **DPoP is DEFERRED, not a V2 implementation requirement.**

## 5. Device enrollment and attestation

Proposed enrollment sequence:

1. User authenticates to the account using an already registered authenticator.
2. New installation creates a fresh Device Key locally.
3. Server issues a short-lived, single-use enrollment challenge bound to account, device public-key fingerprint, purpose and expiry.
4. The device proves possession of its private key.
5. Root authority explicitly approves the exact device/action, using a separate fresh challenge.
6. Server atomically verifies authoritative account, Root and device records, consumes the challenge, records approval and transitions device state. Any failure leaves the device untrusted.
7. User receives a security notification and can inspect/revoke the device.

Attestation policy must be tiered:

- **Ordinary use:** account authentication plus fresh Device Key proof-of-possession and server-side device state.
- **High-risk enrollment/Root operations:** request platform attestation only where justified, supported and independently verifiable.
- **Unsupported or unavailable attestation:** never silently accept it as present. Use a clearly disclosed alternative verification path or keep high-risk capabilities restricted.
- Do not collect broad device identifiers or retain raw attestation beyond a documented need and retention period.

Attestation is evidence about a key/device environment; it is not proof of the human account owner, Root approval or safe application behavior.

## 6. Account and Root recovery

Recovery is a separate, high-risk workflow, not a shortcut around authentication.

- Encourage enrollment of a second passkey/authenticator before device loss.
- Offer saved, high-entropy, single-use recovery codes. A V2 implementation should target at least 128 bits of randomness per code, store only a suitable one-way hash, throttle verification, consume atomically and rotate/reissue after use. NIST SP 800-63B-4 specifies a 64-bit minimum for saved recovery codes; the 128-bit target here is a proposed stronger E-ZERO design choice, not a NIST minimum.
- Consider a pre-enrolled recovery contact or repeated identity proofing only after a threat, privacy and operational review. A recovery contact must be enrolled and verified in advance.
- Do not make SMS-only or email-only recovery sufficient to bypass Root approval or high-risk device controls.
- A successful recovery event must notify existing trusted channels, record an audit event, revoke reported-lost devices/sessions as appropriate, and allow the user to inspect active authenticators and devices.
- Root recovery requires stronger evidence than ordinary account recovery. If sufficient proof is unavailable, preserve the existing Root authority and restrict sensitive actions rather than silently resetting Root.
- Protect against recovery race conditions: only one winning recovery transaction; stale challenges, duplicate submissions and replay must fail.

NIST recognizes saved recovery codes, issued recovery codes, recovery contacts and repeated identity proofing as recovery method classes. The required combination depends on the assurance level and risk; E-ZERO must document its own chosen policy.

## 7. Backup and restore

Only user-approved, recoverable application data may be considered for backup (for example, friend display names or preferences). Friend trust, block state, revocation and authorization must be revalidated from authoritative records after restore.

- Encrypt backup client-side with a fresh, high-entropy random data-encryption key.
- Protect that key using a separately designed recovery/envelope-encryption scheme. Do not derive it directly from a passkey or store it beside ciphertext in plaintext.
- The server must not receive plaintext backup content or private Device/Root keys.
- Never back up Device Key or Root signing private key. Never recreate a trusted device from restored data alone.
- Define versioning, authenticated metadata, rollback protection, key rotation, deletion, recovery, export and restore-failure behavior before implementation.
- If the user cannot recover the backup encryption key, explain that encrypted backup may be unrecoverable; do not add a hidden server bypass.

Android Credential Manager Restore Credentials may be evaluated as an optional convenience layer. Android's current documentation describes Android 9+ and GMS/library prerequisites and a server-side relying-party implementation. It is not cross-platform and must not be the only recovery mechanism or be represented as device attestation.

## 8. Permanent QR, friend trust and call invitations

- Permanent friend QR is for identity discovery and friend-request initiation only. It is not a secret or an authentication factor.
- Scanning a QR must not automatically trust, enroll or authorize the scanned identity. Show the identity/fingerprint and require the existing explicit save/accept action.
- A temporary call invitation is a separate, short-lived, purpose-bound artifact and must not be accepted as a permanent friend QR or account credential.
- Preserve independent per-friend delete, block and unblock semantics. Blocking/deleting one friend must not reset or alter other friends.
- Restore of a friend list must not override server/device trust, block records, revoked keys or current user decisions.
- No new identity work may reset existing saved friends or fingerprints.

## 9. Sessions, API and authoritative state

Before implementation, select a single documented authority for account identity, Root authorization, device registry and revocation. Do not split authority across loosely synchronized Workers or rely on client assertions.

Required properties:

- Short-lived, server-issued, revocable sessions; rotate after authentication and privilege changes.
- Prefer secure, host-only, HttpOnly, Secure, SameSite cookies for same-origin browser sessions, with CSRF protection on state-changing requests. Avoid putting bearer tokens in URLs, logs, localStorage or IndexedDB.
- Validate exact Origin/RP ID for WebAuthn and exact allowed origins for browser state-changing requests. Do not introduce permissive CORS as a workaround.
- Enforce server-side authorization on every protected operation; a valid login session alone does not imply Root approval or trusted-device status.
- Keep refresh/session secrets out of browser-visible JSON. Store only appropriate server-side verifiers/hashes where possible.
- Use one authoritative revocation/version state and fail closed when it cannot be read. Authorization checks must be atomic with state changes; use a transactional outbox or equivalent reliable propagation for downstream notifications.
- Define idempotency, replay protection, challenge expiry, rate limits, account/device cardinality limits, audit retention and incident response.
- Do not distribute one shared HMAC signing secret among multiple services by default. Prefer a reviewed key-management and asymmetric issuer/verifier model if a token issuer is ultimately required.
- Do not finalize token claims, cookie domain, RP ID, issuer URL or signing algorithm until the canonical HTTPS origin and issuer ownership are selected and reviewed.

## 10. AI and privacy controls

AI is an advisory monitor, not a security principal.

- AI may summarize privacy-minimized event metadata, explain anomalies and recommend a human review.
- AI must never approve Root actions, enroll/revoke devices, reset identity, recover accounts, unblock users or change security policy.
- Cryptographic checks and authorization remain deterministic, server-side and independently testable.
- Never send private keys, recovery codes, session tokens, raw FCM tokens, full FID values, call invite secrets, SDP, audio/video or friend message content to an AI model.
- Minimize event data, define retention and access controls, and defend the monitoring pipeline against prompt injection and untrusted event text.

## 11. Threat model and mandatory negative cases

The security review must explicitly cover:

- Lost/stolen phone; stolen unlocked phone; device reinstall and backup restore.
- Passkey provider/sync account compromise; loss of all authenticators; recovery-contact social engineering.
- Root key loss, theft, unauthorized replacement and conflicting Root approvals.
- QR screenshot/replay, wrong QR purpose, invite leakage and identity substitution.
- WebAuthn wrong origin/RP ID/challenge, credential/account substitution and duplicate credential IDs.
- XSS/same-origin script compromise and malicious browser extensions.
- FID duplication, rotation, unregister/delete semantics and token refresh races.
- FCM wake replay/staleness, delayed or duplicate delivery, revoked device and expired invite.
- Concurrent enrollment/recovery/revocation, partial database failure and outbox delivery failure.
- Server/Worker compromise, secret exposure, database rollback, stale caches and cross-service revocation lag.
- Unsupported or downgraded attestation, device rollback and false AI alerts.


## 11A. Network and data privacy — simple rules

**Goal:** E-ZERO data must not leak through Wi-Fi, IP connections, unsafe links, third-party services or hidden background traffic.

1. **Safe connection:** Use HTTPS/TLS only for app and server traffic. Reject fake, expired or incorrect certificates. Never fall back to insecure HTTP or ignore certificate errors.
2. **Wi-Fi protection:** Treat every Wi-Fi network, router, DNS response and captive portal as untrusted. Never send passwords, tokens or private data to a page unless its genuine E-ZERO server identity is verified.
3. **IP privacy:** A server can see the connecting IP, and direct WebRTC calls may reveal network information to the other caller. Record exactly what each party can see. Do not promise that IP addresses are invisible. Any future relay-only privacy change needs separate real-phone tests and approval.
4. **Safe links and QR:** Treat links, QR links and call invites as untrusted. Show the destination before opening; allow only approved E-ZERO HTTPS addresses for app actions. Reject fake domains, redirects, expired invites and repeated invites. Never put passwords or long-lived secrets in links.
5. **Keep data inside approved services:** Send data only to a reviewed list of E-ZERO servers and explicitly approved providers. No hidden analytics, advertising, tracking or AI service may receive friends, calls, messages, keys, tokens or private data. Do not put secrets in logs, URLs, notifications or crash reports.
6. **Protect the servers too:** Restrict server access and outbound connections; keep secrets separate and rotate them if exposed. Block server-side requests to private networks and cloud metadata addresses. Encrypt sensitive stored data; use end-to-end encryption where the product promises that service providers cannot read content.
7. **Detect and respond:** Alert on unknown destinations, unusual uploads and suspicious access. Show active devices/sessions and allow safe revocation. An IP or Wi-Fi change alone must never reset friends or grant trust. AI may explain alerts but cannot make security decisions.

**Important WebRTC rule:** A signaling relay does not by itself hide caller IP addresses. STUN, TURN, ICE and a05 calling settings are not changed by this document. Preserve the working call baseline; assess any IP-privacy change separately before implementation.

### Minimum security checks before release

- Test on public Wi-Fi and mobile data; fake certificates and insecure HTTP must fail.
- Test malicious links, fake QR destinations, redirects and replayed/expired invites.
- Inspect app and server traffic to confirm private data goes only to approved destinations.
- Check logs, analytics, crash reports and push messages for leaked secrets.
- Test actual WebRTC IP visibility on two phones and document what the other caller and service providers can see.
- Verify that blocked traffic causes a safe failure, not a silent security bypass.

**Pass means:** tested traffic contains no secrets sent to unapproved destinations, unsafe connections are rejected, and any IP/network metadata still visible is clearly documented. No design can guarantee that an app is impossible to hack or that all network metadata is hidden.

## 12. Acceptance gates before any implementation

All gates are required; a static contract test alone is not a release approval.

1. **Architecture:** named account authority, Root authority, issuer, canonical origin/RP ID, data controller, key custody and threat model approved.
2. **Cryptographic protocol:** standard WebAuthn ceremony vectors; exact origin/RP checks; challenge purpose/expiry/one-use; signature and credential lifecycle tests; no key-role reuse.
3. **Atomic state:** concurrent enrollment/recovery/revocation tests; exactly one winner; rollback on injected database failure; replay after restart rejected; revocation checked at final authorization commit.
4. **Recovery:** lost-device, lost-all-authenticators, consumed-code, duplicate-code, recovery-race, notification and Root-recovery abuse cases.
5. **Device:** Android Keystore capability matrix across supported phones; attestation availability/failure behavior; new-install key creation; old-device revocation; no private-key backup.
6. **Backup:** ciphertext integrity, wrong-key, rollback, rotation, delete, interrupted restore, and post-restore trust/block/revocation reconciliation.
7. **Privacy/security:** secret redaction, minimal logs, CSP/XSS review, CSRF, origin enforcement, rate limits, abuse/cardinality ceilings, retention and access review.
8. **Network and data privacy:** public Wi-Fi, TLS, malicious links/QR, approved outbound destinations, log/telemetry leakage, server-side request abuse and real-phone WebRTC IP visibility tests in Section 11A.
10. **Compatibility/usability:** supported Android versions and non-GMS path; browser compatibility; Urdu/English/Arabic flows; accessible recovery explanations; no forced Google account.
11. **Integration:** separate synthetic tests, local Worker tests, staging service tests and physical-phone tests. Label each evidence layer distinctly.
12. **Release:** independent security review, documented residual risks, cost/abuse limits, monitoring and explicit owner approval. No deployment based only on green CI.

## 13. Implementation status and decision register

| Item | Decision | Current evidence |
|---|---|---|
| Account Passkey/WebAuthn service | FUTURE / DESIGN | No active production account authority proven by this review |
| Separate Root Signing Key authority | DEFER / BLOCKED | Root issuer and authority not established |
| Per-installation Android Device Key | FUTURE | Candidate work exists on isolated branches; no active end-to-end trust proof |
| Risk-tiered attestation | FUTURE | Design requirement only |
| Recovery codes + recovery ceremony | FUTURE | No active account recovery service proven |
| Encrypted user-data backup | FUTURE | No implementation authorized |
| Android Restore Credentials | DEFER / OPTIONAL | Platform-specific helper; server implementation required |
| DPoP | DEFER | Requires separate key/protocol review; never reuse WebAuthn private key |
| AI security monitor | FUTURE / ADVISORY ONLY | No security authority |
| Permanent friend QR | PRESERVE | Existing friend workflow must remain unchanged |
| a05 calling and current Render baseline | PRESERVE | No change authorized by this document |
| Root Session Issuer | **BLOCKED / UNKNOWN_NOT_PROVEN** | No active issuer endpoint or authority demonstrated in current main source reviewed |

### Explicitly rejected

- SMS-only or email-only bypass for Root recovery.
- Treating a friend QR or call invite as account login, recovery or device enrollment proof.
- Copying Device or Root private keys into cloud backup.
- Treating IndexedDB non-extractable as proof of hardware-backed protection.
- Reusing WebAuthn passkey private key for arbitrary DPoP/JWT signatures.
- Mandatory attestation as a universal public-user gate without compatibility analysis.
- AI-driven automatic Root approval, account recovery, device revocation or identity reset.
- Deploying an unverified Root Session issuer candidate or assuming a design branch is active mainline code.

## 14. Scope and next decision

This branch is documentation-only. The next engineering step, if separately approved, is a read-only architecture/source inventory to select the authoritative Root identity and issuer boundary. It must not implement endpoints, provision secrets, enroll FIDs, change Firebase/FCM, alter Android runtime, touch a05, reset friends, or deploy anything.

**No merge. No deployment. No runtime changes. No claim of physical-phone verification.**

## 15. External standards and platform references

- NIST SP 800-63B-4, Account Recovery and authenticator management (2025): https://pages.nist.gov/800-63-4/sp800-63b.html
- NIST SP 800-63B-4 publication: https://csrc.nist.gov/pubs/sp/800/63/B/4/final
- OWASP Authentication Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html
- OWASP Session Management Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
- OWASP Passkey Security Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Passkey_Security_Cheat_Sheet.html
- W3C Web Authentication Level 3: https://www.w3.org/TR/webauthn-3/
- W3C WebRTC, IP address privacy considerations: https://www.w3.org/TR/webrtc/#ip-addresses
- OWASP Transport Layer Security Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Transport_Layer_Security_Cheat_Sheet.html
- OWASP HTTP Headers Cheat Sheet (CSP/HSTS): https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html
- OWASP SSRF Prevention Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html
- OWASP Logging Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html
- Android Network Security Configuration: https://developer.android.com/privacy-and-security/security-config
- OWASP Certificate and Public Key Pinning Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Pinning_Cheat_Sheet.html
- Android Credential Manager: https://developer.android.com/identity/credential-manager
- Android Restore Credentials overview: https://developer.android.com/identity/sign-in/restore-credentials
- Android Restore Credentials implementation and prerequisites: https://developer.android.com/identity/sign-in/restore-credentials-implementation

---
**Evidence discipline:** these references support design choices; they do not prove E-ZERO has implemented or deployed any of them.

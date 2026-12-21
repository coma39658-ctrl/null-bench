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


## 11A. Network, Wi-Fi, IP-address and malicious-link protection

### Threat statement and realistic privacy boundary

The security objective is to prevent an attacker on public Wi-Fi, a rogue/compromised router, a malicious hotspot, a DNS/on-path attacker, a malicious website/link or an unauthorized integration from reading, changing, redirecting or exfiltrating E-ZERO data.

No application can promise that its IP address is invisible to every network participant. A server receiving a connection normally sees the source public IP; a local Wi-Fi operator can observe network metadata; and direct peer-to-peer WebRTC can expose network-address information to the other peer. TLS protects traffic contents in transit but does not hide all connection metadata, protect a compromised endpoint, or prevent an authorized server from seeing data it receives. E-ZERO must state these limits honestly and minimize exposure rather than promise “unhackable” or “zero IP visibility”.

### 11A.1 Secure transport and Wi-Fi/on-path attackers

- All app, browser, API, signaling, update and service-to-service connections must use authenticated HTTPS/TLS; reject cleartext HTTP for authenticated/API traffic rather than redirecting sensitive requests.
- Use modern TLS configuration (TLS 1.3 preferred; TLS 1.2 only where compatibility requires it); reject invalid, expired, mismatched or untrusted certificates. Never add “accept all certificates”, trust-all certificate handlers, or user-installed CA bypasses as a production workaround.
- Android builds must explicitly disallow cleartext traffic for production domains using Android Network Security Configuration and verify all networking stacks, including libraries/native code, because a declarative config does not automatically govern every custom networking implementation.
- Certificate/public-key pinning may be considered only for stable app-controlled endpoints after a rotation and emergency recovery plan exists. If used, include backup pins and test CA/key rotation and old-app behavior. Pinning is not a substitute for normal TLS validation and must not be enabled with guessed pins.
- Do not trust the Wi-Fi name, router, captive portal, DNS response, local gateway or IP address as proof of server identity. Do not send credentials or secrets before the genuine TLS server identity is validated.
- For captive portals or external login pages, keep the E-ZERO authenticated session and secrets isolated; never inject E-ZERO tokens into a portal, browser URL or third-party form.
- Consider DNS integrity and encrypted DNS where the platform supports it, but do not claim DNS encryption hides the destination IP from the network or replaces TLS certificate validation.

### 11A.2 IP-address exposure and WebRTC privacy

- Inventory every place where client public/private IPs, ICE candidates, DNS names, device identifiers or network metadata can be observed: browser, Android client, signaling Worker, peer, TURN provider, hosting provider, analytics and diagnostic systems.
- Document which party can see each field, why it is required, retention period and whether it is shared with the other friend/peer. Do not collect or persist raw IP addresses unless a documented security/operational purpose requires it.
- WebRTC direct peer connections may reveal network addresses to the other peer. A signaling relay alone does not prove that peer IP addresses are hidden.
- Before any future WebRTC privacy change, measure actual candidate types and network paths on real phones and document the connectivity/privacy trade-off. A relay-only/TURN-based policy can reduce direct peer address disclosure but changes infrastructure, cost and connectivity; it must be separately designed, tested and explicitly approved.
- **No STUN, TURN, ICE, signaling or a05 calling configuration change is authorized by this document.** Preserve the existing working call baseline until a separately approved, evidence-backed privacy design is ready.
- Do not place IP addresses, ICE candidates, invite tokens, FID values or session secrets in QR codes, share links, URL query strings, browser history, referrer headers, crash reports or analytics.

### 11A.3 Malicious links, deep links, QR links and redirect abuse

- Treat every link, QR-derived URL, invite, redirect, filename and external intent as untrusted input, including links sent by a saved friend.
- Do not automatically open external links or execute downloaded content. Show the destination domain clearly and require an explicit user action before leaving E-ZERO.
- E-ZERO app links/deep links must use an exact allowlist of HTTPS hosts, paths and allowed parameters; reject user-info sections, unexpected ports, encoded separator tricks, duplicate security-sensitive parameters, unapproved schemes and open redirects.
- Parse and normalize URLs with a maintained platform parser; validate the final destination after redirects. Never use substring checks such as “URL contains ezero”.
- Call invitations must be purpose-bound, short-lived, single-use and validated server-side. They must not carry account credentials, Root approval, permanent friend trust or long-lived bearer tokens.
- Do not automatically fetch user-supplied URLs from the server. If a future feature must fetch a URL, implement SSRF defenses: strict destination allowlists, block loopback/private/link-local/metadata IP ranges after DNS resolution, re-check redirects and DNS rebinding, restrict protocols/ports, limit response size/time and isolate the fetcher from internal networks.
- Uploaded files and QR payloads must be size-limited, type-validated by content rather than filename/MIME claim alone, safely parsed and never executed as code. Use sandboxing/scanning where appropriate.

### 11A.4 Preventing data from leaving E-ZERO without authorization

- Create a data-flow inventory for every field leaving the app: account identifiers, friend IDs/names, FID, IP/network metadata, call metadata, ICE candidates, crash logs, analytics, push tokens, diagnostics, backups and uploaded files.
- Default-deny outbound destinations for sensitive app data. Maintain a small reviewed allowlist of E-ZERO-owned endpoints and specifically approved providers; any new SDK, analytics endpoint, crash reporter, session replay, CDN, webhook or external API requires a privacy/security review before inclusion.
- No third-party analytics, advertising SDK, session replay, remote debugging, telemetry upload or “AI monitoring” may receive sensitive app content by default. If diagnostics are later approved, minimize, redact, sample, disclose and set retention/access limits.
- Never transmit private keys, recovery codes, session/refresh tokens, full FID, friend QR secrets, call invite secrets, message content, audio/video or plaintext backup to logs, analytics, external APIs or AI systems.
- Do not put secrets or personal data in URL paths/query strings, HTTP Referer, exception text, clipboard by default, notification preview or push payload. Use opaque short-lived identifiers where a wake signal is needed.
- Use Content Security Policy with strict script/connect/image/frame/form destinations; avoid unsafe-inline/eval where feasible; restrict connect-src, img-src, frame-src, form-action, base-uri and object-src to the minimum required. CSP is a defense-in-depth control, not a replacement for output encoding and secure code.
- Use appropriate CORS allowlists; CORS is not authentication and must not be treated as an outbound firewall. Enforce authorization server-side.
- Prevent SSRF and server-side data exfiltration: server-side fetchers must not reach internal control planes, cloud metadata endpoints, private network ranges or arbitrary destinations.
- Encrypt sensitive data in transit and at rest; use end-to-end encryption for content where the product promise requires that hosting/relay providers cannot read plaintext. TLS alone does not provide end-to-end confidentiality from the TLS endpoint.
- Apply least-privilege service/database credentials, separate production secrets by service, rotate exposed secrets, and restrict outbound network egress from servers/workers to required dependencies.
- Security logs must be access-controlled and integrity-protected, but must not contain credentials, raw tokens, private keys, recovery codes or unnecessary personal data. Record security events with pseudonymous identifiers and limited retention.

### 11A.5 Detection, containment and user-visible controls

- Detect unexpected outbound destinations, abnormal upload volume, repeated DNS/redirect changes, unusual API access, credential stuffing, session reuse from anomalous contexts, unexpected new SDKs and unusual data export.
- Alerts are signals for investigation, not proof of compromise. AI may summarize alerts but cannot autonomously revoke identities, alter Root state or block all users.
- Provide a clear active devices/sessions view and a way to revoke a lost device/session after strong reauthentication. Notify the user about new device enrollment, recovery, authenticator changes and unusual data export.
- Define incident steps: contain the affected credential/service, preserve minimal forensic evidence, revoke sessions/keys where justified, notify affected users, rotate secrets and verify recovery. Do not erase evidence or reset all friends/devices as a blanket response.
- A network change (Wi-Fi to mobile data, VPN on/off, IP change) must not by itself grant trust or trigger destructive identity resets. Reauthenticate or step up only according to a documented risk policy.

### 11A.6 Required network and exfiltration tests

Before implementation approval, test at minimum:

1. Public Wi-Fi and rogue access point simulation: invalid certificate, DNS spoof, captive portal, TLS downgrade and connection interruption must not expose credentials or silently fall back to HTTP.
2. Certificate validation: expired, wrong-host, self-signed and untrusted certificates fail closed; rotation and backup-pin recovery are tested if pinning is selected.
3. Android network audit: enumerate every HTTP client, WebView, native socket and third-party SDK; verify cleartext is disabled and no trust-all certificate handler exists.
4. Malicious-link tests: lookalike domain, open redirect, encoded URL, duplicate parameters, user-info URL, non-HTTPS scheme, unexpected port, QR-to-link substitution and expired/replayed invite are rejected or safely shown without auto-opening.
5. SSRF tests: loopback, RFC1918/private, link-local, IPv6 local, cloud metadata, DNS rebinding and redirect-to-private targets cannot be fetched by server components.
6. Data-egress tests: place unique synthetic canary secrets in test fields and inspect DNS, HTTP(S), WebSocket, crash, analytics, logs, referrer, push and backup traffic; verify no unapproved destination receives them.
7. WebRTC privacy tests: inspect actual ICE candidates and remote-peer visibility on two real phones across Wi-Fi/mobile networks. Report direct vs relay path and exact IP visibility; do not infer privacy from a green build.
8. E2EE tests: verify the relay/provider cannot decrypt media/message payloads if E-ZERO claims end-to-end encryption; separately document metadata visible to signaling/TURN/hosting providers.
9. CSP and browser tests: verify unauthorized script, frame, form and connect destinations are blocked; test XSS and malicious third-party script scenarios.
10. Monitoring/response tests: unexpected egress alert, log redaction, access control, retention, revocation and incident response are exercised without global reset.

**Pass condition:** no secret or protected content reaches an unapproved destination in the tested flows; invalid TLS and malicious destinations fail closed; remaining visible network metadata is explicitly documented. This does not prove the application is impossible to hack or that IP addresses are invisible to every network participant.


## 12. Acceptance gates before any implementation

All gates are required; a static contract test alone is not a release approval.

1. **Architecture:** named account authority, Root authority, issuer, canonical origin/RP ID, data controller, key custody and threat model approved.
2. **Cryptographic protocol:** standard WebAuthn ceremony vectors; exact origin/RP checks; challenge purpose/expiry/one-use; signature and credential lifecycle tests; no key-role reuse.
3. **Atomic state:** concurrent enrollment/recovery/revocation tests; exactly one winner; rollback on injected database failure; replay after restart rejected; revocation checked at final authorization commit.
4. **Recovery:** lost-device, lost-all-authenticators, consumed-code, duplicate-code, recovery-race, notification and Root-recovery abuse cases.
5. **Device:** Android Keystore capability matrix across supported phones; attestation availability/failure behavior; new-install key creation; old-device revocation; no private-key backup.
6. **Backup:** ciphertext integrity, wrong-key, rollback, rotation, delete, interrupted restore, and post-restore trust/block/revocation reconciliation.
7. **Privacy/security:** secret redaction, minimal logs, CSP/XSS review, CSRF, origin enforcement, rate limits, abuse/cardinality ceilings, retention and access review.
8. **Network/IP/link privacy:** Wi-Fi/on-path, TLS/certificate, malicious-link/deep-link, SSRF, DNS, data-egress, WebRTC candidate/IP visibility and real-phone network-path tests in Section 11A.
9. **Outbound data control:** approved destination inventory, default-deny egress, third-party SDK review, synthetic canary exfiltration tests and verified log/telemetry redaction.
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

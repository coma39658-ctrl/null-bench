# E-ZERO Android App Identity Attestation Policy V1 — design only

Status: SECURITY DESIGN / NOT IMPLEMENTED. This document does not enable enrollment, issue a credential, contact Google APIs, or change the Android app or active Workers.

## Security boundary

The submitted Android package name and certificate digest in the current enrollment Worker are client claims. An allowlist comparison alone does not prove which APK is running. The Worker must continue to treat those fields as unverified until a server-verifiable attestation is validated.

The Root's explicit signature authorizes a specific Android public-key fingerprint and capability. It does not prove APK integrity. Device/app attestation is an independent gate and must be completed before the record can advance from an attestation-pending state to an approved device state.

## Android Key Attestation

1. Server creates a fresh, random attestation challenge tied to the enrollment challenge ID, Root fingerprint, owner ID, Android public-key fingerprint, exact origin/audience, and short expiry. The server challenge must be unpredictable and single-use.
2. Android generates the signing key in Android Keystore with that challenge as the attestation challenge, then sends the certificate chain to the server over the authenticated enrollment request.
3. Server-side verifier validates the complete X.509 chain to an explicitly trusted Google Android Key Attestation root (or a separately reviewed OEM root policy), checks certificate signatures and revocation status, and parses the Key Attestation extension.
4. Verifier checks that the attested public key is exactly the submitted SPKI, the attestation challenge exactly matches the outstanding server challenge, the package name and signing-certificate digest in the attestation application ID match the release allowlist, and key purposes/algorithm/curve match the enrollment contract.
5. For a hardware-backed policy, require attestationSecurityLevel and keymasterSecurityLevel to meet the configured minimum (TEE or StrongBox), and require verified boot state and device-lock state to meet the explicit policy. Unsupported devices must be rejected or handled by a separately approved lower-assurance policy; never silently downgrade.
6. Record verifier version, policy version, and a minimal pass/fail reason code. Do not persist full certificate chains longer than operationally required; never log raw attestation payloads or private material.

## Google Play Integrity

1. Android obtains a Play Integrity token using a server-generated request hash/nonce that commits to the enrollment challenge, device-key fingerprint, package name, certificate digest, and audience.
2. Android sends the opaque integrity token to the server. The server—not the Android client—calls Google's decode/verification API using server credentials held only as secrets.
3. Server validates request binding and freshness, exact package name, appIntegrity.appRecognitionVerdict against the approved release policy, the expected signing-certificate digest, and the configured deviceIntegrity.deviceRecognitionVerdict threshold.
4. A missing, malformed, stale, replayed, wrong-package, wrong-certificate, or unacceptable verdict fails closed. The server must not trust a client-supplied decoded verdict.
5. Play Integrity is an independent signal; it does not replace Android Key Attestation or the Root's explicit signature. Do not request or store account-identifying verdict fields unless a separately reviewed feature requires them.

## Enrollment state machine (future server implementation)

- CHALLENGE_ISSUED
- DEVICE_KEY_PROVEN
- APP_ATTESTATION_VERIFIED
- PLAY_INTEGRITY_VERIFIED
- ROOT_APPROVED
- APPROVED_PENDING_FID

All gates bind to the same owner, Root fingerprint, Android key fingerprint, package, certificate digest, capability, origin, and challenge ID. The final Root approval must sign the exact server-verified package/certificate and device-key fields. State transitions are atomic and one-time. Any mismatch, expiry, revocation, or replay terminates the challenge.

## Explicit non-goals

- No Firebase configuration, FID collection/upload, push delivery, Room/Guest Token, invite URL, SDP, or media.
- No production secrets, Google service account, Android attestation root bundle, or Play Integrity cloud project is provisioned by this design.
- No changes to a05, its signaling Worker, trusted inbox, Render, QR, friend records, or current two-phone call baseline.
- No claim that the existing candidate currently verifies Android app identity. It does not.

## Official implementation references

- Android Key Attestation: https://developer.android.com/privacy-and-security/security-key-attestation
- Play Integrity overview: https://developer.android.com/google/play/integrity/overview
- Play Integrity Classic server verification flow: https://developer.android.com/google/play/integrity/classic
- Play Integrity verdict fields: https://developer.android.com/google/play/integrity/verdicts

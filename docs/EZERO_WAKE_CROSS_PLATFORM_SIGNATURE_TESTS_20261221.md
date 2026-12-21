# E-ZERO Android Wake Cross-Platform Signature Tests

Status: isolated test-only validation. No production or staging signing key is created or configured.

## Scope

- Generate an ephemeral P-256 key pair during CI only.
- JavaScript/WebCrypto signs the canonical E-ZERO wake message and converts the 64-byte IEEE-P1363 signature to ASN.1 DER.
- Android/JVM verifies that exact JavaScript-generated DER signature with the production verifier implementation.
- Android/JVM signs the same canonical message; JavaScript verifies the Android-generated DER signature.
- Reject tampered call ID, mode, expiry, nonce, expired payloads, and malformed signatures.
- Exercise DER INTEGER leading-zero and high-bit boundary cases.

## Test-only key handling

The private key exists only in a temporary CI vector file with mode 0600. It is generated at test runtime, is not committed, is not placed in BuildConfig, is not uploaded as an artifact, and must never be used as a staging or production credential. The workflow deletes the temporary vector at the end of the job.

## Explicit non-goals

No real staging key, Cloudflare secret, FCM activation, Worker integration, Firebase configuration, APK configuration change, a05 change, Render deployment, merge, or production deployment.

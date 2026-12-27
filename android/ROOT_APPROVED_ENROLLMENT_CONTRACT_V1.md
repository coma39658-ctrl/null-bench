# E-ZERO Android root-approved enrollment — contract v1

Status: isolated staging contract and cryptographic tests. An isolated, non-deployed Worker candidate now issues and stores a server-generated opaque installation ID after successful enrollment. No active public route, private Registry lookup, Firebase sender, FCM dispatch, or Worker deployment is enabled.

## Security boundary

The browser E-ZERO root identity and Android installation key are different P-256 identities. Android private keys remain in Android Keystore. The root identity must explicitly approve the exact Android SPKI fingerprint. A self-signed root key supplied by the enrolling phone is NOT an authority.

**Critical prerequisite:** the backend needs an independently authenticated root-identity registry/session that proves the approving browser key is already an authorized E-ZERO root identity. Until that trust anchor exists, enrollment completion MUST reject every root, even if its signature is mathematically valid. A public key and its own signature cannot establish account authority.

## Proposed flow

1. Android creates/retains its non-exportable P-256 key and sends only SPKI + fingerprint to an HTTPS challenge endpoint.
2. Backend validates SPKI curve, recomputes SHA-256 fingerprint, creates random one-use nonce, challenge ID, exact audience/origin, and expiry <= 90 seconds.
3. Android signs canonical challenge bytes with its installation key. Backend verifies possession and binds the challenge to that exact SPKI/fingerprint.
4. Browser root session independently authenticates the existing root identity. User sees the exact device fingerprint and approves it explicitly.
5. Browser signs a canonical approval statement binding root fingerprint, Android fingerprint, challenge ID, nonce, audience, and expiry.
6. Backend verifies root membership through its trusted root registry/session, verifies root signature and device proof, atomically consumes the challenge, and creates an active device binding.
7. Root can list and revoke enrolled devices. Revocation blocks all future token updates and sends.

## Canonical encoding

UTF-8, LF only, fixed field order, final LF; no JSON signing.

Challenge:
```
EZERO_ANDROID_ENROLL_CHALLENGE_V1
challenge_id=<base64url>
device_fp=<lowercase-sha256-hex>
nonce=<base64url>
audience=<exact-origin>
expires_at=<unix-ms-decimal>
```

Root approval:
```
EZERO_ANDROID_ROOT_APPROVAL_V1
root_fp=<lowercase-sha256-hex>
device_fp=<lowercase-sha256-hex>
challenge_id=<base64url>
nonce=<base64url>
audience=<exact-origin>
expires_at=<unix-ms-decimal>
```

Both signatures use ECDSA P-256 / SHA-256 with fixed-width 64-byte IEEE-P1363 encoding. WebCrypto already emits P1363; Android/JCA DER output must be strictly converted to 64-byte r||s before sending. Challenge proof is made by Android key; approval signature is made by the already-authorized browser root key.

## Required backend invariants

- Recompute fingerprints from DER SPKI; never trust caller-provided fingerprints.
- Verify P-256 key type/curve and proof-of-possession.
- Check exact audience/origin; reject wildcard origins.
- Root must already be authenticated/registered; do not auto-register roots from enrollment requests.
- Challenge is one-use, short-lived, bound to exact device key, and consumed atomically with enrollment.
- Reject replay, expiry, wrong key, wrong root, wrong audience, malformed/oversized payloads.
- Store FCM token only after enrollment; never log or return it.
- After successful Root-approved enrollment, generate a unique 24-byte cryptographically random opaque installation ID, encode as canonical unpadded base64url (32 characters), and store it atomically alongside the enrolled device record.
- Return that server-issued installation ID only in the successful enrollment response. Android validates the exact canonical 24-byte encoding and persists it in app-private enrollment preferences. Never derive it from or substitute it for `device_fp`.
- Do not regenerate the installation ID on FCM token refresh or app restart; revocation leaves the identifier tombstoned and re-enrollment must not reuse it.
- Token refresh requires Android-key proof and active root approval.
- Root revocation atomically disables token refresh and push delivery.
- Never include private keys, FCM tokens, caller aliases, invite URLs, SDP, messages, photos, or media in logs/push payloads.

## Release gates

This contract is not a live API. The installation-ID issuance/persistence path is implemented only in the isolated Worker candidate and Android client; it still needs full CI validation and later private Registry lookup integration. Next implementation must add the private installation lookup and coordinated QR handoff tests; only after review may a separately authorized staging deployment be considered. Firebase secrets, public site, production Worker, QR identity, friend list, and WebRTC baseline remain untouched.

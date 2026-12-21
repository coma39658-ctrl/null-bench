# E-ZERO Root-approved Android enrollment Worker V1 — candidate notes

Status: isolated code candidate only. Not deployed, not wired to any active Worker entrypoint, and not connected to Android or the existing Root browser.

## Routes

- `POST /v1/android/enrollment/start`: accepts purpose, Root fingerprint, Android SPKI, package name, certificate SHA-256 claim, exact capability list, and a client nonce. It never accepts an FID or FCM token.
- `POST /v1/android/enrollment/submit-proof`: verifies a 64-byte P-256 IEEE-P1363 device signature over the server challenge.
- `POST /v1/android/enrollment/root-approve`: requires a short-lived HMAC-SHA256 Root session JWT and a Root P-256 signature over every challenge field. On success, a synchronous Durable Object transaction consumes the challenge and records `APPROVED_PENDING_FID`.

## Required server configuration (not provisioned)

- `ROOT_SESSION_HMAC_KEY`: secret used only by a trusted existing authentication issuer to sign short-lived HS256 session JWTs. Claims must include `iss=ezero-root-session`, exact audience, `owner_id`, `root_fp`, `iat`, and `exp` (maximum 15 minutes).
- `ROOT_REGISTRY_JSON`: secret JSON object shaped as `{"roots":{"<lowercase-root-fingerprint>":{"owner_id":"<stable-owner-id>","root_spki":"<base64url-SPKI>","active":true}}}`. Root SPKI fingerprint is recomputed before approval.
- `ANDROID_PACKAGE_ALLOWLIST_JSON`: non-secret JSON map from exact package name to allowed certificate digest strings.

No real secrets, Root key, owner record, package signing digest, or Cloudflare binding have been supplied or created.

## Security limits — NOT RELEASE READY

1. The Worker checks the submitted package name and certificate digest against the allowlist, but these two values are currently client claims. It does **not** yet verify Android Key Attestation or a Google Play Integrity verdict. A modified client could lie about its package/certificate. Do not treat this check as proof of the installed APK's signing identity.
2. The HMAC Root session format is a candidate contract; it is not connected to the actual E-ZERO Root authentication/session issuer. Until that issuer independently authenticates the owner and Root fingerprint, the route must remain unavailable.
3. The Root browser review screen/signing UI and Android challenge transport are not wired.
4. Device revocation, FID binding/rotation, encryption of any future FID, push delivery, and a05 invite retrieval are deliberately absent.
5. The Wrangler file is a separate candidate config. Do not deploy it or add it to any active entrypoint.

## Atomicity and cryptography

- Cloudflare Web Crypto supports ECDSA P-256 verification; the Worker verifies fixed-width 64-byte IEEE-P1363 signatures.
- The candidate Wrangler config declares a SQLite-backed Durable Object. Read-modify-write state transitions use `storage.transaction(tx => ...)`; `transactionSync` is not used because this candidate uses the asynchronous key-value storage methods inside the transaction callback.
- Challenge expiry is 60 seconds, and challenge IDs/nonces are cryptographically random.
- Root session HMAC and Root ECDSA signature are both required; neither replaces the other.
- The exact production origin is enforced. Foreign browser origins fail closed.

## Test boundary

The Node contract tests check canonical field binding, signature tampering, Root/owner binding, app allowlist presence, challenge expiry, atomic consume path, request limits, and absence of an FID/push API. The isolated Cloudflare workerd runtime suite exercises request routing, body limits, origin rejection, Durable Object challenge cleanup, and the P-256 device-proof success/rejection/replay paths. Neither suite is a deployed Cloudflare Worker test or a physical-device security test.

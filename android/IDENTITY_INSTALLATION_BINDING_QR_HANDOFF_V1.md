# E-ZERO identity ↔ Android installation QR handoff V1

Status: **STAGING CONTRACT + ENVELOPE TESTS ONLY. No Android UI/router, browser scanner UI, challenge API, binding-completion API, persistence, or FCM dispatch is implemented by this change.**

This is an addendum to `android/IDENTITY_INSTALLATION_BINDING_V1.md`. It defines a user-mediated QR handoff without exporting the browser's non-extractable identity private key or adding a JavaScript bridge to Android.

## Trust model

- Browser identity private key remains in browser WebCrypto / IndexedDB and is never exported.
- Android installation private key remains in Android Keystore and is never exported.
- The browser signs the binding statement only after an explicit user consent action.
- Android signs the same statement with its own Keystore key after scanning the browser's approval QR.
- The private server verifies both signatures against public keys read from the authoritative Friendship Registry and Android Enrollment Registry.
- A QR code is a transport envelope, not proof of identity or authorization by itself.
- The server must consume the issued challenge and persist the binding atomically in its own authoritative binding store. Signature verification alone never creates trust.

## User-mediated sequence

1. **Android → Browser: device QR.** On an explicit "Link this Android installation" action, the enrolled Android app displays a QR containing only:
   - protocol prefix `EZERO-BIND-DEVICE1.`
   - `v: 1`, `type: "device"`
   - opaque `installationId`
   - lowercase SHA-256 `installationFingerprint`

   It must not contain an FCM token, private key, Root secret, enrollment credential, or raw personal data. The browser scans this QR.

2. **Browser → Challenge service.** The user selects an existing ACTIVE mutual-friend relationship represented by the browser's current identity key. The browser sends the installation ID/fingerprint and relationship ID to the challenge endpoint. The trusted service:
   - resolves the identity SPKI from the Friendship Registry, not from request-supplied key material;
   - confirms the exact identity is a participant in the ACTIVE relationship;
   - resolves the installation SPKI from the Android Enrollment Registry using the opaque installation ID;
   - confirms installation fingerprint, device active state, and Root active state;
   - issues a random one-use challenge and nonce with expiry no more than 60 seconds;
   - constructs the exact canonical statement defined in `IDENTITY_INSTALLATION_BINDING_V1.md`.

   A client-supplied relationship ID, fingerprint, or `authorized: true` field is never authorization evidence. Rate-limit challenge creation.

3. **Browser consent and signature.** Show the identity, selected relationship, and Android installation fingerprint to the user. Only after an explicit confirmation action, call the existing `EZERO_CONNECT_IDENTITY.signInstallationBinding(statement, true)`. This signs with the existing non-extractable browser identity key. Never add a private-key export or copy operation.

4. **Browser → Android: identity approval QR.** Display:
   - protocol prefix `EZERO-BIND-IDENTITY1.`
   - `v: 1`, `type: "identity-approval"`
   - exact `statement`
   - `identitySignature` (base64url, 64-byte IEEE-P1363 P-256 signature)

   The envelope must not contain browser private-key material, Android private-key material, FCM tokens, or registry credentials.

5. **Android validation and signature.** Android scans the approval QR and checks:
   - exact version, prefix, field set, origin, protocol and encodings;
   - statement installation ID and fingerprint equal this phone's own enrolled installation;
   - challenge has not expired (maximum 60-second lifetime);
   - identity signature has the exact 64-byte P1363 encoding.

   Android does not treat the QR as proof that the identity signature is valid. It signs the exact canonical statement with its own Keystore installation key and sends the statement plus both signatures to the completion endpoint over HTTPS.

6. **Server completion.** The private binding service:
   - fetches both SPKIs from their authoritative registries;
   - verifies both signatures over the exact same canonical bytes;
   - rechecks active mutual friendship, enrolled installation, active Root, origin, challenge scope and expiry;
   - atomically consumes the one-use challenge and writes a binding record in its own Durable Object transaction;
   - rejects replay, duplicate completion, wrong relationship, wrong installation, revoked identities/devices/Roots, or mismatched keys;
   - returns only a minimal success receipt; it never returns FCM token material.

   Revocation can race with creation across separate registry services. Therefore dispatch must independently re-check live relationship, identity, installation and Root status immediately before sending any wake. A cached binding is not sufficient authorization.

## QR envelope contract

The new pure helper `signaling/cloudflare/src/identity_installation_binding_qr_v1.mjs` implements strict encode/decode helpers. It does not issue challenges, verify cryptographic signatures, access registries, or persist bindings.

### Device QR

`encodeBindingDeviceQr({ installationId, installationFingerprint })`

The decoded object must contain exactly:

```json
{
  "v": 1,
  "type": "device",
  "installationId": "<opaque 128-bit-or-stronger ID>",
  "installationFingerprint": "<64 lowercase hex characters>"
}
```

### Identity approval QR

`encodeBindingIdentityApprovalQr({ statement, identitySignature, now })`

The decoded object must contain exactly:

```json
{
  "v": 1,
  "type": "identity-approval",
  "statement": {
    "protocol": "EZERO_IDENTITY_INSTALLATION_BINDING_V1",
    "origin": "https://coma39658-ctrl.github.io",
    "challengeId": "<opaque challenge ID>",
    "nonce": "<opaque one-use nonce>",
    "expiresAt": "<13-digit Unix milliseconds>",
    "relationshipId": "<64 lowercase hex characters>",
    "identityFingerprint": "<uppercase colon-separated SHA-256 fingerprint>",
    "installationFingerprint": "<64 lowercase hex characters>",
    "installationId": "<opaque installation ID>"
  },
  "identitySignature": "<base64url 64-byte P-256 P1363 signature>"
}
```

The QR helpers reject unknown/missing fields, malformed encodings, wrong prefixes, oversized payloads, expired/overlong statements, and installation mismatch when decoding the approval QR on Android. `decodeBindingIdentityApprovalQr` requires both `expectedInstallationId` and `expectedInstallationFingerprint`; omitting either or supplying a malformed expected value is rejected. The canonical signature verifier remains `verifyIdentityInstallationBindingV1`; QR parsing is not a substitute for it.

## Required endpoint contract (not implemented)

- Challenge creation: authenticated-origin browser request with relationship ID and device QR fields; server resolves both authoritative records and returns the signed-statement fields. No public key supplied by the browser is trusted.
- Completion: statement + identity signature + installation signature. The server derives public keys from registries and consumes challenge exactly once.
- Both endpoints: HTTPS only, strict content type/body size, no-store responses, rate limits, exact origin policy, generic errors, no credential/token logging.
- Private registry/binding operations must be unavailable to public clients except through the narrowly scoped challenge/completion API.

## Tests added

`tests/ezero_identity_installation_binding_qr_v1.test.mjs` covers:
- device QR round-trip and exact allowed fields;
- device QR rejects extra fields, malformed fingerprint and wrong prefix;
- identity approval QR round-trip with exact statement/signature;
- wrong installation, expired challenge and overlong expiry rejection;
- altered schema, malformed signature and oversized QR rejection.

These tests validate the QR transport helper only. They do **not** prove Android camera/gallery integration, browser scanning, server challenge consumption, Registry authorization, FCM delivery, locked-screen notification, or audible native ringing.

## Release boundaries

- This is a Draft Staging contract/test change only.
- Do not merge or deploy.
- Do not enable FCM dispatch or provision secrets.
- Do not alter the a05 browser calling baseline, WebRTC, QR friend identity, saved friends, or browser storage.
- Native locked-screen ringing remains **UNKNOWN / NOT VERIFIED** until a real Android phone test proves it.

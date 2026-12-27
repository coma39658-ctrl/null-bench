# E-ZERO Android identity-installation QR flow V1

Status: **STAGING IMPLEMENTATION + AUTOMATED CONTRACT TESTS. Not deployed and not proven on physical phones.**

## Scope and preservation

This flow links one already-enrolled Android installation to one existing ACTIVE saved-friend relationship. It does not create a friend, change friend status, reset browser storage, alter QR friend identity, or modify the a05 calling page/WebRTC media engine.

The standalone browser page is `/ezero-identity-installation-link-staging.html`. It is separate from the a05 page.

## User flow

1. Android must already have a Worker-confirmed enrollment. In the Android staging app, tap **Link this phone to a saved friend**.
2. Android displays `EZERO-BIND-DEVICE1.` QR. It contains only the canonical 32-character installation ID and the SHA-256 fingerprint of the enrolled Android Keystore public key.
3. On the browser phone, open the standalone staging page. It reads the existing encrypted Trusted Friends store and lists only contacts whose local status is `TRUSTED`.
4. Select the exact saved-friend relationship, scan the Android Device QR with the browser camera, and explicitly confirm the consent checkbox.
5. The browser requests a one-use server challenge. The private binding service rechecks the ACTIVE Friendship Registry participant and active Android Enrollment/Root record before issuing it.
6. The browser signs the exact canonical statement with the existing non-extractable browser identity key and displays `EZERO-BIND-IDENTITY1.` Approval QR.
7. Scan that Approval QR back into the same Android phone. Android checks the challenge, expiry, origin, and exact local installation ID/fingerprint. It signs the exact same canonical bytes using the enrolled Android Keystore key.
8. Android posts both signatures to the public gateway. The private service independently re-resolves both public keys from authoritative registries, verifies both signatures, atomically consumes the challenge, and writes the ACTIVE binding record.

A QR is transport only. It is not itself proof of identity or authorization.

## Public routes and trust boundaries

- Browser challenge: `POST /v1/identity-installation-binding/challenge`. Requires exact `Origin: https://coma39658-ctrl.github.io`, exact JSON schema, and a selected locally TRUSTED relationship.
- Native completion: `POST /v1/identity-installation-binding/complete`. Requires no browser Origin header, exact JSON schema, unexpired statement, and two 64-byte P-256 P1363 signatures. The private Worker verifies the signatures against registry SPKIs and consumes the one-use challenge.
- Public Worker uses Service Binding `IDENTITY_INSTALLATION_BINDING` and secret `IDENTITY_BINDING_INTERNAL_ACCESS_SECRET`.
- Private binding Worker requires `BINDING_INTERNAL_ACCESS_SECRET` and `BINDING_DO_INTERNAL_SECRET`, plus its existing Friendship and Enrollment Registry Service Bindings and their internal access secrets.
- Challenge creation is limited to five attempts per relationship/identity in each ten-minute window.
- Responses are no-store. No FCM token, Root secret, private key, or Registry credential is sent to the browser or QR.

## Android build configuration

The Android endpoint is optional and disabled by default. For a separately approved staging build only, Gradle property:

`ezeroAndroidIdentityBindingEndpoint=https://<configured-workers-dev-host>`

The value must be the exact HTTPS `.workers.dev` origin hosting the public signaling Worker routes. Do not add credentials or secrets to this property. If blank, Android displays a disabled binding action and sends no request.

## What automated checks can establish

- QR schemas, canonical statement bytes, device matching, expiry, and malformed-input rejection.
- Browser consent gate and selection of a locally TRUSTED relationship.
- Public challenge Origin enforcement and private Service Binding forwarding.
- Native completion Origin rejection, dual-signature forwarding, and minimal success receipt.
- Server one-use challenge, replay protection, authoritative Registry rechecks, and rate limiting.
- Android unit tests and isolated debug APK assembly, when the Android QA workflow completes.

## What remains unproven

- No Worker deployment or secret provisioning has occurred.
- No physical two-phone QR scan has been performed for this flow.
- No real Registry-to-Worker challenge/completion interoperability has been proven.
- An ACTIVE identity-installation binding is not proof of FCM delivery, notification display, audible locked-screen ringing, or WebRTC media handoff.
- Existing 30-second incoming-call queue lifetime and offline missed-call delivery limitations remain unchanged.

Do not merge or deploy this staging work until the exact-head CI, Android APK tests, independent review, and separately authorized physical-device validation are complete.

# E-ZERO locked-screen incoming-call staging gate V1

Status: source and CI integration only. No Worker deployment, secret provisioning, APK installation, or real-phone ringing proof.

## Goal and evidence boundary

A recipient Android phone remains internet-connected with its screen locked/off, receives a verified data-only FCM call wake, displays Answer/Reject, and audibly plays that phone's selected system ringtone. The ring stops on authenticated Answer/Reject, verified caller cancellation, or expiry (maximum 120 seconds). Answer must reach the existing a05 WebRTC engine. Offline calls must become missed-call records and sync after reconnect.

A CI pass, FCM provider acceptance, Android `MediaPlayer.start()`, notification display, or source inspection is not proof of audible locked-screen ringing. Only a two-phone physical test can establish that.

## GitHub Actions secrets required for a configured Android staging APK

The Android staging QA workflow now requires all of these values and passes the endpoint/key values into Gradle. It will not assemble an FCM-ready APK if any are absent.

- `STAGING_GOOGLE_SERVICES_JSON_BASE64`: Base64 of Firebase `google-services.json` containing Android package `com.ezero.connect`.
- `STAGING_ANDROID_ENROLLMENT_WORKER_ENDPOINT`: exact HTTPS `.workers.dev` origin for the public Android enrollment candidate.
- `STAGING_ANDROID_CALL_GATEWAY_ENDPOINT`: exact HTTPS `.workers.dev` origin for `ezero-call-recipient-gateway-v1`.
- `STAGING_CALL_WAKE_PUBLIC_KEY_SPKI_BASE64URL`: Base64URL DER SPKI public key for the P-256 call-wake signing key. It must match the private signing key held only by the private call-delivery Worker. The public-key fingerprint must be independently verified before use.

The public key is not a private credential, but the CI pin is still treated as controlled staging configuration. Never put a private signing key or Firebase service-account JSON in Gradle, Android source, or the APK.

## Cloudflare staging Worker secrets

Provision only in the named isolated staging Workers, never in source control:

- `ezero-call-delivery-private-v1`: `CALL_DELIVERY_INTERNAL_ACCESS_SECRET`, `ENROLLMENT_REGISTRY_INTERNAL_ACCESS_SECRET`, `INTERNAL_QUEUE_SECRET`, `CALL_WAKE_SIGNING_PRIVATE_KEY_PKCS8_BASE64URL`, `FCM_SERVICE_ACCOUNT_JSON`.
- `ezero-call-recipient-gateway-v1`: `CALL_WAKE_PUBLIC_KEY_SPKI_BASE64URL` (same public SPKI pin as the Android app).
- `ezero-android-enrollment-candidate-v1`: `TOKEN_ENCRYPTION_KEY_BASE64URL`, `ENROLLMENT_INTERNAL_ACCESS_SECRET`, and its separately managed Root/bootstrap secret.
- `ezero-android-enrollment-private-registry-v1`: `ENROLLMENT_REGISTRY_INTERNAL_ACCESS_SECRET` and `ENROLLMENT_INTERNAL_ACCESS_SECRET`.
- `ezero-identity-installation-binding-private-v1`: `BINDING_INTERNAL_ACCESS_SECRET` and `BINDING_DO_INTERNAL_SECRET`.
- `ezero-browser-signaling-pilot`: `CALL_DELIVERY_INTERNAL_ACCESS_SECRET` and `IDENTITY_BINDING_INTERNAL_ACCESS_SECRET`.

All internal secrets must be independently generated, high-entropy values and consistent across the exact service-to-service boundary that consumes them. Do not reuse unrelated E-ZERO, AI/Vision, or production secrets.

## Required staging sequence

1. Create a dedicated P-256 call-wake key pair in a trusted staging secret environment. Store only PKCS#8 private material in the private coordinator Worker; publish the SPKI public key to the recipient gateway and Android CI pin. Compare the public-key SHA-256 fingerprint through a separate trusted channel.
2. Configure Firebase project/app for package `com.ezero.connect`, enable Firebase Cloud Messaging HTTP v1, and provision a least-privilege service-account credential only as `FCM_SERVICE_ACCOUNT_JSON` on the private coordinator.
3. Provision the exact Cloudflare service bindings and secrets listed above. Validate each Worker configuration with tests/dry-run before any separately approved deployment.
4. Each Android phone must complete the existing Root-approved enrollment flow. Server enrollment must be confirmed; only then may the app register/refresh its FCM token. Bind the browser saved-friend identity to the exact active Android installation through the existing Identity Installation Binding flow.
5. The caller's active saved-friend call controller must submit the same signed invite to `POST /v1/calls/pending`. The current public Worker route and delivery client exist, but source presence alone does not prove the actual a05 call button invokes this route.
6. Android must verify the signed FCM wake, display the call controls, start the native system ringtone, claim/reject the exact queued invite with the enrolled installation key, and stop only the matching ringtone on confirmed terminal outcome.
7. Answer must hand the claimed invite into the existing a05 WebRTC engine without changing its ICE/STUN behavior or friend/QR data. The current native staging shell explicitly reports that this handoff is not enabled; do not label the call connected until the existing engine confirms its real media state.
8. Test two real Android phones with recipient screen locked/off and internet connected; test Answer, Reject, caller cancel, expiry, duplicate/replay, notification permission denied, ringtone failure, offline recipient/reconnect, and a05 two-way audio. Capture device-side evidence without exposing tokens or private keys.

## Scope guard

This staging gate does not authorize merge, deployment, secret creation/rotation, production changes, APK installation, Root enrollment, data reset, STUN changes, or modification of the a05 WebRTC baseline. Those require separate explicit approval. The purpose is to make all missing prerequisites visible and prevent an unconfigured build from being mistaken for an incoming-call-ready app.

## Verified a05 protocol mismatch

At the preserved a05 commit `a05c500531893b5f1b1d94ba4a81d397d0a29742`, the active page loads `ezero_trusted_friend_foreground_client_candidate_v0_1.js`. Its `callSavedFriend(fp, mode, invite)` path sends the existing invite through the foreground inbox WebSocket as a `t:"call"` packet and waits for an active-tab delivery receipt. The a05 page does not load `js/ezero_call_delivery_client_v1.js` and does not call `POST /v1/calls/pending`.

The newer FCM caller gateway requires a different signed envelope: `E-ZERO-SAVED-FRIEND-CALL-1`, with a relationship ID, caller/recipient fingerprints, call ID, nonce, mode, issue/expiry times and caller public key. The existing a05 foreground invite is not that envelope. Passing the old invite directly to the new route would be rejected; do not weaken the Worker verifier to make it pass.

Therefore the remaining code task is a reviewed additive adapter that binds the exact existing a05 call, saved-friend authorization and recipient Android installation into the FCM queue while preserving the original WebRTC invite and media engine. The recipient Answer path must then return the exact existing media invitation to the a05 browser runtime. Until this adapter is implemented and tested, the new FCM components are not connected to the successful a05 call buttons.

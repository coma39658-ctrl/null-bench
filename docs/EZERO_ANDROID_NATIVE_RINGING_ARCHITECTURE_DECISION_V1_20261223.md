# E-ZERO native ringtone architecture decision — 2026-12-23

Status: STAGING DESIGN DECISION ONLY. No FCM enrollment, sender, Worker, Firebase configuration, secret, or deployment is activated by this document.

## Decision

Use a server-authenticated FCM wake-up to reach the Android app in BOTH browser states:
- the E-ZERO page is open: retain the existing faint browser bell and deliver a separate native Android incoming-call alert;
- the E-ZERO page is backgrounded or closed: deliver the same native Android alert through FCM.

Do not embed the existing a05 page in a new WebView as the first integration step. The page's saved-friend state and non-exportable browser identity are origin/browser storage. A separate WebView host would create a second browser context and cannot be assumed to see the user's existing Chrome friend store. Do not migrate, clear, or reset saved friends as a workaround.

A direct native JavaScript bridge is therefore not required for the first delivery path. The browser's existing trusted-inbox flow remains responsible for its foreground call card and faint bell. A separate push gateway sends a signed, data-only FCM wake-up to the already root-approved Android installation. The same wake-up can reach the app while the browser is open or closed.

## Evidence-based current boundary

- a05 foreground trusted inbox uses a WebSocket and requires the owner page to be open/connected. It does not provide durable offline delivery.
- The Android staging app has an FCM receiver, replay guard, CallStyle notification builder, Android Keystore installation-key groundwork, and server-wake signature verifier.
- Android `onNewToken` is not wired to an authenticated registration endpoint.
- The wake signature public-key pin is intentionally blank; the production verifier therefore fails closed.
- No active device-enrollment API, authenticated FCM token registry, FCM sender route, signed invite fetch/consume path, or deployed push gateway is established.
- Android Accept currently opens the native host activity; it does not fetch/consume the signed invite or hand off to the existing WebRTC engine.
- Android Reject currently dismisses the local notification only; it does not revoke the server-side invite.
- The existing notification channel uses the system ringtone as notification sound. That is not yet proof of a continuous native call-ringing lifecycle.

## Required architecture

1. Preserve the existing browser identity and saved-friend store. Do not copy browser private keys into Android and do not require re-saving or resetting friends.
2. Enroll the Android installation through the existing two-key model: browser root explicitly approves the Android Keystore public key using a short-lived, signed challenge. FCM token alone is never identity or authorization.
3. Register/rotate the FCM token only after root-approved enrollment. Keep tokens and Firebase credentials server-side; never log or commit them.
4. The trusted-inbox authorization path must validate the caller's signed identity, current saved-friend trust/block state, recipient identity, and call expiry before asking a separate isolated Push Gateway to wake the enrolled Android installation.
5. The Push Gateway stores one-time call/nonce state atomically, rate-limits, signs the strict V1 payload with a dedicated staging key, and sends a data-only high-priority FCM message. It must not change or repurpose the existing WebRTC signaling Worker.
6. Android verifies the pinned server signature and replay state before presenting an incoming-call alert. Resolve caller identity only from an authenticated invite and trusted contact data; never trust a caller alias from FCM.
7. Implement a native ringing lifecycle with explicit stop semantics for Accept, Reject, caller cancel, trust revocation, timeout, and duplicate delivery. A notification-channel sound alone is not considered proof of continuous ringing.
8. Accept must fetch/consume and revalidate the matching short-lived signed invite, then hand it to the existing WebRTC flow. Do not replace or alter the verified a05 media engine.
9. Test foreground page, background page, closed page, locked screen, notification denied/muted, DND/silent, battery restrictions, network loss, duplicate wake, caller cancel, reject, accept, and timeout on physical Android phones.

## Android platform constraints

- Android 13+ notification permission and user notification settings can block alerts.
- Android 14+ full-screen-intent availability is governed by platform policy and user/system settings.
- FCM is best-effort; force-stop, offline state, OEM battery controls, and OS policy may delay or prevent delivery.
- A CallStyle notification and channel ringtone do not by themselves prove an ongoing Telecom call or a continuously repeating ringtone. Use the Android Telecom call lifecycle and the appropriate foreground-service rules where applicable; verify on real devices.

## Scope guard

This decision authorizes source/design work only on this isolated branch. It does NOT authorize:
- Firebase project changes or Google service-account creation;
- adding secrets or private keys to any provider;
- deploying or changing any Worker, Render service, or public site;
- changing the a05 baseline, its live deployment, browser friend data, QR identity, WebRTC, STUN, or existing signaling;
- merging, publishing, or releasing the Android APK.

Any provider credential, Firebase setup, Worker deployment, or live integration requires separate explicit approval after source review and tests.

## Next implementation order

1. Implement and test the browser-root-approved Android enrollment ceremony.
2. Implement authenticated FCM token registration and revocation.
3. Build the isolated Push Gateway and deterministic sender/client signature tests.
4. Pin the independently verified staging public key in a staging-only Android build.
5. Implement signed invite fetch/consume and Reject/cancel/expiry invalidation.
6. Integrate Telecom/native ringing without changing the a05 WebRTC engine.
7. Run CI and then physical two-phone acceptance tests.

Until all gates pass, status remains **NOT ACTIVE / NOT VERIFIED**.

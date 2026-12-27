# E-ZERO Locked-Screen Incoming Call — Native Android Recovery Plan

Date: 2026-12-27
Status: DESIGN / READ-ONLY EVIDENCE BASELINE — NOT IMPLEMENTED

## 1. Scope: the actual user problem

Make an incoming E-ZERO call ring and present Answer / Reject while the recipient Android phone is powered on, connected to the internet, and its screen is locked/off. If the recipient is offline, do not replay an expired live ring on reconnect; preserve a missed-call event and deliver a missed-call notification when connectivity returns.

This work is NOT QR identity, friend enrollment, a UI redesign, or a replacement of the existing WebRTC media engine.

## 2. Existing E-ZERO evidence inspected

### PR #261
- Draft/open isolated saved-friend inbox reconnect work.
- Its own PR contract says delivery is for an active trusted browser tab and does not provide background ringing.
- It is not proof of locked-screen delivery.

### PR #262
- Draft/open isolated signaling and trusted inbox work.
- Existing test `tests/ezero_pr262_foreground_ringtone_contract_20261201.cjs` explicitly asserts the foreground Web Audio ringtone implementation.
- Inspected `js/ezero_trusted_friends_controls_candidate_v0_1.js` on the PR262 branch:
  - ringtone uses Web Audio `AudioContext`;
  - incoming packets are rejected when `document.hidden` is true;
  - ringtone is stopped on `visibilitychange` when the page becomes hidden;
  - owner inbox is restored only when the page is visible;
  - the UI text explicitly says background delivery is not available.
- Conclusion: this is an intentional foreground-only design boundary, not merely a broken ringtone volume setting.

### Existing Android host context
Prior device-side review recorded an installed Android Incoming-Call Host app (package previously identified as `com.ezero.connect.staging75`), with Android Telecom registration present, while push setup and secure WebRTC handoff were inactive. This needs a fresh source/build/device audit before implementation; the installed package must not be deleted or replaced as part of this plan.

### Main branch
The current `service-worker.js` contains install/activate/fetch cache handlers only; no web Push event handler was found. The current browser page itself says the experimental call flow requires the page to remain open. The browser PWA is therefore not the locked-screen solution.

## 3. External platform research (official vendor/platform documentation)

- Android FCM high-priority messages are intended for urgent, user-visible events and can wake an app during Doze, subject to Android restrictions and user notification settings.
- Android Telecom `ConnectionService` does not automatically play a ringtone or post the app's incoming-call notification. The app must post its own incoming-call notification and handle Answer/Reject.
- Android 14+ restricts default `USE_FULL_SCREEN_INTENT` eligibility to calling/alarm apps; the app must check `NotificationManager.canUseFullScreenIntent()` and handle user permission/settings.
- Huawei Push Kit offers a dedicated in-app/VoIP call message. Its documented locked-screen interaction supports Answer/Reject for voice calls; vendor-specific limits and eligibility apply.
- Xiaomi Mi Push provides a system-level delivery channel on Xiaomi devices without requiring the app to remain running.
- OPPO Push provides a ColorOS system-level channel for OPPO/OnePlus/realme devices; integration and notification channel/category rules apply.
- vivo Push provides a system-maintained channel; notification rendering and alert behavior are subject to Android version and notification-channel settings.
- HONOR Push provides system notifications even when the app is not running; pass-through/data messages have weaker background guarantees.

OEM push services are separate integrations, not one universal Android API. They commonly require vendor developer registration, app identity, credentials, SDK integration, and sometimes store/region eligibility. Do not assume all are available on every overseas device.

## 4. Proposed architecture — preserve existing E-ZERO call/media engine

### A. Push delivery layer
1. Use FCM high priority as the baseline Android push channel for supported Google Play devices.
2. Introduce OEM adapters only where the target device ecosystem and vendor account/app eligibility are confirmed:
   - Huawei Push Kit;
   - Xiaomi Mi Push;
   - OPPO Push;
   - vivo Push;
   - HONOR Push.
3. For the user's TECNO Android 14 device, first verify Google Play Services/FCM availability and real delivery. Do not assume Huawei/Xiaomi/OPPO/vivo SDKs apply to TECNO.
4. Push payload must be minimal: call ID, event type, expiry, and a short-lived authenticated token. Never place SDP, private keys, bootstrap secrets, or reusable credentials in push payloads.

### B. Native Android incoming-call host
1. Receive push in a native messaging service.
2. Validate event structure and deduplicate by call ID.
3. Immediately show a high-importance incoming-call notification using Android's supported call notification style and a full-screen intent where permitted.
4. Use the existing Telecom registration / ConnectionService path after source audit; do not assume registration alone means a ringing notification exists.
5. Start ringtone/vibration from native Android notification/call handling, not browser Web Audio.
6. Provide Answer and Reject actions. Answer must then hand off to the existing signed call/session flow and existing WebRTC engine. Reject/cancel/expiry must stop ringtone and invalidate the pending call.
7. Respect Android 13+ notification permission, Android 14+ full-screen intent eligibility, notification channel settings, DND, volume, and OEM battery/background restrictions. Never silently bypass user settings.

### C. Call lifecycle and offline behavior
- Live ring event: short expiry; recommended initial test window 30–60 seconds, configurable and measured.
- Caller cancel / answer / reject / timeout: authenticated state transition; idempotent terminal event; stop ringing on recipient.
- Offline recipient: server retains a missed-call record separately from the short-lived live-call invitation.
- On reconnect: deliver missed-call notification/history only; never wake the phone with an obsolete ringing call.
- Use durable call IDs, expiry, replay protection, per-recipient state, and bounded retry.
- Do not treat push-provider acceptance as device delivery, notification display, ringing, or successful WebRTC connection.

## 5. Required audit before implementation

1. Locate and inspect the source project, manifest, Gradle config, signing identity, and build provenance for the already-installed Android Incoming-Call Host.
2. Verify package ID/version/signing compatibility with the installed app; do not uninstall, overwrite, or reset user data.
3. Inspect the existing Telecom PhoneAccount/ConnectionService implementation and determine whether it creates a ringing Connection and notification.
4. Inspect push registration/token storage and server send path; current evidence says push setup was inactive.
5. Verify FCM availability on the TECNO device and check the actual manufacturer/OS build, Google Play Services version, notification permission, full-screen-intent permission, battery restrictions, and autostart settings.
6. Review existing Cloudflare/Render signaling and trusted inbox only for the minimal authenticated call event handoff. Do not redesign QR, identity, friends, or media.
7. Audit credentials and provider eligibility. No secrets or tokens may be copied into source, chat, workflow logs, URLs, or artifacts.

## 6. Acceptance tests — evidence must be separated

| Test | Required evidence |
|---|---|
| App foreground | Native incoming call notification and ringtone |
| App background | Push arrives and native notification rings |
| Screen locked/off, internet on | Lock-screen incoming call UI, ringtone/vibration, Answer/Reject |
| Caller cancels | Recipient ringtone stops promptly |
| Recipient answers | Existing WebRTC call connects; two-way audio independently proven |
| Recipient rejects | Caller receives terminal rejection; ringtone stops |
| Ring expires | No stale ringing; caller/recipient state consistent |
| Recipient offline | Live ring is not falsely marked delivered |
| Reconnect | Missed-call notification arrives; expired call does not ring |
| Process killed (not force-stopped) | Test separately from screen-off/background |
| Force-stopped | Record Android's platform limitation; do not promise delivery until user launches app |
| OEM battery restriction | Repeat on each target manufacturer/model |
| Android 14 permission denied | Explain and test notification fallback; do not claim full-screen ringing |

Evidence labels: SOURCE / UNIT / CI / PUSH_ACCEPTED / DEVICE_RECEIVED / NOTIFICATION_SHOWN / LOCKSCREEN_RINGING / ANSWERED / WEBRTC_MEDIA / OFFLINE_QUEUE. No one label substitutes for another.

## 7. Staged implementation sequence

Stage 0 — READ-ONLY: recover the installed host app's source/build, audit manifest and Telecom, identify FCM/OEM readiness.
Stage 1 — isolated native notification prototype: receive a test push and display native incoming-call notification/ringtone; no WebRTC changes.
Stage 2 — authenticated call-event bridge: connect push event to existing saved-friend call lifecycle with expiry/cancel/deduplication.
Stage 3 — existing WebRTC handoff after Answer; preserve signed call challenge and media engine.
Stage 4 — offline missed-call persistence and reconnect delivery.
Stage 5 — real-phone matrix across TECNO and any available Huawei/Xiaomi/OPPO/vivo/HONOR devices.

Each stage requires isolated tests and explicit review before deployment or device installation.

## 8. Hard safety boundaries

- Preserve a05 browser calling baseline and its source SHA; no edits to its call/media engine in this work.
- No STUN changes.
- No QR, identity, friend storage, fingerprint, or friend reset changes.
- No PR #261/#262 reruns, merges, or deployments as part of this plan.
- No Cloudflare/Render production changes, no secrets/OTP collection, no app uninstall/reinstall, and no signing-key rotation.
- Keep all work on a new isolated branch and staging-only until separately approved.
- A build, CI pass, Telecom registration, or push-provider API success is not proof of a real locked-screen ringing call.

## 9. Current evidence status

- PR #261/#262 foreground inbox/signaling work: SOURCE REVIEWED.
- Foreground Web Audio ringtone: SOURCE-CONFIRMED.
- Hidden-page suppression: SOURCE-CONFIRMED.
- Android host app / Telecom registration: PRIOR DEVICE REVIEW RECORDED; fresh source and device verification REQUIRED.
- FCM registration/token/server send: NOT VERIFIED / previously recorded inactive.
- OEM vendor push integration: NOT VERIFIED.
- Native lock-screen ringtone and Answer/Reject: NOT VERIFIED.
- Offline missed-call queue and reconnect delivery: NOT VERIFIED.
- Real locked-screen call on TECNO Android 14: NOT VERIFIED.

This document is a plan and evidence record only. It does not implement code, access secrets, deploy Workers, alter Render, install APKs, or change the a05 baseline.


## 10. Fresh source audit — PR #338 head (2026-12-27)

This section records a read-only inspection of the Android source on PR #338 head
`8afc2acae3b13aaf53c3ab00e5125acafd5777dc`. It does not establish device delivery.

### A. Answer-to-media handoff — BLOCKED

- `MainActivity` is a native Android `Activity`; the inspected source contains no `WebView`, `loadUrl`, or `addJavascriptInterface` bridge.
- The existing Answer path claims/retrieves the queued invitation and opens `MainActivity`.
- The source explicitly reports that WebRTC handoff is not enabled in this staging build; it does not establish a connected media session.
- The browser WebRTC sources inspected on the PR #262 branch expose browser-side peer-connection flows (`RTCPeerConnection`, offer/answer, remote-description and media-track operations). The inspected flow is a browser/manual-SDP lab plus a feature-flagged signaling pilot; no supported Android-native invocation contract was found.
- Therefore do NOT simply call browser JavaScript from the Android receiver, create a second WebRTC engine, or mark Answer as connected. First specify and test a narrow, authenticated handoff contract to the existing media engine. If the only supported engine remains browser-hosted, determine how the native host can safely launch/resume the exact trusted call page and transfer a one-time invitation without exposing reusable secrets. If a native engine is proposed, prove protocol/media compatibility before implementation.

### B. FCM / signing / gateway readiness — NOT CONFIGURED IN INSPECTED BRANCH

- `android/app/google-services.json` was not found on the inspected PR #338 branch (GitHub contents lookup returned 404).
- `android/app/build.gradle.kts` applies the Google Services plugin only when that file exists. Firebase Messaging is a dependency, but the dependency alone does not configure a Firebase app or prove token registration.
- `ezeroAndroidEnrollmentWorkerEndpoint` and `ezeroAndroidCallGatewayEndpoint` Gradle properties default to empty strings when absent or invalid.
- `ezeroCallWakePublicKeySpkiBase64` also defaults to empty. `IncomingCallWakeSignatureVerifier` fails closed when the pinned key is blank.
- `AndroidPushTokenRegistrationV1` returns without registering when the endpoint is blank or Firebase has no initialized app.
- These are safe fail-closed defaults, not evidence of an active push pipeline. Do not add credentials or keys to the repository to make tests pass.

### C. What PR #338 does and does not prove

- It improves notification posting, silent-channel/ringtone separation, lock-screen activity routing, and missed-notification retry behavior.
- Its CI green status is source/build/test evidence only.
- It does NOT prove Firebase app configuration, token registration, gateway reachability, signature-key provisioning, FCM device receipt, locked-screen notification/ringing, or Answer-to-WebRTC media.

### D. Revised next-stage gates (READ-ONLY before code)

1. **Installed-host identity gate:** recover the exact installed APK/source and record package ID, version, signing-certificate fingerprint and install provenance. Compare with `com.ezero.connect` in the current staging source and the previously recorded `com.ezero.connect.staging75`. No uninstall, update, or data reset.
2. **Push-readiness gate:** verify (without exposing values) Firebase project/app configuration, initialized Firebase app, token registration path, gateway endpoint availability, pinned public-key presence, server signing-key counterpart, and sender configuration. Report each as PRESENT / ABSENT / UNKNOWN; never print secrets or tokens.
3. **Call-contract gate:** trace one saved-friend call from caller action through server call record, signed wake payload, FCM sender, Android verification/claim, and existing media-engine invitation. Record exact identifiers and state transitions; no payload secrets.
4. **Media-bridge design gate:** document the actual existing media-engine runtime, its callable API, identity/session binding, one-time invitation transfer, user-consent boundary, failure/timeout behavior and cancel semantics. Add contract tests before implementation. No second media engine and no SDP/private key in push.
5. **Implementation gate:** only after gates 1–4 pass, propose a small isolated staging change with tests. Keep PR #338 separate; do not merge or deploy either PR as a side effect.

### E. Updated evidence ledger

| Item | Status at inspected source |
|---|---|
| Native incoming notification / ringtone code | SOURCE PRESENT; device behavior NOT VERIFIED |
| Lock-screen activity and Answer/Reject controls | SOURCE PRESENT; device behavior NOT VERIFIED |
| Firebase Messaging dependency | SOURCE PRESENT |
| `google-services.json` on PR #338 branch | ABSENT |
| Firebase initialized app / real FCM token | NOT VERIFIED |
| Enrollment and call-gateway Gradle endpoints | EMPTY DEFAULT unless externally configured; actual build values UNKNOWN |
| Wake public verification key | EMPTY DEFAULT unless externally configured; actual build value UNKNOWN |
| Server signer / sender deployment and matching key | NOT VERIFIED |
| Answer → existing WebRTC handoff | NOT IMPLEMENTED / SOURCE-CONFIRMED BLOCKER |
| Native ↔ browser engine bridge | NOT FOUND in inspected MainActivity |
| Real locked-screen ring / two-way media | NOT VERIFIED |

This audit supersedes any assumption that the existing Android Answer action already connects to WebRTC. It does not invalidate the previously successful a05 foreground two-phone test.


## 11. Installed Android Host recovery audit — repository evidence (2026-12-27)

### A. APK / source provenance

- A recursive tree audit of the PR #338 branch found no `.apk`, `.aab`, ZIP, TAR, or other Android binary/source archive in this repository.
- The repository contains a newer Android source scaffold under `android/app/`; this does not prove it is the same artifact already installed on the user's phone.
- The previously recorded installed package is `com.ezero.connect.staging75`. The current scaffold's Gradle `applicationId` and namespace are `com.ezero.connect`, versionCode `1`, versionName `0.1.0-staging`.
- Therefore package identity differs. Signing certificate, installed version, install source, and data compatibility are UNKNOWN. Do not install, update, uninstall, or migrate this scaffold over the existing phone app until the installed APK identity is independently captured and compared.

### B. Telecom implementation

- `AndroidTelecomRegistration.kt` calls `CallsManager.registerAppWithTelecom(...)` and explicitly documents that registration alone does not create or answer calls.
- The inspected Android source tree contains no custom `ConnectionService` implementation or incoming `Connection` lifecycle. Telecom registration is therefore capability registration only, not proof of an active ringing Telecom call.
- `MainActivity.showPendingCall()` displays the explicit status that WebRTC handoff is not enabled, even when a signed invitation has been retrieved.

### C. Push setup documentation agrees with code audit

- `android/README.md` states FCM project configuration is absent and push delivery is NOT active.
- `android/FCM_TOKEN_REGISTRATION_V1.md` states the token-registration client is staging-only, not connected to Firebase; no sender/service-account credential or `google-services.json` is provisioned, and no physical-device registration test has occurred.
- `AndroidPushTokenRegistrationV1` returns without work when the enrollment endpoint is blank or Firebase has no initialized app. This is fail-closed behavior.
- The FCM wake interoperability document is a specification, not evidence of a deployed sender.

### D. Recovery gate result

| Required item | Result |
|---|---|
| APK or archive recovered from repository | ABSENT |
| Current scaffold package ID | `com.ezero.connect` |
| Previously recorded installed package | `com.ezero.connect.staging75` |
| Package match | FAIL — different IDs |
| Installed version / signing certificate | UNKNOWN |
| Existing source has Telecom capability registration | SOURCE PRESENT |
| Custom ConnectionService / active incoming Connection | NOT FOUND |
| FCM config and active token registration | ABSENT / NOT ACTIVE per repository documentation |
| WebRTC Answer handoff | NOT IMPLEMENTED |

### E. Only remaining artifact needed for exact installed-host identity

To complete the identity comparison without touching the phone's installed app, the exact installed APK or original Android Studio source archive for package `com.ezero.connect.staging75` is required. If the user can attach that APK/source ZIP, inspect its manifest, version, signing-certificate fingerprint, and source/build provenance read-only. Do not request passwords, private signing keys, Firebase service-account JSON, FCM tokens, or other secrets.

Until that artifact is available, the existing installed Host must be treated as a separate, unrecovered application; the current `com.ezero.connect` scaffold must not be assumed compatible.

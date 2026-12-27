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

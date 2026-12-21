# E-ZERO Closed-Page Web Push — isolated engineering contract

Status: design/contract phase only. This directory is not loaded by the E-ZERO page and is not deployed. The existing a05 call page, service worker, Trusted Inbox Worker, and WebRTC signaling remain unchanged.

## Verified repository baseline

- The current root `service-worker.js` is cache/offline-only. It has no `push` event handler or `showNotification` call.
- The existing foreground Trusted Friends client uses a WebSocket inbox and requires an open browser tab.
- The existing signaling Worker is a separate WebRTC SDP relay. It is not a push sender.
- The current README explicitly says incoming-call push and offline calling are not implemented.

These facts mean a new, separate push delivery service and service-worker integration are required. A CI pass cannot prove delivery to a real phone.

## Intended user flow

1. After a saved-friend action, E-ZERO may offer/request browser notification permission only in a user-initiated interaction. No permission is silently granted.
2. If permission is granted, the browser creates a Push API subscription. The subscription is registered with a dedicated push backend over HTTPS.
3. A legitimate incoming-call event is authorized by the existing trusted-friend identity protocol before a push is sent.
4. The push payload contains only a random, short-lived opaque call reference and a generic event type. It must not contain SDP, audio/video, profile/name, fingerprint, invite URL, or bearer credentials.
5. The service worker displays a generic notification. Notification click opens the existing E-ZERO call page, which retrieves and validates the pending call through the authenticated existing flow.
6. The recipient explicitly accepts or rejects. Mic/camera acquisition and WebRTC media negotiation happen only after explicit acceptance.

## Security requirements — release blockers

- Separate Worker/service and separate Durable Object namespace; never repurpose the existing signaling or Trusted Inbox Worker.
- VAPID private key exists only as a server-side secret. Never commit it, expose it to browser JavaScript, or ask the user to paste it into chat.
- Push subscription endpoint and encryption keys are capability credentials: protect at rest, redact from logs, never put them in URLs or analytics.
- Bind each subscription to a verified device identity and authorized saved-friend relationship. Reject unknown, blocked, revoked, expired, malformed, replayed, and cross-origin requests.
- Enforce exact allowed Origin, HTTPS, request-size limits, rate limits, short expiry, and subscription cleanup on provider 404/410 responses.
- Authenticate call-event creation; an unauthenticated public endpoint must not be able to trigger arbitrary notifications.
- Do not log subscription secrets, VAPID material, invite URLs, SDP, profile data, or message bodies.
- Push is best-effort. Do not claim guaranteed delivery, guaranteed sound/vibration, or delivery while the phone is powered off.
- Keep existing STUN/TURN settings unchanged.

## Platform limits

- Android/desktop browsers can deliver Web Push to an installed/eligible browser service worker when the device is online and permission/subscription remain valid.
- iOS/iPadOS Web Push requires an eligible Home Screen web app and user permission (supported from iOS/iPadOS 16.4).
- Closing a tab is not the same as powering off the device. A powered-off device cannot receive ordinary Web Push.
- A notification click can reopen/focus the app; it cannot silently auto-answer or grant microphone/camera permission.

## Implementation gates

- Gate A: isolated backend protocol, subscription lifecycle, VAPID/Web Push encryption/sending, authorization and abuse controls, with unit/contract tests.
- Gate B: isolated service-worker candidate with push + notificationclick handlers and a non-invasive client registration adapter. Do not edit the production/root service worker or E-ZERO HTML until Gate A passes and a separate integration review is approved.
- Gate C: isolated CI/security tests; no deployment credentials and no deploy job.
- Gate D: separate explicit approval for staging deployment, then two-real-phone tests (foreground, background, tab closed, lock screen, Android and eligible iOS). Record notification receipt separately from call acceptance and two-way media.
- Gate E: separate explicit approval before any integration with the a05 page or removal of its existing incoming-call control.

## Evidence labels

- Static contract / CI: proves source-level invariants only.
- Worker staging: proves the deployed endpoint responds, not phone delivery.
- Real-phone notification: proves a specific device received a notification under recorded conditions.
- Real-phone WebRTC: proves the recipient accepted and two-way media worked.

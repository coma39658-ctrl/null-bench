# E-ZERO Incoming Call Push — Isolated Implementation Gate

Date: 2026-12-21

## Safety boundary
- Base commit: a05c500531893b5f1b1d94ba4a81d397d0a29742.
- Work branch: ezero-call-push-isolated-a05-20261221.
- Do not merge, deploy, or modify the a05 baseline from this branch.
- Do not reset saved friends, fingerprints, identity keys, or change STUN/TURN settings.
- Incoming call notification is not call acceptance. Microphone/camera must remain off until the recipient explicitly accepts.

## Required behavior
1. Saving a verified friend makes the device eligible for incoming-call alerts, subject to browser/OS permission.
2. The caller's existing Audio or Video action initiates one signed call request.
3. A reachable recipient receives a system notification and an incoming-call screen with caller identity and call type.
4. Accept explicitly joins the existing signed WebRTC flow; Reject declines it.
5. No auto-answer, no microphone/camera activation before Accept, no public/anonymous call delivery.
6. Duplicate, expired, replayed, blocked, untrusted, or mismatched-fingerprint calls fail closed.
7. A full power-off device cannot receive a normal web push notification. Force-stopped apps and OS battery restrictions must be reported as platform limitations, not hidden.

## Evidence from a05 source
- The current service worker only handles install/activate/fetch caching; it has no push or notification event handlers.
- The secure-call HTML references a staging manifest and existing foreground trusted-inbox scripts; no service-worker registration is present in that page's script references.
- The foreground inbox client opens a WebSocket and explicitly reports that its delivery receipt means only that the incoming UI was displayed. It does not provide durable background delivery.
- The current saved-friend UI text says experimental redial requires both browser pages to stay open and that background incoming-call notifications are not available.

## Implementation sequence (isolated only)
A. Add an explicit service-worker registration path for the Secure App page and verify scope/update behavior without touching the global production PWA.
B. Add user-gesture/consent-bound notification permission and Web Push subscription handling. Never claim the app can silently grant Android permissions.
C. Add a dedicated authenticated push-registration and pending-call delivery endpoint. Store only the minimum subscription and short-lived signed call metadata; keep VAPID private key in server-side secrets, never in browser code or Git.
D. On a call request, authenticate the saved fingerprint, blocklist status, signature, nonce, expiry and call mode before queuing a push. Push wakes/displays an alert only; it does not answer.
E. On Accept, fetch/revalidate the pending signed request and then enter the existing WebRTC handshake. Reject/expiry clears the pending request.
F. Add static contracts, worker tests, replay/expiry/blocklist tests, permission-denial tests, and real Android two-phone tests for foreground, screen-off, background, browser-closed, force-stopped and power-off states.

## Hard prerequisites / not yet verified
- No VAPID public/private key pair or server-side secret binding has been provided or verified.
- No dedicated push subscription registration endpoint exists in the a05 Secure App flow.
- No durable pending-call retrieval path has been proven for the trusted inbox.
- No Android native application/package is present in this web repository; this implementation must be treated as a PWA/Web Push path unless a separate native app is supplied.
- No real-device background Push test has passed.

## Release gate
No change is deployed or merged from this branch until all static/security tests pass, exact-SHA isolated staging is verified, and two physical Android devices prove notification delivery and explicit Accept/Reject behavior. Power-off is documented as unsupported for ordinary Web Push.

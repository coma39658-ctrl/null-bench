# E-ZERO Incoming Call Push — Isolated Implementation Gate

Date: 2026-12-21

## Safety boundary
- Base commit: a05c500531893b5f1b1d94ba4a81d397d0a29742.
- Work branch: ezero-call-push-isolated-a05-20261221.
- Do not merge, deploy, or modify the a05 baseline from this branch.
- Do not reset saved friends, fingerprints, identity keys, or change STUN/TURN settings.
- Incoming call notification is not call acceptance. Microphone/camera must remain off until the recipient explicitly accepts.

## Corrected integration finding (2026-12-21)
- In the existing a05 call flow, the caller creates the Room and acts as the WebSocket Host; the invited recipient joins as Guest. Therefore, the first wake design must not assume that the recipient must recreate the Host. If the caller's Host remains connected, the recipient only needs to retrieve the original authenticated invitation and join that live room. If the caller/Host disconnects, the existing a05 room is terminal and a fresh call attempt is required.
- The current trusted-inbox Worker has no offline queue: it returns RECIPIENT_OFFLINE when the owner's browser socket is absent and otherwise forwards the invite only to that active socket. The a05 root service worker has no push or notificationclick handler, and the a05 page has no push-worker registration.
- PR #217 contains a separate Android scaffold (FCM receiver, CallStyle notification, Android Keystore identity, and Core-Telecom registration), but FCM token enrollment/sender wiring is not active. Its Accept path currently opens an external browser using callId only; the allowlisted hosts omit the current a05 Render host, and its JS waits for ezero:trusted-call-state, which the a05 flow does not emit.
- Preferred Android route: authenticated short-lived queue in the trusted-inbox delivery layer (not the a05 signaling relay), then high-priority user-visible FCM wake containing only an opaque Wake ID. After the user's single Accept, the Android app authenticates and consumes the exact queued invitation, verifies the caller fingerprint and expiry, then opens the existing a05 Guest flow. Do not put Room/Guest Token in FCM. Keep the caller's existing a05 Host session alive while the invite is pending.
- Use Android CallStyle/Core-Telecom for the native incoming-call surface. The existing PR #217 CallsManager registration alone does not add a live call; the implementation must add the incoming call and connect its onAnswer callback to the adapter, then report active only after the existing WebRTC engine confirms connection.
- A separate one-tap foreground inbox action has been wired in this isolated branch: one Accept validates the saved-friend invite, sets the expected fingerprint, opens the a05 invite, and calls the existing a05 accept() method. This is source-level work only; no physical phone proof.
- First-time OS microphone permission may still be requested by Android/browser. Once granted, there must be no second in-app Accept/Continue/Connect action. Do not auto-answer before the explicit Accept.

## Offline queue candidate (isolated, 2026-12-21)
- A separate candidate change adds one pending invitation per recipient to the existing trusted-inbox Durable Object. It stores only caller fingerprint, recipient fingerprint, call ID, audio/video mode, the exact validated short a05 invitation URL, creation time, expiry, and delivery timestamp.
- Queue expiry is 90 seconds. A Durable Object Alarm removes expired records. A new different invitation is rejected while an unexpired invitation is pending. Existing replay and cooldown checks remain.
- When the owner reconnects and proves the same device identity, the Worker rechecks that the caller remains trusted and the a05 invitation URL still matches the expected origin/path/mode/room-token shape, then forwards the invitation. The record is removed only after the authenticated owner confirms that the invite was parsed and surfaced. Revoking the caller also removes that caller's pending invite.
- The caller receives a distinct `queued` response when the recipient is offline. This is not a delivery receipt and does not mean the phone rang.
- The invitation URL contains the a05 room and guest token, so it is held only in the isolated Durable Object storage for at most 90 seconds and is never placed in FCM. No SDP, audio, video, chat, or media is stored.
- This first queue stage is reconnect delivery only. It does NOT yet wake a closed Android app or produce background/locked-screen ringing. FCM token registration, authenticated Android enrollment, one-time fetch/consume from native Accept, cancellation binding to a05 room lifecycle, and physical phone testing remain separate gates.
- If the caller's a05 Host page/room has closed, the queued invite may no longer be joinable. The receiver must fail closed; the queue must never recreate a live call from an expired or closed room.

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
- PR #217 supplies a separate Android native scaffold, but it is not integrated with the a05 invitation protocol or an active FCM device registry. A PWA/Web Push path remains an alternative, not proof of native ringing.
- No real-device background Push test has passed.

## Release gate
No change is deployed or merged from this branch until all static/security tests pass, exact-SHA isolated staging is verified, and two physical Android devices prove notification delivery and explicit Accept/Reject behavior. Power-off is documented as unsupported for ordinary Web Push.

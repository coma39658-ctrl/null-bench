# E-ZERO Android Answer → a05 WebRTC handoff (design only)

Status: STAGING DESIGN / NOT IMPLEMENTED / NOT DEPLOYED  
Parent: `7065b43a44aedb47f2f06c1008a80179059f5d0b`  
Scope: design and test vectors only. No Android runtime, a05 page, Worker, FCM, Cloudflare, Render, secret, or production changes.

## 1. Verified current boundaries

- The Android recipient Queue claim returns a `CLAIMED` response containing an `invite` and `mode` (plus call and installation/identity metadata).
- The invite is an `EZERO-CALL1.` signed saved-friend call authorization code. It is not a WebRTC room URL.
- The a05 saved-call module exposes `verifyIncomingCallInvite(inviteCode)`; its room-invite API is a separate operation. The room-invite path requires an accepted call context and the existing trusted-peer relationship.
- The Android `MainActivity` currently displays a message that WebRTC handoff is not enabled. It does not connect the claimed invite to the a05 page.
- The old `openInvite(link)` entry point must not be passed an `EZERO-CALL1.` code: that entry point is for an existing URL invitation, not this signed call-authorization envelope.
- The Android receiver currently writes the claimed invite to ordinary app preferences. That is not an acceptable final handoff design.

## 2. Required end-to-end sequence

1. A data-only FCM wake is signature-verified by the existing Android messaging service.
2. The user taps the Android native Answer action. Android performs the existing challenge + installation proof + one-use Queue claim.
3. Android accepts only a successful `CLAIMED` response whose call ID, mode, recipient identity, and installation binding match the verified wake and challenge. Reject, timeout, HTTP error, or mismatched response must not open the call page.
4. The signed `EZERO-CALL1.` value is placed in a short-lived, one-use handoff record protected by Android Keystore-backed encryption. Record lifetime is bounded by the earliest of the signed invite expiry, wake expiry, and the existing maximum call lifetime. It must never be written to logs, analytics, clipboard, ordinary preferences, URL query, URL fragment, notification text, or an external Intent.
5. A dedicated native call-host Activity loads only the exact approved HTTPS a05 origin and exact approved page path. The currently active production/staging origin and path must be confirmed from the frozen a05 artifact before implementation; do not guess or broaden the allowlist.
6. The WebView must reject cleartext, mixed content, external main-frame navigation, unapproved redirects, file/content access, and untrusted origins. Do not expose a general-purpose `addJavascriptInterface`. Use a narrowly scoped origin-targeted WebMessage channel (or an equivalently constrained mechanism) for the one-time handoff.
7. The page receives the invite in memory, immediately asks Android to consume/delete the handoff record, and verifies the signed invite using the existing `EZERO_CONNECT_SAVED_CALLS.verifyIncomingCallInvite` and current local identity/trust state. The page must independently verify recipient identity, caller fingerprint, relationship ID, mode, origin, signature, nonce/call ID, and expiry.
8. Only after all checks pass may the existing a05 accepted-call path create/use the existing WebRTC room invitation and signaling. No new SDP, ICE, STUN, signaling engine, friend identity, QR, or trust system is introduced.
9. The Android Answer action is the explicit call-answer intent. Do not show a second redundant E-ZERO Answer/Accept control. OS microphone/camera permission prompts remain mandatory when not already granted; the system must never bypass them. If the existing browser/WebView call path cannot safely start media after this handoff, stop and show one clear continuation action rather than falsely showing Connected.
10. On successful handoff, clear the encrypted one-use record. On Reject, Cancel, expiry, validation failure, page close, WebView failure, process restart, or handoff timeout, invalidate and clear it and run the existing missed-call sync path. A later call must use a new call ID and nonce and must not be blocked by stale local state.

## 3. One-time handoff record

Required fields (exact allowlist; no extra fields):

- `version`: integer protocol version.
- `callId`: exact call ID from the verified wake and Queue response.
- `nonce`: exact nonce from the verified wake.
- `mode`: `audio` or `video`, identical across wake and signed invite.
- `expiresAt`: the earliest applicable expiry, never extended by the client.
- `inviteCode`: the opaque `EZERO-CALL1.` signed envelope returned by the authenticated Queue claim.
- `recipientInstallationFingerprint`: exact approved installation binding.
- `recipientIdentityFingerprint`: exact recipient identity binding.

The handoff record is encrypted at rest using a Keystore-backed key, scoped to one call, one use, and one process/device installation. It is never reused for a later call. Consume must be atomic: the first valid page receiver obtains it; all later reads fail. Delete on every terminal path. Do not put the invite in a URL or durable browser storage.

## 4. Trust and origin rules

- The native host's HTTPS origin and exact path must be pinned to the verified a05 artifact, not a broad domain wildcard.
- Every WebMessage must be from the main frame at the exact allowlisted origin. Reject opaque origins, subframes, unexpected ports, redirects, and messages with extra keys.
- The page's signature and trusted-peer checks remain authoritative. Android transport receipt alone is not proof that the call invitation is valid.
- No FCM wake token, installation proof, private key, SDP, ICE candidate, room ID, reusable room token, or reusable invite URL crosses this handoff.
- The call invite is short-lived and one-use. Do not extend the signed expiry to fit the 120-second ringtone window. If it has expired, fail closed and sync the missed call.

## 5. Explicitly out of scope

- No Worker route, Queue schema, Durable Object, FCM gateway, secret, binding, environment, Cloudflare setting, Render service, deployment, merge, or production change.
- No change to the a05 baseline, QR flow, friend records, WebRTC engine, STUN/TURN, or identity keys.
- No claim that locked-screen ringing, call delivery, browser handoff, or real media is fixed or verified by this design.
- No automatic retry of a rejected/expired call using the same call ID, nonce, or invite.

## 6. Acceptance test matrix

| ID | Scenario | Expected result |
|---|---|---|
| H01 | Valid signed wake; Answer; matching Queue claim; valid invite; trusted peer | One-time handoff reaches a05; existing signature/trust checks pass; existing WebRTC path is invoked. |
| H02 | Valid audio invite | Mode remains audio end-to-end; camera is not requested. |
| H03 | Valid video invite | Mode remains video end-to-end; camera permission is requested only through Android/WebView permission flow. |
| H04 | Queue claim returns non-CLAIMED status | No page launch; no handoff record; missed-call recovery remains available. |
| H05 | Queue response call ID, nonce, mode, recipient identity, or installation differs from wake/challenge | Fail closed; no handoff; record cleared. |
| H06 | Invite has wrong prefix, malformed envelope, invalid signature, wrong origin, wrong recipient, wrong relationship, or expired timestamp | a05 verification rejects; no room invite; no media connection. |
| H07 | Invite is supplied to legacy `openInvite(link)` URL API | Test must prove this is rejected/not called; signed call code is routed only to the new typed handoff receiver. |
| H08 | WebMessage comes from an unapproved origin, subframe, opaque origin, or unexpected port | Reject message; no invite disclosure; record remains unavailable to that page. |
| H09 | Duplicate consume or replay of the same call ID/nonce | First valid consume only; replay rejected; no second call. |
| H10 | Page crashes or Activity is recreated before consume | Encrypted record may be consumed once before expiry; after expiry it is deleted and missed-call sync runs. |
| H11 | Reject, caller cancel, expiry, WebView failure, or verification failure | Ringtone/notification stop; one-use record deleted; no stale active call; missed-call sync scheduled. |
| H12 | A later new call follows H11 | New call ID/nonce works independently; no page refresh required solely to clear the prior local call state. |
| H13 | Android Answer when mic/camera permission is absent | Normal OS permission prompt is shown; no permission bypass; no false Connected state. |
| H14 | External redirect, cleartext URL, mixed content, or file/content navigation | Navigation blocked; no invite sent. |
| H15 | Process killed after Queue claim but before page consumes invite | Encrypted short-lived record survives only until bounded expiry; consume is one-use; no ordinary preferences/logging. |
| H16 | Existing a05 WebRTC signaling fails after invite verification | Show actual failure; release local state; no fabricated success; allow a fresh call with new identifiers. |

## 7. Implementation gate

Before runtime code is authorized, verify the exact frozen a05 page origin/path and script bundle, the exact accepted-call object shape returned by `verifyIncomingCallInvite`, and the existing room-invite/WebRTC receiver contract. Add executable Android unit tests for record validation/atomic consume/expiry and page-side tests for signature, peer binding, origin, replay, and terminal cleanup. Then build a staging APK and run two-physical-phone tests. CI is not device proof.

Current status: design only. Implementation and deployment remain blocked pending a separately approved scope.

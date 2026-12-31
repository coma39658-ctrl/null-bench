# E-ZERO a05 → FCM → Android Answer Adapter Contract (Staging)

Status: SOURCE-ONLY CONTRACT / NOT IMPLEMENTED / NOT DEPLOYED.
Scope: define the safe boundary between the existing a05 foreground WebRTC call path and the native locked-screen FCM path. This document does not authorize merge, deployment, secrets, Root enrollment, APK installation, or public-site replacement.

## 1. Existing components and verified boundaries

- `js/ezero_connect_saved_calls_v1.js` creates a fresh signed saved-friend invite. Its payload binds caller/recipient fingerprints, relationshipId, callId, nonce, mode, origin, issue time and expiry.
- The PR #352 a05 HTML currently loads `js/ezero_trusted_stage_signaling_v0_1.js`, `js/ezero_trusted_friend_foreground_client_candidate_v0_1.js`, and `js/ezero_trusted_friends_controls_candidate_v0_1.js`. The loaded foreground controls use the existing a05 caller flow and forward its already-created invite through the foreground client.
- `js/ezero_connect_media_v1.js` and `js/ezero_call_delivery_client_v1.js` are candidate source modules present in the repository, but the PR #352 HTML does **not** load either one. Their source-level invite-creation behavior must not be described as active page behavior. If both are ever integrated independently, they could create competing invite/callId paths; do not wire either as a second independent call creator.
- `call_pending_caller_gateway_v1.js` validates the exact signed envelope, authorizes the saved-friend relationship, resolves the recipient Android installation, and forwards the same signed invite to the private coordinator.
- `CallActionReceiver.kt` claims/rejects the queued call. On Answer it passes the claimed invite to `MainActivity`.
- `MainActivity.showPendingCall()` currently displays that the WebRTC handoff is not enabled. It does not pass the invite into a browser media runtime.
- The PR #352 a05 HTML loads the signaling script, foreground-friend client, and trusted-friends controls. It does not load `ezero_connect_media_v1.js` or `ezero_call_delivery_client_v1.js`; repository presence of those candidate modules is not evidence that either is active in this page.

## 2. Required single-call invariant

One explicit user tap must create exactly one signed invite and one canonical `callId`. The same immutable invite must be used for:

1. foreground inbox delivery when the existing browser inbox path is applicable;
2. pending-call authorization and FCM wake delivery;
3. native Answer claim; and
4. browser media-runtime recovery after Answer.

The adapter must not call `createCallInvite()` twice. It must not invent a second callId, replace the signed invite, or create a second WebRTC/SDP engine.

## 3. Security and lifecycle invariants

- Keep the existing signed invite protocol `E-ZERO-SAVED-FRIEND-CALL-1`, exact Origin validation, saved-friend authorization, and installation-binding checks.
- Do not weaken signature verification or accept client-supplied relationship authority.
- Do not put FCM tokens, reusable invite URLs, SDP, ICE, room secrets, or private keys in browser-visible payloads, URLs, logs, or notifications.
- Preserve the 120-second pending-call lifecycle and bind Answer, Reject, caller cancellation, and expiry to the same callId/nonce.
- FCM provider acceptance is not proof that the phone rang. Native ringtone and lock-screen UI require physical-device evidence.
- Foreground and FCM paths must be deduplicated. Do not simply send two independent call invites and hope the recipient UI deduplicates them.

## 4. Missing adapter seam (blocking)

The repository contains a candidate browser media manager with in-memory `active` / `pendingIncoming` state and an authenticated saved-call inbox, but the PR #352 a05 HTML does **not** load that module. Android's `MainActivity` is a separate native process/runtime and currently only receives the claimed invite as an Intent extra. Therefore the candidate media manager's state is not an active runtime bridge in this page. There is no implemented, authenticated handoff that reconstructs or resumes the matching browser media call after native Answer.

Before wiring the call button, define and test a one-time, authenticated Android-to-browser handoff. It must:

- bind the claimed invite to the already verified callId, caller/recipient fingerprints, relationshipId, mode, nonce and expiry;
- be consumable once and reject replay, stale, mismatched, or already-terminal calls;
- avoid placing the invite in a URL, query string, notification text, or persistent unprotected storage;
- resume the existing browser saved-call/media flow and require the existing peer/signature checks before media starts;
- report Answered/Rejected/Expired only after the relevant server and client transitions are confirmed.

The current source does not provide this seam. Do not enable the FCM adapter or change the a05 call button until this contract has an actual implementation and executable positive/negative tests.

## 5. Required test gates for the implementation PR

1. One call tap creates one invite/callId only; both delivery paths receive the exact same signed envelope.
2. Gateway rejects wrong Origin, invalid signature, inactive relationship, missing installation binding, replay, and expired invite.
3. Foreground + FCM duplicate delivery produces one incoming-call UI and one terminal outcome.
4. Answer claims the exact queued invite once and hands it to the existing browser media runtime without putting secrets in URLs.
5. Reject, caller cancel, and 120-second expiry stop native ringtone and cannot later be accepted.
6. Offline recipient receives the missed-call outcome after reconnect without reviving an expired invite.
7. Existing a05 foreground WebRTC, QR, friend trust/block, and STUN configuration remain unchanged.
8. Physical two-phone test proves locked-screen native ringtone through speaker, Answer/Reject, caller cancel, expiry, and audio/video media handoff.

## 6. Current evidence

- Source: components and missing seam listed above are verified in the staging branch.
- CI: existing component tests cover the isolated delivery client, caller gateway, queue, and Android claim pieces; they do not prove the cross-runtime adapter.
- Deployment: no new Workers deployed by this contract.
- Physical phones: locked-screen ringing and Android-to-browser media handoff remain UNKNOWN.

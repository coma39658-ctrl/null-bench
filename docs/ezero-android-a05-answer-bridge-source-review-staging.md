# Android → a05 Answer bridge: source findings and static test boundary

Status: DESIGN + STATIC SOURCE TESTS ONLY / NO RUNTIME IMPLEMENTATION / NOT DEPLOYED

## Verified source paths

This review is against the staging branch contents used by the isolated QA branch, not proof that these files are loaded by the frozen a05 page or deployed to either phone.

- `js/ezero_connect_saved_calls_v1.js` creates `EZERO-CALL1.` envelopes. The payload binds protocol/version, page origin, caller fingerprint and SPKI, recipient fingerprint, relationship ID, call ID, nonce, mode, issue time and expiry. It signs canonical payload bytes through `EZERO_CONNECT_IDENTITY.signCanonical`.
- Its verifier checks the exact envelope fields, recipient identity, origin, expiry, caller public-key fingerprint, current trusted peer, relationship ID, public-key match and ECDSA P-256 signature.
- `js/ezero_connect_trust_v1.js` returns a call peer only when exactly one TRUSTED record exists and no matching BLOCKED record exists.
- `js/ezero_connect_media_v1.js` verifies incoming `EZERO-CALL1.` codes, exposes explicit accept/decline controls, and exchanges a separate `EZERO1.` room invite only after the call is accepted.
- The accepted-call room adapter in saved-calls source checks `accepted === true`, uses `EZERO_CONNECT_INVITES.createInvite/verifyInvite`, and checks caller/recipient identity, relationship, origin and expiry.
- Android `AndroidCallQueueClientV1` confirms the queue action response is `CLAIMED` or `REJECTED` before returning the JSON result.
- Android `CallActionReceiver` extracts `result.invite`, stores it in ordinary SharedPreferences under `claimed_invite_$callId`, and forwards it to `MainActivity`.
- Android `MainActivity.showPendingCall` currently displays that WebRTC handoff is not enabled. It does not call the saved-calls verifier, the browser media manager, or the frozen a05 `EZERO_AUTO_CALL.openInvite` API.

## Compatibility finding

There are two distinct call paths:

1. Browser saved-friend path: `EZERO-CALL1.` → signature/trust verification → explicit accept → separate `EZERO1.` room invite → media manager.
2. Android FCM queue path: signed wake → native Answer/Reject → queue claim/reject → `result.invite` → MainActivity status screen.

No source-verified adapter joins path 2 to path 1 or to the frozen a05 legacy `#room=...` invitation parser. The claimed invite is not proven to be a valid `EZERO-CALL1.` string, an `EZERO1.` room invite, or a legacy a05 URL. It must not be passed directly to `openInvite(link)`.

## Important limits and risks for future implementation

- Saved-call invitation TTL is 30 seconds in this staging module. This is distinct from the Android ring lifecycle target of up to 120 seconds. The relationship between those clocks, delayed delivery and offline/missed-call behavior must be explicitly designed; do not silently change either value.
- The verifier's replay memory is an in-process JavaScript Set, not durable across page reloads or process restarts. It is not sufficient by itself as a cross-device or durable one-use guarantee.
- The Android receiver stores the returned invite in ordinary SharedPreferences. This is not the approved one-time, Keystore-protected handoff record and must not be treated as such.
- Browser source modules are not proven to be loaded by the frozen a05 HTML. No claim is made that their APIs are available on the currently used page.
- Trust lookup is local source behavior. Server-side Registry/Queue enforcement of the same relationship and Block state still needs independent source/runtime verification.

## Required design before any runtime patch

1. Define the exact signed Queue claim response schema and prove whether its invite is the original `EZERO-CALL1.` envelope or a distinct server authorization object.
2. Bind call ID, nonce, caller, recipient, relationship, mode, origin and both expiry clocks without exposing reusable credentials in URL, logs, notifications or ordinary preferences.
3. Verify the invite against the receiving phone's actual saved-friend identity and current Block/Revocation state.
4. Require a one-use native handoff record protected by Android Keystore-backed encryption and atomic consume semantics.
5. Deliver only an allowlisted same-origin message to the exact a05 page instance; the page must explicitly validate it before using the existing a05 call path.
6. Preserve the frozen a05 WebRTC implementation. Do not substitute the separate `EZERO_CONNECT_MEDIA` engine unless separately approved.
7. Test Reject, Cancel, expiry, replay, duplicate Answer, stale activity, page reload/crash, offline recipient, queue retry, and failure cleanup.

## Test evidence boundary

The companion Node tests are static source guards. They assert the observed contracts and, importantly, assert that the Android-to-browser handoff is still absent. They do not execute Android, cryptographic verification, Queue/Worker/DO behavior, WebView messaging, WebRTC, native ringtone playback or physical-device calls.

Current disposition: **DESIGN + STATIC TESTS ONLY**. No production/runtime source, a05 HTML, Worker, FCM, secrets, environment, deployment, merge, QR, STUN or WebRTC engine changes.

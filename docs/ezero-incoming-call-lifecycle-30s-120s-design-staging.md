# E-ZERO incoming-call lifecycle: 30s invite vs 120s ring

Status: DESIGN + EXECUTABLE MODEL TESTS ONLY / NOT IMPLEMENTED / NOT DEPLOYED

## 1. Verified current-source facts

Reviewed on the parent staging branch `ezero-a05-answer-handoff-bridge-tests-staging-20270101`:

- `js/ezero_connect_saved_calls_v1.js` sets `CALL_TTL_MS = 30_000`.
- Caller delivery serializes the signed invite as `JSON.stringify(body.signedInvite)` into the private Queue.
- Queue stores caller-provided `expiresAt`; Queue `/v1/claim` returns `pending.invite` only while status is `PENDING` and expiry has not passed.
- Queue alarm changes an expired pending call to `MISSED`.
- Android's ringtone target is up to 120 seconds, but current Queue expiry is not automatically 120 seconds.
- Android Claim response is passed from `CallActionReceiver` to `MainActivity`; the a05/browser handoff remains absent.
- Android currently persists the claimed invite in ordinary SharedPreferences; it is not a protected, atomically consumed one-use handoff.

These are source findings, not deployed Worker or device observations.

## 2. Core lifecycle decision

**Do not extend only the ringtone timer.** A ringtone cannot make an expired Queue claim valid.

For a future, separately approved protocol revision, use one absolute deadline:

- `issuedAt`: trusted caller creation time.
- `expiresAt = issuedAt + 120_000ms`: absolute call deadline, bounded by server policy.
- Signed saved-call invite expiry, Queue expiry, FCM wake expiry, Android notification expiry, ringtone stop deadline and Answer/Claim validity must all refer to this same absolute deadline.
- A late FCM delivery gets only the remaining time. It must never restart a fresh 120 seconds.
- Existing v1 invites with 30-second expiry remain 30-second invites. Do not reinterpret or silently extend them.
- Version the longer-lived invite/protocol explicitly; require signature verification over the version and exact expiry. No runtime changes are part of this document.

The 120-second limit is an upper bound, not a promise that a call will ring for a full 120 seconds.

## 3. State machine

Allowed states:

- `PENDING`: one signed invite is stored for the recipient installation.
- `CLAIMED`: one atomic Answer/Claim succeeded before the deadline.
- `REJECTED`: one explicit Reject succeeded.
- `CANCELLED`: caller cancellation succeeded.
- `MISSED`: deadline elapsed without successful Claim/Reject/Cancel.

Terminal states are immutable. Duplicate Answer, Reject, Cancel, stale FCM wake, replayed invite, or an event after expiry must not resurrect a terminal call.

### Transition rules

| Current state | Event | Result |
|---|---|---|
| PENDING | valid Answer before deadline | CLAIMED, return invite exactly once |
| PENDING | Reject before deadline | REJECTED, no invite returned |
| PENDING | caller Cancel before deadline | CANCELLED, stop ringing |
| PENDING | deadline reached | MISSED, persist history |
| CLAIMED / REJECTED / CANCELLED / MISSED | any duplicate action | no state change; reject as terminal/replay |
| Any state | wrong callId, nonce, recipient installation, relationship or signature | reject; no state change |

Claim must be atomic at the Queue. Only the winner may receive the invite. A successful Claim is not proof that WebRTC connected; the a05 page must separately validate the invite and establish the existing call.

## 4. Ringtone and Android notification rules

- Start native ringtone only after verified signed FCM wake and successful actionable notification posting.
- Stop at the shared `expiresAt`, never later than 120 seconds after `issuedAt`.
- Stop immediately on Answer, Reject, signed caller Cancel, expiry, or terminal Queue result.
- If native ringtone startup fails, keep missed-call recovery scheduled; do not claim audible ringing.
- Answer/Reject action failure must still perform idempotent local cleanup and schedule a Queue state refresh. Local cleanup must not falsely mark the server call as CLAIMED/REJECTED.
- Full-screen/lock-screen UI is OS-policy dependent; notification presence is not proof that the screen woke or ringtone played.

## 5. Offline recipient

- If the recipient is offline for the entire pending window, Queue transitions to MISSED at the absolute deadline.
- Keep a minimal missed-call record for the existing retention policy; do not retain reusable invite, room credentials, SDP or ICE in missed history.
- On reconnect, the enrolled recipient must authenticate a fresh missed-call sync challenge and receive a missed-call notification/history item.
- Reconnect must never revive the expired invite or start a late ringtone.
- A subsequent new call uses a new callId and nonce.

## 6. Secure one-use Android handoff (future design gate)

- Treat Queue `invite` as an opaque serialized signed envelope until its schema is validated.
- Parse strictly; reject unknown fields, invalid version, bad signature, wrong recipient, wrong relationship, Block/Revocation, mismatched callId/nonce/mode/origin, expired deadline and replay.
- Never pass raw Queue JSON or `EZERO-CALL1` directly to legacy `EZERO_AUTO_CALL.openInvite(link)`.
- Protect the short-lived handoff record with Android Keystore-backed authenticated encryption; bind ciphertext/AAD to callId, nonce, recipient identity, relationship, origin and expiry.
- Consume atomically once. Concurrent/double Answer or activity recreation must not yield a second consume.
- Deliver only a strictly allowlisted, same-origin message to the exact a05 page instance. The page validates the signed saved-friend authorization and then follows the existing a05 call engine; no new WebRTC/SDP engine.
- Do not put invites, tokens, SDP, ICE, or reusable room URLs in notification extras, logs, URLs, analytics, or ordinary preferences.

## 7. Required acceptance tests

The companion Node test suite includes a deterministic reference state machine. It tests the proposed contract only; it does not execute production Queue/DO, Android, FCM, Keystore, WebView, WebRTC or physical devices.

Required before runtime implementation:
1. Answer at 1 second: CLAIMED once.
2. Answer at 29.999 seconds: CLAIMED once.
3. Answer exactly at deadline: MISSED; no invite returned.
4. Answer after 30 seconds under the new 120-second protocol: still eligible only if all signed/Queue deadlines are the same 120-second deadline.
5. Answer at 119.999 seconds: eligible; only the remaining time exists.
6. Answer at 120 seconds or later: MISSED.
7. FCM arrives late: ringtone duration is remaining time, not a fresh 120 seconds.
8. Reject, Cancel, and expiry stop ringing and become terminal.
9. Duplicate Answer/Reject/Cancel and replay do not change terminal state.
10. Offline recipient becomes MISSED; reconnect reports history but does not revive invite/ringtone.
11. Two concurrent claims: exactly one succeeds.
12. Mismatched callId/nonce/recipient/relationship/signature is rejected.
13. Ringtone service failure does not falsely mark the call Answered; missed-call sync remains scheduled.
14. Browser handoff failure cleans up without modifying the frozen a05 call engine.

## 8. Evidence boundary and implementation gate

This branch adds only a design document and executable reference-model tests. A passing model test means the proposed rules are internally consistent; it does not prove the current Queue or Android implementation already follows them.

No production/runtime Kotlin/Java/JS, Queue Worker, FCM, Cloudflare, Render, secrets, environment, APK, a05 HTML, QR, STUN, WebRTC, merge or deployment changes are included.

Implementation requires a separate narrow approval after reviewing the model, test results, Queue compatibility and the exact Android-to-a05 handoff contract.

# E-ZERO Android → a05 One-Time Answer Handoff Design Contract v1

**Status:** DESIGN ONLY — BLOCKED ON SOURCE / IDENTITY / ORIGIN PREREQUISITES  
**Repository:** `coma39658-ctrl/null-bench`  
**Reviewed branch:** `ezero-a05-android-answer-handoff-contract-staging-20261228`  
**PR context:** #352 (Draft)  
**Snapshot commit reviewed:** `a4f30fad6d679661dd3ca95aaab5e31ca85475e6`  
**Created:** 2026-12-31

This document records a safe target contract and the blockers proven by the inspected source. It is not an implementation, deployment plan, API specification with approved endpoints, or evidence of working Android/WebRTC behavior. It does not authorize changing runtime code, Android manifest/receiver/activity, Worker configuration, secrets, keys, CORS, saved-friend records, or the a05 baseline.

## 1. Goal

When a recipient answers a verified Android incoming-call wake while the phone is locked, E-ZERO must hand the already-authorized call into the existing a05 browser/WebRTC path without creating a second call, accepting stale capabilities, bypassing the recipient's explicit browser Accept action, or weakening saved-friend authorization.

The lifecycle has two independent clocks:

- **Pending call:** at most 120 seconds from the server-authorized call request.
- **Browser/WebRTC invite:** at most 30 seconds per signed invite. If it expires before the recipient accepts, a fresh invite may be issued only by the already-authorized caller-side a05 path, after the same call context is revalidated.

A 120-second FCM wake TTL alone does not establish a 120-second queue lifecycle.

## 2. Scope and non-goals

In scope:

- Android Answer → authenticated one-time claim → browser handoff → existing a05 startup parser → explicit browser Accept.
- Binding all stages to the same `callId`, nonce, caller/recipient identities, relationship, mode, origin and expiry.
- Keeping the pending-call lifecycle separate from each short-lived invite.
- Fail-closed behavior for replay, expiry, cancellation, identity mismatch, origin mismatch, caller unavailability and any failed authorization.

Out of scope:

- Replacing the a05 WebRTC/SDP engine or changing STUN/ICE.
- Creating a second invite creator, a second call ID, or a second signaling route.
- Automatic browser Accept, microphone/camera activation, or bypassing OS permissions.
- QR/friend setup changes, broad origin/CORS changes, Root migration, key rotation, production deployment or service cleanup.
- Claiming lock-screen ringing, FCM delivery, or two-phone media success from source/CI evidence.

## 3. Source facts at the reviewed snapshot

### 3.1 Current PR #352 browser page

- `js/ezero_trusted_stage_signaling_v0_1.js` SHA: `c055631ec8d3720e31826d49f212cb63735f5a75`.
- It parses an incoming URL fragment matching `#room=<32-character-room>.<43-character-guest-token>` during page startup, then shows the incoming panel. The existing Accept/Reject controls are wired inside the page.
- This PR-branch script does **not** export `window.EZERO_AUTO_CALL` or `openInvite(link)`.
- The PR #352 HTML loads the signaling script, `js/ezero_trusted_friend_foreground_client_candidate_v0_1.js`, and `js/ezero_trusted_friends_controls_candidate_v0_1.js`.
- It does **not** load `js/ezero_connect_media_v1.js` or `js/ezero_call_delivery_client_v1.js`. Their presence in the repository is not active-page integration.
- The loaded foreground controls receive the existing `ezero:auto-invite-ready` link and pass that same link to `callSavedFriend(fp, mode, invite)`. This is the current foreground path; it depends on an open browser page/WebSocket.

### 3.2 Preserved a05 baseline

The preserved baseline branch `ezero-recovery-a05c500-20261218` has a different signaling-script version (SHA `6ea9e56c7fa4fa5fa66973695c72eca1e23b3d98`) and exports `window.EZERO_AUTO_CALL`, including `openInvite(link)`, `accept`, and `decline`.

`openInvite(link)` validates and consumes an existing invitation URL. It does not create, refresh, reauthorize, or extend an invite. Do not project this baseline API onto the different PR #352 script.

### 3.3 Android Answer path

- `CallActionReceiver.kt` SHA: `2f74f433b0f13f0719b479f70af39ba2328a1324`.
- After a successful queue claim it stores the returned invite in SharedPreferences under `claimed_invite_<callId>`, and launches `MainActivity` with the invite extra.
- `MainActivity.kt` SHA: `9e2e392e43dd1d20c7adaeb1d8c9a7b2af4b903a`. Its `showPendingCall()` displays that WebRTC handoff is not enabled; it does not open the a05 browser page or transfer the invite into an a05 browser runtime.
- `AndroidManifest.xml` SHA: `6bdd980173ea07079fdb53ab3cb41cd9ed1aaa98`. It has the launcher filter but no HTTPS `VIEW` + `BROWSABLE` filter for the exact a05 page.

### 3.4 Queue and delivery lifecycle

- `signaling/cloudflare/src/offline_call_queue_do_v1.mjs` SHA: `d0e2f26f2971e6950522d7efaec6e1675783ac11`.
  - `MAX_PENDING_MS = 30_000`.
  - `/internal/v1/create` rejects `expiresAt` later than `now + MAX_PENDING_MS` and stores the supplied invite with that same expiry.
  - `/v1/claim` changes the pending record to `CLAIMED` and returns the stored `pending.invite`; it does not obtain a fresh invite from the caller.
- `signaling/cloudflare/src/call_delivery_private_worker_v1.js` SHA: `954aadc784a23b46f36e92e22631375ed2540c86`.
  - It validates the signed invite expiry at no more than 30 seconds and requires the request expiry to match the invite expiry.
  - It authorizes through the Friendship Registry, resolves the recipient installation, stores the invite in the queue, and then sends the FCM wake.
- `signaling/cloudflare/src/call_pending_caller_gateway_v1.js` SHA: `1e0a2d20f406c0db24d48f3677791dba6fb2b30c`.
  - It checks exact `Origin`, validates the signed invite and its maximum 30-second lifetime, then calls the Registry and private delivery coordinator.
- The queue's `/v1/claim` result is an Android queue invite envelope. Source evidence does not establish that this value is the same format as the browser's `#room=...` invitation URL. It must not be passed directly to `openInvite()`, a URL handler, or `safeInvite()` without an explicit protocol/cryptographic equivalence proof.

## 4. Critical incompatibilities — current result

| ID | Finding | Evidence status |
|---|---|---|
| H-01 | Android persists the claimed invite instead of keeping the capability transient. | FAIL — SOURCE |
| H-02 | Android Answer does not open the a05 page or hand off to its browser runtime. | FAIL — SOURCE |
| H-03 | PR #352 page uses startup URL parsing and has no public `openInvite(link)` export. | FAIL — SOURCE for a post-load API |
| H-04 | Queue claim returns the originally stored invite; no same-call fresh-invite exchange is present in the inspected queue path. | FAIL — SOURCE |
| H-05 | Queue and delivery coordinator currently cap the pending record at 30 seconds, not 120 seconds. | FAIL — SOURCE |
| H-06 | The queue invite's equivalence to the browser room/guest-token URL is unproven. | UNKNOWN_NOT_PROVEN |
| H-07 | No source-proven caller-side API was found that rechecks the same pending call and creates a fresh 30-second a05 browser invite for that same authorized call context. | UNKNOWN_NOT_PROVEN |
| H-08 | Exact live Worker endpoint/configuration, signing-key match, and stored relationship transcript origins are not independently verified. | UNKNOWN_NOT_PROVEN |
| H-09 | Browser identity proof and Android installation proof have not been joined into one reviewed recipient handoff. | UNKNOWN_NOT_PROVEN |
| H-10 | Locked-screen physical ringtone, Answer/Reject, and two-phone media handoff remain unverified. | UNKNOWN_NOT_PROVEN — PHYSICAL DEVICES |

## 5. Required target protocol (gated; not implemented)

The following is a set of required properties, not permission to invent endpoints or implement them. Every step remains blocked until the prerequisites in section 7 are proven.

### Phase A — one caller-authorized pending call

1. The caller uses the existing a05 call action and explicit consent flow.
2. Exactly one canonical `callId`, nonce, caller identity, recipient identity, relationship, mode and origin are bound to the request.
3. The existing caller signing authority and Registry remain authoritative. Android, FCM, and the queue must not mint or replace the caller's signed invitation.
4. The server validates the active relationship, caller signature, recipient installation enrollment/binding, exact origin and replay state before creating a pending record.
5. The pending record may live for at most 120 seconds, independently of any individual browser invite's 30-second lifetime.

### Phase B — native wake and Answer claim

1. FCM remains data-only and contains only the signed opaque wake fields already specified by the Android wake contract. It must not contain an invite URL, room ID, guest token, SDP, ICE, or reusable capability.
2. Android verifies the wake signature, exact field set, call ID, nonce and expiry before displaying an actionable call.
3. Native Answer performs a one-use, device-authenticated claim bound to the same call ID, nonce, recipient identity and installation.
4. The claim must be idempotent only for the same authorized operation and must reject replay, a different device, a terminal call, or an expired pending record.
5. The claimed invite/capability must not be persisted in SharedPreferences, files, logs, analytics, clipboard, notification extras, or crash reports. Clear transient state after handoff or failure.

### Phase C — browser identity and one-time exchange

1. Android may open only the independently verified exact HTTPS a05 origin and exact page path. No guessed host, redirect, custom scheme, broad intent filter or CORS exception is allowed.
2. Android must not place the signed invite, room capability, guest token, or reusable invite URL in an Intent extra or browser URL.
3. A one-time exchange mechanism must prove possession of the enrolled recipient browser identity and bind it to the Android-claimed call tuple. A device-installation proof alone is not automatically equivalent to the browser's saved-friend identity proof.
4. Any browser-visible bootstrap value must be opaque, short-lived, one-use, audience-bound, and non-authoritative by itself. It must not expose the invite. Its transport, fragment/history handling, referrer policy, redirect policy, logging exclusions, replay handling and process-restoration behavior require a separate threat review before implementation.
5. The browser exchange must be authenticated with the existing recipient identity and must be bound to the same `callId`, nonce, caller/recipient fingerprints, relationship, mode, origin and pending expiry.
6. Do not add a WebView JavaScript bridge or a second WebRTC engine.

### Phase D — caller-side fresh 30-second invite

1. The exchange must ask the already-authorized caller-side a05 controller to revalidate that the original caller is still authorized and that the same pending call has not been cancelled, rejected, claimed elsewhere or expired.
2. Only the existing caller-side signing path may issue the fresh browser invitation. It must be for the same call context and must have a maximum 30-second expiry.
3. If the caller is offline, has closed the call, cannot prove possession of the expected signing identity, or cannot reauthorize the same call, the handoff fails closed. Never reuse the expired queue invite as a fallback.
4. The returned browser URL must be proven to be the exact existing a05 room/guest-token invitation format, signed by the existing caller authority and accepted by the exact origin/path parser. No client-supplied relationship ID or call ID is trusted without server-side binding.
5. The PR #352 page currently parses the invitation at startup. A post-load handoff adapter is not present. Any integration must either use a reviewed exact startup navigation to the existing parser or add a narrowly scoped, separately reviewed adapter; do not assume the preserved baseline API exists on the PR branch.
6. The browser must show the existing incoming-call UI. The user must tap its existing Accept control. Only then may the existing WebRTC engine proceed with signature/fingerprint checks and normal OS media permission prompts.

### Phase E — terminal events and offline behavior

- Reject, caller cancellation, claim failure, pending expiry, invite expiry, identity mismatch, replay, or handoff failure must invalidate the same call tuple and stop native ringing.
- Duplicate FCM messages and duplicate Answer intents must not create duplicate browser sessions or media calls.
- The 120-second pending timer and each 30-second invite timer are separate. Refresh never resets the 120-second pending deadline.
- A missed call is recorded once and is retrievable after reconnect through the existing authenticated missed-call synchronization design. A missed-call notification is not proof of a delivered or accepted call.
- No success UI may say “connected” until the existing WebRTC engine confirms the real peer connection and media path.

## 6. Origin and relationship compatibility gate

The inspected PR #352 docs record that the browser signaling gateway and Friendship Registry source configurations use `PUBLIC_ORIGIN=https://coma39658-ctrl.github.io`. The known Render preview origin is not compatible with those inspected exact-origin checks. The GitHub Pages origin aligns with the source configuration, but this does not prove:

- the exact live deployed Worker endpoints and their current bindings/variables;
- that the wake-signing public-key pin matches the live private signing key;
- that every stored saved-friend relationship transcript was created for the Pages origin;
- that pre-existing Render-origin relationships can authorize calls from the Pages origin.

Do not change shared `PUBLIC_ORIGIN`, broaden CORS, rewrite stored relationship records, rotate/create a Root key, or pin an unverified key to make this flow pass. New Pages-origin relationships and older Render-origin relationships require separate read-only authorization checks.

## 7. Blocking prerequisites before any runtime implementation

All items below must be individually evidenced and reviewed:

1. **Caller controller:** identify the exact existing a05 caller-side function and prove it can reauthorize and sign a fresh 30-second browser invitation for the same pending call without a second call ID or second consent event.
2. **Protocol equivalence:** document and test whether the queue's stored signed invite is an authorization envelope, a browser URL, or another object. Do not assume the formats are interchangeable.
3. **120s/30s separation:** update the design of queue/coordinator state so the pending call can remain pending for up to 120 seconds while each browser invite remains valid for no more than 30 seconds. The current 30-second queue source does not meet this requirement.
4. **One-time exchange:** specify the authenticated server-side exchange and browser proof-of-possession using exact existing identities. Define single-use, idempotency, expiry, cancellation, replay, and no-store/no-log behavior. Endpoint names and schemas remain unspecified until reviewed; do not invent them in code.
5. **Android/browser transport:** prove the selected handoff transport can reach the exact browser page without persisting or leaking the invite capability. Review browser history, referrer, redirects, tab restore, process death, and user cancellation.
6. **Exact origin:** independently verify live Worker endpoint identity/configuration and current relationship transcript compatibility for both new and pre-existing saved friends.
7. **Page adapter:** resolve the PR-branch startup-parser limitation without assuming the baseline's public API exists in this branch and without auto-accepting.
8. **Lifecycle:** prove Reject, caller cancellation, pending expiry, invite expiry, recipient offline/reconnect, duplicate FCM, duplicate Answer, and concurrent-device claims.
9. **Regression:** demonstrate that the preserved a05 foreground call, saved-friend trust, block/unblock, existing signaling, and media behavior remain unchanged.
10. **Physical devices:** verify on the user's Android devices with screen locked/off and internet available: selected native Android ringtone through speaker; lock-screen Answer/Reject; caller cancellation; expiry; stop conditions; explicit browser Accept; clear two-way WebRTC audio; and no duplicate call/ring. Repeat after reconnect for missed-call behavior.

## 8. Required test matrix

| Test | Expected result |
|---|---|
| Valid wake, pending <=120s, valid caller available | One native incoming call; Answer can proceed to authenticated exchange |
| Pending >120s | Reject; stop ringtone; record missed/expired |
| Invite >30s old | Reject that invite; request fresh invite only from same authorized caller path |
| Caller cancelled before Answer | Reject claim/exchange; stop ringtone |
| Caller unavailable during refresh | Fail closed; no stale invite fallback |
| Wrong browser identity or installation | Reject; no invite disclosed |
| Wrong origin, host, port, path or redirect | Reject before capability handoff |
| Repeated FCM / Answer / exchange | At most one claim and one browser handoff |
| Browser page opened but user does not tap Accept | No microphone/camera activation and no media connection |
| Existing a05 foreground regression | Existing behavior unchanged |
| Locked-screen physical two-phone test | Actual native ringtone and verified two-way WebRTC, separately recorded |

## 9. Evidence labels and current disposition

- **SOURCE — FAIL:** Android Answer persistence and inactive MainActivity handoff; no exact HTTPS intent filter.
- **SOURCE — FAIL:** queue pending lifetime is 30 seconds and claim returns the stored invite.
- **SOURCE — FAIL:** PR #352 page has no public post-load invite API; it uses startup fragment parsing.
- **UNKNOWN_NOT_PROVEN:** same-call caller-side fresh invite issuance; queue invite/browser URL equivalence; live endpoint/key/relationship origin compatibility; browser-to-Android identity join.
- **ANDROID DEVICE — UNKNOWN_NOT_PROVEN:** lock-screen native ringtone, Answer/Reject behavior and transient handoff.
- **PHYSICAL TWO-PHONE — UNKNOWN_NOT_PROVEN:** actual end-to-end WebRTC audio after locked-screen Answer.

**Decision:** IMPLEMENT NOW — none.  
**Decision:** KEEP — a05 baseline and existing foreground flow unchanged.  
**Decision:** DEFER — Android receiver/Activity/Manifest, queue/coordinator, Worker, browser adapter and runtime changes until every blocking prerequisite in section 7 is proven.  
**Decision:** REJECT — direct forwarding of the queue invite into the a05 room parser; persisting the invite in Android preferences; stale-invite fallback; duplicate invite creation; auto-accept; broad CORS/origin changes; and claims of device success based on CI alone.

## 10. Change boundary

This contract is documentation only. It does not implement or authorize any endpoint, Android code, Manifest filter, Worker route, database migration, key/secret/configuration change, deployment, merge, or physical-device installation. PR #352 remains Draft until separately reviewed and explicitly approved.

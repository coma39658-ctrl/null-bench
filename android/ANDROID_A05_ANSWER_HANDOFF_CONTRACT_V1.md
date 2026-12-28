# E-ZERO Android Answer-to-a05 WebRTC Handoff Contract V1

Status: **DRAFT DESIGN / SOURCE-LEVEL CONTRACT ONLY. Not implemented, not deployed, and not phone-verified.**

## Scope

Connect the existing Android locked-screen Answer action to the existing a05 saved-friend WebRTC page. This contract does not create a new signaling protocol, WebRTC engine, QR flow, identity store, or trust model.

Preserve the a05 baseline and foreground calling behavior. No STUN/TURN changes, no broad CORS changes, no production deployment, and no changes to the existing a05 page until this contract and its tests are reviewed.

## Verified current source facts

- Android `CallActionReceiver` obtains a one-use invite from `AndroidCallQueueClientV1.actOnIncomingCall(..., accept=true)`.
- It currently writes the returned invite into `SharedPreferences` under `claimed_invite_<callId>`, then starts `MainActivity` with the invite as an extra.
- `MainActivity.showPendingCall()` currently reports that WebRTC handoff is not enabled. It does not call the browser media API.
- The exact a05 baseline HTML loads `js/ezero_trusted_stage_signaling_v0_1.js`. In the inspected source, that script does **not** export `window.EZERO_AUTO_CALL`, `openInvite(link)`, `.accept()`, or `.decline()` as a public browser API. Instead, it parses an incoming invitation during page startup from `location.href`, validates the current origin/path and `#room=<32-character-room>.<43-character-guest-token>` fragment plus `mode=audio|video`, strips the room fragment from browser history, and reveals the existing incoming-call panel. Its internal `accept()` function is wired only to the existing `ezeroAutoAccept` button. Therefore the supported candidate handoff is to open the original, validated invitation URL with Android `ACTION_VIEW`; the browser then performs its existing startup parsing and the user separately taps the existing Accept button. Do not call or document a nonexistent JavaScript API. The a05 media engine remains authoritative for saved-friend identity, block state, signed call challenge, and media permissions.
- The Android wake verifier uses `BuildConfig.CALL_WAKE_PUBLIC_KEY_SPKI_BASE64`; an empty pin must fail closed.
- The Android call gateway endpoint is independently configured. Firebase client configuration alone does not configure the gateway or wake-signing public key.

## Required end-to-end flow

1. **Wake verification:** FCM is data-only. Verify the signed wake against the independently reviewed staging public-key pin, validate the exact schema, mode, nonce, call ID, and expiry (maximum 120 seconds). Missing/invalid key, signature, or fields means no actionable call.
2. **Visible controls before sound:** Post the incoming CallStyle notification with Answer/Reject controls. Start native ringtone only after the notification is successfully posted. If actionable controls cannot be posted, do not play an audio-only ringtone.
3. **Answer action:** Re-check the wake signature and expiry at the action boundary. Submit the authenticated one-use claim to the private queue. Require the server-confirmed `CLAIMED` result and matching call ID.
4. **Transient handoff:** Do not write the claimed invite, room capability, guest token, or reusable invite URL to SharedPreferences, files, logs, analytics, clipboard, or notification extras. Keep it only in the immediate in-process handoff/Intent data required to open the exact a05 HTTPS page. Never place it in FCM.
5. **Exact a05 destination:** Accept only the explicitly configured staging origin and exact existing a05 page path. Reject any other scheme, host, port, path, user-info, redirect, or unexpected URL form. Do not reconstruct or rewrite the signed invitation. Do not broaden CORS.
6. **Existing browser path:** Open the original invite URL through Android `ACTION_VIEW` in the system browser, without reconstructing or modifying it. The existing a05 startup parser validates `location.href` against the current page's exact origin and path, accepts only the `#room=<32-character-room>.<43-character-guest-token>` fragment and `mode=audio|video`, then removes the fragment from browser history and displays the existing incoming-call panel. No public `openInvite(link)` API exists in the inspected source; do not invoke page JavaScript. Android opens the original URL through `ACTION_VIEW`, and the page startup parser handles it. No WebView JavaScript bridge and no second peer engine.
7. **User consent:** Opening the invite is not permission to activate microphone/camera. The existing a05 incoming panel's explicit Accept button invokes `.accept()`; preserve that user action and the existing browser/OS media permission flow. Do not auto-accept merely because Android Answer was tapped.
8. **Terminal states:** Reject, caller cancel, claim failure, expired invite, or expiry must stop ringtone and invalidate/consume the one-use claim. A failed handoff must show a truthful failure state; never display “connected” without the existing WebRTC engine confirming it.
9. **Replay and cleanup:** A claim can be consumed once only. Repeated Answer intents, duplicate FCM messages, process recreation, and stale intents must not reopen or reuse the invite. Clear transient data after browser handoff or failure.
10. **Offline recipient:** Offline missed-call delivery remains a separate authenticated sync path. Do not treat a queued record or FCM provider acceptance as proof of device delivery or ringing.

## Security constraints

- FCM contains only the signed opaque wake fields: `wake_v`, `call_id`, `mode`, `expires_at`, `nonce`, `server_sig`.
- Never put room ID, guest token, SDP, ICE, caller-signed invite, FCM token, private key, or reusable invite URL in FCM.
- Do not persist the claimed invite in Android preferences. The current `claimed_invite_<callId>` persistence must be removed before integration.
- Do not trust caller-supplied relationship IDs or installation IDs.
- Do not accept arbitrary external URLs or redirect destinations from the queue response.
- The browser saved-friend engine remains responsible for verifying the existing invitation, peer identity, block state, signed signaling challenge, and media consent.
- Do not export, replace, or merge Android Keystore or browser IndexedDB identity keys.

## Required tests before implementation can be considered

### Android unit / instrumentation tests
- Missing or malformed wake signature fails closed.
- Wrong call ID, modified mode, modified expiry, expired wake, and expiry beyond 120 seconds are rejected.
- Answer requires a confirmed one-use claim matching the wake call ID.
- Reject never opens the browser.
- Duplicate Answer and stale intents cannot claim or open twice.
- Claimed invite is not written to SharedPreferences, files, logs, analytics, or clipboard.
- Queue response with wrong scheme, host, port, path, user-info, redirect, or malformed invite is rejected.
- Valid invite opens only the exact staging a05 page.
- Caller cancel and expiry stop ringtone and prevent subsequent handoff.
- Missing gateway endpoint or missing pinned public key fails closed.

### Browser contract tests
- Exact valid staging invite URL opened through the system browser is parsed on page startup and reveals the existing incoming-call panel.
- No test or caller assumes a public `EZERO_AUTO_CALL.openInvite/accept/decline` API unless a separately reviewed implementation adds and exports one.
- Wrong origin/path, malformed fragment, wrong mode, expired invite, and replay are rejected.
- `.accept()` is not invoked until explicit user consent and required media permission.
- Existing saved-friend identity, block, signed challenge, and WebRTC checks remain in the path.
- No new peer connection/signaling implementation is introduced.

### End-to-end evidence gates
- CI/source tests are not evidence of FCM delivery, Android lock-screen display, audible ringtone, or WebRTC.
- A staging build must use the exact `com.ezero.connect` package and independently verified public-key pin.
- Two physical Android devices must verify screen-off/locked incoming ring, native selected ringtone through speaker, Answer, Reject, caller cancel, expiry, and clear two-way WebRTC audio.
- Record each result separately as source, CI, Worker, Render, or physical-device evidence. Do not report PASS until the corresponding layer is actually observed.

## Implementation boundary

This document is an acceptance contract only. It does not change Kotlin, Gradle, Firebase, Worker routes, secrets, Render, Cloudflare, a05 HTML, QR, STUN, or production settings. Implementation requires a separate reviewed change after the contract is approved.

## Read-only origin and configuration audit (2026-12-28)

The following are source/config findings from the staging candidate branch, not live Cloudflare dashboard observations:

- The preserved a05 HTML uses a relative invitation URL and the browser's current `location.origin`. If that HTML is opened at the known Render preview URL, the invitation origin is the Render origin.
- `signaling/cloudflare/wrangler.jsonc` sets the browser signaling Worker's `PUBLIC_ORIGIN` to `https://coma39658-ctrl.github.io`. The same variable protects both the existing WebSocket path and the new `/v1/calls/pending` route in `src/worker.js`.
- `call_pending_caller_gateway_v1.js` compares the browser request's exact Origin to `env.PUBLIC_ORIGIN`, and validates the signed invite's `payload.origin` against that same value.
- The Friendship Registry `wrangler.jsonc` also sets `PUBLIC_ORIGIN` to `https://coma39658-ctrl.github.io`. Its public `/v1/authorize-call` route rejects a request unless its Origin matches that value, overwrites `expectedOrigin` with that configured value, and the relationship authorization code requires the stored relationship transcript origin and signed invite origin to match it.
- Therefore changing only the browser gateway's allow-origin value to Render would not solve the full chain: the Registry and existing relationship transcript/invite origin checks would still reject a Render-origin call. Changing the shared `PUBLIC_ORIGIN` in-place could also affect existing GitHub Pages WebSocket and saved-friend behavior.
- The Android QA workflow requires the enrollment and recipient call gateway endpoints to be HTTPS `.workers.dev` origins and checks the public-key pin's syntax/curve. Those CI checks do not prove that the endpoint is the correct live Worker, that the public pin matches the private signing key, or that the required Worker secrets and service bindings are configured.
- The recipient gateway's Wrangler config declares an empty public wake-key variable by default. The Android wake verifier also fails closed when its BuildConfig pin is empty. Actual matching configured values remain unverified from source alone.

### Gate result

**FAIL — source configuration compatibility is not established for the known Render-hosted a05 origin.**

**UNKNOWN_NOT_PROVEN — live deployed Worker variables, secret values, endpoint URLs, signing-key fingerprint match, and currently stored relationship transcript origins.**

Do not change the shared `PUBLIC_ORIGIN`, broaden CORS, alter existing saved-friend records, or pin any guessed public key. A safe implementation needs an explicitly designed, isolated origin/relationship migration or a separately approved exact-origin staging path, with tests proving the existing foreground WebSocket and friendship behavior remain intact. This must be designed before Android handoff code is changed.


## Android implementation audit (2026-12-28)

Read-only inspection of the Android source on this branch confirms the handoff is not implemented:

- `CallActionReceiver.onReceive()` validates the wake-data key set and call ID, then calls `AndroidCallQueueClientV1.actOnIncomingCall(..., accepted=true)`. On success it writes the returned invite to `SharedPreferences` as `claimed_invite_<callId>`, and starts the app's own `MainActivity` with an internal ACCEPT action and the invite extra.
- This is not an Android `ACTION_VIEW` launch. The invite is persisted beyond the immediate handoff, contrary to the transient-capability rule above.
- `MainActivity.showPendingCall()` only displays the message that WebRTC handoff is not enabled. It does not open a browser URL or hand off to the a05 page.
- `AndroidManifest.xml` declares only the launcher intent filter for `MainActivity`; there is no HTTPS `VIEW` + `BROWSABLE` filter for the exact a05 host/path.
- The current receiver therefore proves queue claim + internal app navigation only. It does not prove browser navigation, a05 invite parsing, Answer-to-WebRTC, or a live call.

### Safe next implementation gate

Do not add an exported URL handler, change the receiver, or remove the existing persistence until the exact approved live a05 origin and page path are established. The known Render origin is incompatible with the current Registry and gateway `PUBLIC_ORIGIN` configuration; the GitHub Pages publication and exact served assets remain unverified. Adding a guessed host/path filter could expose the one-use invite capability to an unintended app or send it to a page that cannot authenticate the relationship.

Once the live destination is independently verified, implement only a strict allowlisted HTTPS handoff: validate scheme/host/port/path/query/fragment and expiry before dispatch; keep the one-use invite only in transient in-process handoff state; open the original URL with `ACTION_VIEW`; require the existing browser Accept gesture; and clear transient state on success, failure, expiry, or cancellation. Do not persist the invite, place it in FCM, log it, reconstruct it, broaden CORS, or introduce a WebView bridge/second WebRTC engine.

**Current result:** FAIL — Android source handoff absent. **Blocked dependency:** exact live a05 origin/path and same-origin authorization compatibility are not yet proven. No Android code, manifest, deployment, or baseline behavior was changed by this audit.


## GitHub Pages release-pipeline audit (2026-12-28)

Read-only inspection of the current `main` tree and this PR branch found:

- The repository contains `.github/workflows/ezero-public-pages-only-deploy-20261217.yml`. It is **manual-only** (`workflow_dispatch`); it is not an automatic push/merge deployment.
- The workflow's build and preflight steps invoke `scripts/build_ezero_public_pages_release_20261217.py`.
- That exact builder path is absent from the recursive Git tree of both the inspected `main` commit (`24c609c1e92e844e3ef76e8bc0913bb24b8108fb`) and this PR branch at `7252c557976bfccc5df329607c817ffc5a6fcd48`.
- The workflow's final verification step would fetch the deployed page and require markers for the two named public-pages Workers. This is a useful deployment-time check, but no successful run/deployment result or deployment URL was available in this read-only audit.
- The repository HTML and JS source being present in GitHub does not prove that the public Pages host currently serves those bytes. External live fetch attempts were inaccessible from the available read-only inspection paths; this is not evidence that the website is down.

### Gate result

**FAIL — reproducible Pages deployment from the inspected current source:** the manual workflow references a builder file absent from both inspected trees. Do not trigger this workflow or attempt a deployment as a workaround.

**UNKNOWN_NOT_PROVEN — current published Pages HTML/JS hashes, redirect/effective URL, active Pages deployment commit, and live Worker endpoints.**

### Safe resolution

First recover or identify the exact reviewed builder script and verify its output manifest against the a05 baseline and required assets. Then validate the workflow on a non-deploying/preflight path. Only after source/artifact review and explicit approval should a Pages deployment be considered. Do not create a substitute builder, change Pages settings, publish, or modify the a05 page during this audit.

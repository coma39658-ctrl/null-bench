# E-ZERO Android Answer-to-a05 WebRTC Handoff Contract V1

Status: **DRAFT DESIGN / SOURCE-LEVEL CONTRACT ONLY. Not implemented, not deployed, and not phone-verified.**

## Scope

Connect the existing Android locked-screen Answer action to the existing a05 saved-friend WebRTC page. This contract does not create a new signaling protocol, WebRTC engine, QR flow, identity store, or trust model.

Preserve the a05 baseline and foreground calling behavior. No STUN/TURN changes, no broad CORS changes, no production deployment, and no changes to the existing a05 page until this contract and its tests are reviewed.

## Verified current source facts

- Android `CallActionReceiver` obtains a one-use invite from `AndroidCallQueueClientV1.actOnIncomingCall(..., accept=true)`.
- It currently writes the returned invite into `SharedPreferences` under `claimed_invite_<callId>`, then starts `MainActivity` with the invite as an extra.
- `MainActivity.showPendingCall()` currently reports that WebRTC handoff is not enabled. It does not call the browser media API.
- The preserved a05 baseline branch (`ezero-recovery-a05c500-20261218`; baseline signaling script SHA `6ea9e56c7fa4fa5fa66973695c72eca1e23b3d98`) exports `window.EZERO_AUTO_CALL`, including `openInvite(link)`, `accept`, and `decline`. `openInvite(link)` validates and consumes an already-existing invitation URL; it does **not** create or refresh an invite.
- PR #352 uses a different signaling-script version (SHA `c055631ec8d3720e31826d49f212cb63735f5a75`). Its page loads that script and the existing foreground-friend client/controls, but does not load `js/ezero_connect_media_v1.js` or `js/ezero_call_delivery_client_v1.js`. This PR-branch script parses `location.hash` during startup, reveals the incoming panel, and wires its internal accept handler to the existing `ezeroAutoAccept` button. It does **not** export `window.EZERO_AUTO_CALL` or `openInvite(link)`. Keep these branch-specific facts separate: the baseline API exists on the preserved baseline, while the PR #352 page currently relies on startup URL parsing. Neither API creates a fresh invite for an Android Answer handoff. The candidate handoff must preserve explicit browser Accept and existing media/identity checks.
- The Android wake verifier uses `BuildConfig.CALL_WAKE_PUBLIC_KEY_SPKI_BASE64`; an empty pin must fail closed.
- The Android call gateway endpoint is independently configured. Firebase client configuration alone does not configure the gateway or wake-signing public key.

## Required end-to-end flow

1. **Wake verification:** FCM is data-only. Verify the signed wake against the independently reviewed staging public-key pin, validate the exact schema, mode, nonce, call ID, and expiry (maximum 120 seconds). Missing/invalid key, signature, or fields means no actionable call.
2. **Visible controls before sound:** Post the incoming CallStyle notification with Answer/Reject controls. Start native ringtone only after the notification is successfully posted. If actionable controls cannot be posted, do not play an audio-only ringtone.
3. **Answer action:** Re-check the wake signature and expiry at the action boundary. Submit the authenticated one-use claim to the private queue. Require the server-confirmed `CLAIMED` result and matching call ID.
4. **Transient handoff:** Do not write the claimed invite, room capability, guest token, or reusable invite URL to SharedPreferences, files, logs, analytics, clipboard, or notification extras. Keep it only in the immediate in-process handoff/Intent data required to open the exact a05 HTTPS page. Never place it in FCM.
5. **Exact a05 destination:** Accept only the explicitly configured staging origin and exact existing a05 page path. Reject any other scheme, host, port, path, user-info, redirect, or unexpected URL form. Do not reconstruct or rewrite the signed invitation. Do not broaden CORS.
6. **Existing browser path:** Open the original invite URL through Android `ACTION_VIEW` in the system browser, without reconstructing or modifying it. The existing a05 startup parser validates `location.href` against the current page's exact origin and path, accepts only the `#room=<32-character-room>.<43-character-guest-token>` fragment and `mode=audio|video`, then removes the fragment from browser history and displays the existing incoming-call panel. No public `openInvite(link)` API exists in the PR #352 branch's signaling script; do not invoke that branch's page JavaScript through a presumed export. The preserved a05 baseline does export `openInvite(link)`, but that function only consumes an existing invite and does not create or refresh one. Android opens the original URL through `ACTION_VIEW`, and the page startup parser handles it. No WebView JavaScript bridge and no second peer engine.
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

Do not add an exported URL handler, change the receiver, or remove the existing persistence until the exact approved live a05 origin and page path are established. The known Render origin remains incompatible with the current Registry and gateway `PUBLIC_ORIGIN` configuration. A later isolated GitHub Pages release has now completed successfully (manual workflow run #9), and the user has opened the published a05 page at `https://coma39658-ctrl.github.io/null-bench/ezero_trusted_friends_staging_20261106.html`. The Pages origin `https://coma39658-ctrl.github.io` matches the `PUBLIC_ORIGIN` value in the inspected public Worker Wrangler configurations. However, this does not yet prove live Worker endpoint identity/configuration, signing-key match, or that existing saved-friend relationship transcripts were created for this origin. Adding a guessed host/path filter could expose the one-use invite capability to an unintended app or send it to a page whose relationship authorization is incompatible.

Once the live destination is independently verified, implement only a strict allowlisted HTTPS handoff: validate scheme/host/port/path/query/fragment and expiry before dispatch; keep the one-use invite only in transient in-process handoff state; open the original URL with `ACTION_VIEW`; require the existing browser Accept gesture; and clear transient state on success, failure, expiry, or cancellation. Do not persist the invite, place it in FCM, log it, reconstruct it, broaden CORS, or introduce a WebView bridge/second WebRTC engine.

**Current result:** FAIL — Android source handoff absent. **Blocked dependency:** exact live a05 origin/path and same-origin authorization compatibility are not yet proven. No Android code, manifest, deployment, or baseline behavior was changed by this audit.


## GitHub Pages release-pipeline audit (updated 2026-12-30)

This section supersedes the earlier 2026-12-28 release-pipeline finding. The earlier audit correctly identified a missing builder in the inspected trees at that time, but that blocker was subsequently resolved through the isolated release branch and a successful manual release run.

### Verified release evidence

- Dedicated release branch: `ezero-public-release-a05c50053189-20261217`.
- Reviewed builder: `scripts/build_ezero_public_pages_release_20261217.py`, commit `8eb30f159aa8e872d4a88bc028b3a590af5ce015`.
- The builder creates the minimal GitHub Pages artifact while preserving the a05 baseline reference `a05c500531893b5f1b1d94ba4a81d397d0a29742`; it does not change the a05 source baseline.
- Manual workflow: `.github/workflows/ezero-public-pages-workers-manual-deploy-20261217.yml`. It selects the explicit release branch for the release build and deploys the two isolated public-pages Workers before publishing GitHub Pages.
- GitHub Actions manual workflow run #9 completed with overall **Success** on 2026-12-30. The user-provided run page showed the `github-pages` artifact (275 KB; SHA-256 `70bf2cfb2e87ae26d7b618d09693370c141aacd10f570c744c678797289fa4ab`) and four Node.js 20 deprecation warnings. The warnings were not reported as job failures.
- The user opened the published a05 page at `https://coma39658-ctrl.github.io/null-bench/ezero_trusted_friends_staging_20261106.html` and supplied its visible page content. This verifies page serving/display at the user-observed layer; it is not a physical-device call test.
- The release workflow includes Worker health/origin and synthetic lifecycle/relay checks. These are CI/Worker smoke evidence only, not proof of live Android FCM delivery, lock-screen ringtone, or WebRTC between phones.

### Gate result

**PASS — CI workflow:** manual release run #9 completed successfully, according to the run result supplied by the user.

**PASS — user-observed Pages serving:** the published a05 page opened and rendered for the user at the URL above.

**PARTIAL — release artifact:** the workflow produced the GitHub Pages artifact and recorded its digest. This is not a separate independent byte-for-byte comparison of every served asset against the source branch.

**UNKNOWN_NOT_PROVEN — physical devices:** fresh two-phone foreground call retest on the newly published Pages origin, locked-screen FCM delivery, native ringtone, Answer/Reject handoff, and two-way WebRTC remain unverified.

**UNKNOWN_NOT_PROVEN — live configuration:** exact deployed Worker endpoint identity, live variables/secrets/bindings, wake-signing private/public key match, and existing saved-friend transcript origins have not been independently verified from the successful workflow summary or the user's page view.

### Origin compatibility interpretation

- The known Render-hosted preview origin is still rejected by the currently inspected Registry and gateway configuration that expects `https://coma39658-ctrl.github.io`. Do not change shared `PUBLIC_ORIGIN` or broaden CORS to accommodate Render.
- The newly published GitHub Pages origin matches the `PUBLIC_ORIGIN` value declared in the inspected public Worker Wrangler configurations. This is a source/config alignment, not proof that every live Worker is correctly configured or that older saved-friend relationship transcripts are compatible with the Pages origin.
- A newly created relationship on the Pages origin and a pre-existing relationship created on the Render origin must not be treated as equivalent without explicit transcript/origin compatibility tests.

### Safe next gate

Keep this PR as a documentation/contract change. Before Android handoff implementation, perform read-only verification of the exact published page path and the isolated Worker endpoint/configuration, then test new and pre-existing saved-friend authorization separately. Preserve the existing foreground WebSocket and friendship behavior. Do not change shared origins, saved-friend records, keys, Android runtime code, or production settings as part of this documentation correction.

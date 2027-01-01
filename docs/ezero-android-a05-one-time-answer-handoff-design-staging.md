# E-ZERO Android Answer → frozen a05 compatibility contract

Status: STAGING DESIGN + STATIC CONTRACT TESTS / NO RUNTIME IMPLEMENTATION / NOT DEPLOYED  
Baseline: `a05c500531893b5f1b1d94ba4a81d397d0a29742`  
Previous design branch parent: `80dd06118d8e625e585febe3d45fb736fb5dbbc9`

## 1. Corrected facts verified in the frozen a05 source

- Canonical page URL recorded in the frozen HTML `og:url` is `https://coma39658-ctrl.github.io/null-bench/ezero_trusted_friends_staging_20261106.html`.
- The HTML loads `./js/ezero_trusted_stage_signaling_v0_1.js?v=20261201wsdiag2`.
- That signaling script defines `window.EZERO_AUTO_CALL` with `openInvite(link)`, `accept`, and `decline`.
- `openInvite(link)` calls the existing `invitation(link, false)` parser. It returns false if there is already an active/connected call or if the URL is not accepted by that parser.
- The parser requires the same page origin and exact pathname as the current page, and a URL fragment matching `#room=<32 URL-safe characters>.<43 URL-safe characters>`. Optional `mode` must be `audio` or `video`; default is `audio`.
- The frozen page does **not** load a `ezero_connect_saved_calls_v1.js` module.
- No `EZERO_CONNECT_SAVED_CALLS.verifyIncomingCallInvite` API is present in the frozen page bundle. The earlier design incorrectly described it as existing; that statement is withdrawn.
- The frozen page does not expose a verified API that converts an `EZERO-CALL1.` saved-friend authorization code into the existing room invitation. The accepted-call object and trust-validation contract remain UNKNOWN and must be inspected in the actual source that implements them before runtime work.

## 2. Non-negotiable compatibility boundary

`EZERO-CALL1.` is not a legacy room URL. It must never be passed directly to `EZERO_AUTO_CALL.openInvite()`. The current `openInvite` accepts only the exact-origin/exact-path room URL described above. Passing the signed authorization code is expected to return false; it is not a call handoff.

The frozen baseline's existing room invitation path is preserved. This document does not claim that the authorization-code verifier, accepted-call context, or room-creation adapter already exists.

## 3. Future handoff requirements (not implemented)

A future, separately authorized adapter must establish from source before implementation:

1. The exact signed `EZERO-CALL1.` envelope schema, signature algorithm/key source, expiry, call ID, nonce, mode, caller and recipient identity bindings.
2. The authoritative saved-friend relationship and block/revocation checks, including how the a05 device identity is loaded and compared.
3. The exact accepted-call context and the existing a05 room-invite creation/receiver contract. Do not invent a method name or object shape.
4. A one-use, short-lived, Keystore-protected native handoff record, atomically consumed only by the exact allowlisted page origin and main frame.
5. Fail-closed cleanup on Reject, Cancel, expiry, mismatch, replay, page crash, WebView failure, or WebRTC signaling failure. A new call must use new call ID/nonce.
6. No invite, reusable room token, FCM token, installation proof, SDP, ICE, or secret in URL query/fragment, logs, clipboard, ordinary preferences, notifications, or external intents.

## 4. Scope boundary

No Android runtime, a05 HTML/JavaScript, Worker, Queue schema, Durable Object, FCM, Cloudflare, Render, secrets, environment, deployment, merge, production, QR, STUN, or WebRTC engine changes are included in this staging-only contract correction and test harness.

## 5. Test evidence boundary

The accompanying Node.js tests are executable static compatibility/guard tests against the frozen a05 source files. They verify the page URL, script inclusion, and legacy room-URL parser boundary, including rejection of an `EZERO-CALL1.` value by the legacy URL format.

They do **not** verify a future signed-call verifier, native one-use storage, Android WebMessage origin checks, Queue claims, actual WebRTC handoff, ringing, or physical-device behavior. Those remain unimplemented and unverified.

Current status: corrected source contract + static tests only. Runtime implementation requires a separate narrow approval after the unknown signed-invite and accepted-call contracts are proven from source.

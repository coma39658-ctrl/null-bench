# E-ZERO Experimental Signaling Pilot — Three-Fix Patch Contract V1

**Status:** DESIGN / PATCH CONTRACT ONLY  
**Runtime implementation:** NOT IMPLEMENTED  
**Deployment:** NOT DEPLOYED  
**Physical-device verification:** NOT RUN  
**Baseline protection:** Existing a05 baseline must remain unchanged.

## 1. Purpose and scope

This contract defines a narrowly scoped future patch for three source-level issues identified in the experimental browser signaling pilot:

1. Hash-change navigation/reload can interrupt an in-progress signaling session.
2. Repeated Start actions can overlap while an earlier WebSocket is still CONNECTING, and a stale attempt's failure handler can affect a newer attempt.
3. An accepted incoming invitation remains in the in-memory `incoming` variable after acceptance begins.

This document does not authorize implementation, merge, deployment, or changes to Android, Workers, Registry, FCM, DNS, secrets, keys, or production configuration.

## 2. Source provenance gate — MUST PASS BEFORE IMPLEMENTATION

The review conversation included a longer JavaScript version with a public `window.EZERO_AUTO_CALL` API and a `hashchange` reload handler. The current PR #352 branch file fetched during the audit had a different, shorter source revision (blob SHA `c055631ec8d3720e31826d49f212cb63735f5a75`) and did not contain that public API.

Therefore:

- Do not assume the reviewed pasted source and the current PR #352 branch file are identical.
- Before implementation, pin the exact target branch, commit SHA, and file blob SHA that contain the three reviewed behaviors.
- Re-run the three source audits against that exact target.
- If the target cannot be matched, mark implementation BLOCKED / UNKNOWN; do not port assumptions into another version.
- Do not edit the preserved a05 baseline branch.

## 3. Fix A — Hash-change must not destroy an active call

### Observed risk

The reviewed longer source version handles `hashchange` by checking only whether `EZERO_PEER_PROFILE_TRANSPORT.connected()` is true and otherwise reloading the page. During WebSocket setup or the interval before WebRTC becomes connected, a live signaling attempt may exist even though the peer transport is not yet connected.

### Required behavior

- Treat any current call/signaling attempt as active from the moment its session is created until its controlled terminal cleanup completes.
- A hash change must not reload or discard a session in CONNECTING, OPEN, negotiating, or connected state.
- If navigation/reload is requested while a session is active, preserve the current safe behavior by refusing/defering reload and showing a clear status; do not silently destroy the session.
- Reload may proceed only when there is no active session, no in-progress connection attempt, and no pending incoming invitation that must be preserved.
- Do not add background reconnect, automatic retry, or automatic call acceptance.
- Keep the existing a05 URL/invite format unchanged.

### Acceptance tests

- Hash changes during WebSocket CONNECTING do not reload the page or silently abandon the attempt.
- Hash changes after WebSocket OPEN but before WebRTC connected do not reload the page.
- Hash changes during a connected call do not reload the page.
- After explicit hangup/terminal cleanup, a later hash change may follow the existing navigation behavior.
- No media capture or permission prompt is triggered by a hash change.

## 4. Fix B — Serialize Start attempts and isolate stale callbacks

### Observed risk

The reviewed source's active check treats a session as active only when its WebSocket is OPEN. A session whose WebSocket is still CONNECTING can therefore be replaced by a second Start action. The first attempt's later rejection can run a generic error handler against the newer global session.

### Required behavior

- Add an explicit attempt/session identity and an in-progress guard that covers CONNECTING as well as OPEN.
- A second Start while an attempt is CONNECTING, OPEN, negotiating, or connected must be ignored or safely disabled; it must not replace the active attempt.
- Every asynchronous callback, timeout, close/error handler, and Promise rejection must verify that it still belongs to the current attempt before changing global UI or closing a session.
- A stale attempt may clean up only its own socket and resources. It must never close, reset, or overwrite a newer attempt.
- Terminal cleanup must be idempotent.
- Do not introduce automatic retry or a second invite creator.
- Preserve the existing explicit user-initiated call flow.

### Acceptance tests

- Two rapid Start taps create at most one session and one WebSocket attempt.
- Start during CONNECTING does not close and replace the first attempt.
- If an old attempt rejects after a newer attempt exists, the newer attempt remains intact.
- A stale timeout cannot change the current session's UI or close its socket.
- Explicit hangup releases only the current attempt's resources.
- No additional invite, room, guest token, or call ID is created by a duplicate tap.

## 5. Fix C — Consume accepted incoming invitation exactly once

### Observed risk

The reviewed source's `accept()` copies `incoming.room` and `incoming.guestToken` into the guest session but leaves the global `incoming` reference populated. The incoming panel is hidden, so UI visibility alone does not prove that no stale invitation remains.

### Required behavior

- On Accept, atomically move the current invitation into a local immutable snapshot and clear the global `incoming` reference before starting asynchronous connection work.
- The accepted snapshot may be used only by that one acceptance attempt.
- A failed, expired, declined, or completed attempt must not restore the old invitation to the global pending-invite slot.
- A later invitation must arrive through the normal validated `openInvite` path; it must not inherit fields from the previous invitation.
- Safe-to-reload logic must consider the session, connection-attempt state, and pending incoming invitation state—not only whether the incoming panel is hidden.
- Keep the existing user-visible Accept action and explicit media permission behavior. Accept must not silently auto-capture media.
- Do not claim replay protection at the server level from this client-side cleanup alone; server-side one-time enforcement remains a separate requirement.

### Acceptance tests

- Accept moves the invite into the current attempt and immediately clears the global pending invite.
- A second Accept cannot reuse the same invite.
- A connection failure does not restore the consumed invite.
- Decline clears the pending invite and leaves no accepted snapshot reusable.
- A newly validated invite can be accepted after the previous attempt is terminal.
- Safe-to-reload returns false while a session/attempt or pending invite exists, and true only when all relevant state is empty.
- Tests distinguish local state cleanup from server-side replay prevention.

## 6. Explicit non-goals and protected invariants

- No changes to the a05 baseline, existing working foreground WebRTC path, QR setup, friend records, identity keys, block state, or saved-friend behavior.
- No STUN default, consent wording, server, or ICE configuration changes.
- No TURN/STUN additions or changes to network exposure.
- No new invite protocol, invite creator, room, token, call ID, or signaling endpoint.
- No changes to FCM, Android lock-screen ringtone, CallStyle, Manifest, Worker, Durable Object, Registry, Origin/CORS, signing keys, secrets, Cloudflare, Render, DNS, or deployment.
- No auto-answer, auto-microphone, auto-camera, background retry, or silent navigation.
- Preserve fail-closed behavior and explicit user consent.

## 7. Verification plan and evidence labels

Implementation may be considered only after source provenance gate (Section 2) passes.

Required evidence, in order:

1. **SOURCE:** exact diff confirms only the approved pilot file(s) and narrowly required tests are changed.
2. **UNIT/CONTRACT CI:** all new tests pass, including race, stale-callback, and one-time-consumption cases.
3. **BUILD:** page builds without altering a05 baseline.
4. **STAGING BROWSER:** controlled tests cover navigation, repeated Start, accept failure, decline, and subsequent fresh invite.
5. **PHYSICAL TWO-PHONE:** separately verify foreground audio/video behavior on real phones.

CI/build success is not proof of real WebRTC, locked-screen ringing, or physical two-phone success. Do not mark those PASS without corresponding evidence.

## 8. Decision

**Current decision: DESIGN READY FOR REVIEW; IMPLEMENTATION BLOCKED UNTIL SOURCE PROVENANCE IS PINNED.**

This contract is not permission to implement or deploy. Any later implementation requires a separate, explicit, narrow approval after the exact target source and diff scope are presented.

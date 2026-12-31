# E-ZERO Secure Connect — Engineering Guardrails

Status: proposed engineering policy; effective in the project only after review and merge.
Last reviewed: 2026-12-20.

This document governs E-ZERO Secure Connect work. It does not authorize a production release, merge, deployment, destructive data operation, or infrastructure/security-setting change by itself.

## 1. Product boundary and recovery-first rule

- Keep E-ZERO Secure Connect separate from Null Bench's graph/network analysis and from E-ZERO Meta Theory. Integrate only through explicit, documented APIs when genuinely required.
- Preserve the historically successful two-phone baseline: full commit `a05c500531893b5f1b1d94ba4a81d397d0a29742` (short `a05c50053189`). Treat it as a protected recovery reference, not automatically as the currently deployed version.
- Before changing calling, QR, friends, or UI code, identify the exact current source SHA, deployed Render SHA, relevant Worker version, and PR history.
- Restore core known-good flows before redesign or public/global expansion: permanent friend QR, save friend, friend list, audio/video call, ringing, accept/reject/end, and two-way media.
- No random redesign, unrelated refactor, or replacement of a verified flow without a narrowly scoped reason and regression evidence.

## 2. Evidence and reporting contract

Every report must label results as PASS, FAIL, PARTIAL, or UNKNOWN and identify the evidence layer:
- SOURCE: static code inspection or source-level tests.
- CI: automated tests/workflows.
- WORKER: deployed signaling/inbox behavior and logs.
- RENDER: exact service, deploy ID, branch, and deployed SHA.
- DEVICE: real-device behavior, with device/OS/browser, network, app state, permissions, and test steps.

Never treat a build, green CI, configured setting, HTTP response, or Worker deployment as proof that a real phone rang or WebRTC media connected. A successful call requires real-device evidence of ringing, acceptance, a connected peer connection, and intelligible two-way audio/video as applicable. Keep historical and current SHAs distinct.

## 3. Change-control and recovery

- Begin with read-only investigation and root-cause evidence.
- Make the smallest reversible change that addresses the demonstrated cause.
- Use a dedicated branch and focused PR; state exact base/head SHAs, changed files, risks, tests, and rollback path.
- Run targeted regression tests plus the relevant frozen baseline suite before proposing merge.
- Do not merge, deploy, change Render settings, Worker routes/secrets, DNS, permissions, or production traffic without explicit, specific approval in the active conversation.
- No destructive reset, friend/fingerprint deletion, data migration, or broad storage clearing without explicit scope and backup/restore plan.
- Preserve a05 as a recovery path; never overwrite or delete its source/deployment reference during experiments.
- If a release fails, stop rollout, capture evidence, and roll back to the last verified deployment. Do not hide or relabel failures.

## 4. Calling and delivery architecture

- One user-facing E-ZERO product; platform-specific Android and iOS adapters may exist internally.
- Separate signaling, push delivery, call state, and WebRTC media. Push accepted by a provider is not the same as device delivery; device delivery is not ringing; ringing is not a connected call.
- Use a unique call ID, authenticated caller/callee identity, explicit state transitions, idempotent event handling, expiry/TTL, replay protection, and auditable delivery outcomes.
- Android background/locked-screen calling requires a supported native notification/call integration and user-granted notification permissions; evaluate FCM and Android Telecom/Core-Telecom. iOS requires the appropriate APNs/PushKit and CallKit flow. Verify current platform policies before implementation.
- A fully powered-off or offline phone cannot receive an immediate live call. Do not promise this capability.
- Do not claim background push from a foreground WebSocket. WebSocket signaling alone is not an offline/background incoming-call solution.
- Never change STUN/TURN configuration or introduce IP-exposing behavior without explicit approval and a documented privacy/security assessment.

## 5. Identity, QR, friends, and privacy

- Distinguish permanent friend identity QR from short-lived call/invite QR.
- Authenticate and validate QR payloads; include versioning, expiry where appropriate, signatures or equivalent integrity protection, replay protection, and safe parsing.
- Keep each friend's delete/block/unblock state independent. A blocked identity remains blocked if re-added until explicitly unblocked; deleting one friend must not reset others.
- Share profile/photo/identity details only with clear consent and only to the intended recipient.
- Keep call metadata, audio/video, messages, photos, IP addresses, SDP, and diagnostic data as separate data classes with explicit retention and consent rules.
- Record incoming, outgoing, rejected, missed, failed, and completed calls only when the event is genuinely evidenced. Do not fabricate missed-call records when no reliable incoming-delivery signal exists.
- Document purpose, lawful basis/consent, retention, deletion, access controls, cross-border transfers, incident handling, and applicable Saudi PDPL obligations before public launch. This checklist is not legal certification.

## 6. Permissions and user experience

- Ask only for permissions needed for the selected action, in context, with a plain-language explanation.
- Do not repeatedly prompt after a user has granted permission; check supported permission state where available, but treat the actual platform API result as authoritative.
- Never imply a web page can silently grant Android/iOS camera, microphone, or notification permission.
- Make Urdu, English, and Arabic first-class, including RTL layout; use large touch targets, clear labels, accessible contrast, screen-reader labels, and low-bandwidth behavior.
- Keep core identity/friend information usable offline where safe; queue only appropriate retryable work and reconcile safely after reconnect.
- Do not use a disabled/offline/force-stopped phone as evidence of push failure unless the test conditions are recorded.

## 7. Security and software supply chain

- Apply OWASP MASVS control areas: storage, cryptography, authentication/authorization, network, platform, code, resilience, and privacy.
- Use WebRTC's secure media transport correctly; separately authenticate signaling and bind signaling identities to the intended call participants.
- Keep secrets out of source, logs, client bundles, issues, and chat. Use least-privilege secret storage and rotation.
- Pin GitHub Actions to reviewed full commit SHAs; review third-party actions and dependency changes; use lockfiles and vulnerability scanning.
- Validate inputs, enforce rate limits, prevent replay/abuse, and protect push-subscription endpoints against CSRF/XSRF and unauthorized subscription replacement.
- Do not log tokens, private keys, raw media, or unnecessary personal data.

## 8. Reliability, monitoring, and recovery

- Track call lifecycle events separately: created, push-provider-accepted, device-received (only if confirmed), ringing, accepted/rejected, WebRTC-connected, ended, missed, expired, and failed.
- Monitor latency, traffic, errors, and saturation across app, API, signaling Worker, push provider, and storage.
- Include correlation IDs while avoiding personal data in logs. Make health checks and alert thresholds actionable.
- Define backup/restore, data export/deletion, Worker restart recovery, stale-call expiry, retry/backoff, idempotency, and rollback procedures.
- Scheduled background work tools are not substitutes for real-time incoming-call push.
- Keep a release evidence ledger: source SHA, workflow run, Worker version, Render service/deploy ID, device test record, date, and outcome.

## 9. Test gates

Before any release candidate:
1. Static checks and unit/contract tests pass.
2. QR identity and invite-link regression tests pass.
3. Friend save/list/block/unblock/delete isolation tests pass.
4. Audio/video mode, permissions, accept/reject/end, reconnect, timeout, and duplicate-event tests pass.
5. Background/locked-screen notification tests run on supported physical Android devices; iOS tests run on a physical iPhone when that platform is in scope.
6. Real two-device call proves ringing and two-way media; record limitations and network conditions.
7. Security, privacy, accessibility, localization, and low-bandwidth checks are reviewed.
8. Exact release SHA and rollback target are recorded.

No test gate may be marked PASS without its matching evidence. Use UNKNOWN when a test was not run.

## 10. Roadmap order

1. Protect and re-verify the a05 baseline; diagnose current UI/button regressions read-only.
2. Repair only demonstrated core-flow failures and re-test on two real phones.
3. Map the existing signaling/inbox integration and define the call-state/event contract.
4. Design permission onboarding and call-history consent/retention without silently changing existing retention.
5. Build Android push/native call integration and verify locked-screen behavior.
6. Build iOS push/CallKit integration and verify on physical iPhone.
7. Complete security, privacy/PDPL, accessibility, localization, monitoring, backup, and rollback work.
8. Expand staged global testing only after all prior gates pass.

## 11. Operating rule for future reviews

At the start of each review, restate the protected baseline, current SHA, scope, known risks, and whether the work is read-only or a proposed change. Prefer IMPLEMENT NOW only for safe, evidence-backed, reversible work; otherwise classify as DEFER, FUTURE, or REJECT with a reason. Ask for clarification only when a genuinely necessary detail is missing. A general request to improve the product does not authorize a risky deployment or destructive action.


## 12. Current audit snapshot — 2026-12-20

This is a dated evidence snapshot, not a permanent claim that the same deployment remains live. Re-check exact SHAs and service versions before every release decision.

### Verified recovery and Worker evidence

- Render service: `ezero-connect-clean-preview-20261120`, service ID `srv-dbvnfpm1egvs73aqr0bg`; observed live deploy `dep-dciodgc9v7es73c0dab0`, branch `ezero-recovery-a05c500-20261218`, source SHA `a05c500531893b5f1b1d94ba4a81d397d0a29742`. Auto-deploy is disabled. This is a staging page, not global production.
- Trusted Inbox Worker PR261: manual staging deployment on 2026-12-17 succeeded; Worker version `2b1c1740-37d0-462f-a464-ccf1fd958ea4`. Its synthetic live smoke passed both allowed Origins, authenticated ECDSA owner handshake, active-tab invitation delivery/receipt, replay rejection, cooldown, offline response, and trust revocation. This proves the isolated Worker path under synthetic tests, not physical phone ringing.
- Trusted Inbox is foreground-only: owner page must remain open/connected; offline recipient returns `RECIPIENT_OFFLINE`; no offline call queue or push delivery exists.
- PR266 browser-signaling Worker: the a05 page config points to `ezero-browser-signaling-pr266-staging-20261206`. The recorded 2026-12-06 deployment attempt failed at Cloudflare authentication (errors 10000 / 9109); health and synthetic relay steps were skipped. No later successful PR266 manual deployment was found in the reviewed workflow history. Treat this endpoint as UNKNOWN/UNVERIFIED until a staging-only deployment and live health/origin/synthetic relay checks pass.
- The PR261 Trusted Inbox Worker and PR266 WebRTC signaling Worker are separate services. A passing inbox test does not prove the WebRTC signaling endpoint is deployed or working.

### Confirmed source gaps and user-data hazards

- The a05 page loads `ezero_contact_first_call_dock_v0_1.js`, which calls `window.EZERO_FRIEND_ACCESS`, but does not load the existing `js/ezero_friend_blocklist_v0_1.js` module. Block/delete/unblock controls therefore fail closed when the API is absent. A focused draft fix is tracked in PR #306; it is not merged or deployed.
- The a05 page contains a visible `resetSavedFriends` control. It clears only this browser's saved-friend list/fingerprint records after confirmation; it does not clear device identity, profile, call history, block list, or calling system. Do not use it during recovery or phone testing.
- Call history is opt-in and local: only genuinely connected completed-call metadata is retained for 10 minutes, with a maximum of 40 entries. Audio, video, photos, chat, SDP, IP addresses, and invitations are not stored by this history feature. Missed calls cannot be reliably recorded until incoming-call delivery is implemented and evidenced.
- The WebRTC engine configures only an optional Cloudflare STUN server when the user enables the relevant control; no TURN server is configured in the reviewed a05 source. Cross-carrier/NAT connectivity may therefore fail. Do not alter STUN/TURN without explicit approval and privacy review.
- The a05 page includes 31 deferred script references. Static inspection found several scoped MutationObservers and timers, but no touch/pointer event listeners in the reviewed page modules. This does not prove a performance defect; profile on a real phone before attributing the earlier frozen UI to any one script.
- A `service-worker.js` file exists, but the a05 page does not register it and the reviewed page/source has no Push API subscription or push-event handling. No native Android or iOS project was found in the reviewed repository tree. Background/locked-screen calling is therefore not implemented/proven in this source baseline.

### Public website and release boundary

- The current `main` homepage E-ZERO button points to `/ezero-connect.html`, not the verified a05 Secure Connect page. PR #304 proposes changing the link to a05 but remains open/unmerged in this snapshot. Do not describe the public homepage as restored until the PR is reviewed, merged, and the public page is checked.
- Engineering policy PR #305 and blocklist wiring PR #306 are drafts. Their contents are proposed; they do not change the live Render page until separately reviewed, merged to the intended recovery branch, and manually deployed.
- The user's reported 2026-12-16 two-phone audio test is historical user/device evidence: second phone rang, two-way audio was heard, and the call was manually ended. It is not a fresh test of the current deployment or of background calling.

### Required next gates

1. Keep a05 untouched as the recovery reference; do not press the visible reset control.
2. Review and run the PR #306 static/build contract before any staging rollout; then perform per-friend block, unblock, delete, and re-add tests on two real phones.
3. Obtain explicit approval before manually deploying the isolated PR266 staging signaling Worker; if approved, verify exact Worker version, health, allowed/invalid Origin gates, synthetic two-peer relay, and then real two-phone audio/video.
4. Implement native Android push/call integration only after the foreground saved-friend route is stable; then test locked screen, background, Doze/battery restrictions, denied notification permission, offline, and force-stop states separately.
5. Keep iOS PushKit/CallKit as a separate platform gate requiring a physical iPhone.
6. Do not extend call-history retention or enable telemetry/recording without a documented privacy/retention decision and applicable Saudi PDPL review.
7. Run multi-network/cross-carrier tests; any TURN decision requires a separate privacy, IP-exposure, and cost review.

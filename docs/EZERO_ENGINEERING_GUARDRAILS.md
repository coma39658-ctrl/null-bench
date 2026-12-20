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

# E-ZERO Root Bootstrap Sequencing Correction Plan V1

Status: DESIGN ONLY / DRAFT / NOT IMPLEMENTED / NOT DEPLOYED.

Parent context:
- PR #333: identity installation QR flow.
- PR #334: private binding and public gateway isolation.
- PR #335: manually gated Staging deployment automation.
- This plan is based on PR #335 head `4eb1b3778aac379059c93ab30e9ef74e5ed4cbe3`.

## 1. Problem statement

PR #335 currently requires `EZERO_ROOT_BOOTSTRAP_VERIFIED=true` before entering its deployment sequence. However, the Root registry is held by the Enrollment Candidate Durable Object, which is created only when the Candidate Worker is first deployed. The existing workflow also documents that it does not create Root records.

Therefore, the current ordering can require proof of a record before the storage resource that holds that record has been created. The attestation variable is operator-supplied and is not itself cryptographic evidence.

Decision: keep PR #335 deployment blocked. Do not bypass or weaken its gate by simply setting the attestation to true.

## 2. Proposed staged lifecycle

This is a proposed design, not an executable workflow.

### Stage A — Offline Root preparation

1. Generate or use the approved Root signing key in its existing trusted location.
2. Keep the Root private key exclusively in that trusted location. Never upload it to GitHub, Cloudflare, chat, workflow artifacts, or logs.
3. Export only the Root public SPKI in the exact encoding accepted by the Candidate API.
4. Independently calculate the expected Root fingerprint using the same canonical fingerprint algorithm as the Candidate Worker.
5. Have the operator verify the fingerprint through an independent trusted channel before any server-side registration.
6. Do not invent a Root key, regenerate an existing identity, or rotate/revoke an existing Root as part of this plan.

### Stage B — Bootstrap-only Candidate provisioning

1. Deploy only the isolated Enrollment Candidate Worker, not the downstream adapters, binding coordinator, or public gateway.
2. Immediately provision its required secrets: Root bootstrap authentication, token encryption key, and Enrollment internal-hop secret.
3. Verify secret binding presence through Cloudflare metadata without reading or printing secret values.
4. Verify the Candidate's expected Durable Object binding and migration metadata.
5. Confirm the Worker fails closed when required secrets are absent.
6. Do not proceed if any step fails.

Important: Candidate config currently has `workers_dev: true`. Before a live deployment, explicitly review whether the public workers.dev hostname is acceptable for this bootstrap-only stage, confirm rate limits and origin/authentication behavior, and document a rollback/disable procedure. CORS is not authentication. The Root bootstrap secret must remain the actual authorization control.

### Stage C — Explicit Root public-key registration

1. Require a separate, explicitly approved manual action after Stage B succeeds.
2. Supply only the Root public SPKI and expected fingerprint through protected, non-logged configuration. The public key is not secret, but it is security-critical and must be integrity-checked.
3. Send the registration request to the Candidate's existing authenticated Root registration route using the Root bootstrap secret from protected secret storage.
4. Do not put the Root bootstrap secret in a URL, workflow input, command-line argument, artifact, or log. Avoid shell tracing and ensure request/response diagnostics redact headers and payloads.
5. Require the returned fingerprint to exactly equal the independently verified expected fingerprint.
6. Treat duplicate registration, mismatch, timeout, unexpected response, or ambiguous outcome as STOP / UNKNOWN. Do not retry blindly because the registration operation may already have succeeded.
7. Independently verify persisted Root state using a reviewed, authenticated read-back mechanism. If no safe read-back endpoint exists, add and test one before claiming Root provisioning PASS. A successful HTTP response alone is not sufficient evidence of durable state.
8. Record only non-secret evidence: Worker name, timestamp, expected fingerprint, returned fingerprint, status, and request correlation ID. Never record private key or bootstrap secret.

The current Candidate source contains a `/v1/admin/root-register` operation protected by `ROOT_BOOTSTRAP_SECRET`, but this plan does not assume that its existing response alone proves durable read-back. The implementation review must confirm the public Worker routing, Origin checks, rate limits, secret checks, and Durable Object persistence semantics before use.

### Stage D — Independent Root readiness gate

Deployment of downstream Workers may proceed only when all are true:

- Candidate Worker and Durable Object are verified present.
- Required Candidate secret bindings are present.
- Root registration returned the expected fingerprint.
- An authenticated, independently reviewed read-back confirms that exact Root fingerprint is active and persisted.
- No mismatch, duplicate ambiguity, timeout, or partial failure remains.
- The operator explicitly approves continuing to downstream Staging resources.

The boolean `EZERO_ROOT_BOOTSTRAP_VERIFIED` may remain as a secondary human gate, but it must never be treated as the evidence itself. It should be set only after the above evidence has been reviewed.

### Stage E — Downstream deployment

Only after Stage D passes, deploy in the existing dependency order:

1. Friendship Registry.
2. Private Enrollment adapter.
3. Private Identity Binding coordinator.
4. Public Identity Binding gateway last.

The Candidate is already deployed in Stage B. Re-deploying it must not reset or replace its Durable Object data. Do not change Durable Object class names, migration history, or storage identity without a separate migration review.

### Stage F — Post-deployment verification

Verify Cloudflare resource metadata, service bindings, Durable Object bindings, secret-binding presence, and public edge preflight independently. These checks do not prove a real phone identity ceremony.

Then run a separately approved two-phone QR identity-binding test. Keep that result distinct from CI, Wrangler dry-run, Cloudflare metadata, FCM delivery, locked-screen ringing, offline notification delivery, and WebRTC audio/video evidence.

## 3. Required engineering work before implementation

- Review Candidate public routing and admin endpoint authentication end-to-end.
- Add a safe authenticated Root read-back/status operation if no existing route can independently verify persisted Root state.
- Add tests for registration success, fingerprint mismatch, duplicate Root, invalid key encoding, unauthorized request, missing secret, rate limiting, persistence/read-back, and ambiguous retry behavior.
- Redesign PR #335 workflow into explicit bootstrap and downstream phases with separate approvals and hard dependency checks.
- Ensure workflow logs redact Authorization and Root bootstrap headers and never print secret values or request bodies.
- Confirm Environment reviewer protection is actually configured; workflow reference alone is insufficient.
- Review Candidate `workers_dev: true` exposure and decide whether a private bootstrap route or temporary controlled exposure is safer.
- Add failure recovery guidance that does not rotate, overwrite, revoke, or delete existing Root records automatically.
- Run static tests and Wrangler dry-runs only until a separate live-deployment approval is given.

## 4. Acceptance criteria

- The workflow no longer demands a Root record before the Candidate storage resource exists.
- Candidate-only provisioning is isolated from downstream Worker deployment.
- Root private key never leaves its trusted origin.
- Root public-key fingerprint is independently checked before and after registration.
- Persisted Root state is independently read back before downstream deployment.
- Any mismatch or uncertain outcome stops the pipeline without destructive retries.
- Environment reviewer gate and all secret/variable prerequisites are independently verified.
- CI and dry-run results are labelled as static/configuration evidence only.
- No claim of real QR binding or phone behavior without a real two-phone test.

## 5. Explicit non-scope and safety boundaries

- No live Cloudflare deployment or secret changes.
- No GitHub Environment or reviewer-setting changes.
- No Root key generation, replacement, rotation, revocation, or deletion.
- No access to or request for secret values in chat.
- No changes to a05, Render, existing signaling, friends, saved identities, WebRTC, STUN, or public production routes.
- No FCM sender, Android locked-screen notification, or missed-call delivery implementation in this plan.
- No merge of PR #335 or this plan PR.

## 6. Current evidence labels

- PR #335 CI and Wrangler dry-run: PASS (configuration/static evidence only).
- Candidate Root registration code exists: PASS (source inspection only).
- Root record provisioned in live Cloudflare Durable Object: UNKNOWN / NOT VERIFIED.
- GitHub Environment secrets and required reviewers configured: UNKNOWN / NOT VERIFIED.
- Candidate Worker deployed: NOT VERIFIED.
- Real Root enrollment or two-phone QR ceremony: NOT TESTED.

Final decision: HOLD all live deployment until this design is reviewed, implemented, tested, and separately approved.

# E-ZERO Queue + Registry DO runtime harness (test-only)

This folder is deliberately isolated from the repository root and from production/staging Wrangler configuration.

## Run

From this directory:

```sh
npm ci --no-audit --no-fund
npm test
```

Direct development dependencies are exact-version pinned in `package.json`. A committed transitive lockfile is still missing. The QA workflow is intended to generate a lockfile candidate and preserve it as a short-lived review artifact before running npm ci; until a successful artifact is inspected and committed, the harness is not reproducible from a checked-in lockfile.

## Isolation guarantees

- The harness binds only the Queue and Friendship Relationship Durable Object classes.
- `remoteBindings: false`; no remote Cloudflare bindings are requested.
- No service bindings, FCM credentials, production secrets, public routes, or deployment steps.
- The internal queue secret is a public test sentinel, not a credential.
- Both DO classes are imported unchanged from their production source modules; this branch contains isolated Registry/Queue replay-ledger candidate changes and a narrow private Coordinator retry guard.
- The harness seeds synthetic ACTIVE relationship state directly into isolated local DO storage; no production relationship is read or written.
- No a05 HTML/JavaScript, Android, QR, WebRTC, STUN, Render, CORS, PUBLIC_ORIGIN, or production Worker configuration is changed.

## Current test coverage and findings

### Registry replay ledger
- Paired per-call/per-nonce Durable Object records are written transactionally.
- Existing `usedCalls` array is migrated atomically; legacy key is retained.
- Malformed/duplicate/conflicting migration state fails closed.
- Cleanup removes only expired, correctly paired fences.
- 512 unexpired Registry calls retain all 512 call and nonce fences; first replay remains idempotent.
- Concurrent exact retries create one fence pair.
- Registry replay fences remain present after local DO eviction and reconstruction.
- Registry TTL remains 30 seconds.

### Queue replay ledger
- Paired per-call/per-nonce create records are written transactionally.
- Existing `createdCalls` and `deviceProofNonces` arrays are migrated atomically; legacy keys are retained.
- Old create fences without a canonical request digest remain conservative replay denials; no attempt is made to infer the original invite from incomplete legacy data.
- Exact create retry is checked before recipient-busy, returns `idempotent:true` and `dispatchRequired:false`, and does not create a second pending record.
- A hard live-record capacity of 4096 fails closed with 503; no live record is silently evicted.
- Expired create fences are pruned in bounded batches; device proof nonce records are separately retained and replay-checked.
- Local tests retain 512 unexpired create fences and 512 device-proof nonce fences.
- Queue create fences remain present after local DO eviction and reconstruction.

### Private Coordinator retry boundary
- The private call-delivery Coordinator now honors `dispatchRequired:false` and does not send another FCM wake for an exact Queue retry.
- If the original FCM send failed, this retry guard does not provide a wake retry. A separately reviewed durable dispatch/outbox state machine is still required for safe retry after provider failure.
- Existing callers must be verified against this response contract before any deployment.

## Evidence and limits

Local Cloudflare Vitest/workerd and Node coordinator tests exercise source candidates only. They do not prove production Cloudflare deployment behavior, cross-Worker atomicity, Pair Coordinator/Block enforcement, FCM device delivery, Android ringtone, locked-screen behavior, or physical-phone audio/video.

This branch does not port PR #353's partial 120-second runtime changes. Registry and Queue TTL remain 30 seconds; the 30s/120s mismatch remains an explicit failure condition. A committed transitive lockfile is still required before any release gate. A generated workflow artifact is only a candidate; it must be downloaded, reviewed, committed, and then validated with npm ci.

## FCM wake outbox design

The design-only retry boundary is documented in docs/EZERO_FCM_WAKE_OUTBOX_DESIGN_V1.md. It is not implemented; no FCM retry behavior is claimed.

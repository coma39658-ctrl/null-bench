# E-ZERO Queue + Registry DO runtime harness (test-only)

This folder is deliberately isolated from the repository root and from production/staging Wrangler configuration.

## Run

From this directory:

```sh
npm install --no-audit --no-fund
npm test
```

Direct development dependencies are exact-version pinned in `package.json`. A committed transitive lockfile is still missing; this harness is not a release gate until a lockfile is generated and reviewed.

## Isolation guarantees

- The harness binds only the Queue and Friendship Relationship Durable Object classes.
- `remoteBindings: false`; no remote Cloudflare bindings are requested.
- No service bindings, FCM credentials, production secrets, public routes, or deployment steps.
- The internal queue secret is a public test sentinel, not a credential.
- Both DO classes are imported unchanged from their production source modules; the Registry source on this branch contains the isolated replay-ledger candidate implementation.
- The harness seeds synthetic ACTIVE relationship state directly into isolated local DO storage; no production relationship is read or written.
- No a05 HTML/JavaScript, Android, QR, WebRTC, STUN, Render, CORS, PUBLIC_ORIGIN, or production Worker configuration is changed.

## Current test coverage and findings

The Registry candidate now uses paired keyed per-call/per-nonce replay fences, transactionally migrates the legacy `usedCalls` array, retains the legacy key, fails closed on malformed migration data, and cleans only expired matching pairs through the Durable Object alarm.

Local Cloudflare Vitest/workerd tests verify:
- 512 unexpired Registry calls retain all 512 call and nonce fences; replay of the first remains idempotent.
- Legacy migration, malformed legacy fail-closed, concurrent exact retries, and expiry cleanup.
- Existing Queue tests exercise the actual Queue Durable Object class, local DO storage, alarm handler, eviction/reconstruction and concurrent claims.
- Queue still reproduces the 256-entry unexpired replay-fence eviction defect.
- Queue exact create retry currently returns `RECIPIENT_BUSY`, not idempotent success.
- Queue still rejects a 120-second invite; Registry TTL remains 30 seconds in this branch.

The Registry code change is only a test-branch candidate. It is not merged or deployed. These tests do not prove production Cloudflare deployment behavior, cross-Worker atomicity, Pair Coordinator/Block enforcement, FCM delivery, Android ringtone, locked-screen behavior, or physical-phone Audio/Video.

The harness does not port PR #353's partial 120-second runtime changes. The 30s/120s mismatch remains an explicit failure condition. A committed transitive lockfile is still required before any release gate.

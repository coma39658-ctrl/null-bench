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
- Both DO classes are imported unchanged from their production source modules.
- The harness seeds synthetic ACTIVE relationship state directly into isolated local DO storage; no production relationship is read or written.
- No a05 HTML/JavaScript, Android, QR, WebRTC, STUN, Render, CORS, PUBLIC_ORIGIN, or production Worker configuration is changed.

## Test coverage and evidence boundary

The existing Queue tests exercise the actual Queue Durable Object class, local DO storage, alarm handler, eviction/reconstruction and concurrent claims.

The G9 suite exercises the actual Friendship Relationship DO authorization logic and Queue DO creation logic with synthetic P-256 identities. It checks exact Registry retries, changed-payload replay rejection, current 30-second limits, duplicate Queue create behavior, and high-volume replay-ledger eviction characterization.

Two characterization tests intentionally demonstrate known defects: the current 256-entry Registry/Queue replay lists can evict an unexpired replay fence. A passing characterization test means the defect was reproduced, not that replay protection is secure. The exact-retry Queue create currently returns a conflict rather than an idempotent success.

These tests do not prove production Cloudflare deployment behavior, cross-Worker atomicity, Pair Coordinator/Block enforcement, FCM delivery, Android ringtone, locked-screen behavior, or physical-phone Audio/Video.

The harness is based on the 30-second Registry and Queue source. It intentionally does not port PR #353's partial 120-second runtime changes. The 30s/120s mismatch remains an explicit failure condition.

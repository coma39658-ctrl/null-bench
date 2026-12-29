# E-ZERO Queue DO runtime harness (test-only)

This folder is deliberately isolated from the repository root and from the production/staging Wrangler configuration.

## Run

From this directory:

```sh
npm install --no-audit --no-fund
npm test
```

The direct development dependencies are exact-version pinned. A lockfile is not included in this first harness commit; transitive dependency reproducibility remains a follow-up before relying on this as a release gate.

## Isolation guarantees

- The harness Wrangler config binds only `EzeroOfflineCallQueue`.
- `remoteBindings: false`; no remote Cloudflare bindings are requested.
- No service bindings, FCM credentials, production secrets, public routes, or deployment steps.
- The internal queue secret is a public test sentinel, not a credential.
- The source Queue class is imported unchanged from `signaling/cloudflare/src/offline_call_queue_do_v1.mjs`.
- No a05 HTML/JavaScript, Android, QR, WebRTC, STUN, Render, CORS, PUBLIC_ORIGIN, or production Worker configuration is changed.

## Evidence boundary

These tests run in Cloudflare's local Workers runtime (workerd/Miniflare). They exercise the actual Queue Durable Object class, DO storage, the real alarm handler, eviction/reconstruction, and concurrent claim requests. They do not prove production Cloudflare deployment behavior, cross-Worker atomicity, Pair Coordinator/Block enforcement, FCM delivery, Android ringtone, or physical-phone Audio/Video.

The branch is based on PR #358's 30-second Queue source. It intentionally does not port PR #353's 120-second runtime changes. The 30s/120s ancestry reconciliation remains a separate blocker.

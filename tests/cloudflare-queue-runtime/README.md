# E-ZERO Queue workerd runtime tests

This isolated package imports the existing `EzeroOfflineCallQueue` implementation without changing it and wraps it in a local Durable Object class. Cloudflare's official Vitest integration runs the tests in the local Workers runtime (`workerd`/Miniflare), with a real local Durable Object namespace, storage, and alarm scheduler.

Run locally:

```sh
cd tests/cloudflare-queue-runtime
npm install
npm test
```

The tests submit Answer and alarm work concurrently and verify the terminal state and invite-expiry boundary. They use only local bindings and a clearly test-only internal secret. No Cloudflare account credentials or remote bindings are required.

## Evidence boundary

A passing run verifies behavior in the local workerd test runtime for these exercised schedules. It does not prove every possible scheduler interleaving, Cloudflare's hosted production deployment, live FCM delivery, Android lock-screen presentation, native ringtone, or physical a05 WebRTC handoff.

This package is intentionally separate from the root project dependencies. It does not change Queue implementation, the existing Node test suite, a05, QR, Android, FCM, Worker deployment configuration, secrets, APKs, or production.

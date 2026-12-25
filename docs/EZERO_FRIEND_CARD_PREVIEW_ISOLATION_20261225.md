# E-ZERO Friend-Card Preview isolation (2026-12-25)

Status: configuration preparation only. No Worker, Render service, or production deployment is authorized by this change.

## Isolation
- Signaling Worker: `ezero-browser-signaling-friend-card-preview-20261225`
- Trusted Inbox Worker: `ezero-trusted-inbox-friend-card-preview-20261225`
- Each Worker has its own Wrangler name and Durable Object binding/migration namespace.
- The Inbox source is a copy of the isolated PR261 staging implementation, changed only so its Origin checks use this Worker deployment's `PUBLIC_ORIGIN` variable (including the Durable Object and invite validation paths).
- Signaling continues to enforce exact equality against its own `PUBLIC_ORIGIN`.

## Fail-closed gate
Both configs deliberately contain `https://PREVIEW_ORIGIN_NOT_SET.invalid`. This is not a usable site origin. Do not deploy either Worker until a separately approved Render Preview hostname is known, substituted into both configs, and re-reviewed.

## Not included
- No Render service creation or deployment.
- No Cloudflare Worker deployment, route, secret, or account setting change.
- No modification to the a05 Render service or existing PR261/PR266 Workers.
- No application HTML/CSP/build-script wiring yet.
- No reset test or reset script is run by this contract.

## Validation
Run only:
`node tests/ezero_friend_card_preview_worker_isolation_contract_20261225.cjs`

This static contract is not a live Worker, WebSocket, or two-phone test.

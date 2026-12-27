# E-ZERO PR311 isolated Cloudflare Pages preview — 2026-12-27

Status: source/config and CI preflight only. **No Pages project, Worker, Durable Object namespace, Access policy, or deployment has been created or changed.**

## Isolated branch and planned endpoints

- Git branch: `ezero-pr311-cloudflare-pages-isolation-20261227`
- Pages project name (proposed): `ezero-pr311-isolated-staging`
- Expected stable branch alias: `https://ezero-pr311-cloudflare-pages-isolation-20261227.ezero-pr311-isolated-staging.pages.dev`
- Signaling Worker: `ezero-pr311-signaling-preview-20261227`
- Trusted Inbox Worker: `ezero-pr311-inbox-preview-20261227`

These names are reserved in source/config only. They are not evidence that the endpoints exist.

## Strict isolation

- The two Workers have separate Worker names and separate SQLite Durable Object classes/namespaces.
- Both accept only the exact Pages branch-alias Origin above.
- The Pages build rewrites only the published staging copy of the existing HTML/config; source HTML, production config, existing PR261/PR266 Workers, Render services, and a05 are not changed.
- No API token, account ID, or secret is placed in the repository.
- The build output is a static site only. It does not deploy Workers or Pages.
- The CI workflow is preflight-only and has `contents: read`; it has no deploy step and uploads no application bundle.

## Mandatory Cloudflare Access gate

Cloudflare documents that preview deployments are public by default. The preview Access policy protects hash-based preview URLs, but does **not** protect the `*.pages.dev` hostname/branch alias by default. Cloudflare's known-issues instructions require securing the `*.pages.dev` hostname separately in Access.

Before any Pages deployment or real-phone use:

1. Create the proposed Pages project only after explicit approval.
2. Keep its production branch separate; configure only this staging branch as a preview branch.
3. Enable the Pages preview Access policy.
4. In Cloudflare Access, secure the `*.pages.dev` hostname as described in the official known-issues guide. Do not assume the branch alias is protected merely because hash previews are protected.
5. Verify from a logged-out/private browser that both the branch alias and a hash-based preview URL are blocked by Access; then verify the authorized account can open them.
6. Verify the exact branch alias and Worker Origin configuration agree before creating/deploying the Workers.
7. Only then, with separate approval, deploy the two new Workers and run their synthetic health/Origin/handshake tests.

Official docs:
- Pages preview deployments: https://developers.cloudflare.com/pages/configuration/preview-deployments/
- Pages Access known issue and `*.pages.dev` protection: https://developers.cloudflare.com/pages/platform/known-issues/
- Pages Git integration: https://developers.cloudflare.com/pages/configuration/git-integration/
- Durable Objects Free/Paid limits: https://developers.cloudflare.com/durable-objects/platform/pricing/

## Evidence boundaries

- Static contracts: source/config wiring only.
- CI build: proves the bundle can be generated, not that Cloudflare has deployed it.
- Worker live smoke: not run; no Worker deployment.
- Access protection: not configured or verified.
- Real-phone QR, WebRTC, audio/video, incoming ringing, locked-screen, and offline delivery: not tested or proven.

Do not use this branch as a public release. Do not merge it into the a05 recovery branch.

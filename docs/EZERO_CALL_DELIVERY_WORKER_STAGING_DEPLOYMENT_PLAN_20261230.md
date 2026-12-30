# E-ZERO Call-Delivery Workers — Staging Deployment Plan (2026-12-30)

## Status and scope

**Draft plan only.** This document is not a deployment workflow, deployment approval, or evidence that either Worker is live. It does not change runtime code, Cloudflare configuration, secrets, a05, Android behavior, friend records, or existing deployments.

Target purpose: prepare a separately reviewed, isolated staging deployment path for the Android locked-screen incoming-call delivery components:
- `ezero-call-recipient-gateway-v1`
- `ezero-call-delivery-private-v1`

Preserve the a05 baseline and all existing working foreground calling behavior. No STUN changes, QR reset, Origin/CORS broadening, Root changes, or production deployment.

## Verified source observations

Reviewed on branch `ezero-fcm-config-ci-gate-staging-20261227`:

1. `signaling/cloudflare/wrangler.call-recipient-gateway-v1.jsonc`
   - Worker name: `ezero-call-recipient-gateway-v1`
   - `workers_dev: true`
   - `CALL_WAKE_PUBLIC_KEY_SPKI_BASE64URL` source default is empty.
   - Binds `CALL_QUEUE` to class `EzeroOfflineCallQueue` in script `ezero-call-delivery-private-v1`.
   - Source file SHA: `2588421f950c48a881f60aaf3810bcba2134a156`.

2. `signaling/cloudflare/wrangler.call-delivery-private-v1.jsonc`
   - Worker name: `ezero-call-delivery-private-v1`
   - `workers_dev: false` (no public workers.dev endpoint intended).
   - `PUBLIC_ORIGIN` is `https://coma39658-ctrl.github.io`.
   - Service bindings target `ezero-friendship-registry-staging-20261127` and `ezero-android-enrollment-private-registry-v1`.
   - Declares Durable Object `EzeroOfflineCallQueue` and SQLite migration tag `v1`.
   - Source file SHA: `e12fda9f3d30059088e6e47401faec7c1049a56d`.

3. `signaling/cloudflare/src/call_recipient_gateway_v1.js`
   - Rejects requests unless the configured P-256 public-key pin is present and the signed wake verifies.
   - Expects no browser Origin header for its Android gateway endpoints.
   - Source file SHA: `fb3028a8aeb55f7a21eae7be4ec220c925db6d99`.

4. `signaling/cloudflare/src/call_delivery_private_worker_v1.js`
   - Private service-to-service coordinator; checks internal access secret and exact configured origin.
   - Requires Friendship Registry, Enrollment Registry, Queue DO, internal secrets, and FCM sender credentials.
   - Stores the signed invite in the queue and sends only a signed opaque wake hint through FCM.
   - Returns `FCM_WAKE_NOT_CONFIRMED` if the send is not confirmed.
   - Source file SHA: `954aadc784a23b46f36e92e22631375ed2540c86`.

5. `.github/workflows/ezero-android-worker-client-staging-qa.yml`
   - QA workflow explicitly assembles a staging APK **without deployment** and prints `NO_WORKER_DEPLOYMENT_NO_DEVICE_INSTALL_NO_SERVER_ENROLLMENT_NO_BACKGROUND_RING_PROOF`.
   - It requires repository secrets `STAGING_ANDROID_ENROLLMENT_WORKER_ENDPOINT`, `STAGING_ANDROID_CALL_GATEWAY_ENDPOINT`, `STAGING_CALL_WAKE_PUBLIC_KEY_SPKI_BASE64URL`, and `STAGING_GOOGLE_SERVICES_JSON_BASE64`.
   - It validates endpoint shape and P-256 public-key format, but does not prove a live endpoint or that the public key matches the private signing key.

6. `.github/workflows/ezero-connect-worker-staging-deploy.yml`
   - The existing manual/push deployment workflow is restricted to the separate `ezero-connect-qr-renderer-20261120` branch and `signaling/ezero-connect-v1/**`.
   - It does not deploy either call-delivery Worker.
   - It uses Cloudflare credentials as repository secrets; values must never be printed or pasted into chat.

## Current evidence classification

| Layer | Result | Meaning |
|---|---|---|
| Source configuration | PASS | Both Worker configs and source implementations exist in the reviewed staging branch. |
| Dedicated deployment workflow | NOT FOUND | The reviewed branch has no dedicated workflow for these two call-delivery Worker configs. |
| Android QA deployment behavior | PASS | QA explicitly does not deploy Workers. |
| Cloudflare live Worker presence | UNKNOWN / dashboard NOT FOUND | User's Cloudflare Workers & Pages search returned no result for either exact Worker name. |
| Live bindings, versions, secrets, routes | UNKNOWN | Source config is not proof of current dashboard values or deployed resources. |
| Signing-key correspondence | UNKNOWN | Must be checked without exposing private key material. |
| FCM delivery and offline queue behavior | UNKNOWN | Requires live staging integration tests. |
| Locked-screen physical Android ringing | UNKNOWN | Requires two-phone physical verification; CI cannot prove it. |

A dashboard search miss is evidence that the exact name was not found in the searched account view; it does not rule out another account, a different deployed name, or an unlisted resource.

## Required pre-deployment gates

### Gate 0 — freeze and isolate
- Keep this plan on its own branch.
- Do not modify the a05 release branch or the active foreground calling path.
- Do not reuse the old `ezero-connect` deployment workflow by widening its branch/path filters.
- Confirm the intended Cloudflare account and staging-only Worker names before any deployment action.

### Gate 1 — validate exact Wrangler configs and compatibility
- Pin the Wrangler version used by the deployment workflow.
- Run formatting/config validation and `wrangler deploy --dry-run` for each exact config.
- Verify the cross-script Durable Object binding from Recipient Gateway to the private Coordinator is supported by the pinned Wrangler/runtime configuration.
- Verify the private Coordinator's DO migration is additive and has a unique, reviewed migration tag; never reset or delete an existing namespace.
- Verify that the configured service binding names exist in the intended account and expose the required internal contracts.
- Stop on any missing or ambiguous binding; do not substitute a similarly named production or preview service.

### Gate 2 — secrets and cryptographic identity (metadata only)
- Use GitHub Actions secrets for Cloudflare API token/account ID, FCM service-account JSON, internal access secrets, queue secret, Enrollment Registry internal secret, and call-wake signing private key.
- Never print secret values in logs; never ask the user to paste secrets into chat or screenshots.
- Use least-privilege Cloudflare token scoped only to the required staging Worker deployment/resources.
- Provide the Recipient Gateway with the matching P-256 public SPKI pin; compare a locally computed public-key fingerprint to the deployed signing-key public fingerprint without disclosing private material.
- Confirm FCM project/package identity and Android app package alignment.
- Missing, mismatched, or unverified values must fail closed; no placeholder/empty pin may be deployed as ready.

### Gate 3 — endpoint and trust-chain compatibility
- Confirm the exact Recipient Gateway HTTPS `workers.dev` endpoint and configure the Android staging endpoint to that exact host.
- Confirm the private Coordinator has no public `workers.dev` endpoint and is invoked only through an approved service binding.
- Confirm the existing GitHub Pages `PUBLIC_ORIGIN` alignment across caller gateway, Friendship Registry and coordinator. Do not broaden CORS or change shared `PUBLIC_ORIGIN` as part of this plan.
- Confirm that the existing a05 caller path, signed invite origin, Registry authorization and recipient installation enrollment all agree before integration.
- Do not create a second invite generator or a second WebRTC engine.

### Gate 4 — staged deployment sequence (requires separate explicit approval)
Proposed sequence, only after Gates 0–3 pass:
1. Deploy the private Coordinator to the isolated staging account with reviewed service bindings and additive DO migration.
2. Verify its private service binding and fail-closed behavior without sending real user calls.
3. Deploy the Recipient Gateway with the verified public-key pin and cross-script Queue binding.
4. Verify exact endpoint identity and safe negative cases (missing signature, wrong signature, expired wake, invalid Origin, absent dependency).
5. Configure Android staging CI endpoints and public pin only after endpoint identity is verified.
6. Run signed test delivery to a dedicated test installation, then verify queue claim/reject/cancel and missed-call sync.
7. Only then proceed to physical two-phone tests.

No production endpoint, user friend record, existing Worker, or a05 baseline may be modified by this staging sequence.

### Gate 5 — physical acceptance
On two designated Android phones, with the recipient screen locked/off and internet available, verify:
- selected Android system ringtone plays through the speaker continuously (not browser beep or notification-only sound);
- lock-screen Answer and Reject controls are visible;
- Answer stops ringtone and launches the original validated a05 invite handoff; user still taps the existing in-page Accept and grants OS media permission;
- Reject, caller cancel, duplicate wake, invalid signature, claim failure and expiry stop sound and fail closed;
- ring timeout is no more than 120 seconds;
- offline recipient receives queued/missed-call state after reconnect;
- existing foreground a05 two-way WebRTC audio remains intact.

Record separate evidence for SOURCE, CI, Cloudflare live configuration, Worker runtime, and PHYSICAL TWO-PHONE. A successful CI run or HTTP health check is not a physical ringing PASS.

## Explicit non-goals and safety boundaries

This plan does not authorize:
- deploying either Worker or creating a Cloudflare resource;
- adding/modifying GitHub Actions deployment workflows;
- changing Cloudflare secrets, vars, routes, bindings, account settings, DNS, or access policy;
- changing `PUBLIC_ORIGIN`, CORS, Root identity, friendship records, enrollment records, Block/Unblock state, or QR data;
- modifying Android runtime, installing APKs, registering devices, or sending test calls;
- merging this branch, creating a PR, or changing production;
- resetting/deleting any Durable Object namespace, queue, Worker, or existing service.

Each of those actions requires a separate, narrowly scoped approval after review.

## Next review checkpoint

Before authoring a deployment workflow, independently verify:
1. exact target Cloudflare account and current live Worker inventory;
2. whether the two Worker names are absent or deployed under different names;
3. Wrangler cross-script DO binding and migration compatibility;
4. service binding availability for the exact Registry names;
5. secret-presence metadata and signing-key fingerprint correspondence;
6. endpoint/Origin compatibility with the existing a05 and Registry chain.

If any item cannot be proven read-only, mark it UNKNOWN and stop. Do not guess, deploy, or ask the user to disclose secret values.

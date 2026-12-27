# E-ZERO Cloudflare Identity Staging Deployment V1

Status: Draft deployment automation / NOT DEPLOYED.

This runbook covers only the isolated identity-installation Staging Workers. It does not deploy the existing signaling Worker, alter a05, change Render, modify saved-friend records, change WebRTC/STUN, or publish production routes.

## Safety gates

- The workflow is manual-only (workflow_dispatch); there are no push or pull-request deployment triggers.
- The deploy input defaults to false; read-only preflight runs first.
- A deployment requires the exact allowlisted branch, deploy=true, and the exact confirmation string DEPLOY-EZERO-CLOUDFLARE-STAGING.
- The deployment job uses the GitHub Environment named ezero-cloudflare-staging. Before any deployment, configure that Environment in repository Settings with required reviewers and prevent self-approval where available. Merely referencing an Environment does not create reviewer protection.
- Concurrency prevents overlapping deployments. Any command failure stops the sequence.
- Secrets are read from GitHub Environment secrets and sent to Wrangler over stdin. Values are never committed or printed.
- The workflow does not create Root key records. Root bootstrap material/records must already have been provisioned and independently verified. EZERO_ROOT_BOOTSTRAP_VERIFIED=true is an operator attestation gate, not a cryptographic check.

## Required GitHub Environment configuration

Create the Environment named exactly ezero-cloudflare-staging.

### Environment secrets

| Secret name | Purpose |
| --- | --- |
| CLOUDFLARE_API_TOKEN | Least-privilege Cloudflare API token for deploying Workers, managing Worker secrets, and reading Worker settings/bindings. |
| EZERO_REGISTRY_INTERNAL_SECRET | Shared only by Friendship Registry REGISTRY_INTERNAL_ACCESS_SECRET and Private Binding FRIENDSHIP_REGISTRY_INTERNAL_ACCESS_SECRET. |
| EZERO_ENROLLMENT_REGISTRY_INTERNAL_SECRET | Shared only by Private Enrollment ENROLLMENT_REGISTRY_INTERNAL_ACCESS_SECRET and Private Binding ENROLLMENT_REGISTRY_INTERNAL_ACCESS_SECRET. |
| EZERO_ENROLLMENT_INTERNAL_SECRET | Shared only by Candidate ENROLLMENT_INTERNAL_ACCESS_SECRET and Private Enrollment ENROLLMENT_INTERNAL_ACCESS_SECRET. |
| EZERO_BINDING_INTERNAL_SECRET | Private Binding caller authentication. |
| EZERO_BINDING_DO_INTERNAL_SECRET | Private Binding Worker-to-Durable-Object authentication. |
| EZERO_IDENTITY_BINDING_INTERNAL_SECRET | Public Gateway-to-private Binding authentication. |
| EZERO_ROOT_BOOTSTRAP_SECRET | Candidate Root bootstrap authentication; must correspond to separately provisioned Root bootstrap records. |
| EZERO_TOKEN_ENCRYPTION_KEY_BASE64URL | Candidate AES-GCM token encryption key; base64url decoding must produce exactly 32 bytes. |

All internal shared secrets must be independently generated high-entropy values of at least 32 characters. Do not reuse one secret across different trust boundaries. The three paired values above are deliberately shared only across their matching caller/callee hop. Never paste secrets into chat, source files, workflow inputs, or logs.

### Environment variables

| Variable | Required value |
| --- | --- |
| CLOUDFLARE_ACCOUNT_ID | Exact 32-character Cloudflare Account ID. |
| CLOUDFLARE_WORKERS_DEV_SUBDOMAIN | Exact account workers.dev subdomain label, not a URL. |
| EZERO_ROOT_BOOTSTRAP_VERIFIED | Set to literal true only after Root bootstrap records have been provisioned out-of-band and independently checked. |

## Deployment order and dependencies

1. Friendship Registry — signaling/ezero-friendship-registry-v1/wrangler.jsonc; creates EzeroFriendshipRelationship and receives REGISTRY_INTERNAL_ACCESS_SECRET.
2. Android Enrollment Candidate — wrangler.android-enrollment-candidate-v1.jsonc; creates AndroidEnrollmentRegistry and receives Root bootstrap, token encryption, and Enrollment DO-hop secrets.
3. Private Android Enrollment adapter — wrangler.android-enrollment-private-registry-v1.jsonc; binds to the already-created Candidate Durable Object through script_name.
4. Private Identity Binding coordinator — wrangler.identity-installation-binding-private-v1.jsonc; depends on Friendship Registry, Private Enrollment adapter, and its own IdentityInstallationBindingState Durable Object.
5. Public Identity Binding gateway — wrangler.identity-installation-binding-public-staging-v1.jsonc; deployed last and binds only to the private coordinator.

The workflow uses wrangler deploy --dry-run in preflight, then real wrangler deploy only in the gated job. Secret provisioning follows each Worker creation because Wrangler Worker secrets belong to an existing Worker. If a secret write fails, the workflow stops immediately; the affected Worker remains fail-closed because its required secret is missing. Do not proceed to the next dependent Worker after a failure.

## Post-deployment verification

The gated job reads each Worker's Cloudflare settings and checks the expected Durable Object and Service Binding names/targets. It also checks that the public Enrollment Candidate and Public Binding Gateway respond to their exact CORS preflight routes with HTTP 204.

These checks establish Cloudflare resource/configuration presence and public edge reachability only. They do not prove successful Root enrollment or real saved-friend QR binding; FCM delivery, Android locked-screen ringing, or offline missed-call delivery; two-phone behavior; or real WebRTC audio/video.

After deployment, separately run the real two-phone identity-binding ceremony and inspect Worker logs without exposing secrets or push tokens. Do not claim PASS for phone behavior from CI or Cloudflare API metadata.

## Current blockers / explicit non-claims

- No Cloudflare account token, account ID, workers.dev subdomain, or Worker secret values have been read by this workflow in this Draft PR.
- Root bootstrap records are not confirmed as provisioned. The workflow deliberately refuses deployment unless the operator has verified them and set the Environment attestation variable.
- No deployment has been run. Wrangler dry-run is not a live deployment.
- This PR does not change or deploy the a05 calling baseline.

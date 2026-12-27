# E-ZERO private Registry adapters V1

Status: **STAGING CODE / NOT DEPLOYED**. This document describes the private, fail-closed Registry adapters and coordinator used by the identity-installation binding state machine. No public call route, FCM sender, Android call wake, or production Worker is enabled by this work.

## Friendship Registry adapter

Worker config: `signaling/ezero-friendship-registry-v1/wrangler.jsonc`

Private Service Binding request:
- Method: POST
- Path: `/v1/bindings/resolve-participant`
- Required header: `X-EZERO-Registry-Internal`
- Required body (exact keys): `protocol`, `relationshipId`, `identityFingerprint`
- Protocol: `EZERO-BINDING-REGISTRY-1`

The adapter reads the authoritative ACTIVE relationship record from the `RELATIONSHIPS` Durable Object, verifies the relationship ID and canonical origin, selects exactly the requested participant, and returns only `active`, `relationshipId`, `identityFingerprint`, and `identitySpki`. It never accepts a caller-supplied public key or an `authorized:true` assertion.

The Staging `PUBLIC_ORIGIN` is aligned with the binding protocol's canonical origin, `https://coma39658-ctrl.github.io`. Records with a different origin are not silently accepted by this binding path.

## Android Enrollment Registry adapter

Private Worker config: `signaling/cloudflare/wrangler.android-enrollment-private-registry-v1.jsonc`

The private Worker has `workers_dev:false` and binds directly to the candidate `AndroidEnrollmentRegistry` Durable Object through `script_name`. The public enrollment candidate has no HTTP route for private lookup; the private Worker calls the Durable Object directly.

Private Service Binding request:
- Method: POST
- Path: `/internal/v1/installations/resolve`
- Required header: `X-EZERO-Registry-Internal`
- Required body (exact keys): `protocol`, `installationId`, `installationFingerprint`
- Protocol: `EZERO-BINDING-REGISTRY-1`

The private Worker validates the caller secret and request, then uses its cross-Worker Durable Object binding to call the enrollment DO internal method. The DO resolves the opaque installation ID through the stored index, checks the exact device record and active state, recomputes the device SPKI fingerprint, checks the active Root record, and recomputes the Root SPKI fingerprint. It returns only active state, Root fingerprint, installation identifiers, and the enrolled installation SPKI. It never returns the FCM token or encrypted token record.

## Private FCM token resolution prerequisite

Staging-only private Service Binding request:
- Method: POST
- Path: `/internal/v1/installations/push-token/resolve`
- Required header: `X-EZERO-Registry-Internal`
- Exact body keys: `protocol`, `installationId`, `installationFingerprint`
- Protocol: `EZERO-ANDROID-PUSH-TOKEN-RESOLVE-1`

The private Enrollment adapter forwards this request directly to the Enrollment Durable Object using the separate `ENROLLMENT_INTERNAL_ACCESS_SECRET`. The Durable Object reads the installation index, active device, active Root, and encrypted push-token record in one `transactionSync` snapshot. It recomputes the device and Root SPKI fingerprints, checks token expiry and active state, decrypts AES-GCM using the existing `TOKEN_ENCRYPTION_KEY_BASE64URL` secret and device-fingerprint-bound associated data, then verifies the stored SHA-256 token digest. It returns the token only to the authenticated private Service Binding caller. No browser/public route is added and token values must never be logged.

The encryption key remains provisioned only on the Enrollment candidate Worker/Durable Object, not in the private adapter or Android app. Missing keys, revoked installations/Roots, expired tokens, corrupt ciphertext, or digest mismatch fail closed.

This resolver is a prerequisite for the later offline-call delivery orchestrator. It does **not** yet create a pending call, dispatch FCM, provide automatic retry, or prove Android wake/ringing.

## Private Binding coordinator

Worker config: `signaling/cloudflare/wrangler.identity-installation-binding-private-v1.jsonc`

- `workers_dev:false`; no public route or browser-facing URL is configured.
- Service Binding `FRIENDSHIP_REGISTRY` targets `ezero-friendship-registry-staging-20261127`.
- Service Binding `ENROLLMENT_REGISTRY` targets `ezero-android-enrollment-private-registry-v1`.
- Durable Object `IdentityInstallationBindingState` is sharded by relationship ID.
- Private operations: `POST /internal/v1/binding/challenge` and `POST /internal/v1/binding/complete`.
- The coordinator authenticates its caller, then separately authenticates its Durable Object hop. The Durable Object performs atomic single-use challenge consumption through `transactionSync`.

## Secret boundaries

Provision all values out-of-band through the deployment platform's secret manager. Every secret must be high-entropy and at least 32 characters. Never commit values, expose them to Android/browser, or paste them into chat.

Private Binding coordinator Worker secrets:
- `BINDING_INTERNAL_ACCESS_SECRET` — authenticates the private coordinator caller.
- `BINDING_DO_INTERNAL_SECRET` — authenticates coordinator-to-Durable-Object requests.
- `FRIENDSHIP_REGISTRY_INTERNAL_ACCESS_SECRET` — sent to the Friendship Registry.
- `ENROLLMENT_REGISTRY_INTERNAL_ACCESS_SECRET` — sent to the private Enrollment Worker.

Friendship Registry Worker secret:
- `REGISTRY_INTERNAL_ACCESS_SECRET` — must be exactly the same secret value as the coordinator's `FRIENDSHIP_REGISTRY_INTERNAL_ACCESS_SECRET`.

Private Enrollment Worker secrets:
- `ENROLLMENT_REGISTRY_INTERNAL_ACCESS_SECRET` — authenticates the coordinator; must be exactly the same value as the coordinator's `ENROLLMENT_REGISTRY_INTERNAL_ACCESS_SECRET`.
- `ENROLLMENT_INTERNAL_ACCESS_SECRET` — forwarded to the Enrollment Durable Object; must be exactly the same value as the candidate Enrollment Worker's `ENROLLMENT_INTERNAL_ACCESS_SECRET`.

Candidate Enrollment Worker/Durable Object secret:
- `ENROLLMENT_INTERNAL_ACCESS_SECRET` — must match the private Enrollment Worker's forwarded value.

The two similarly named Enrollment secrets serve different hops and must not be confused. Service Bindings are required; a secret alone is not an approved public access path.

## Security properties and limitations

- Both private Registry lookup endpoints reject requests carrying an `Origin` header and require their internal secret.
- The private coordinator and its Durable Object reject browser-origin requests and require separate internal secrets.
- Exact request/response shapes are enforced; missing, malformed, inactive, revoked, mismatched, or corrupt records fail closed.
- The binding state machine independently recomputes both returned SPKI fingerprints and checks Root-to-identity fingerprint equality.
- No FCM token is returned by either Registry adapter.
- All three Workers are configured as isolated Staging components; the private Workers use `workers_dev:false`. These bindings are source-configured but have not been deployed.
- Unit tests and Wrangler dry-runs prove code/configuration contracts only. They do not prove live Service Bindings, deployed Durable Object namespaces, FCM delivery, Android notification, or audible locked-screen ringing.

# E-ZERO private Registry adapters V1

Status: **STAGING CODE / NOT DEPLOYED**. This document describes two private, fail-closed lookup adapters consumed by the identity-installation binding state machine. No public call route, FCM sender, Android call wake, or production Worker is enabled by this work.

## Friendship Registry adapter

Worker config: `signaling/ezero-friendship-registry-v1/wrangler.jsonc`

Private Service Binding request:
- Method: POST
- Path: `/v1/bindings/resolve-participant`
- Required header: `X-EZERO-Registry-Internal`
- Required body (exact keys): `protocol`, `relationshipId`, `identityFingerprint`
- Protocol: `EZERO-BINDING-REGISTRY-1`

The adapter reads the authoritative ACTIVE relationship record from the `RELATIONSHIPS` Durable Object, verifies the relationship ID and canonical origin, selects exactly the requested participant, and returns only `active`, `relationshipId`, `identityFingerprint`, and `identitySpki`. It never accepts a caller-supplied public key or an `authorized:true` assertion.

## Android Enrollment Registry adapter

Worker config: `signaling/cloudflare/wrangler.android-enrollment-candidate-v1.jsonc`

Private Service Binding request:
- Method: POST
- Path: `/internal/v1/installations/resolve`
- Required header: `X-EZERO-Enrollment-Internal`
- Required body (exact keys): `protocol`, `installationId`, `installationFingerprint`
- Protocol: `EZERO-BINDING-REGISTRY-1`

The adapter resolves the opaque installation ID through the stored index, checks the exact device record and active state, recomputes the device SPKI fingerprint, checks the active Root record, and recomputes the Root SPKI fingerprint. It returns only active state, Root fingerprint, installation identifiers, and the enrolled installation SPKI. It never returns the FCM token or encrypted token record.

## Caller requirements

The private binding Worker must use Service Bindings named `FRIENDSHIP_REGISTRY` and `ENROLLMENT_REGISTRY`. It must provide the matching internal secret values as Worker secrets:
- `FRIENDSHIP_REGISTRY_INTERNAL_ACCESS_SECRET`
- `ENROLLMENT_REGISTRY_INTERNAL_ACCESS_SECRET`

The target Registry Workers must separately have:
- `REGISTRY_INTERNAL_ACCESS_SECRET`
- `ENROLLMENT_INTERNAL_ACCESS_SECRET`

Each secret must be high-entropy and at least 32 characters. Provision out-of-band through the deployment platform's secret manager; never commit values, expose them to Android/browser, or paste them into chat. Service Bindings are still required; possession of a secret alone is not an approved public access path.

## Security properties and limitations

- Both private lookup endpoints reject requests carrying an `Origin` header and require the internal secret.
- Exact request/response shapes are enforced; missing, malformed, inactive, revoked, mismatched, or corrupt records fail closed.
- The binding state machine independently recomputes both returned SPKI fingerprints and checks Root-to-identity fingerprint equality.
- No FCM token is returned by either adapter.
- The current candidate Wrangler files are isolated configurations; the required caller-side Service Binding configuration and deployment are not part of this change.
- These endpoints remain inactive until explicitly configured and deployed in an isolated Staging environment.
- Unit tests prove code-level contract behavior only. They do not prove a live Service Binding, Durable Object namespace, FCM delivery, Android notification, or audible lock-screen ringing.

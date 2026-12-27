# E-ZERO server-side identity-installation binding state V1

Status: **ISOLATED STAGING STATE MACHINE + CONTRACT TESTS ONLY. Not a deployed Worker, not wired to a public route, and not proof of Registry interoperability.**

## What this change implements

`signaling/cloudflare/src/identity_installation_binding_state_v1.mjs` implements a dependency-injected server-side state machine:

- challenge issue only after two authoritative service-binding lookups return active records;
- one-use challenge with a maximum 60-second lifetime;
- exact challenge transcript match at completion;
- atomic consume-before-proof-check so concurrent/replayed completions cannot both proceed;
- two-key signature verification using registry-returned SPKIs and the existing canonical verifier;
- atomic unique binding record creation;
- binding record stores only relationship ID, identity/installation identifiers and fingerprints, statement hash, timestamp and status;
- no FCM token, signatures, private keys or SPKIs are stored in the binding record.

It has no public HTTP handler and imports no Cloudflare runtime APIs. A future private Durable Object wrapper must provide the documented storage contract and expose it only through a private Worker service binding.

## Required private adapters (not yet implemented)

The state machine deliberately fails closed unless both service bindings exist.

### Friendship Registry

Private service binding: `FRIENDSHIP_REGISTRY`

Request:
- URL: `https://friendship-registry.internal/v1/bindings/resolve-participant`
- protocol: `EZERO-BINDING-REGISTRY-1`
- relationshipId
- identityFingerprint

Exact response:
- `active: true`
- same `relationshipId`
- same `identityFingerprint`
- `identitySpki`: base64url SPKI for that participant, read from the authoritative active relationship

The Registry must independently confirm ACTIVE mutual friendship, participant membership, exact key fingerprint, and key-rotation/revocation status. Request fields are lookup criteria, never proof of authorization.

### Android Enrollment Registry

Private service binding: `ENROLLMENT_REGISTRY`

Request:
- URL: `https://enrollment-registry.internal/internal/v1/installations/resolve`
- protocol: `EZERO-BINDING-REGISTRY-1`
- installationId
- installationFingerprint

Exact response:
- `active: true`
- `rootActive: true`
- same `installationId`
- same `installationFingerprint`
- `installationSpki`: base64url SPKI read from the active Root-approved enrollment record

The Registry must independently confirm installation ownership, enrolled state, Root status and revocation state. No client-supplied SPKI is accepted.

**These two exact adapter endpoints are requirements, not existing routes.** The current PR #235 call-gate adapter exposes only `/v1/authorize-call`; it does not expose the binding participant lookup. The PR #231 enrollment candidate has no private installation lookup service-binding endpoint. Do not point this state machine at those services until they implement and test the exact contracts.

## Current blocking protocol mismatch

The identity-binding canonical protocol and PR #321 QR envelope require `relationshipId` to be exactly 64 lowercase hexadecimal characters.

PR #235's saved-friend call authorization adapter accepts `relationshipId` as 16–128 URL-safe opaque characters, and its own test fixture uses `relationship_1234567890`.

These are not interchangeable. Before Registry integration, choose one authoritative relationship-ID representation and update the friendship Registry, call-gate, binding statement, QR schema and tests together. This PR intentionally does not silently translate IDs or weaken validation.

## Lifecycle

1. `issueIdentityInstallationBindingChallenge` validates exact request fields, calls both private registries, then stores a random challenge and returns the canonical statement.
2. Browser obtains explicit user consent and signs the exact canonical statement with the existing non-extractable identity key.
3. Android scans the identity-approval QR, verifies it is scoped to its own installation, and signs the same canonical statement with its Android Keystore key.
4. `completeIdentityInstallationBinding` atomically consumes the challenge before asynchronous checks. A bad proof consumes the challenge and requires a fresh challenge.
5. It resolves both registries again, verifies both P-256 signatures against registry-returned SPKIs, then atomically creates a unique ACTIVE binding record.
6. Duplicate or replay completion fails closed.

## Important concurrency / revocation boundary

Challenge consumption and binding creation use the caller's synchronous atomic storage transaction. A real Cloudflare Durable Object wrapper must use its own Durable Object storage transaction and single-object ownership.

The two independent registries cannot participate in one cross-service atomic transaction. Therefore this candidate does not implement dispatch. Any future push dispatcher must re-check live friendship, participant key, enrolled installation and Root revocation immediately before every send. A stored ACTIVE binding alone is never sufficient authorization. Registry outage or malformed responses must stop processing.

## Test evidence

`tests/ezero_identity_installation_binding_state_v1.test.mjs` covers:
- active friendship + active installation challenge issue;
- missing/inactive friendship, inactive installation and revoked Root fail closed;
- strict request fields and current relationship-ID mismatch;
- valid dual-signature completion and minimal binding record;
- replay rejection;
- concurrent one-use completion;
- invalid signature consumes challenge;
- statement substitution rejected.

The tests use mock private bindings and in-memory synchronous storage. They prove the state machine contract only; they do not prove live Registry services, Durable Object transactions, Android QR, FCM, notifications, or audible ringing.

## Release boundary

- Draft Staging PR only.
- No public route, Wrangler binding, secret, FCM dispatch, merge or deployment.
- No changes to a05 browser calling, saved friends, WebRTC, friend QR or production Render.
- Resolve the relationship-ID mismatch and implement real private Registry adapters before calling this integration-ready.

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
- no FCM token, signatures, private keys or SPKIs are stored in the binding record;
- challenge issuance performs a bounded opportunistic cleanup of expired, never-completed challenges (maximum 100 records per scan).

It has no public HTTP handler and imports no Cloudflare runtime APIs. The storage adapter must provide `get`, `put`, `delete`, `list({ prefix, limit })` and synchronous `transactionSync`; `list` must return the Cloudflare Durable Object storage Map contract. Each issue operation scans at most 100 `binding-challenge:` records and deletes only valid `ISSUED` records whose 13-digit expiry is at or before the supplied current time. This opportunistic cleanup does not replace future TTL alarms or storage monitoring. A future private Durable Object wrapper must provide this contract and expose it only through a private Worker service binding.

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
- `rootFingerprint`: lowercase SHA-256 fingerprint of the Root key that approved this enrolled installation
- same `installationId`
- same `installationFingerprint`
- `installationSpki`: base64url SPKI read from the active Root-approved enrollment record

The Enrollment Registry adapter must resolve the server-generated 32-character canonical base64url `installationId` to exactly one enrolled device record, recompute `installationFingerprint` from the stored SPKI, and return authoritative `rootFingerprint`, `active`, and `rootActive` state. It must not return FCM tokens or accept a client-supplied SPKI. The Friendship Registry adapter must independently resolve the active relationship participant SPKI. The Registry must independently confirm installation ownership, enrolled state, Root status and revocation state. It must return the Root fingerprint from the authoritative enrollment record; it must not accept a caller-supplied Root fingerprint as proof. The state machine requires `rootFingerprint` to equal the saved-friend `identityFingerprint` normalized from uppercase colon-separated hex to lowercase hex. No client-supplied SPKI is accepted.

**These two exact adapter endpoints are requirements, not existing routes.** The current PR #235 call-gate adapter exposes only `/v1/authorize-call`; it does not expose the binding participant lookup. The PR #231 enrollment candidate has no private installation lookup service-binding endpoint. Do not point this state machine at those services until they implement and test the exact contracts.

## Relationship ID compatibility — audited against the real saved-friend producer

The current browser Trusted Friends implementation in `js/ezero_connect_trust_v1.js` derives each saved-friend `relationshipId` as:

`SHA-256(UTF-8(stableCanonical(mutual-trust transcript)))`

The result is exactly 64 lowercase hexadecimal characters. It is stored as the IndexedDB contact key and returned by the trusted-contact save/list/read APIs. The call-invite verifier in `signaling/ezero-connect-v1/inbox_protocol.mjs` accepts a broader URL-safe 16–128-character syntax, so it also accepts this real 64-character lowercase-hex value.

PR #235's test fixture uses `relationship_1234567890`, but that is a synthetic opaque fixture; it is not the format produced by the current browser Trusted Friends module. It should not be treated as the production relationship ID format.

Therefore the binding/QR contract's exact 64-lowercase-hex validation is compatible with the current real saved-friend ID producer. The apparent mismatch was a test-fixture ambiguity, not proof of a production-format conflict. Keep the strict SHA-256 format for this protocol; do not loosen it to accept arbitrary opaque IDs.

Remaining Registry integration work is still real: PR #235 adds only the call-authorization adapter, not the participant-SPKI lookup endpoint required by binding; PR #231's Android enrollment candidate does not yet expose the private installation lookup service required here. The authoritative adapters must independently resolve and verify the exact active relationship participant and enrolled Root-approved installation.

## Additional enrollment identity gap found in PR #231

The current Android enrollment candidate and client continue to use `device_fp` (SHA-256 of the Android Keystore SPKI) and `root_fp` for cryptographic enrollment and FCM token registration. The enrollment record now additionally stores the server-generated opaque `installationId`, while Android validates and persists that ID only after the Worker confirms successful enrollment.

The candidate still has no private lookup endpoint or service binding that returns an installation record by `installationId`. Do not silently substitute `device_fp` for `installationId`: they are different identifiers with different semantics.

### Private Registry lookup contract

The private binding service will call two independent service-binding adapters:

- Friendship lookup: `{ relationshipId, identityFingerprint }` → `{ active, relationshipId, identityFingerprint, identitySpki }`, sourced from the authoritative mutual-friend Registry.
- Enrollment lookup: `{ installationId }` → `{ active, rootActive, installationId, installationFingerprint, installationSpki, rootFingerprint }`, sourced from the authoritative Android Enrollment Registry. The adapter recomputes the installation fingerprint from the stored SPKI and verifies the opaque ID maps to exactly one record. It returns no FCM token.

The binding state machine rejects absent, malformed, inactive, revoked, duplicate, or mismatched records. Both adapters remain unimplemented; no public lookup route is authorized.

### Account-to-Root proof — contract decision

The current browser code provides a direct, testable key relationship: `js/ezero_connect_identity_v1.js` and `js/ezero_connect_root_signer_v1.js` use the same IndexedDB database (`ezero-connect-device-identity`), object store (`device-keys`) and record (`primary-device`). The Root signer therefore signs with the same non-extractable P-256 identity key used by the Trusted Friends participant. The browser Root signer emits a lowercase, unseparated SHA-256 fingerprint; Trusted Friends displays the same SPKI fingerprint as uppercase colon-separated bytes.

**Chosen server invariant:** the Enrollment Registry must return the authoritative `root_fp` as `rootFingerprint`; the binding state machine normalizes the friendship participant fingerprint and requires exact equality. A Root-approved Android installation is accepted for a friendship only when its Root key is exactly the same key as that friendship participant. This is not inferred from QR possession: enrollment already verifies the signature against the pre-provisioned active Root SPKI, while the Friendship Registry supplies the active participant SPKI. The binding state machine now enforces the equality at both challenge issue and completion.

This is a source-contract decision, not proof that the future private adapters or live registries are implemented. The independently pinned Root SPKI on Android remains a separate local safety check; the server-side Root registry must still be provisioned out-of-band and fail closed.

### Installation ID — contract decision

Keep `installationId` distinct from `device_fp`. The chosen representation is a **server-generated opaque installation ID**: 24 cryptographically random bytes encoded as unpadded base64url (32 characters). Generate it only after successful Root-approved enrollment, persist it atomically alongside the enrollment record keyed by `device_fp`, and enforce uniqueness. Return it in the successful enrollment response so Android can persist it in app-private enrollment state and display it in the future device-binding QR. Do not regenerate it during token refresh or app restart. Re-enrollment after revocation must not silently reuse the revoked installation ID.

The existing `device_fp` remains the SHA-256 fingerprint of the Android Keystore SPKI and continues to bind signatures/token registration to the actual key. The opaque ID identifies the app installation record; it is not a substitute for cryptographic device proof.

**Current status:** PR #231 now issues a server-generated `installationId`, stores it atomically alongside the device record, returns it only after successful enrollment, and the Android candidate validates and persists it in app-private enrollment preferences. The QR envelope and private lookup endpoint are not yet integrated. The candidate still has no private lookup route or service binding; the next implementation must add the private Registry adapter and coordinated QR handoff tests. The private service must resolve the installation ID to the exact device_fp/SPKI/root_fp and revocation state; it must not accept client-chosen IDs or infer ownership from QR possession.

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
- strict request fields and SHA-256 relationship-ID format;
- valid dual-signature completion and minimal binding record;
- replay rejection;
- bounded cleanup of expired, never-completed challenges while preserving live challenges;
- concurrent one-use completion;
- invalid signature consumes challenge;
- statement substitution rejected.

The tests use mock private bindings and in-memory synchronous storage. They prove the state machine contract only; they do not prove live Registry services, Durable Object transactions, Android QR, FCM, notifications, or audible ringing.

## Release boundary

- Draft Staging PR only.
- No public route, Wrangler binding, secret, FCM dispatch, merge or deployment.
- No changes to a05 browser calling, saved friends, WebRTC, friend QR or production Render.
- Implement real private Registry adapters and Cloudflare Durable Object storage before calling this integration-ready.

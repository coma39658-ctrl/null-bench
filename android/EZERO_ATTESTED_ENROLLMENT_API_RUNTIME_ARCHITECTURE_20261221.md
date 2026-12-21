# E-ZERO Attested Android Enrollment — API and Runtime Architecture

Status: DESIGN ONLY / NOT IMPLEMENTED / NO DEPLOYMENT AUTHORIZATION

Base protocol: `android/ROOT_APPROVED_ANDROID_DEVICE_ENROLLMENT_PROTOCOL_V2.md`

This document defines a proposed API boundary and verifier runtime architecture for a future isolated staging implementation. It does not change the V2 protocol, select production credentials, create secrets, configure Firebase, upload FIDs, change Android runtime code, or authorize deployment.

## 1. Decision summary

### Recommended architecture for a future isolated staging build

1. **Cloudflare Enrollment Worker + Durable Object** remains the public API and authoritative enrollment state machine.
2. **A separate JVM verifier service** runs the existing pinned Kotlin/JVM Android Key Attestation verifier. It is a new isolated service, not the existing a05 Render service and not an existing active Worker.
3. The Enrollment Worker calls the verifier over HTTPS using two independent protections:
   - a Cloudflare Access Service Auth token at the protected service edge; and
   - a request-level HMAC signature over timestamp, one-time request nonce, request ID, and body digest, checked by the verifier.
4. The verifier is stateless with respect to enrollment decisions: it validates the supplied chain against the expected challenge and server-derived policy, returns a bounded result, and does not create or approve device records.
5. The Enrollment Durable Object remains the only authority for challenge consumption, Root approval, FID binding, rotation, revocation, and enrollment state transitions.
6. The existing a05 page, signaling Worker, trusted-inbox Worker, Render preview service, saved friends, fingerprints, STUN/TURN and deployment settings remain outside this design.

**Important network constraint:** a Render Private Service is not directly reachable from a Cloudflare Worker through Render's private network. Render private networking is for services in the same Render workspace/region. Therefore, do not choose a Render Private Service as the direct verifier target for a Cloudflare Worker. If Render is selected for the isolated JVM verifier, it would need a separately protected HTTPS ingress (for example, a dedicated web service behind Cloudflare Access) plus application-level request authentication. This would be a new service; it must not reuse or modify the known a05 service.

No hosting provider is selected or provisioned by this document. The recommended logical separation is decided; the exact host and operational owner remain an approval gate.

## 2. Runtime options considered

| Option | Assessment | Decision |
|---|---|---|
| Run the current Kotlin/JVM verifier directly inside the existing Cloudflare Worker | The Worker runtime is JavaScript/V8; the current verifier and pinned upstream library are JVM code. No evidence establishes that this JVM module can run there unchanged. | REJECT |
| Reimplement the full certificate/CBOR/Android attestation policy in ad-hoc Worker JavaScript | Duplicates security-critical policy and risks parser, path-validation, extension and revocation inconsistencies. | REJECT as first implementation |
| Compile the existing JVM verifier unchanged to WebAssembly | Cloudflare supports precompiled Wasm modules, but that does not make JVM bytecode or JVM dependencies directly executable as Wasm. A port and dependency compatibility proof would be needed. | DEFER; research prototype only |
| Separate, isolated JVM verifier service called by the Enrollment Worker | Preserves the pinned verifier implementation and creates a narrow server-to-server trust boundary. Requires protected ingress, request authentication, availability handling and operational ownership. | RECOMMENDED for isolated staging design |

Cloudflare's Wasm documentation describes precompiled Wasm module execution and notes runtime and binary-size considerations. It is not evidence that the current JVM verifier can be loaded unchanged. Any future Wasm option must first prove a reproducible build, dependency compatibility, certificate fixture tests, revocation tests, resource bounds and exact parity with the JVM verifier.

## 3. Component responsibilities

### A. Enrollment API Worker

- Validates HTTP method, content type, origin policy, bounded body size and authentication.
- Authenticates Root requests using the real existing Root session issuer; the V1 candidate HMAC session format must not be assumed to be the actual E-ZERO Root session.
- Reads expected Root owner, Root fingerprint, package allowlist, challenge and enrollment state from trusted server-side records.
- Generates and stores the attestation challenge.
- Calls the verifier adapter only with server-derived expected challenge and package/certificate policy.
- Never trusts a client-supplied device fingerprint, package identity, certificate digest, security level or boot state as verified facts.
- Performs all state changes through conditional, atomic Durable Object transitions.
- Does not accept FID until the state is `APPROVED_PENDING_FID`.

### B. Enrollment Durable Object

The Durable Object is the single source of truth for each enrollment. It stores only what is required for the protocol, with explicit expiry and deletion rules.

Suggested state machine:

```text
CHALLENGE_ISSUED
    |
    v
ATTESTATION_SUBMITTED
    |
    v
VERIFYING
    |----------------------|
    v                      v
ATTESTED_PENDING_ROOT_APPROVAL   ATTESTATION_REJECTED
    |
    v
APPROVED_PENDING_FID
    |
    v
ACTIVE_FID_BOUND
    |
    |---- FID_ROTATION_PENDING -> ACTIVE_FID_BOUND
    |
    v
REVOKED
```

Additional terminal/error states: `CHALLENGE_EXPIRED`, `VERIFIER_UNAVAILABLE`, `ROOT_APPROVAL_REJECTED`, `FID_BINDING_REJECTED`.

Rules:

- Every state transition uses compare-and-set semantics inside a Durable Object storage transaction.
- An attestation challenge can be consumed only once.
- Duplicate requests with the same request ID and identical body digest return the stored idempotent outcome; a different body for the same request ID is rejected.
- A verifier timeout or unavailable verifier fails closed. It never becomes a successful attestation and never triggers an unattested fallback.
- If verification is interrupted, the challenge expires or the enrollment returns to a documented retry state only through an explicit safe transition. Do not leave a permanent `VERIFYING` lock.
- Durable Object alarms are cleanup aids, not the security authority for expiry. Every API request checks expiry against server time.
- Alarm handlers must be idempotent because Cloudflare documents at-least-once alarm execution.

### C. Attestation verifier service

- Uses the pinned Kotlin/JVM verifier and pinned upstream Android Key Attestation source.
- Accepts only authenticated server-to-server requests from the Enrollment Worker.
- Receives the expected challenge, exact package name and certificate digest from the Worker; it does not derive policy from Android's claims.
- Validates certificate chain, trust anchor, certificate validity, revocation, challenge equality, AttestationApplicationId, leaf public key/SPKI equality, minimum TEE security level, locked device and verified boot.
- Returns only a bounded structured verdict and coarse rejection code.
- Does not store enrollment state, approve a Root, bind an FID, send FCM, or receive call material.
- Does not log certificate chains, raw SPKI, attestation extension payloads, Root tokens, HMACs or request bodies.
- Has bounded request size, chain length, execution time and memory. Any parser or revocation failure rejects the request.

### D. Root browser

- Uses the existing authenticated Root session and existing Root key; no replacement Root identity or silent bootstrap.
- Displays only server-verified Android identity and attestation facts.
- Requires an explicit user approval action.
- Signs the exact domain-separated V2 approval transcript.
- Does not receive or display an FID during attestation or approval.

### E. Android app

- Receives the short-lived challenge envelope from the Root-approved transfer.
- Creates a fresh P-256 Android Keystore key with the server challenge set before key generation.
- Sends the leaf-first certificate chain and SPKI; never sends private key bytes or FID during attestation.
- Does not silently downgrade if hardware attestation is unavailable.
- Binds or refreshes FID only after receiving the server-authenticated Root approval receipt and a fresh FID-binding challenge.

## 4. Proposed API contract

All endpoints are proposed contracts, not implemented routes. Exact route versioning, serialization and field limits must be finalized in the implementation RFC before code.

### 4.1 Root starts challenge

`POST /v2/android/enrollments/challenges`

Authentication: existing Root session plus Root identity binding, validated by the real server-side Root session issuer.

Request fields:
- `capability`: exactly `INCOMING_CALL_WAKE`
- `client_request_id`: random idempotency identifier

The server chooses package name and signing-certificate digest from its own staging allowlist. It creates a 32-byte attestation challenge, a separate challenge ID and nonce, and an expiry no longer than 60 seconds.

Response:
- `enrollment_id`
- `challenge_id`
- `attestation_challenge` (base64url)
- `expected_origin`
- `package_name`
- `expires_at`
- `transfer_payload` (short-lived challenge transfer only)

No FID, FCM token, Room, Guest Token, invite URL, SDP, contacts or media fields are permitted.

### 4.2 Android submits attestation

`POST /v2/android/enrollments/{enrollment_id}/attestation`

Authentication: one-time challenge possession plus device proof-of-possession; the challenge itself is not treated as a trusted identity.

Request fields:
- `challenge_id`
- `request_id`
- `device_spki`
- `certificate_chain` (leaf first)
- `proof_of_possession`
- `client_package_claim` (diagnostic/consistency only; never authoritative)
- `client_cert_digest_claim` (diagnostic/consistency only; never authoritative)

The Worker loads expected challenge and package/certificate policy from server state. It marks the exact enrollment attempt `VERIFYING`, calls the verifier adapter, then atomically commits either `ATTESTED_PENDING_ROOT_APPROVAL` or a fail-closed rejection. The server derives the device fingerprint from the verified SPKI.

No FID is accepted on this route.

### 4.3 Root retrieves and approves verified device

`GET /v2/android/enrollments/{enrollment_id}`

Authentication: existing Root session and exact owner binding.

The response exposes only the server-verified review fields: device fingerprint, package name, signing-certificate digest, security level, verified-boot state, capability, issue/expiry and state.

`POST /v2/android/enrollments/{enrollment_id}/root-approval`

Authentication: Root session plus Root P-256 signature over the exact V2 domain-separated approval transcript. Server checks owner, Root fingerprint, verified device fingerprint, capability, origin/audience, expiry and one-time state, then atomically transitions to `APPROVED_PENDING_FID`.

### 4.4 Android binds FID after approval

`POST /v2/android/enrollments/{enrollment_id}/fid-challenges`

Authentication: server-authenticated approval receipt and enrolled Android key proof. Returns a fresh single-use FID-binding challenge.

`POST /v2/android/enrollments/{enrollment_id}/fid-binding`

Request fields:
- `fid` (opaque string; no assumed format or length)
- `fid_challenge_id`
- `request_id`
- `device_signature`

The signature binds enrollment ID, approval-receipt hash, exact FID, device fingerprint, nonce, audience and expiry. The server atomically binds the FID to the exact approved device and stores it encrypted at rest.

### 4.5 FID lifecycle

- `POST /v2/android/enrollments/{enrollment_id}/fid-refresh`: requires a new challenge and proof from the same attested Android key; rotation replaces only that device's old FID.
- `POST /v2/android/enrollments/{enrollment_id}/revoke`: Root-authenticated explicit revocation; atomically disables the device, removes FID binding and pending wake references, and invalidates outstanding challenges.

No public endpoint may look up whether an arbitrary FID belongs to another user. FID uniqueness conflicts fail closed.

## 5. Worker-to-verifier trust contract

The Worker-to-verifier call must be authenticated independently of the public Android/Root API.

Required controls:

1. HTTPS with certificate validation; no redirects.
2. Cloudflare Access Service Auth policy for the dedicated verifier ingress, using a dedicated service token stored only as a secret binding. Do not use a human browser session.
3. A second request-level HMAC over:
   - fixed protocol/domain string;
   - request ID;
   - timestamp;
   - one-time nonce;
   - HTTP method and fixed path;
   - SHA-256 of the exact request body.
4. Verifier rejects expired timestamps, wrong audience/path, malformed signatures, repeated nonces, mismatched body digests and unknown key IDs.
5. Nonce replay protection must use durable shared storage or a rigorously idempotent request ledger; process memory alone is insufficient.
6. Rotate the service token and HMAC key independently. No credentials in Git, Wrangler vars, APK, logs or CI output.
7. Verifier response is authenticated or integrity-bound to the request ID and contains only:
   - request ID;
   - `VERIFIED` or `REJECTED`;
   - server-derived device fingerprint when verified;
   - coarse rejection code;
   - verified package/certificate binding;
   - security level and verified boot summary.
8. The Enrollment Worker validates the response schema and request ID before making any state transition.

A service token alone does not replace request-level replay protection. A signed request alone does not replace TLS or Access ingress authentication.

## 6. Runtime hosting decision gates

Before selecting a host, compare these options with actual account/network constraints:

- Dedicated Render Web Service with public HTTPS ingress protected by Cloudflare Access Service Auth and request HMAC. This is the leading candidate if the existing workspace supports a separately isolated service and its operational owner accepts the public ingress model.
- Another managed JVM host with equivalent authenticated ingress and documented secret management.
- A proven Kotlin/Wasm port only if the verifier and all required dependencies compile and pass the same conformance suite. This is not the default.

Do not select a Render Private Service for direct Cloudflare Worker calls: Render private networking is limited to Render services in the same workspace and region. A Cloudflare Worker is outside that network.

No host, region, compute plan, domain, Access application, service token, HMAC key, database or secret is selected or created here. Cost, availability, region, incident ownership and backup/recovery requirements remain open review items.

## 7. Required test gates

### Gate A — API and state machine
- Root session missing/expired/wrong audience/wrong owner rejected.
- Package/certificate values always derived from server allowlist.
- Challenge expiry, replay, duplicate and concurrent submissions are rejected atomically.
- Idempotent retry returns the same outcome only for the same request ID and body digest.
- Verifier outage, timeout, malformed response and signature failure fail closed.

### Gate B — verifier service
- Reuse the pinned Google attestation fixture tests.
- Add service API tests for valid/invalid chain, wrong challenge, package, certificate digest, SPKI, revocation, TEE/StrongBox policy, locked boot and verified boot.
- Test request HMAC, timestamp skew, nonce replay, body tampering, wrong audience and Access rejection.
- Prove no certificate chain, SPKI, Root session or FID appears in logs.

### Gate C — Android
- Prove `setAttestationChallenge` is set before key generation.
- Prove certificate chain and SPKI correspond to the generated Keystore key.
- Prove no FID leaves Android before Root approval.
- Prove FID bind/refresh uses a new challenge and the same enrolled key.
- Test unsupported attestation with explicit failure and no fallback.

### Gate D — operational/security review
- Root session issuer integration confirmed against real source.
- Hosting and ingress topology reviewed.
- Secret creation and rotation plan reviewed; no secret printed in shell history or CI.
- Revocation and incident response tested.
- Explicit authorization required before any real secret, Firebase config, service creation, FID collection, Worker wiring or deployment.

### Gate E — phone proof
- Real device attestation from a supported Android phone.
- Root reviews and approves the verified device.
- FID is bound only after approval.
- Later, separately prove locked/background FCM delivery and exact one-tap a05 invite consumption on two phones.
- CI success, static contract success and APK compilation are not physical-device proof.

## 8. Explicit non-goals

This architecture document does not:
- implement any endpoint or runtime adapter;
- change the V2 normative protocol;
- generate real or test credentials;
- create Cloudflare Access tokens, HMAC secrets or Firebase configuration;
- upload or bind any FID;
- change Android Keystore generation or APK BuildConfig;
- wire FCM sender to a Worker;
- alter a05, friends, fingerprints, signaling, trusted inbox, STUN/TURN, Render preview or active deployments;
- create a Render service, Cloudflare Worker, database, domain or Access application;
- open a PR, merge, or deploy.

## 9. Official references reviewed

- Android Developers, Verify hardware-backed key pairs with key attestation: https://developer.android.com/privacy-and-security/security-key-attestation
- Cloudflare Workers, WebAssembly: https://developers.cloudflare.com/workers/runtime-apis/webassembly/
- Cloudflare Workers, Wasm in JavaScript: https://developers.cloudflare.com/workers/runtime-apis/webassembly/javascript/
- Cloudflare Workers, Service bindings: https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/
- Cloudflare Workers, outbound mTLS bindings: https://developers.cloudflare.com/workers/runtime-apis/bindings/mtls/
- Cloudflare One, Service tokens: https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/
- Cloudflare Durable Objects, Alarms: https://developers.cloudflare.com/durable-objects/api/alarms/
- Render, Private Services: https://render.com/docs/private-services
- Render, Private Network: https://render.com/docs/private-network


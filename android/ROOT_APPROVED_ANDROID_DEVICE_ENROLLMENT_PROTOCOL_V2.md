# E-ZERO Root-Approved, Attested Android Enrollment — Protocol V2

Status: DESIGN / TESTED CONTRACT ONLY / NOT IMPLEMENTED. This document is the normative enrollment sequence for future isolated implementation. V1 is retained as historical design context; this V2 corrects the attestation ordering.

## 1. Security boundary

- The browser Root identity and Android installation identity are distinct P-256 identities.
- Android private keys are generated and retained in Android Keystore; private key bytes never leave the device.
- A Firebase Installation ID (FID) is only a delivery-routing identifier. It is not identity, friendship, consent, or authorization.
- No FID, FCM token, Room, Guest Token, invite URL, SDP, contact list, caller alias, or media data is accepted during attestation or Root approval.
- Client-supplied package name, certificate digest, SPKI, and certificate chain are untrusted input until server verification. The server derives the accepted package/certificate policy from its own allowlist and verifies the attested key against the leaf certificate.
- All attestation and Root approval checks occur on trusted server infrastructure, never on the Android device being attested.

## 2. Runtime boundary

The current verifier is a Kotlin/JVM library. It is not directly executable inside the Cloudflare Workers JavaScript runtime. The current Cloudflare enrollment candidate does not call it. A future integration must use an authenticated server-to-server verifier adapter (or another reviewed compatible runtime) and must fail closed if that verifier is unavailable. Do not copy the verifier's policy into an unreviewed JavaScript approximation.

No hosting provider or deployment target is selected by this protocol. Runtime selection requires a separate review of authentication, private networking, availability, secret handling, cost, and operational ownership.

## 3. Protocol sequence

### A. Root starts an enrollment challenge

1. The already-enrolled Root browser authenticates to the enrollment service using its existing Root session. The service verifies the session signature, Root fingerprint, owner binding, expiry, audience, and active Root registry record.
2. The Root browser requests one device enrollment with the exact capability INCOMING_CALL_WAKE.
3. The service selects the package name and signing-certificate SHA-256 digest from a server-side staging allowlist. Values sent by Android may select a candidate only; they never override the allowlist.
4. The service generates a cryptographically random 32-byte attestation challenge and a separate random challenge ID/nonce. It stores the challenge server-side, bound to Root owner/fingerprint, expected package and signing certificate digest, capability, origin/audience, issue time, and expiry.
5. Challenge lifetime is at most 60 seconds. It is single-use. The Root UI transfers the challenge to the intended Android installation using a short-lived QR/deep link. The transfer contains no FID or call material.

### B. Android creates an attested installation key

1. Android validates the challenge envelope, expected origin/audience, purpose, size, and expiry. It does not trust a challenge copied from another origin.
2. Android generates a fresh P-256 key pair with the server challenge bytes supplied to KeyGenParameterSpec.Builder.setAttestationChallenge(...) before key generation.
3. Android obtains the leaf-first X.509 certificate chain with KeyStore.getCertificateChain(), and exports the corresponding public key as SPKI.
4. Android sends only the challenge ID, public SPKI, certificate chain, package identity metadata, and a proof-of-possession signature over the protocol-defined challenge transcript. It sends no FID.
5. If the platform cannot produce a usable attestation chain, the client reports an explicit unsupported/failed state. It must not silently downgrade to an unattested key for incoming-call wake authorization.

### C. Trusted server verifies attestation

1. The enrollment service loads the outstanding challenge and expected package/certificate policy from server-side state. It never accepts an expected challenge or policy supplied by the client.
2. A trusted server-side verifier validates the certificate path to Google's Android attestation trust anchor, certificate validity, revocation status, attestation challenge equality, exact AttestationApplicationId, and the leaf attested public key equality with the submitted SPKI.
3. The verifier enforces the configured minimum security level (TEE; StrongBox may satisfy it), locked device, and verified boot. Revocation lookup failure, stale/invalid challenge, unknown trust anchor, malformed chain, policy mismatch, or verifier outage rejects enrollment.
4. The server computes the SHA-256 fingerprint from the verified SPKI and atomically consumes the attestation challenge. The client cannot choose the resulting fingerprint or the expected policy.
5. The resulting record is ATTESTED_PENDING_ROOT_APPROVAL, not active. No FID is stored or accepted at this stage.

### D. Root explicitly approves the verified device

1. The Root UI retrieves the pending record through its authenticated Root session.
2. It displays the server-verified device fingerprint, package name, signing-certificate digest, attestation security level, verified-boot state, and requested capability.
3. Only a direct user approval action causes the Root browser to sign a canonical, domain-separated approval message binding the Root owner/fingerprint, verified Android fingerprint, package/certificate, capability, audience, challenge ID, and expiry.
4. The server verifies the signature against the already enrolled Root public key and atomically transitions the exact record to APPROVED_PENDING_FID. Duplicate, altered, expired, wrong-owner, or replayed approvals fail.

### E. Android binds its FID after approval

1. Only after Android receives a server-authenticated approval receipt may it submit its current FID.
2. The server issues a fresh single-use FID-binding challenge. Android signs a canonical transcript binding enrollment ID, approval-receipt hash, FID, device fingerprint, nonce, audience, and expiry with the attested Keystore private key.
3. The server verifies the receipt, device signature, exact active enrollment, fresh challenge, and FID uniqueness. It atomically binds the FID to that device.
4. The FID is encrypted at rest with a server-managed encryption key. Plain FIDs must not appear in logs, URLs, QR codes, analytics, crash reports, Git, or client-visible diagnostics.
5. FID is never accepted as proof of device identity. FCM is only a delivery transport.

### F. FID lifecycle and revocation

- Every authenticated Firebase onRegistered() callback refreshes the binding with a new server challenge and signature from the same enrolled Android key.
- FID rotation atomically replaces only the same device's previous FID.
- onUnregistered() revokes the matching binding and prevents future sends.
- Root revocation disables the device, removes its FID binding and pending wake references, and invalidates outstanding challenges.
- FID uniqueness conflicts fail closed; they never silently reassign another owner's device.
- Until these endpoints and client callbacks are implemented and reviewed, the current Android callbacks remain no-op and no FID upload is permitted.

## 4. Required negative and positive tests

1. Reject unauthenticated Root start requests, expired Root sessions, wrong audience, inactive Root, and owner/fingerprint mismatch.
2. Reject missing, expired, altered, duplicate, replayed, or cross-origin attestation challenges.
3. Prove Android calls setAttestationChallenge before generating the key and sends no FID during attestation.
4. Reject invalid certificate path, untrusted root, revoked certificate, revocation-service outage, wrong attestation challenge, wrong package, wrong signing-certificate digest, wrong SPKI, software-only security level, unlocked device, and unverified boot.
5. Verify server-derived device fingerprint; never trust a client-supplied fingerprint.
6. Reject Root approval with wrong key, owner, fingerprint, capability, audience, expiry, or already-consumed challenge.
7. Reject FID binding before Root approval, invalid receipt, wrong device signature, stale nonce, duplicate FID, and cross-owner FID conflict.
8. Verify FID rotation and unregister affect only the exact enrolled device; Root revocation prevents all subsequent sends.
9. Assert FID is encrypted at rest and absent from logs, URLs, QR codes, analytics, and test output.
10. Assert verifier outage and unavailable secrets/storage fail closed.
11. Keep FCM push payload limited to an opaque short-lived Wake ID; never include Room, Guest Token, invite URL, SDP, contacts, or media.
12. Preserve the existing a05 page, signaling Worker, trusted-inbox Worker, saved friends, fingerprints, STUN/TURN, Render service, and deployment settings.

## 5. Current implementation status

- The current Android installation key helper does not yet create an attestation-bound key with a server challenge.
- The current Cloudflare candidate's start flow is not this V2 protocol; it does not authenticate the Root session at challenge creation and treats package/certificate values as client inputs checked against an allowlist.
- The current Kotlin verifier is a standalone server library and is not connected to the Cloudflare Worker candidate.
- The current Worker candidate has no FID bind, rotate, or revoke endpoint.
- The Android FID callbacks are no-op. No FID upload, Firebase project configuration, push delivery, or real-device attestation is enabled by this document.
- This branch contains design and static contract tests only. It does not implement an endpoint, create keys or secrets, alter Android runtime behavior, or deploy anything.

## 6. Implementation gates

1. Review and pass the V2 static contract tests.
2. Separately implement and test the attestation-bound Android key generation and authenticated Root challenge flow.
3. Select and implement a trusted server runtime adapter for the Kotlin verifier; test verifier outage and all negative attestation cases.
4. Implement Root review/sign/consume with concurrency and replay tests.
5. Implement FID bind/rotation/revoke with encryption-at-rest and no-log tests.
6. Complete security review of Root bootstrap, package/certificate policy, verifier runtime, secret handling, and revocation.
7. Obtain explicit approval before provisioning any secrets, Firebase project configuration, FID registration, Worker wiring, or deployment.
8. Complete real two-phone background/locked-screen delivery, one native Accept, exact a05 handoff, and two-way audio tests. CI success is not phone proof.

## 7. Explicit non-goals

No endpoint implementation, Android key-generation changes, FID collection/upload, Firebase configuration, production/staging credential, FCM send, Root UI change, a05 change, Worker wiring, Render change, merge, PR, or deployment is authorized by this protocol-only branch.

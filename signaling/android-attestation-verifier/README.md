# E-ZERO Android Server Attestation Verifier

Status: isolated verifier library candidate. It is not deployed, not exposed as an HTTP endpoint, and not connected to the Cloudflare enrollment Durable Object.

## Trust boundary

A trusted server adapter must load the outstanding single-use challenge, enrolled Android SPKI, package name, and signing-certificate digest from server-side state. It then calls `AndroidAttestationVerifier.verify()`. Never populate the expected challenge or policy from the client request.

The verifier uses Google's maintained `android/keyattestation` Kotlin library pinned as a Git submodule at commit `a933713dc758d7f2d224fe78a9fa77b113bae587`. This upstream library has no published Maven release, so the exact source is pinned rather than relying on a mutable branch or unverified artifact.

## Checks

- X.509 chain parsing and path validation to the Google Android Key Attestation trust anchors.
- Google certificate revocation status retrieval; failure to retrieve/parse revocation data rejects the request.
- Fresh server challenge equality using the library's ChallengeMatcher.
- Exact attested application package and signing-certificate SHA-256 digest.
- Attested public key equals the already registered Android SPKI.
- Minimum hardware security level (TEE by default; StrongBox satisfies it).
- Verified boot state and locked-device requirement.

Input sizes are bounded. Raw certificate chains and device identifiers are not logged or persisted by this library. The verifier returns coarse reason codes only.

## Deliberate limitations

- The current Cloudflare Worker does not call this module. A separately authenticated server-to-server adapter and one-time challenge state transition are still required.
- This module does not verify Google Play Integrity tokens. That is a separate server integration requiring a Google Cloud project and service-account secret; none is provisioned here.
- The candidate does not alter Android key generation, Firebase/FID, push, Root UI, a05, Render, QR, friends, active Workers, or deployment settings.
- No physical Android device attestation has been collected or verified.

## Build

Requires JDK 21 and Gradle 8.9+:

```sh
gradle -p signaling/android-attestation-verifier test
```

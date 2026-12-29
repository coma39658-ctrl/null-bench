# Offline Signed Friend-Pair Crypto Vectors V1

**TEST-ONLY / SYNTHETIC IDENTITIES / NO PRODUCTION KEYS**

This package supplies fixed offline vectors for the proposed E-ZERO pair-access protocol. It is intentionally disconnected from Workers, Durable Objects, Android, a05, FCM, WebRTC, Render, Cloudflare deployments, secrets, and production routes.

## Fixed fixtures

- Two synthetic P-256 identity public keys; the fixture contains only SPKI public keys.
- Test-only private scalars 1 and 2 were used offline to produce RFC 6979 deterministic ECDSA P-256/SHA-256 signatures. The private scalars are not included and must never be used outside test-vector reproduction.
- Signatures are 64-byte IEEE-P1363 `r || s`, represented as lowercase hex.
- V2 Pair ID uses the exact PR #355 UTF-8 preimage with LF bytes.
- A negative Pair ID vector uses literal backslash+n bytes and must produce a different digest.
- Legacy pair namespace uses its separate PR #345 domain.
- BLOCK has one synthetic participant signature.
- UNBLOCK uses the PR #365 `participantSources` + `coordinationOrigin` schema and two distinct signatures over the same exact canonical bytes.

## Run

Node.js 24, no third-party dependencies:

```sh
node --test tests/ezero_signed_pair_crypto_vectors_v1.test.cjs
```

## Scope and limits

The tests verify the supplied fixed preimages, SHA-256 digests, synthetic SPKI fingerprints, canonical fixture bytes for this ASCII/safe-integer vector subset, and fixed P-256 signatures. They check wrong-key and altered-byte rejection.

They do **not** implement the production RFC 8785 parser, duplicate-key detector, strict UTF-8/NFC boundary, server challenge issuance, Origin allowlist, Registry resolution, Pair DO transaction/concurrency, replay store, 30/120-second lifecycle, Legacy reconciliation, Worker routes, or Android behavior. They are not evidence of deployed behavior or physical-phone behavior.

The protocol remains proposed. Keep related PRs Draft until independent review and all remaining security gates are complete.

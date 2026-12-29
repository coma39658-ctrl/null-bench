# E-ZERO JCS Canonicalization Vectors V1

**TEST-ONLY / OFFLINE / NOT A PRODUCTION CANONICALIZER**

These tests use fixed examples from RFC 8785 Sections 3.2.2-3.2.4 and Appendix B. They check ECMAScript JSON primitive serialization, recursive object sorting by UTF-16 code units, UTF-8/hash stability, and the existing synthetic E-ZERO BLOCK/UNBLOCK strings.

## Important separation of rules

RFC 8785 preserves Unicode strings exactly; it does not normalize them. The E-ZERO signed-pair protocol separately requires the strict input boundary from PR #367 to reject non-NFC input before canonicalization. This test keeps those stages separate and verifies that the canonicalizer itself does not silently normalize.

RFC 8785 serializes negative zero as `0`. The E-ZERO protocol boundary may reject negative-zero input before JCS processing; that stricter application rule is not a change to RFC 8785.

The number vectors include general IEEE-754 binary64 values from RFC 8785 Appendix B. They do not change the E-ZERO statement schema or authorize fractional/exponent timestamps or state versions.

The included helper is a limited Node/ECMAScript test reference over parsed JSON-compatible values. It is not production-ready, does not replace PR #367's byte-level strict parser, and is not a general security implementation.

## Run

```sh
node --test tests/ezero_jcs_canonicalization_v1.test.cjs
```

No Worker, Durable Object, Android, a05, QR, FCM, WebRTC, STUN, Render/Cloudflare deployment, CORS, PUBLIC_ORIGIN, secrets, or production settings are changed. No production/private keys are included. Keep Draft pending independent review.

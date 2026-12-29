# E-ZERO Strict JSON Boundary Vectors V1

**TEST-ONLY / OFFLINE / NOT A PRODUCTION PARSER**

This isolated test package exercises protocol-boundary rejection cases relevant to the proposed PR #362/#364/#365 signed statements.

## Covered vectors

- Valid UTF-8 and valid NFC Unicode.
- Invalid UTF-8 byte sequences using fatal decoding; UTF-8 BOM is explicitly rejected, not silently stripped.
- Duplicate raw JSON keys and duplicate keys whose spellings differ only by JSON escape.
- Non-NFC object keys and string values.
- Unpaired UTF-16 surrogate escapes.
- Unsafe integers, negative zero, fractional and exponent numeric forms.
- Trailing data and malformed JSON escapes.
- Nested duplicate-key detection.

## Run

Node.js 24, built-in modules only:

```sh
node --test tests/ezero_strict_json_boundary_vectors_v1.test.cjs
```

## Important limits

The included recursive-descent boundary validator is a **test-only reference fixture**, not a production-ready parser and not a general RFC 8785/JCS implementation. It does not validate signatures, Origin allowlists, Registry state, Pair Coordinator transactions, replay protection, 30/120-second lifecycle, Legacy reconciliation, or deployed Worker behavior.

No production parser, Worker, Durable Object, Android app, a05 page, QR flow, FCM, WebRTC, STUN, Render/Cloudflare deployment, CORS, `PUBLIC_ORIGIN`, secrets, or production settings are changed. No private or production keys are present. Keep this work Draft until independent review.

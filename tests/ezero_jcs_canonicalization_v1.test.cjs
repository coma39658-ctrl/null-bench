"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const vectors = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "ezero_jcs_canonicalization_v1.json"), "utf8"));

function assertUnicodeScalarString(value) {
  for (let i = 0; i < value.length; i++) {
    const unit = value.charCodeAt(i);
    if (unit >= 0xD800 && unit <= 0xDBFF) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xDC00 && next <= 0xDFFF)) throw new TypeError("LONE_SURROGATE");
      i++;
    } else if (unit >= 0xDC00 && unit <= 0xDFFF) {
      throw new TypeError("LONE_SURROGATE");
    }
  }
}

function canonicalizeJcsFixture(value) {
  if (value === null || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "string") {
    assertUnicodeScalarString(value);
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("NON_FINITE_NUMBER");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return "[" + value.map(canonicalizeJcsFixture).join(",") + "]";
  }
  if (typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    const keys = Object.keys(value).sort(); // ECMAScript UTF-16 code-unit order, as required by JCS.
    return "{" + keys.map(key => {
      assertUnicodeScalarString(key);
      return JSON.stringify(key) + ":" + canonicalizeJcsFixture(value[key]);
    }).join(",") + "}";
  }
  throw new TypeError("UNSUPPORTED_VALUE");
}

function sha256(value) {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

test("RFC 8785 sample canonical bytes and digest match fixed vector", () => {
  const parsed = JSON.parse(vectors.sampleInput);
  const canonical = canonicalizeJcsFixture(parsed);
  assert.equal(canonical, vectors.sampleCanonical);
  assert.equal(sha256(canonical), vectors.sampleSha256);
});

test("RFC 8785 UTF-16 property ordering vector matches expected key order", () => {
  const parsed = JSON.parse(vectors.unicodeSortInput);
  assert.deepEqual(Object.keys(parsed).sort(), vectors.unicodeSortedKeys.map(JSON.parse.bind(null, '"')));
  const canonical = canonicalizeJcsFixture(parsed);
  const order = Object.keys(JSON.parse(canonical));
  assert.deepEqual(order, vectors.unicodeSortedKeys.map(s => JSON.parse('"' + s + '"')));
});

test("RFC 8785 Appendix B binary64 number serialization samples match", () => {
  for (const [hex, expected] of vectors.numberSamples) {
    const value = Buffer.from(hex, "hex").readDoubleBE(0);
    assert.equal(JSON.stringify(value), expected, hex);
  }
});

test("JCS preserves Unicode code points and does not normalize strings", () => {
  const decomposed = "e\\u0301";
  const canonical = canonicalizeJcsFixture({ value: decomposed });
  assert.equal(JSON.parse(canonical).value, decomposed);
  assert.notEqual(JSON.parse(canonical).value, decomposed.normalize("NFC"));
});

test("JCS serializes negative zero as zero; E-ZERO strict boundary policy remains a separate precondition", () => {
  assert.equal(canonicalizeJcsFixture(-0), "0");
});

test("non-finite numbers and lone surrogates are rejected", () => {
  assert.throws(() => canonicalizeJcsFixture(Number.NaN), /NON_FINITE_NUMBER/);
  assert.throws(() => canonicalizeJcsFixture(Number.POSITIVE_INFINITY), /NON_FINITE_NUMBER/);
  assert.throws(() => canonicalizeJcsFixture("\\uD800"), /LONE_SURROGATE/);
});

test("existing synthetic E-ZERO BLOCK and UNBLOCK signed strings are already JCS-canonical", () => {
  const sourcePath = path.join(__dirname, "fixtures", "ezero_signed_pair_crypto_vectors_v1.json");
  const source = JSON.parse(fs.readFileSync(sourcePath, "utf8"));
  for (const item of [source.block, source.unblock]) {
    const parsed = JSON.parse(item.canonicalUtf8);
    assert.equal(canonicalizeJcsFixture(parsed), item.canonicalUtf8);
    assert.equal(sha256(item.canonicalUtf8), item.sha256);
  }
});

"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const vectors = JSON.parse(fs.readFileSync(
  path.join(__dirname, "fixtures", "ezero_signed_pair_crypto_vectors_v1.json"), "utf8"
));

function sha256(bytes) {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

function computePairId(fingerprints) {
  const sorted = [...fingerprints].sort();
  const preimage = "E-ZERO-FRIEND-PAIR-COORDINATOR-V1\\n" + sorted[0] + "\\n" + sorted[1];
  return sha256(Buffer.from(preimage.replaceAll("\\\\n", "\\n"), "utf8"));
}

// Deliberately limited to this fixture's RFC 8785-compatible domain:
// ASCII strings, booleans/null if present, arrays, objects, and safe integers.
// This is not a general-purpose JCS implementation or a production parser.
function canonicalFixtureValue(value) {
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    assert.ok(Number.isSafeInteger(value), "fixture numbers must be safe integers");
    assert.ok(!Object.is(value, -0), "negative zero is forbidden");
    return String(value);
  }
  if (Array.isArray(value)) {
    return "[" + value.map(canonicalFixtureValue).join(",") + "]";
  }
  assert.equal(typeof value, "object");
  const keys = Object.keys(value).sort();
  return "{" + keys.map(k => JSON.stringify(k) + ":" + canonicalFixtureValue(value[k])).join(",") + "}";
}

function fingerprintFromSpki(spkiBase64) {
  const digest = crypto.createHash("sha256").update(Buffer.from(spkiBase64, "base64")).digest("hex").toUpperCase();
  return digest.match(/.{2}/g).join(":");
}

function verifyP1363(spkiBase64, message, signatureHex) {
  const key = crypto.createPublicKey({
    key: Buffer.from(spkiBase64, "base64"),
    format: "der",
    type: "spki"
  });
  return crypto.verify(
    "sha256",
    Buffer.from(message, "utf8"),
    { key, dsaEncoding: "ieee-p1363" },
    Buffer.from(signatureHex, "hex")
  );
}

test("synthetic participant SPKIs match the fixed authoritative fingerprints", () => {
  for (const participant of vectors.participants) {
    assert.equal(fingerprintFromSpki(participant.publicKeySpkiBase64), participant.fingerprint);
  }
});

test("V2 Pair ID uses sorted ASCII fingerprints and exact LF bytes", () => {
  const p = vectors.pairId;
  const preimage = Buffer.from(p.preimageHex, "hex");
  assert.equal(preimage.toString("utf8"),
    p.domain + "\n" + p.sortedFingerprints[0] + "\n" + p.sortedFingerprints[1]);
  assert.equal(sha256(preimage), p.sha256);

  const reversed = p.domain + "\n" + [...p.sortedFingerprints].reverse().sort().join("\n");
  assert.equal(sha256(Buffer.from(reversed, "utf8")), p.sha256);

  const negative = p.literalBackslashNNegative;
  assert.equal(sha256(Buffer.from(negative.preimageHex, "hex")), negative.sha256);
  assert.notEqual(negative.sha256, p.sha256);
});

test("Legacy pair namespace is domain-separated from the V2 Pair ID", () => {
  const legacy = vectors.legacyPairNamespace;
  assert.equal(sha256(Buffer.from(legacy.preimage, "utf8")), legacy.sha256);
  assert.notEqual(legacy.sha256, vectors.pairId.sha256);
});

test("BLOCK canonical bytes, digest, and fixed synthetic P-256 signature verify", () => {
  const block = vectors.block;
  const parsed = JSON.parse(block.canonicalUtf8);
  assert.equal(canonicalFixtureValue(parsed), block.canonicalUtf8);
  assert.equal(sha256(Buffer.from(block.canonicalUtf8, "utf8")), block.sha256);
  const signer = vectors.participants.find(p => p.fingerprint === block.signerFingerprint);
  assert.ok(signer);
  assert.equal(verifyP1363(signer.publicKeySpkiBase64, block.canonicalUtf8, block.signatureP1363Hex), true);
});

test("UNBLOCK has two sorted participant-source bindings and a separate coordination Origin", () => {
  const unblock = vectors.unblock;
  const parsed = JSON.parse(unblock.canonicalUtf8);
  assert.equal(canonicalFixtureValue(parsed), unblock.canonicalUtf8);
  assert.equal(sha256(Buffer.from(unblock.canonicalUtf8, "utf8")), unblock.sha256);
  assert.equal(parsed.participantSources.length, 2);
  assert.deepEqual(
    parsed.participantSources.map(x => x.fingerprint),
    [...parsed.participantSources.map(x => x.fingerprint)].sort()
  );
  assert.equal(parsed.coordinationOrigin, "https://coord.ezero.test");
  assert.equal(Object.hasOwn(parsed, "sourceOrigin"), false);
  assert.equal(Object.hasOwn(parsed, "sourceRelationshipId"), false);
  assert.equal(unblock.proofs.length, 2);
  assert.deepEqual(
    unblock.proofs.map(x => x.signerFingerprint),
    parsed.participantSources.map(x => x.fingerprint)
  );
});

test("both distinct UNBLOCK signatures verify over exactly the same canonical bytes", () => {
  const unblock = vectors.unblock;
  for (const proof of unblock.proofs) {
    const signer = vectors.participants.find(p => p.fingerprint === proof.signerFingerprint);
    assert.ok(signer);
    assert.equal(verifyP1363(signer.publicKeySpkiBase64, unblock.canonicalUtf8, proof.signatureP1363Hex), true);
  }
  assert.notEqual(unblock.proofs[0].signerFingerprint, unblock.proofs[1].signerFingerprint);
});

test("altered signed bytes and wrong participant keys are rejected", () => {
  const block = vectors.block;
  const a = vectors.participants[0];
  const b = vectors.participants[1];
  const changedBlock = block.canonicalUtf8.replace("https://alpha.ezero.test", "https://attacker.ezero.test");
  assert.equal(verifyP1363(a.publicKeySpkiBase64, changedBlock, block.signatureP1363Hex), false);
  assert.equal(verifyP1363(b.publicKeySpkiBase64, block.canonicalUtf8, block.signatureP1363Hex), false);

  const unblock = vectors.unblock;
  const changedUnblock = unblock.canonicalUtf8.replace("https://coord.ezero.test", "https://evil.ezero.test");
  assert.equal(verifyP1363(a.publicKeySpkiBase64, changedUnblock, unblock.proofs[0].signatureP1363Hex), false);
});

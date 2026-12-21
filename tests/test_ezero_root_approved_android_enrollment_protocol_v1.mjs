import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const protocol = await readFile(
  new URL("../android/ROOT_APPROVED_ANDROID_DEVICE_ENROLLMENT_PROTOCOL_V1.md", import.meta.url),
  "utf8"
);

const required = [
  "Status: DESIGN / NOT IMPLEMENTED",
  "The Root approves the exact Android public-key fingerprint",
  "It MUST NOT send the FID",
  "ANDROID_DEVICE_ENROLLMENT",
  "EZERO_ROOT_APPROVE_ANDROID_DEVICE_V1",
  "at most 60 seconds",
  "atomically marks the challenge consumed",
  "Only after receiving the server's signed approval receipt",
  "encrypted at rest",
  "onRegistered()",
  "onUnregistered()",
  "Root revocation",
  "opaque, short-lived Wake ID",
  "single native **Accept** action",
  "already approved a05 Guest call path",
  "no auto-answer",
  "No change to the a05 page",
  "real two-phone tests"
];
for (const phrase of required) {
  assert.ok(protocol.includes(phrase), `protocol must define: ${phrase}`);
}

const forbiddenClaims = [
  "IMPLEMENTED AND ACTIVE",
  "FID upload is enabled",
  "Root approval is automatic",
  "auto-answer is enabled"
];
for (const phrase of forbiddenClaims) {
  assert.ok(!protocol.includes(phrase), `protocol must not claim: ${phrase}`);
}

const begin = protocol.slice(
  protocol.indexOf("### A. Android begins enrollment"),
  protocol.indexOf("### B. Root reviews and approves")
);
assert.ok(!/`(?:fid|token)`/i.test(begin), "begin-enrollment request must not define an FID or token field");

const rootReview = protocol.slice(
  protocol.indexOf("### B. Root reviews and approves"),
  protocol.indexOf("### C. Server verifies and consumes approval")
);
assert.ok(!/`(?:fid|token)`/i.test(rootReview), "Root review must not expose an FID or token field");

const fidBinding = protocol.slice(
  protocol.indexOf("### D. Android proves possession and binds its FID"),
  protocol.indexOf("### E. FID lifecycle")
);
assert.ok(fidBinding.includes("Only after receiving the server's signed approval receipt"));
assert.ok(fidBinding.includes("Android signature"));
assert.ok(fidBinding.includes("encrypted at rest"));

console.log("PASS root-approved Android enrollment protocol static safety contract");

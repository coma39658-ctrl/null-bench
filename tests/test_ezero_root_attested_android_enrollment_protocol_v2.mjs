import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const protocol = await readFile(new URL("../android/ROOT_APPROVED_ANDROID_DEVICE_ENROLLMENT_PROTOCOL_V2.md", import.meta.url), "utf8");
const androidIdentity = await readFile(new URL("../android/app/src/main/java/com/ezero/connect/AndroidInstallationIdentity.kt", import.meta.url), "utf8");
const messaging = await readFile(new URL("../android/app/src/main/java/com/ezero/connect/IncomingCallMessagingService.kt", import.meta.url), "utf8");
const worker = await readFile(new URL("../signaling/cloudflare/src/root_approved_android_enrollment_v1.js", import.meta.url), "utf8");
const verifierReadme = await readFile(new URL("../signaling/android-attestation-verifier/README.md", import.meta.url), "utf8");

const required = [
  "Status: DESIGN / TESTED CONTRACT ONLY / NOT IMPLEMENTED",
  "not directly executable inside the Cloudflare Workers JavaScript runtime",
  "Root browser authenticates to the enrollment service",
  "server-side staging allowlist",
  "32-byte attestation challenge",
  "at most 60 seconds",
  "setAttestationChallenge(...)",
  "getCertificateChain()",
  "AttestationApplicationId",
  "revocation status",
  "ATTESTED_PENDING_ROOT_APPROVAL",
  "APPROVED_PENDING_FID",
  "Only after Android receives a server-authenticated approval receipt",
  "encrypted at rest",
  "onRegistered()",
  "onUnregistered()",
  "opaque short-lived Wake ID",
  "existing a05 page"
];
for (const phrase of required) assert.ok(protocol.includes(phrase), "V2 protocol missing: " + phrase);

const markers = [
  "### A. Root starts an enrollment challenge",
  "### B. Android creates an attested installation key",
  "### C. Trusted server verifies attestation",
  "### D. Root explicitly approves the verified device",
  "### E. Android binds its FID after approval",
  "### F. FID lifecycle and revocation"
];
const ordered = markers.map(marker => protocol.indexOf(marker));
assert.ok(ordered.every(index => index >= 0), "all protocol phases must exist");
assert.deepEqual([...ordered].sort((a,b) => a-b), ordered, "protocol phases must be ordered");

const attestation = protocol.slice(ordered[1], ordered[2]);
assert.ok(attestation.includes("setAttestationChallenge(...)"));
assert.ok(!/(?:^|[,{\s])(?:fid|fcm_token)\s*:/im.test(attestation), "attestation request must not define an FID/token field");

const fidBinding = protocol.slice(ordered[4], ordered[5]);
assert.ok(fidBinding.includes("Only after Android receives a server-authenticated approval receipt"));
assert.ok(fidBinding.includes("fresh single-use FID-binding challenge"));
assert.ok(fidBinding.includes("signs a canonical transcript"));

assert.ok(!/IMPLEMENTED AND ACTIVE|FID upload is enabled|Root approval is automatic/i.test(protocol));
assert.ok(!/setAttestationChallenge/.test(androidIdentity), "current Android helper must not be misrepresented as attestation-ready");
assert.ok(messaging.includes("override fun onRegistered") && messaging.includes("Do not upload this identifier yet"));
assert.ok(worker.includes("ISOLATED CANDIDATE ONLY"));
assert.ok(!/\/fid(?:\/|["'\x60])/i.test(worker), "current candidate must not be described as having FID endpoints");
assert.ok(verifierReadme.includes("not connected to the Cloudflare enrollment Durable Object"));
assert.ok(protocol.includes("No endpoint implementation"));

console.log("PASS E-ZERO Root-attested enrollment V2 static contract (design only)");

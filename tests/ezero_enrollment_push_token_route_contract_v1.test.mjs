import test from "node:test";
import assert from "node:assert/strict";
import PrivateEnrollmentRegistry from "../signaling/cloudflare/src/android_enrollment_private_registry_v1.js";

const secret = "s".repeat(40);
const env = {
  ENROLLMENT_REGISTRY_INTERNAL_ACCESS_SECRET: secret,
  ENROLLMENT_INTERNAL_ACCESS_SECRET: "b".repeat(40)
};

test("current private Enrollment adapter does not expose the coordinator push-token route (404)", async () => {
  const response = await PrivateEnrollmentRegistry.fetch(new Request(
    "https://enrollment.internal/internal/v1/installations/push-token/resolve",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-EZERO-Registry-Internal": secret
      },
      body: JSON.stringify({
        protocol: "EZERO-ANDROID-PUSH-TOKEN-RESOLVE-1",
        installationId: "A".repeat(32),
        installationFingerprint: "a".repeat(64)
      })
    }
  ), env);
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "NOT_FOUND" });
});

test("current private Enrollment resolve route rejects an invalid internal credential (403)", async () => {
  const response = await PrivateEnrollmentRegistry.fetch(new Request(
    "https://enrollment.internal/internal/v1/installations/resolve",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-EZERO-Registry-Internal": "wrong-secret-value-that-is-long-enough"
      },
      body: JSON.stringify({
        protocol: "EZERO-BINDING-REGISTRY-1",
        installationId: "A".repeat(32),
        installationFingerprint: "a".repeat(64)
      })
    }
  ), env);
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "INTERNAL_ACCESS_REJECTED" });
});

import test from "node:test";
import assert from "node:assert/strict";
import PrivateEnrollmentRegistry from "../signaling/cloudflare/src/android_enrollment_private_registry_v1.js";

const secret = "s".repeat(40);
const backendSecret = "b".repeat(40);
const env = {
  ENROLLMENT_REGISTRY_INTERNAL_ACCESS_SECRET: secret,
  ENROLLMENT_INTERNAL_ACCESS_SECRET: backendSecret,
  ENROLLMENT: {
    idFromName(name) {
      assert.equal(name, "global-root-enrollment-v1");
      return "enrollment-do-id";
    },
    get(id) {
      assert.equal(id, "enrollment-do-id");
      return {
        async fetch(url, init) {
          assert.equal(url, "https://enrollment.internal/internal/v1/installations/push-token/resolve");
          assert.equal(init.method, "POST");
          assert.equal(init.headers["X-EZERO-Enrollment-Internal"], backendSecret);
          const forwarded = JSON.parse(init.body);
          assert.equal(forwarded.protocol, "EZERO-ANDROID-PUSH-TOKEN-RESOLVE-1");
          assert.equal(forwarded.installationId, "A".repeat(32));
          assert.equal(forwarded.installationFingerprint, "a".repeat(64));
          return new Response(JSON.stringify({ active: true, fcmToken: "mock-token" }), {
            status: 200,
            headers: { "Content-Type": "application/json" }
          });
        }
      };
    }
  }
};

test("private Enrollment adapter forwards the push-token resolve contract to the Enrollment Durable Object", async () => {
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
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { active: true, fcmToken: "mock-token" });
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

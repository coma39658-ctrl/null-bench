import test from "node:test";
import assert from "node:assert/strict";
import worker from "../signaling/cloudflare/src/identity_installation_binding_public_staging_worker_v1.js";

const origin = "https://coma39658-ctrl.github.io";
const secret = "S".repeat(48);

test("isolated public staging Worker exposes only the identity-binding gateway", async () => {
  const missing = await worker.fetch(new Request("https://staging.example.invalid/v1/health"), {});
  assert.equal(missing.status, 404);

  const options = await worker.fetch(new Request(
    "https://staging.example.invalid/v1/identity-installation-binding/challenge",
    { method: "OPTIONS", headers: { Origin: origin } }
  ), {});
  assert.equal(options.status, 204);
  assert.equal(options.headers.get("Access-Control-Allow-Origin"), origin);
});

test("isolated public staging Worker forwards only through its private service binding", async () => {
  let captured;
  const env = {
    IDENTITY_BINDING_INTERNAL_ACCESS_SECRET: secret,
    IDENTITY_INSTALLATION_BINDING: {
      async fetch(url, init) {
        captured = { url, init };
        return Response.json({ statement: {
          protocol: "EZERO_IDENTITY_INSTALLATION_BINDING_V1",
          origin,
          challengeId: "C".repeat(32),
          nonce: "N".repeat(32),
          expiresAt: String(Date.now() + 30_000),
          relationshipId: "a".repeat(64),
          identityFingerprint: "AA:".repeat(31) + "AA",
          installationFingerprint: "b".repeat(64),
          installationId: "B".repeat(32)
        } }, { status: 201 });
      }
    }
  };
  const response = await worker.fetch(new Request(
    "https://staging.example.invalid/v1/identity-installation-binding/challenge",
    {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({
        protocol: "EZERO-IDENTITY-INSTALLATION-BINDING-CHALLENGE-1",
        request: {
          relationshipId: "a".repeat(64),
          identityFingerprint: "AA:".repeat(31) + "AA",
          installationId: "B".repeat(32),
          installationFingerprint: "b".repeat(64)
        }
      })
    }
  ), env);
  assert.equal(response.status, 201);
  assert.equal(captured.url, "https://identity-binding.internal/internal/v1/binding/challenge");
  assert.equal(captured.init.headers["X-EZERO-Binding-Internal"], secret);
});

test("isolated public staging Worker rejects an unexpected Origin", async () => {
  const response = await worker.fetch(new Request(
    "https://staging.example.invalid/v1/identity-installation-binding/challenge",
    { method: "POST", headers: { Origin: "https://evil.example", "Content-Type": "application/json" }, body: "{}" }
  ), { IDENTITY_BINDING_INTERNAL_ACCESS_SECRET: secret });
  assert.equal(response.status, 403);
});

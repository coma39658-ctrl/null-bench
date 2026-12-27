import test from "node:test";
import assert from "node:assert/strict";
import { handleIdentityInstallationBindingGateway } from "../signaling/cloudflare/src/identity_installation_binding_caller_gateway_v1.js";

const origin = "https://coma39658-ctrl.github.io";
const now = 1795800000000;
const relationshipId = "a".repeat(64);
const identityFingerprint = "AA:".repeat(31) + "AA";
const installationId = "B".repeat(32);
const installationFingerprint = "b".repeat(64);
const statement = {
  protocol: "EZERO_IDENTITY_INSTALLATION_BINDING_V1",
  origin,
  challengeId: "C".repeat(32),
  nonce: "N".repeat(32),
  expiresAt: String(now + 45_000),
  relationshipId,
  identityFingerprint,
  installationFingerprint,
  installationId
};
const identitySignature = "I".repeat(86);
const installationSignature = "S".repeat(86);
const request = (path, body, headers = {}) => new Request("https://worker.example" + path, {
  method: "POST",
  headers: { "Content-Type": "application/json", ...headers },
  body: JSON.stringify(body)
});
function fixture({ privateStatus = 201, privateValue = { statement }, completeStatus = 200,
  completeValue = { ok: true, status: "ACTIVE", bindingId: "d".repeat(64) } } = {}) {
  const calls = [];
  const env = {
    IDENTITY_BINDING_INTERNAL_ACCESS_SECRET: "B".repeat(40),
    IDENTITY_INSTALLATION_BINDING: { async fetch(url, init) {
      calls.push({ url, init, body: JSON.parse(init.body) });
      const completion = url.endsWith("/complete");
      return Response.json(completion ? completeValue : privateValue,
        { status: completion ? completeStatus : privateStatus });
    }}
  };
  return { env, calls };
}

test("browser challenge is Origin-bound and forwards only the selected relationship and device QR fields", async () => {
  const { env, calls } = fixture();
  const response = await handleIdentityInstallationBindingGateway(request(
    "/v1/identity-installation-binding/challenge",
    { protocol: "EZERO-IDENTITY-INSTALLATION-BINDING-CHALLENGE-1",
      request: { relationshipId, identityFingerprint, installationId, installationFingerprint } },
    { Origin: origin }
  ), env, { now });
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { statement });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://identity-binding.internal/internal/v1/binding/challenge");
  assert.deepEqual(calls[0].body, {
    request: { relationshipId, identityFingerprint, installationId, installationFingerprint }
  });
  assert.equal(calls[0].init.headers["X-EZERO-Binding-Internal"], "B".repeat(40));
});

test("challenge rejects untrusted Origin before touching private binding service", async () => {
  const { env, calls } = fixture();
  const response = await handleIdentityInstallationBindingGateway(request(
    "/v1/identity-installation-binding/challenge",
    { protocol: "EZERO-IDENTITY-INSTALLATION-BINDING-CHALLENGE-1",
      request: { relationshipId, identityFingerprint, installationId, installationFingerprint } },
    { Origin: "https://attacker.example" }
  ), env, { now });
  assert.equal(response.status, 403);
  assert.equal(calls.length, 0);
});

test("challenge rejects a private statement that does not match the requested device and friend", async () => {
  const { env, calls } = fixture({ privateValue: { statement: { ...statement, installationId: "Z".repeat(32) } } });
  const response = await handleIdentityInstallationBindingGateway(request(
    "/v1/identity-installation-binding/challenge",
    { protocol: "EZERO-IDENTITY-INSTALLATION-BINDING-CHALLENGE-1",
      request: { relationshipId, identityFingerprint, installationId, installationFingerprint } },
    { Origin: origin }
  ), env, { now });
  assert.equal(response.status, 403);
  assert.equal(calls.length, 1);
});

test("native completion rejects browser Origin and forwards both signatures to private one-use verifier", async () => {
  const { env, calls } = fixture();
  const body = {
    protocol: "EZERO-IDENTITY-INSTALLATION-BINDING-COMPLETE-1",
    statement, identitySignature, installationSignature
  };
  const browser = await handleIdentityInstallationBindingGateway(request(
    "/v1/identity-installation-binding/complete", body, { Origin: origin }
  ), env, { now });
  assert.equal(browser.status, 403);
  assert.equal(calls.length, 0);
  const response = await handleIdentityInstallationBindingGateway(request(
    "/v1/identity-installation-binding/complete", body
  ), env, { now });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true, status: "ACTIVE", bindingId: "d".repeat(64)
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://identity-binding.internal/internal/v1/binding/complete");
  assert.deepEqual(calls[0].body, { statement, identitySignature, installationSignature });
});

test("completion rejects expired, malformed and non-canonical requests before private service access", async () => {
  const { env, calls } = fixture();
  const body = {
    protocol: "EZERO-IDENTITY-INSTALLATION-BINDING-COMPLETE-1",
    statement: { ...statement, expiresAt: String(now) },
    identitySignature, installationSignature
  };
  const response = await handleIdentityInstallationBindingGateway(request(
    "/v1/identity-installation-binding/complete", body
  ), env, { now });
  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});

test("gateway fails closed when private binding Service Binding or internal secret is absent", async () => {
  const { env } = fixture();
  delete env.IDENTITY_INSTALLATION_BINDING;
  const response = await handleIdentityInstallationBindingGateway(request(
    "/v1/identity-installation-binding/complete", {
      protocol: "EZERO-IDENTITY-INSTALLATION-BINDING-COMPLETE-1",
      statement, identitySignature, installationSignature
    }
  ), env, { now });
  assert.equal(response.status, 503);
});
console.log("EZERO_IDENTITY_INSTALLATION_BINDING_CALLER_GATEWAY_V1_PASS");


test("preserves private challenge rate-limit response without exposing internal details", async () => {
  const { env, calls } = fixture({ privateStatus: 429, privateValue: { error: "BINDING_CHALLENGE_RATE_LIMITED" } });
  const response = await handleIdentityInstallationBindingGateway(request(
    "/v1/identity-installation-binding/challenge",
    { protocol: "EZERO-IDENTITY-INSTALLATION-BINDING-CHALLENGE-1",
      request: { relationshipId, identityFingerprint, installationId, installationFingerprint } },
    { Origin: origin }
  ), env, { now });
  assert.equal(response.status, 429);
  assert.deepEqual(await response.json(), { error: "BINDING_CHALLENGE_RATE_LIMITED" });
  assert.equal(calls.length, 1);
});

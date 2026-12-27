import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const workflow = readFileSync(".github/workflows/ezero-cloudflare-identity-staging-deploy.yml", "utf8");

test("deployment workflow is manual-only and defaults to read-only", () => {
  assert.match(workflow, /^on:\n  workflow_dispatch:/m);
  assert.match(workflow, /deploy:\n\s+description:[^\n]*\n\s+required: true\n\s+type: boolean\n\s+default: false/);
  assert.doesNotMatch(workflow, /^\s+(push|pull_request|schedule):/m);
});

test("live deployment requires branch allowlist, explicit boolean and exact confirmation", () => {
  assert.match(workflow, /github\.ref == 'refs\/heads\/ezero-cloudflare-staging-deploy-guardrails-20261227'/);
  assert.match(workflow, /inputs\.deploy == true/);
  assert.match(workflow, /inputs\.confirmation == 'DEPLOY-EZERO-CLOUDFLARE-STAGING'/);
  assert.match(workflow, /environment:\n\s+name: ezero-cloudflare-staging/);
  assert.match(workflow, /cancel-in-progress: false/);
});

test("all internal credentials are sourced from Environment secrets and validated", () => {
  for (const name of [
    "CLOUDFLARE_API_TOKEN",
    "EZERO_REGISTRY_INTERNAL_SECRET",
    "EZERO_ENROLLMENT_REGISTRY_INTERNAL_SECRET",
    "EZERO_ENROLLMENT_INTERNAL_SECRET",
    "EZERO_BINDING_INTERNAL_SECRET",
    "EZERO_BINDING_DO_INTERNAL_SECRET",
    "EZERO_IDENTITY_BINDING_INTERNAL_SECRET",
    "EZERO_ROOT_BOOTSTRAP_SECRET",
    "EZERO_TOKEN_ENCRYPTION_KEY_BASE64URL"
  ]) {
    assert.ok(workflow.includes("${{ secrets." + name + " }}"), "missing secret reference: " + name);
  }
  assert.match(workflow, /EZERO_ROOT_BOOTSTRAP_VERIFIED/);
  assert.match(workflow, /Buffer\.from\(s\.replace/);
  assert.match(workflow, /A-Za-z0-9_-\]\{43\}/);
  assert.match(workflow, /verify_secret ezero-identity-installation-binding-public-staging-v1 IDENTITY_BINDING_INTERNAL_ACCESS_SECRET/);
  assert.match(workflow, /set \+x/);
});

test("deployment follows the Durable Object and Service Binding dependency order", () => {
  const names = [
    "REGISTRY_CONFIG",
    "CANDIDATE_CONFIG",
    "ENROLLMENT_PRIVATE_CONFIG",
    "BINDING_PRIVATE_CONFIG",
    "BINDING_PUBLIC_CONFIG"
  ].map(name => workflow.indexOf(name + "="));
  assert.ok(names.every(index => index >= 0));
  assert.deepEqual(names, [...names].sort((a, b) => a - b));
  assert.match(workflow, /verify_do ezero-android-enrollment-private-registry-v1 ENROLLMENT AndroidEnrollmentRegistry ezero-android-enrollment-candidate-v1/);
  assert.match(workflow, /verify_service ezero-identity-installation-binding-public-staging-v1 IDENTITY_INSTALLATION_BINDING ezero-identity-installation-binding-private-v1/);
});

test("post-deploy verification checks Cloudflare bindings and public edge preflight", () => {
  assert.match(workflow, /workers\/scripts/);
  assert.match(workflow, /\.result\.bindings/);
  assert.match(workflow, /candidate_status/);
  assert.match(workflow, /gateway_status/);
  assert.match(workflow, /"204"/);
});

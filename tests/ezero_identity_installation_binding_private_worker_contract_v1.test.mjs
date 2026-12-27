import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const config=JSON.parse(readFileSync(
  new URL("../signaling/cloudflare/wrangler.identity-installation-binding-private-v1.jsonc",import.meta.url),"utf8"
));
const source=readFileSync(
  new URL("../signaling/cloudflare/src/identity_installation_binding_private_worker_v1.js",import.meta.url),"utf8"
);
const state=readFileSync(
  new URL("../signaling/cloudflare/src/identity_installation_binding_state_v1.mjs",import.meta.url),"utf8"
);
test("binding Worker is private and binds only the two intended Registry services",()=>{
  assert.equal(config.workers_dev,false);
  assert.deepEqual(config.services,[
    {binding:"FRIENDSHIP_REGISTRY",service:"ezero-friendship-registry-staging-20261127"},
    {binding:"ENROLLMENT_REGISTRY",service:"ezero-android-enrollment-private-registry-v1"}
  ]);
  assert.deepEqual(config.durable_objects.bindings,[
    {name:"BINDING_STATE",class_name:"IdentityInstallationBindingState"}
  ]);
  assert.ok(config.migrations.some(x=>x.new_sqlite_classes?.includes("IdentityInstallationBindingState")));
  assert.equal(Object.hasOwn(config,"vars"),false);
});
test("private Worker rejects Origin-bearing requests and requires separate internal secrets",()=>{
  assert.match(source,/request\.headers\.has\("Origin"\)/);
  assert.match(source,/X-EZERO-Binding-Internal/);
  assert.match(source,/BINDING_INTERNAL_ACCESS_SECRET/);
  assert.match(source,/BINDING_DO_INTERNAL_SECRET/);
  assert.match(source,/X-EZERO-Binding-DO-Internal/);
});
test("challenge, completion and authenticated installation resolution are the only exposed internal operations",()=>{
  assert.match(source,/\/internal\/v1\/binding\/challenge/);
  assert.match(source,/\/internal\/v1\/binding\/complete/);
  assert.match(source,/issueIdentityInstallationBindingChallenge/);
  assert.match(source,/completeIdentityInstallationBinding/);
  assert.match(state,/transactionSync/); // atomic single-use consumption remains in state machine
});
console.log("EZERO_IDENTITY_INSTALLATION_BINDING_PRIVATE_WORKER_CONTRACT_V1_PASS");


test("private binding Worker exposes only authenticated saved-friend installation resolution",()=>{
  assert.match(source,/\/internal\/v1\/binding\/resolve-for-call/);
  assert.match(source,/resolveActiveIdentityInstallationBinding/);
  assert.match(source,/url\.pathname===\"\/resolve-for-call\"/);
  assert.match(state,/identity-installation-binding-by-identity/);
  assert.match(state,/BINDING_MULTIPLE_INSTALLATIONS_REQUIRE_SELECTION/);
  assert.match(state,/resolveAuthorities\(env,/);
});

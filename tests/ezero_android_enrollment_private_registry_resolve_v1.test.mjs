import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { AndroidEnrollmentRegistry } from "../signaling/cloudflare/src/android_enrollment_candidate_v1.js";

globalThis.crypto ??= webcrypto;
const enc = new TextEncoder();
const secret = "staging-enrollment-registry-internal-secret-32-bytes";
const b64url = bytes => Buffer.from(bytes).toString("base64url");
const hex = bytes => Buffer.from(bytes).toString("hex");
async function makeKey() {
  const pair = await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki",pair.publicKey));
  return {spki:b64url(spki),fp:hex(new Uint8Array(await crypto.subtle.digest("SHA-256",spki)))};
}
function makeRegistry(values, configuredSecret=secret) {
  const map = new Map(Object.entries(values));
  const storage = {
    async get(key) { return map.get(key); },
    async put(key,value) { map.set(key,value); },
    transactionSync(fn) {
      const tx = {
        get(key) { return map.get(key); },
        put(key,value) { map.set(key,value); },
        delete(key) { map.delete(key); }
      };
      return fn(tx);
    }
  };
  return new AndroidEnrollmentRegistry({
    storage,
    blockConcurrencyWhile: fn => fn()
  }, {ENROLLMENT_INTERNAL_ACCESS_SECRET:configuredSecret});
}
function request(body, headers={}) {
  return new Request("https://enrollment.internal/internal/v1/installations/resolve",{
    method:"POST",
    headers:{"Content-Type":"application/json","X-EZERO-Enrollment-Internal":secret,...headers},
    body:JSON.stringify(body)
  });
}
const installationId = "A".repeat(32);
const protocol = "EZERO-BINDING-REGISTRY-1";

test("private installation resolve returns only verified active installation and root material", async () => {
  const device = await makeKey(), root = await makeKey();
  const registry = makeRegistry({
    ["installation-id:"+installationId]:{device_fp:device.fp,created_at:1},
    devices:{[device.fp]:{root_fp:root.fp,device_spki:device.spki,installation_id:installationId,active:true,revoked:false}},
    roots:{[root.fp]:{spki:root.spki,active:true}},
    ["push-token:"+device.fp]:{encrypted_token:"must-not-leak",active:true}
  });
  const response = await registry.fetch(request({protocol,installationId,installationFingerprint:device.fp}));
  assert.equal(response.status,200);
  const value = await response.json();
  assert.deepEqual(value,{
    active:true,rootActive:true,rootFingerprint:root.fp,
    installationId,installationFingerprint:device.fp,installationSpki:device.spki
  });
  assert.equal(JSON.stringify(value).includes("must-not-leak"),false);
});

test("private resolve rejects missing secret, browser Origin and malformed request", async () => {
  const registry = makeRegistry({});
  let response = await registry.fetch(request({protocol,installationId,installationFingerprint:"a".repeat(64)},{
    "X-EZERO-Enrollment-Internal":"wrong-secret-which-is-long-enough-to-be-32"
  }));
  assert.equal(response.status,403);
  response = await registry.fetch(request({protocol,installationId,installationFingerprint:"a".repeat(64)},{Origin:"https://evil.example"}));
  assert.equal(response.status,403);
  response = await registry.fetch(request({protocol,installationId,installationFingerprint:"a".repeat(64),extra:true}));
  assert.equal(response.status,400);
});

test("private resolve fails closed for missing, mismatched or revoked installation/root", async () => {
  const device = await makeKey(), root = await makeKey();
  const values = {
    ["installation-id:"+installationId]:{device_fp:device.fp,created_at:1},
    devices:{[device.fp]:{root_fp:root.fp,device_spki:device.spki,installation_id:installationId,active:true,revoked:false}},
    roots:{[root.fp]:{spki:root.spki,active:true}}
  };
  let registry = makeRegistry(values);
  let response = await registry.fetch(request({protocol,installationId,installationFingerprint:"b".repeat(64)}));
  assert.equal(response.status,403);
  registry = makeRegistry({...values,devices:{[device.fp]:{...values.devices[device.fp],active:false}}});
  response = await registry.fetch(request({protocol,installationId,installationFingerprint:device.fp}));
  assert.equal(response.status,404);
  registry = makeRegistry({...values,roots:{[root.fp]:{...values.roots[root.fp],active:false}}});
  response = await registry.fetch(request({protocol,installationId,installationFingerprint:device.fp}));
  assert.equal(response.status,403);
  registry = makeRegistry({});
  response = await registry.fetch(request({protocol,installationId,installationFingerprint:device.fp}));
  assert.equal(response.status,404);
});

console.log("EZERO_ANDROID_ENROLLMENT_PRIVATE_REGISTRY_RESOLVE_V1_PASS");

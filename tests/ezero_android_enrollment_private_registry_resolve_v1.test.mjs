import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { resolveAndroidInstallationV1 } from "../signaling/cloudflare/src/android_enrollment_registry_read_v1.mjs";

globalThis.crypto ??= webcrypto;
const installationId = "A".repeat(32);
const protocol = "EZERO-BINDING-REGISTRY-1";
const b64url = bytes => Buffer.from(bytes).toString("base64url");
const hex = bytes => Buffer.from(bytes).toString("hex");
async function makeKey() {
  const pair = await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki",pair.publicKey));
  return {spki:b64url(spki),fp:hex(new Uint8Array(await crypto.subtle.digest("SHA-256",spki)))};
}
function storage(values) {
  const map = new Map(Object.entries(values));
  return {async get(key){return map.get(key);}};
}
test("private resolve returns only verified active installation and root material", async () => {
  const device = await makeKey(), root = await makeKey();
  const db = storage({
    ["installation-id:"+installationId]:{device_fp:device.fp,created_at:1},
    devices:{[device.fp]:{root_fp:root.fp,device_spki:device.spki,installation_id:installationId,active:true,revoked:false}},
    roots:{[root.fp]:{spki:root.spki,active:true}},
    ["push-token:"+device.fp]:{encrypted_token:"must-not-leak",active:true}
  });
  const value = await resolveAndroidInstallationV1({storage:db,body:{
    protocol,installationId,installationFingerprint:device.fp
  }});
  assert.deepEqual(value,{
    active:true,rootActive:true,rootFingerprint:root.fp,
    installationId,installationFingerprint:device.fp,installationSpki:device.spki
  });
  assert.equal(JSON.stringify(value).includes("must-not-leak"),false);
});
test("private resolve rejects malformed, unknown and mismatched installation records", async () => {
  const device = await makeKey(), root = await makeKey();
  const db = storage({
    ["installation-id:"+installationId]:{device_fp:device.fp,created_at:1},
    devices:{[device.fp]:{root_fp:root.fp,device_spki:device.spki,installation_id:installationId,active:true,revoked:false}},
    roots:{[root.fp]:{spki:root.spki,active:true}}
  });
  await assert.rejects(()=>resolveAndroidInstallationV1({storage:db,body:{
    protocol,installationId,installationFingerprint:"b".repeat(64)
  }}),/INSTALLATION_KEY_MISMATCH/);
  await assert.rejects(()=>resolveAndroidInstallationV1({storage:db,body:{
    protocol,installationId:"bad",installationFingerprint:device.fp
  }}),/INTERNAL_RESOLVE_REQUEST_INVALID/);
  await assert.rejects(()=>resolveAndroidInstallationV1({storage:storage({}),body:{
    protocol,installationId,installationFingerprint:device.fp
  }}),/INSTALLATION_NOT_ACTIVE/);
});
test("private resolve rejects revoked device/root and corrupt root SPKI", async () => {
  const device = await makeKey(), root = await makeKey();
  const values = {
    ["installation-id:"+installationId]:{device_fp:device.fp,created_at:1},
    devices:{[device.fp]:{root_fp:root.fp,device_spki:device.spki,installation_id:installationId,active:true,revoked:false}},
    roots:{[root.fp]:{spki:root.spki,active:true}}
  };
  await assert.rejects(()=>resolveAndroidInstallationV1({storage:storage({
    ...values,devices:{[device.fp]:{...values.devices[device.fp],active:false}}
  }),body:{protocol,installationId,installationFingerprint:device.fp}}),/INSTALLATION_NOT_ACTIVE/);
  await assert.rejects(()=>resolveAndroidInstallationV1({storage:storage({
    ...values,roots:{[root.fp]:{...values.roots[root.fp],active:false}}
  }),body:{protocol,installationId,installationFingerprint:device.fp}}),/ROOT_NOT_ACTIVE/);
  await assert.rejects(()=>resolveAndroidInstallationV1({storage:storage({
    ...values,roots:{[root.fp]:{spki:root.spki.slice(0,-2)+"AA",active:true}}
  }),body:{protocol,installationId,installationFingerprint:device.fp}}),/ROOT_REGISTRY_CORRUPT/);
});
console.log("EZERO_ANDROID_ENROLLMENT_PRIVATE_REGISTRY_RESOLVE_V1_PASS");

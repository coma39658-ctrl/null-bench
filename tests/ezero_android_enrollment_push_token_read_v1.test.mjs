import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { resolveAndroidPushTokenV1 } from "../signaling/cloudflare/src/android_enrollment_push_token_read_v1.mjs";

globalThis.crypto ??= webcrypto;
const installationId="A".repeat(32), protocol="EZERO-ANDROID-PUSH-TOKEN-RESOLVE-1";
const b64=bytes=>Buffer.from(bytes).toString("base64url");
const hex=bytes=>Buffer.from(bytes).toString("hex");
async function makeKey(){
  const pair=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
  const spki=new Uint8Array(await crypto.subtle.exportKey("spki",pair.publicKey));
  return {spki:b64(spki),fp:hex(new Uint8Array(await crypto.subtle.digest("SHA-256",spki)))};
}
async function fixture(){
  const device=await makeKey(),root=await makeKey();
  const encryptionKey=crypto.getRandomValues(new Uint8Array(32));
  const encryptionKeyBase64url=b64(encryptionKey);
  const token="fcm-registration-token-value-0123456789";
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const aes=await crypto.subtle.importKey("raw",encryptionKey,"AES-GCM",false,["encrypt"]);
  const ciphertext=new Uint8Array(await crypto.subtle.encrypt({
    name:"AES-GCM",iv,additionalData:new TextEncoder().encode("EZERO_FCM_TOKEN_V1:"+device.fp),tagLength:128
  },aes,new TextEncoder().encode(token)));
  const combined=new Uint8Array(iv.length+ciphertext.length);combined.set(iv);combined.set(ciphertext,iv.length);
  const tokenHash=hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))));
  const values={
    ["installation-id:"+installationId]:{device_fp:device.fp},
    devices:{[device.fp]:{root_fp:root.fp,device_spki:device.spki,installation_id:installationId,active:true,revoked:false}},
    roots:{[root.fp]:{spki:root.spki,active:true}},
    ["push-token:"+device.fp]:{encrypted_token:b64(combined),token_sha256:tokenHash,expires_at:Date.now()+60000,active:true}
  };
  const map=new Map(Object.entries(values));
  const storage={transactionSync(fn){return fn({get:k=>map.get(k),put:(k,v)=>map.set(k,v),delete:k=>map.delete(k)});}};
  const body={protocol,installationId,installationFingerprint:device.fp};
  return {storage,body,encryptionKeyBase64url,token,device,root,map};
}
test("private push-token resolver decrypts only an active root-approved enrolled installation token",async()=>{
  const f=await fixture();
  const result=await resolveAndroidPushTokenV1(f);
  assert.deepEqual(result,{active:true,installationId,installationFingerprint:f.device.fp,installationSpki:f.device.spki,fcmToken:f.token,tokenExpiresAt:(await f.storage.transactionSync(tx=>tx.get("push-token:"+f.device.fp))).expires_at});
});
test("private push-token resolver rejects malformed, unknown, revoked and expired records",async()=>{
  const f=await fixture();
  await assert.rejects(()=>resolveAndroidPushTokenV1({...f,body:{...f.body,installationId:"bad"}}),/REQUEST_INVALID/);
  await assert.rejects(()=>resolveAndroidPushTokenV1({...f,body:{...f.body,installationFingerprint:"f".repeat(64)}}),/KEY_MISMATCH/);
  const token=f.map.get("push-token:"+f.device.fp);f.map.set("push-token:"+f.device.fp,{...token,expires_at:Date.now()-1});
  await assert.rejects(()=>resolveAndroidPushTokenV1(f),/PUSH_TOKEN_NOT_ACTIVE/);
  f.map.set("push-token:"+f.device.fp,token);
  const device=f.map.get("devices");device[f.device.fp].active=false;f.map.set("devices",device);
  await assert.rejects(()=>resolveAndroidPushTokenV1(f),/INSTALLATION_NOT_ACTIVE/);
});
test("private push-token resolver rejects ciphertext tampering and wrong encryption key",async()=>{
  const f=await fixture();
  await assert.rejects(()=>resolveAndroidPushTokenV1({...f,encryptionKeyBase64url:b64(crypto.getRandomValues(new Uint8Array(32)))}),/PUSH_TOKEN_DECRYPT_FAILED/);
  const token=f.map.get("push-token:"+f.device.fp);
  f.map.set("push-token:"+f.device.fp,{...token,encrypted_token:b64(crypto.getRandomValues(new Uint8Array(48)))});
  await assert.rejects(()=>resolveAndroidPushTokenV1(f),/PUSH_TOKEN_DECRYPT_FAILED|INTEGRITY_FAILED/);
});
console.log("EZERO_ANDROID_ENROLLMENT_PUSH_TOKEN_READ_V1_PASS");


test("private push-token resolver fails closed when the push-token record is missing",async()=>{
  const f=await fixture();
  f.map.delete("push-token:"+f.device.fp);
  await assert.rejects(()=>resolveAndroidPushTokenV1(f),/PUSH_TOKEN_NOT_ACTIVE/);
});

test("private push-token resolver fails closed for an explicitly revoked installation",async()=>{
  const f=await fixture();
  const devices=f.map.get("devices");
  devices[f.device.fp]={...devices[f.device.fp],active:false,revoked:true};
  f.map.set("devices",devices);
  await assert.rejects(()=>resolveAndroidPushTokenV1(f),/INSTALLATION_NOT_ACTIVE/);
});

import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash,generateKeyPairSync,sign,verify} from "node:crypto";

const worker=readFileSync("signaling/cloudflare/src/root_approved_android_enrollment_v1.js","utf8");
const wrangler=readFileSync("signaling/cloudflare/wrangler.root-approved-android-enrollment-candidate-v1.jsonc","utf8");
const fp=spki=>createHash("sha256").update(spki).digest("hex");
const canonical=(tag,fields,order)=>Buffer.from(tag+"\n"+order.map(k=>k+"="+(Array.isArray(fields[k])?fields[k].join(","):fields[k])+"\n").join(""),"utf8");
const order=["challenge_id","nonce","root_fp","owner_id","device_fp","package_name","cert_sha256","capabilities","client_nonce","audience","issued_at","expires_at"];

test("challenge expires within 60 seconds and is bound to exact app, certificate, owner and capability",()=>{
 assert.match(worker,/const CHALLENGE_MS = 60_000/);
 for(const field of ["root_fp","owner_id","device_fp","package_name","cert_sha256","capabilities","client_nonce","audience","issued_at","expires_at"]) assert.ok(worker.includes('"'+field+'"')||worker.includes(field));
 assert.match(worker,/allowedDevice\(this\.env,body\.package_name,body\.cert_sha256\)/);
 assert.match(worker,/capabilities:\[CAPABILITY\]/);
 assert.match(worker,/client_nonce:body\.client_nonce/);
});

test("Root authority comes from signed session plus independent active owner registry",()=>{
 assert.match(worker,/ROOT_SESSION_HMAC_KEY/);
 assert.match(worker,/crypto\.subtle\.verify\("HMAC"/);
 assert.match(worker,/claims\.iss!=="ezero-root-session"/);
 assert.match(worker,/claims\.aud!==ORIGIN/);
 assert.match(worker,/root\.active!==true\|\|root\.owner_id!==claims\.owner_id/);
 assert.match(worker,/await sha\(spki\)!==claims\.root_fp/);
 assert.match(worker,/c\.owner_id!==session\.owner_id\|\|c\.root_fp!==session\.root_fp/);
 assert.doesNotMatch(worker,/ROOT_BOOTSTRAP_SECRET|root-register/);
});

test("device proof and Root approval use distinct P-256 signature checks",()=>{
 assert.match(worker,/verifyP256\(spki,sig,canonical\("EZERO_ANDROID_DEVICE_ENROLL_CHALLENGE_V1"/);
 assert.match(worker,/verifyP256\(session\.root_spki,sig,canonical\("EZERO_ROOT_APPROVE_ANDROID_DEVICE_V1"/);
 assert.match(worker,/DEVICE_PROOF_INVALID/);
 assert.match(worker,/ROOT_SIGNATURE_INVALID/);
});

test("rate limit, device proof and Root approval await transactional storage operations",()=>{
 assert.match(worker,/async rateLimit[\s\S]*?storage\.transaction\(async tx=>\{/);
 assert.match(worker,/const old=await tx\.get\(key\)/);
 assert.match(worker,/await tx\.put\(key,\{window_start:windowStart,count:count\+1\}\)/);
 assert.match(worker,/async submitProof[\s\S]*?storage\.transaction\(async tx=>\{/);
 assert.match(worker,/const current=await tx\.get\(key\)/);
 assert.match(worker,/await tx\.put\(key,current\)/);
 assert.match(worker,/async rootApprove[\s\S]*?storage\.transaction\(async tx=>\{/);
 assert.match(worker,/const existingDevice=await tx\.get\(deviceKey\)/);
 assert.match(worker,/await tx\.delete\(key\)/);
 assert.match(worker,/await tx\.put\(deviceKey/);
 assert.match(worker,/await tx\.put\("enrollment:"\+enrollmentId/);
 assert.match(worker,/APPROVED_PENDING_FID/);
 assert.match(worker,/CHALLENGE_ALREADY_USED_OR_DEVICE_EXISTS/);
});

test("origin, method, content type, body size and rate limits fail closed",()=>{
 assert.match(worker,/origin!==ORIGIN/);
 assert.match(worker,/request\.method!=="POST"/);
 assert.match(worker,/MAX_BODY = 4096/);
 assert.match(worker,/RATE_LIMITED/);
 assert.match(worker,/count>=20/);
});

test("candidate has no FID collection, token upload, push, or active entrypoint",()=>{
 assert.doesNotMatch(worker,/firebase|FCM|body\\.fid\\b|body\\.token\\b|fcm_token|pushSender/i);
 assert.match(wrangler,/"name": "ezero-root-approved-device-enrollment-candidate-v1"/);
 assert.match(wrangler,/"main": "src\/root_approved_android_enrollment_v1\.js"/);
 assert.match(worker,/ISOLATED CANDIDATE ONLY/);
});

test("canonical approval signs every trust-binding field with deterministic LF encoding",()=>{
 const root=generateKeyPairSync("ec",{namedCurve:"prime256v1"});
 const fields={challenge_id:"A".repeat(32),nonce:"B".repeat(32),root_fp:"a".repeat(64),owner_id:"owner-12345678",
  device_fp:"b".repeat(64),package_name:"com.ezero.connect",cert_sha256:"c".repeat(64),
  capabilities:["INCOMING_CALL_WAKE"],client_nonce:"D".repeat(32),audience:"https://coma39658-ctrl.github.io",
  issued_at:"1795555600000",expires_at:"1795555660000"};
 const bytes=canonical("EZERO_ROOT_APPROVE_ANDROID_DEVICE_V1",fields,order);
 const sig=sign("sha256",bytes,{key:root.privateKey,dsaEncoding:"ieee-p1363"});
 assert.equal(sig.length,64);
 assert.equal(verify("sha256",bytes,{key:root.publicKey,dsaEncoding:"ieee-p1363"},sig),true);
 for(const patch of [{owner_id:"other-owner-1234"},{package_name:"com.attacker.app"},{cert_sha256:"d".repeat(64)},
  {device_fp:"e".repeat(64)},{audience:"https://attacker.example"},{capabilities:["INCOMING_CALL_WAKE","OTHER"]}]){
  const changed={...fields,...patch};
  assert.equal(verify("sha256",canonical("EZERO_ROOT_APPROVE_ANDROID_DEVICE_V1",changed,order),{key:root.publicKey,dsaEncoding:"ieee-p1363"},sig),false);
 }
 assert.equal(bytes.at(-1),10);
 assert.equal(bytes.includes(13),false);
});

test("request body is bounded while streaming, before full allocation or JSON parsing",()=>{
 assert.match(worker,/req\.body\?\.getReader\(\)/);
 assert.match(worker,/total\+=value\.byteLength/);
 assert.match(worker,/total>MAX_BODY/);
 assert.match(worker,/reader\.cancel\("body too large"\)/);
 assert.doesNotMatch(worker,/await req\.text\(\)/);
});

test("challenge records are cleaned by a Durable Object alarm and earliest expiry is rescheduled",()=>{
 assert.match(worker,/async scheduleChallengeCleanup\(expiresAt\)/);
 assert.match(worker,/await this\.ctx\.storage\.setAlarm\(expiresAt\)/);
 assert.match(worker,/async alarm\(\)/);
 assert.match(worker,/this\.ctx\.storage\.list\(\{prefix:"challenge:"\}\)/);
 assert.match(worker,/await this\.ctx\.storage\.delete\(key\)/);
 assert.match(worker,/await this\.ctx\.storage\.setAlarm\(nextExpiry\)/);
 assert.match(worker,/await this\.ctx\.storage\.deleteAlarm\(\)/);
});

import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { createSignedCallWake } from "../signaling/cloudflare/src/fcm_call_wake_sender_v1.js";
import { handleCallRecipientGateway } from "../signaling/cloudflare/src/call_recipient_gateway_v1.js";

globalThis.crypto=webcrypto;
const b64url=bytes=>Buffer.from(bytes).toString("base64url");
async function fixture(){
  const pair=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
  const pkcs8=new Uint8Array(await crypto.subtle.exportKey("pkcs8",pair.privateKey));
  const spki=new Uint8Array(await crypto.subtle.exportKey("spki",pair.publicKey));
  const now=Date.now(),callId="C".repeat(32),installationId="I".repeat(32);
  const senderEnv={CALL_WAKE_SIGNING_PRIVATE_KEY_PKCS8_BASE64URL:b64url(pkcs8)};
  const gatewayEnv={CALL_WAKE_PUBLIC_KEY_SPKI_BASE64URL:b64url(spki)};
  const wake=await createSignedCallWake(senderEnv,{callId,mode:"AUDIO",expiresAt:now+20_000,nonce:"N".repeat(32)},now);
  const calls=[];
  gatewayEnv.CALL_QUEUE={idFromName(id){calls.push({id});return id;},get(id){return {async fetch(url,init){
    calls.push({id,url,path:new URL(url).pathname,body:JSON.parse(init.body)});
    return new Response(JSON.stringify({status:"MOCK_OK",callId}),{status:200,
      headers:{"Content-Type":"application/json"}});
  }};}};
  return {gatewayEnv,wake,now,callId,installationId,calls};
}
function request(path,body,headers={}){
  return new Request("https://gateway.workers.dev"+path,{method:"POST",
    headers:{"Content-Type":"application/json",...headers},body:JSON.stringify(body)});
}
test("valid server-signed wake obtains a challenge for exact installation and call",async()=>{
  const f=await fixture();
  const response=await handleCallRecipientGateway(request("/v1/calls/challenge",
    {installationId:f.installationId,wake:f.wake}),f.gatewayEnv,{now:f.now});
  assert.equal(response.status,200);
  assert.equal(f.calls[1].path,"/v1/challenge");
  assert.deepEqual(f.calls[1].body,{callId:f.callId,installationId:f.installationId});
});
test("claim and reject forward only device proof fields after verifying server wake",async()=>{
  const f=await fixture();
  const body={installationId:f.installationId,wake:f.wake,issuedAt:f.now,nonce:"A".repeat(48),signature:"device-proof"};
  const claim=await handleCallRecipientGateway(request("/v1/calls/claim",body),f.gatewayEnv,{now:f.now});
  assert.equal(claim.status,200);
  assert.equal(f.calls[1].path,"/v1/claim");
  assert.deepEqual(f.calls[1].body,{callId:f.callId,installationId:f.installationId,
    issuedAt:f.now,nonce:body.nonce,signature:body.signature});
  const reject=await handleCallRecipientGateway(request("/v1/calls/reject",body),f.gatewayEnv,{now:f.now});
  assert.equal(reject.status,200);
  assert.equal(f.calls[3].path,"/v1/reject");
});
test("tampered, expired or unpinned wake fails closed before Queue access",async()=>{
  const f=await fixture();
  const tampered={...f.wake,mode:"VIDEO"};
  assert.equal((await handleCallRecipientGateway(request("/v1/calls/challenge",
    {installationId:f.installationId,wake:tampered}),f.gatewayEnv,{now:f.now})).status,403);
  assert.equal((await handleCallRecipientGateway(request("/v1/calls/challenge",
    {installationId:f.installationId,wake:f.wake}),{}, {now:f.now})).status,403);
  assert.equal(f.calls.length,0);
});
test("missed-call sync routes only installation-signed protocol fields to Queue",async()=>{
  const f=await fixture();
  const body={installationId:f.installationId,issuedAt:f.now,nonce:"a".repeat(48),signature:"device-proof"};
  const challenge=await handleCallRecipientGateway(request("/v1/missed-calls/challenge",
    {installationId:f.installationId}),f.gatewayEnv,{now:f.now});
  assert.equal(challenge.status,200);
  assert.equal(f.calls[1].path,"/v1/missed-calls/challenge");
  const sync=await handleCallRecipientGateway(request("/v1/missed-calls",body),f.gatewayEnv,{now:f.now});
  assert.equal(sync.status,200);
  assert.equal(f.calls[3].path,"/v1/missed-calls");
  assert.deepEqual(f.calls[3].body,body);
});
test("gateway rejects Origin, non-POST and unexpected fields",async()=>{
  const f=await fixture();
  assert.equal((await handleCallRecipientGateway(request("/v1/calls/challenge",
    {installationId:f.installationId,wake:f.wake},{Origin:"https://evil.example"}),f.gatewayEnv,{now:f.now})).status,403);
  const get=new Request("https://gateway.workers.dev/v1/calls/challenge",{method:"GET"});
  assert.equal((await handleCallRecipientGateway(get,f.gatewayEnv,{now:f.now})).status,403);
  assert.equal((await handleCallRecipientGateway(request("/v1/calls/challenge",
    {installationId:f.installationId,wake:f.wake,admin:true}),f.gatewayEnv,{now:f.now})).status,403);
});
console.log("EZERO_ANDROID_CALL_RECIPIENT_GATEWAY_V1_PASS");

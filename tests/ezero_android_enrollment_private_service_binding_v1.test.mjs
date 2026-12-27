import test from "node:test";
import assert from "node:assert/strict";
import PrivateWorker from "../signaling/cloudflare/src/android_enrollment_private_registry_v1.js";

const callerSecret="staging-private-enrollment-caller-secret-32-characters";
const backendSecret="staging-enrollment-do-backend-secret-32-characters";
const installationId="A".repeat(32), fingerprint="a".repeat(64);
const body={protocol:"EZERO-BINDING-REGISTRY-1",installationId,installationFingerprint:fingerprint};
function env(calls=[]) {
  return {
    ENROLLMENT_REGISTRY_INTERNAL_ACCESS_SECRET:callerSecret,
    ENROLLMENT_INTERNAL_ACCESS_SECRET:backendSecret,
    ENROLLMENT:{
      idFromName(name){calls.push({idName:name});return "do-id";},
      get(id){return {fetch:async(url,init)=>{
        calls.push({id,url,method:init.method,headers:init.headers,body:JSON.parse(init.body)});
        return new Response(JSON.stringify({active:true}),{status:200,headers:{"Content-Type":"application/json"}});
      }};}
    }
  };
}
function request(payload=body,headers={},path="/internal/v1/installations/resolve") {
  return new Request("https://private.internal"+path,{
    method:"POST",headers:{"Content-Type":"application/json","X-EZERO-Registry-Internal":callerSecret,...headers},
    body:JSON.stringify(payload)
  });
}
test("route-less private Worker forwards only validated lookup to the enrollment Durable Object",async()=>{
  const calls=[];
  const response=await PrivateWorker.fetch(request(),env(calls));
  assert.equal(response.status,200);
  assert.equal(calls.length,2);
  assert.equal(calls[0].idName,"global-root-enrollment-v1");
  assert.equal(calls[1].url,"https://enrollment.internal/internal/v1/installations/resolve");
  assert.equal(calls[1].headers["X-EZERO-Enrollment-Internal"],backendSecret);
  assert.deepEqual(calls[1].body,body);
});
test("private Worker rejects public-origin, wrong-secret and malformed requests",async()=>{
  let response=await PrivateWorker.fetch(request(body,{Origin:"https://evil.example"}),env());
  assert.equal(response.status,403);
  response=await PrivateWorker.fetch(request(body,{"X-EZERO-Registry-Internal":"incorrect-secret-that-is-longer-than-32-chars"}),env());
  assert.equal(response.status,403);
  response=await PrivateWorker.fetch(request({...body,extra:true}),env());
  assert.equal(response.status,400);
  response=await PrivateWorker.fetch(request(),{});
  assert.equal(response.status,403);
});
test("private Worker forwards push-token resolution only over the authenticated private DO hop",async()=>{
  const calls=[];
  const pushBody={protocol:"EZERO-ANDROID-PUSH-TOKEN-RESOLVE-1",installationId,installationFingerprint:fingerprint};
  const response=await PrivateWorker.fetch(request(pushBody,{},"/internal/v1/installations/push-token/resolve"),env(calls));
  assert.equal(response.status,200);
  assert.equal(calls.length,2);
  assert.equal(calls[1].url,"https://enrollment.internal/internal/v1/installations/push-token/resolve");
  assert.equal(calls[1].headers["X-EZERO-Enrollment-Internal"],backendSecret);
  assert.deepEqual(calls[1].body,pushBody);
});
console.log("EZERO_ANDROID_ENROLLMENT_PRIVATE_SERVICE_BINDING_V1_PASS");

import test from "node:test";
import assert from "node:assert/strict";
import { createPendingCall, cancelPendingCall } from "../signaling/cloudflare/src/call_delivery_private_worker_v1.js";

const callerFp="AA".repeat(32).match(/../g).join(":");
const recipientFp="BB".repeat(32).match(/../g).join(":");
const installationId="I".repeat(32), installationFingerprint="ab".repeat(32);
const relationshipId="c".repeat(64), callId="C".repeat(32), nonce="N".repeat(32);
async function fixture({registryStatus=200,registryAuthorized=true,enrollmentStatus=200,queueStatus=201,queueResult=null}={}){
  const now=Date.now(),issuedAt=now-1_000,expiresAt=now+20_000;
  const signedInvite={payload:{v:1,protocol:"E-ZERO-SAVED-FRIEND-CALL-1",
    origin:"https://coma39658-ctrl.github.io",relationshipId,callId,nonce,mode:"audio",
    issuedAt,expiresAt,callerFingerprint:callerFp,callerPublicKeySpki:"A".repeat(122),
    recipientFingerprint:recipientFp},
    signature:"A".repeat(86)};
  const body={protocol:"EZERO-OFFLINE-CALL-DELIVERY-1",relationshipId,
    callerFingerprint:callerFp,recipientFingerprint:recipientFp,callId,nonce,
    mode:"audio",expiresAt,signedInvite,installationId,installationFingerprint};
  const calls=[];
  const env={
    PUBLIC_ORIGIN:"https://coma39658-ctrl.github.io",
    CALL_DELIVERY_INTERNAL_ACCESS_SECRET:"call-delivery-internal-secret-value-32-characters",
    ENROLLMENT_REGISTRY_INTERNAL_ACCESS_SECRET:"enrollment-registry-secret-value-32-characters",
    INTERNAL_QUEUE_SECRET:"internal-queue-secret-value-32-characters",
    FRIENDSHIP_REGISTRY:{async fetch(url,init){
      calls.push({type:"registry",url,headers:init.headers,body:JSON.parse(init.body)});
      return new Response(JSON.stringify({authorized:registryAuthorized}),{status:registryStatus});
    }},
    ENROLLMENT_REGISTRY:{async fetch(url,init){
      calls.push({type:"enrollment",url,headers:init.headers,body:JSON.parse(init.body)});
      return new Response(JSON.stringify({active:true,installationId,installationFingerprint,
        installationSpki:"enrolled-device-spki-fixture",
        fcmToken:"fcm-device-token-value-longer-than-20-chars",
        tokenExpiresAt:now+60_000}),{status:enrollmentStatus});
    }},
    CALL_QUEUE:{
      idFromName(name){calls.push({type:"queue-id",name});return "recipient-queue";},
      get(id){return {async fetch(url,init){
        calls.push({type:"queue",id,url,body:JSON.parse(init.body)});
        return new Response(JSON.stringify(queueResult || (queueStatus===201?{status:"PENDING",callId,expiresAt}:{error:"QUEUE_REJECTED"})),
          {status:queueStatus});
      }};}
    }
  };
  const sent=[];
  const sendWake=async(_env,input,options)=>{sent.push({input,options});return {messageName:"fcm-provider-accepted"};};
  const request=new Request("https://private.internal/internal/v1/calls/pending",{
    method:"POST",headers:{"Content-Type":"application/json",
      "X-EZERO-Call-Delivery-Internal":env.CALL_DELIVERY_INTERNAL_ACCESS_SECRET},
    body:JSON.stringify(body)
  });
  return {env,body,request,calls,sent,sendWake,now};
}
test("private call delivery authorizes saved friend, resolves exact installation, queues invite, then sends opaque wake",async()=>{
  const f=await fixture();
  const response=await createPendingCall(f.request,f.env,{now:f.now,sendWake:f.sendWake});
  assert.equal(response.status,201);
  assert.deepEqual(await response.json(),{status:"PENDING",callId,wakeStatus:"SENT"});
  assert.deepEqual(f.calls.map(x=>x.type),["registry","enrollment","queue-id","queue"]);
  assert.equal(f.calls[0].headers.Origin,f.env.PUBLIC_ORIGIN);
  assert.equal(f.calls[1].url,"https://enrollment.internal/internal/v1/installations/push-token/resolve");
  assert.equal(f.calls[3].body.invite,JSON.stringify(f.body.signedInvite));
  assert.equal(f.calls[3].body.devicePublicKeySpki,"enrolled-device-spki-fixture");
  assert.equal(f.calls[3].body.recipientInstallationFingerprint,
    "AB:".repeat(31)+"AB");
  assert.deepEqual(f.sent[0].input,{callId,mode:"AUDIO",expiresAt:f.body.expiresAt,nonce,fcmToken:"fcm-device-token-value-longer-than-20-chars"});
});
test("idempotent Queue retry returns without sending a duplicate FCM wake",async()=>{
  const f=await fixture({queueStatus:200,queueResult:{
    status:"PENDING",callId,expiresAt:Date.now()+20_000,idempotent:true,dispatchRequired:false
  }});
  const response=await createPendingCall(f.request,f.env,{now:f.now,sendWake:f.sendWake});
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{
    status:"PENDING",callId,wakeStatus:"NOT_RESENT",idempotent:true
  });
  assert.deepEqual(f.calls.map(x=>x.type),["registry","enrollment","queue-id","queue"]);
  assert.equal(f.sent.length,0);
});
test("authorization failure stops before token lookup, queue, and wake",async()=>{
  const f=await fixture({registryStatus:403,registryAuthorized:false});
  const response=await createPendingCall(f.request,f.env,{now:f.now,sendWake:f.sendWake});
  assert.equal(response.status,403);
  assert.deepEqual(f.calls.map(x=>x.type),["registry"]);
  assert.equal(f.sent.length,0);
});
test("inactive recipient installation stops before queue and wake",async()=>{
  const f=await fixture({enrollmentStatus:403});
  const response=await createPendingCall(f.request,f.env,{now:f.now,sendWake:f.sendWake});
  assert.equal(response.status,403);
  assert.deepEqual(f.calls.map(x=>x.type),["registry","enrollment"]);
  assert.equal(f.sent.length,0);
});
test("queue admission failure prevents FCM wake",async()=>{
  const f=await fixture({queueStatus:409});
  const response=await createPendingCall(f.request,f.env,{now:f.now,sendWake:f.sendWake});
  assert.equal(response.status,409);
  assert.deepEqual(f.calls.map(x=>x.type),["registry","enrollment","queue-id","queue"]);
  assert.equal(f.sent.length,0);
});
test("FCM failure is not reported as delivered and pending queue state is retained",async()=>{
  const f=await fixture();
  const response=await createPendingCall(f.request,f.env,{now:f.now,sendWake:async()=>{throw new Error("provider down");}});
  assert.equal(response.status,503);
  assert.deepEqual(await response.json(),{status:"PENDING",callId,wakeStatus:"FAILED",error:"FCM_WAKE_NOT_CONFIRMED"});
  assert.equal(f.calls.at(-1).type,"queue");
});
test("coordinator rejects incomplete or wrong-origin saved-friend invite before registry access",async()=>{
  const f=await fixture();
  const malformed={...f.body,signedInvite:{...f.body.signedInvite,payload:{
    ...f.body.signedInvite.payload,callerPublicKeySpki:undefined
  }}};
  const req=new Request(f.request.url,{method:"POST",headers:{
    "Content-Type":"application/json",
    "X-EZERO-Call-Delivery-Internal":f.env.CALL_DELIVERY_INTERNAL_ACCESS_SECRET
  },body:JSON.stringify(malformed)});
  assert.equal((await createPendingCall(req,f.env,{now:f.now,sendWake:f.sendWake})).status,400);
  assert.equal(f.calls.length,0);
  const wrongOrigin={...f.body,signedInvite:{...f.body.signedInvite,payload:{
    ...f.body.signedInvite.payload,origin:"https://evil.example"
  }}};
  const req2=new Request(f.request.url,{method:"POST",headers:{
    "Content-Type":"application/json",
    "X-EZERO-Call-Delivery-Internal":f.env.CALL_DELIVERY_INTERNAL_ACCESS_SECRET
  },body:JSON.stringify(wrongOrigin)});
  assert.equal((await createPendingCall(req2,f.env,{now:f.now,sendWake:f.sendWake})).status,400);
  assert.equal(f.calls.length,0);
});
test("cancel stop-wake failure is reported honestly after durable cancellation",async()=>{
  const f=await fixture();
  f.env.CALL_QUEUE={
    idFromName(){return "recipient-queue";},
    get(){return {async fetch(){return new Response(JSON.stringify({
      status:"CANCELLED",callId,callNonce:nonce,installationId,
      installationFingerprint:"AB:".repeat(31)+"AB"
    }),{status:200});}};}
  };
  const body={protocol:"EZERO-OFFLINE-CALL-CANCEL-1",callId,nonce,
    callerFingerprint:callerFp,relationshipId,installationId};
  const request=new Request("https://private.internal/internal/v1/calls/cancel",{
    method:"POST",headers:{"Content-Type":"application/json",
      "X-EZERO-Call-Delivery-Internal":f.env.CALL_DELIVERY_INTERNAL_ACCESS_SECRET},
    body:JSON.stringify(body)
  });
  const response=await cancelPendingCall(request,f.env,{now:f.now,
    sendCancelWake:async()=>{throw new Error("FCM unavailable");}});
  assert.equal(response.status,503);
  assert.deepEqual(await response.json(),{
    status:"CANCELLED",callId,wakeStatus:"FAILED",error:"FCM_CANCEL_WAKE_NOT_CONFIRMED"
  });
});
test("private coordinator rejects Origin, wrong secret, and unexpected request fields",async()=>{
  const f=await fixture();
  const make=(headers,body=f.body)=>new Request(f.request.url,{method:"POST",
    headers:{"Content-Type":"application/json",...headers},body:JSON.stringify(body)});
  assert.equal((await createPendingCall(make({Origin:"https://evil.example",
    "X-EZERO-Call-Delivery-Internal":f.env.CALL_DELIVERY_INTERNAL_ACCESS_SECRET}),f.env)).status,403);
  assert.equal((await createPendingCall(make({"X-EZERO-Call-Delivery-Internal":"wrong-secret-which-is-longer-than-32-characters"}),f.env)).status,403);
  assert.equal((await createPendingCall(make({"X-EZERO-Call-Delivery-Internal":f.env.CALL_DELIVERY_INTERNAL_ACCESS_SECRET},
    {...f.body,authorized:true}),f.env)).status,400);
});
test("private coordinator forwards caller cancellation only with internal authentication and exact bindings",async()=>{
  const f=await fixture();
  const forwarded=[];
  f.env.CALL_QUEUE={
    idFromName(name){assert.equal(name,installationId);return "recipient-queue";},
    get(id){return {async fetch(url,init){
      forwarded.push({id,url,headers:init.headers,body:JSON.parse(init.body)});
      return new Response(JSON.stringify({status:"CANCELLED",callId,callNonce:nonce,installationId,installationFingerprint:"AB:".repeat(31)+"AB"}),{status:200});
    }};}
  };
  const body={protocol:"EZERO-OFFLINE-CALL-CANCEL-1",callId,nonce,
    callerFingerprint:callerFp,relationshipId,installationId};
  const request=new Request("https://private.internal/internal/v1/calls/cancel",{
    method:"POST",headers:{"Content-Type":"application/json",
      "X-EZERO-Call-Delivery-Internal":f.env.CALL_DELIVERY_INTERNAL_ACCESS_SECRET},
    body:JSON.stringify(body)
  });
  const cancelSent=[];
  const response=await cancelPendingCall(request,f.env,{now:f.now,sendCancelWake:async(_env,input,options)=>{cancelSent.push({input,options});return {messageName:"fcm-cancel-accepted"};}});
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{status:"CANCELLED",callId,wakeStatus:"SENT"});
  assert.equal(cancelSent.length,1);
  assert.deepEqual(cancelSent[0].input,{callId,callNonce:nonce,cancelledAt:f.now,cancelNonce:cancelSent[0].input.cancelNonce,fcmToken:"fcm-device-token-value-longer-than-20-chars"});
  assert.equal(cancelSent[0].input.cancelNonce.length,48);
  assert.equal(f.calls.filter(x=>x.type==="enrollment").length,1);
  assert.equal(forwarded.length,1);
  assert.equal(forwarded[0].url,"https://queue.internal/internal/v1/cancel");
  assert.deepEqual(forwarded[0].body,{callId,nonce,callerFingerprint:callerFp,relationshipId});
  const unauthorized=new Request(request.url,{method:"POST",
    headers:{"Content-Type":"application/json","X-EZERO-Call-Delivery-Internal":"wrong-secret-longer-than-32-characters"},
    body:JSON.stringify(body)});
  assert.equal((await cancelPendingCall(unauthorized,f.env)).status,403);
  assert.equal(forwarded.length,1);
});
console.log("EZERO_PRIVATE_CALL_DELIVERY_COORDINATOR_V1_PASS");

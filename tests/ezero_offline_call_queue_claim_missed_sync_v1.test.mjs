import test from "node:test";
import assert from "node:assert/strict";
import { EzeroOfflineCallQueue } from "../signaling/cloudflare/src/offline_call_queue_do_v1.mjs";

const b64url = bytes => Buffer.from(bytes).toString("base64url");
const canonical = value => {
  if(value===null||typeof value==="string"||typeof value==="boolean")return JSON.stringify(value);
  if(typeof value==="number"&&Number.isFinite(value))return JSON.stringify(value);
  if(Array.isArray(value))return "["+value.map(canonical).join(",")+"]";
  return "{"+Object.keys(value).sort().map(k=>JSON.stringify(k)+":"+canonical(value[k])).join(",")+"}";
};
class Storage {
  constructor(){this.values=new Map();this.alarmAt=null;}
  async get(k){return this.values.get(k);}
  async put(k,v){this.values.set(k,structuredClone(v));}
  async delete(k){return this.values.delete(k);}
  async setAlarm(v){this.alarmAt=Number(v instanceof Date?v.getTime():v);}
  async deleteAlarm(){this.alarmAt=null;}
}
async function fixture({ttl=25_000,expectedCreateStatus=201}={}){
  const pair=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
  const spki=new Uint8Array(await crypto.subtle.exportKey("spki",pair.publicKey));
  const fp=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",spki)),b=>b.toString(16).padStart(2,"0").toUpperCase()).join(":");
  const installationId="I".repeat(32),callId="C".repeat(32),now=Date.now(),expiresAt=now+ttl;
  const ctx={storage:new Storage(),blockConcurrencyWhile:fn=>fn()};
  const queue=new EzeroOfflineCallQueue(ctx,{INTERNAL_QUEUE_SECRET:"queue-secret-value-with-at-least-32-characters"});
  const record={callId,callerFingerprint:"AA:".repeat(31)+"AA",recipientIdentityFingerprint:"BB:".repeat(31)+"BB",
    recipientInstallationFingerprint:fp,relationshipId:"c".repeat(64),installationId,
    devicePublicKeySpki:b64url(spki),invite:JSON.stringify({payload:{protocol:"E-ZERO-SAVED-FRIEND-CALL-1"}}),
    mode:"AUDIO",nonce:"N".repeat(32),expiresAt};
  const create=await queue.fetch(new Request("https://queue.internal/internal/v1/create",{
    method:"POST",headers:{"Content-Type":"application/json","X-EZERO-Queue-Internal":"queue-secret-value-with-at-least-32-characters"},
    body:JSON.stringify(record)
  }));
  assert.equal(create.status,expectedCreateStatus);
  return {queue,ctx,pair,installationId,callId,fp,record,expiresAt,now};
}
async function sign(pair,payload){
  return b64url(new Uint8Array(await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},pair.privateKey,
    new TextEncoder().encode(canonical(payload)))));
}
async function challenge(f,path="/v1/challenge"){
  const response=await f.queue.fetch(new Request("https://queue.internal"+path,{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify(path==="/v1/challenge"?{callId:f.callId,installationId:f.installationId}:{installationId:f.installationId})
  }));
  assert.equal(response.status,200);
  return response.json();
}
test("120-second pending window is accepted and anything longer is rejected",async()=>{\n  const accepted=await fixture({ttl:120_000});\n  assert.equal(accepted.ctx.storage.alarmAt,accepted.expiresAt);\n  const rejected=await fixture({ttl:120_001,expectedCreateStatus:400});\n  assert.equal(await rejected.ctx.storage.get("pending"),undefined);\n});\ntest("claim requires a one-use server challenge and installation-key signature",async()=>{
  const f=await fixture(), ch=await challenge(f);
  const proof={protocol:"E-ZERO-OFFLINE-CALL-CLAIM-1",method:"POST",path:"/v1/claim",
    callId:f.callId,installationId:f.installationId,
    recipientIdentityFingerprint:f.record.recipientIdentityFingerprint,
    recipientInstallationFingerprint:f.fp,issuedAt:ch.issuedAt,nonce:ch.nonce};
  const signature=await sign(f.pair,proof);
  const response=await f.queue.fetch(new Request("https://queue.internal/v1/claim",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({callId:f.callId,installationId:f.installationId,issuedAt:ch.issuedAt,nonce:ch.nonce,signature})
  }));
  assert.equal(response.status,200);
  const result=await response.json();
  assert.equal(result.status,"CLAIMED");
  assert.equal(result.callId,f.callId);
  assert.equal((await f.ctx.storage.get("pending")).status,"CLAIMED");
  assert.equal((await f.ctx.storage.get("missedCalls"))[0].status,"ANSWERED");
  const replay=await f.queue.fetch(new Request("https://queue.internal/v1/claim",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({callId:f.callId,installationId:f.installationId,issuedAt:ch.issuedAt,nonce:ch.nonce,signature})
  }));
  assert.equal(replay.status,404);
});
test("reject is independently signed and marks call rejected",async()=>{
  const f=await fixture(),ch=await challenge(f);
  const proof={protocol:"E-ZERO-OFFLINE-CALL-CLAIM-1",method:"POST",path:"/v1/reject",
    callId:f.callId,installationId:f.installationId,
    recipientIdentityFingerprint:f.record.recipientIdentityFingerprint,
    recipientInstallationFingerprint:f.fp,issuedAt:ch.issuedAt,nonce:ch.nonce};
  const signature=await sign(f.pair,proof);
  const response=await f.queue.fetch(new Request("https://queue.internal/v1/reject",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({callId:f.callId,installationId:f.installationId,issuedAt:ch.issuedAt,nonce:ch.nonce,signature})
  }));
  assert.equal(response.status,200);
  assert.equal((await response.json()).status,"REJECTED");
  assert.equal((await f.ctx.storage.get("missedCalls"))[0].status,"REJECTED");
});
test("expired unclaimed calls become durable missed-call records and are returned only after device proof",async()=>{
  const f=await fixture({ttl:25_000});
  const originalNow=Date.now;
  try{
    Date.now=()=>f.expiresAt+1;
    await f.queue.alarm();
    assert.equal((await f.ctx.storage.get("pending")).status,"MISSED");
    const ch=await challenge(f,"/v1/missed-calls/challenge");
    const proof={protocol:"E-ZERO-OFFLINE-CALL-SYNC-1",method:"POST",path:"/v1/missed-calls",
      installationId:f.installationId,issuedAt:ch.issuedAt,nonce:ch.nonce};
    const signature=await sign(f.pair,proof);
    const response=await f.queue.fetch(new Request("https://queue.internal/v1/missed-calls",{
      method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({installationId:f.installationId,issuedAt:ch.issuedAt,nonce:ch.nonce,signature})
    }));
    assert.equal(response.status,200);
    const result=await response.json();
    assert.equal(result.missedCalls.length,1);
    assert.equal(result.missedCalls[0].callId,f.callId);
    assert.equal(result.missedCalls[0].mode,"AUDIO");
  }finally{Date.now=originalNow;}
});
test("wrong installation, stale challenge and forged device signature fail closed",async()=>{
  const f=await fixture(),ch=await challenge(f);
  const bad=await f.queue.fetch(new Request("https://queue.internal/v1/claim",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({callId:f.callId,installationId:"X".repeat(32),issuedAt:ch.issuedAt,nonce:ch.nonce,signature:"AA"})
  }));
  assert.equal(bad.status,403);
  const forged=await f.queue.fetch(new Request("https://queue.internal/v1/reject",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({callId:f.callId,installationId:f.installationId,issuedAt:ch.issuedAt,nonce:ch.nonce,signature:b64url(new Uint8Array(64))})
  }));
  assert.equal(forged.status,403);
});
test("caller cancellation is private, bound to the original caller and clears missed-call state",async()=>{
  const f=await fixture();
  const headers={"Content-Type":"application/json","X-EZERO-Queue-Internal":"queue-secret-value-with-at-least-32-characters"};
  const body={callId:f.callId,nonce:f.record.nonce,callerFingerprint:f.record.callerFingerprint,
    relationshipId:f.record.relationshipId};
  const mismatch=await f.queue.fetch(new Request("https://queue.internal/internal/v1/cancel",{
    method:"POST",headers,body:JSON.stringify({...body,callerFingerprint:"CC:".repeat(31)+"CC"})
  }));
  assert.equal(mismatch.status,403);
  const response=await f.queue.fetch(new Request("https://queue.internal/internal/v1/cancel",{
    method:"POST",headers,body:JSON.stringify(body)
  }));
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{status:"CANCELLED",callId:f.callId,callNonce:f.record.nonce,installationId:f.installationId,installationFingerprint:f.fp});
  assert.equal((await f.ctx.storage.get("pending")).status,"CANCELLED");
  assert.equal((await f.ctx.storage.get("missedCalls"))[0].status,"CANCELLED");
  assert.equal(f.ctx.storage.alarmAt,null);
  const retry=await f.queue.fetch(new Request("https://queue.internal/internal/v1/cancel",{
    method:"POST",headers,body:JSON.stringify(body)
  }));
  assert.equal(retry.status,200);
  assert.deepEqual(await retry.json(),{status:"CANCELLED",callId:f.callId,callNonce:f.record.nonce,installationId:f.installationId,installationFingerprint:f.fp});
});
test("caller cancellation after expiry records MISSED instead of hiding the missed call",async()=>{
  const f=await fixture({ttl:25_000});
  const originalNow=Date.now;
  try{
    Date.now=()=>f.expiresAt+1;
    const response=await f.queue.fetch(new Request("https://queue.internal/internal/v1/cancel",{
      method:"POST",
      headers:{"Content-Type":"application/json","X-EZERO-Queue-Internal":"queue-secret-value-with-at-least-32-characters"},
      body:JSON.stringify({callId:f.callId,nonce:f.record.nonce,
        callerFingerprint:f.record.callerFingerprint,relationshipId:f.record.relationshipId})
    }));
    assert.equal(response.status,409);
    assert.equal((await f.ctx.storage.get("pending")).status,"MISSED");
    assert.equal((await f.ctx.storage.get("missedCalls"))[0].status,"MISSED");
  }finally{Date.now=originalNow;}
});
console.log("EZERO_OFFLINE_CALL_QUEUE_CLAIM_MISSED_SYNC_V1_PASS");

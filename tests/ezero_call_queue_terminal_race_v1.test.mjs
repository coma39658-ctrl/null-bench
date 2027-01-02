import test from "node:test";
import assert from "node:assert/strict";
import { EzeroOfflineCallQueue } from "../signaling/cloudflare/src/offline_call_queue_do_v1.mjs";

const SECRET="queue-secret-value-with-at-least-32-characters";
const b64url=bytes=>Buffer.from(bytes).toString("base64url");
const canonical=value=>{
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
function serializedGate(){
  let tail=Promise.resolve();
  return fn=>{
    const run=tail.then(fn,fn);
    tail=run.catch(()=>{});
    return run;
  };
}
async function fixture({ttl=25_000}={}){
  const pair=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
  const spki=new Uint8Array(await crypto.subtle.exportKey("spki",pair.publicKey));
  const fp=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",spki)),b=>b.toString(16).padStart(2,"0").toUpperCase()).join(":");
  const gate=serializedGate();
  const ctx={storage:new Storage(),blockConcurrencyWhile:fn=>gate(fn)};
  const queue=new EzeroOfflineCallQueue(ctx,{INTERNAL_QUEUE_SECRET:SECRET});
  const now=Date.now(),expiresAt=now+ttl;
  const record={
    callId:"C".repeat(32),callerFingerprint:"AA:".repeat(31)+"AA",
    recipientIdentityFingerprint:"BB:".repeat(31)+"BB",
    recipientInstallationFingerprint:fp,relationshipId:"c".repeat(64),
    installationId:"I".repeat(32),devicePublicKeySpki:b64url(spki),
    invite:JSON.stringify({payload:{protocol:"E-ZERO-SAVED-FRIEND-CALL-1"}}),
    mode:"AUDIO",nonce:"N".repeat(32),expiresAt
  };
  const created=await queue.fetch(new Request("https://queue.internal/internal/v1/create",{
    method:"POST",headers:{"Content-Type":"application/json","X-EZERO-Queue-Internal":SECRET},
    body:JSON.stringify(record)
  }));
  assert.equal(created.status,201);
  return {queue,gate,ctx,pair,fp,record,expiresAt};
}
async function sign(pair,payload){
  return b64url(new Uint8Array(await crypto.subtle.sign(
    {name:"ECDSA",hash:"SHA-256"},pair.privateKey,new TextEncoder().encode(canonical(payload))
  )));
}
async function answerRequest(f){
  const challengeResponse=await f.queue.fetch(new Request("https://queue.internal/v1/challenge",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({callId:f.record.callId,installationId:f.record.installationId})
  }));
  assert.equal(challengeResponse.status,200);
  const ch=await challengeResponse.json();
  const proof={
    protocol:"E-ZERO-OFFLINE-CALL-CLAIM-1",method:"POST",path:"/v1/claim",
    callId:f.record.callId,installationId:f.record.installationId,
    recipientIdentityFingerprint:f.record.recipientIdentityFingerprint,
    recipientInstallationFingerprint:f.fp,issuedAt:ch.issuedAt,nonce:ch.nonce
  };
  const signature=await sign(f.pair,proof);
  return ()=>f.queue.fetch(new Request("https://queue.internal/v1/claim",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({callId:f.record.callId,installationId:f.record.installationId,
      issuedAt:ch.issuedAt,nonce:ch.nonce,signature})
  }));
}
async function rejectRequest(f){
  const challengeResponse=await f.queue.fetch(new Request("https://queue.internal/v1/challenge",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({callId:f.record.callId,installationId:f.record.installationId})
  }));
  assert.equal(challengeResponse.status,200);
  const ch=await challengeResponse.json();
  const proof={
    protocol:"E-ZERO-OFFLINE-CALL-CLAIM-1",method:"POST",path:"/v1/reject",
    callId:f.record.callId,installationId:f.record.installationId,
    recipientIdentityFingerprint:f.record.recipientIdentityFingerprint,
    recipientInstallationFingerprint:f.fp,issuedAt:ch.issuedAt,nonce:ch.nonce
  };
  const signature=await sign(f.pair,proof);
  return ()=>f.queue.fetch(new Request("https://queue.internal/v1/reject",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({callId:f.record.callId,installationId:f.record.installationId,
      issuedAt:ch.issuedAt,nonce:ch.nonce,signature})
  }));
}
function cancelRequest(f){
  return ()=>f.queue.fetch(new Request("https://queue.internal/internal/v1/cancel",{
    method:"POST",headers:{"Content-Type":"application/json","X-EZERO-Queue-Internal":SECRET},
    body:JSON.stringify({callId:f.record.callId,nonce:f.record.nonce,
      callerFingerprint:f.record.callerFingerprint,relationshipId:f.record.relationshipId})
  }));
}
async function terminalSnapshot(f){
  return {pending:await f.ctx.storage.get("pending"),history:await f.ctx.storage.get("missedCalls")};
}
test("Answer racing caller Cancel leaves exactly one terminal state",async()=>{
  const f=await fixture(),answer=await answerRequest(f),cancel=cancelRequest(f);
  const [answerResponse,cancelResponse]=await Promise.all([answer(),cancel()]);
  const {pending,history}=await terminalSnapshot(f);
  assert.ok(["CLAIMED","CANCELLED"].includes(pending.status));
  assert.ok([200,404].includes(answerResponse.status));
  assert.ok([200,409].includes(cancelResponse.status));
  assert.equal(history.filter(x=>x.callId===f.record.callId).length,1);
  assert.equal(history[0].status,pending.status==="CLAIMED"?"ANSWERED":"CANCELLED");
  if(pending.status==="CLAIMED")assert.equal(answerResponse.status,200);
  else assert.equal(cancelResponse.status,200);
});
test("Answer racing expiry never returns an expired invite and records MISSED once",async()=>{
  const f=await fixture(),answer=await answerRequest(f);
  const originalNow=Date.now;
  try{
    Date.now=()=>f.expiresAt+1;
    const alarm=()=>f.gate(()=>f.queue.alarm());
    const [answerResponse]=await Promise.all([answer(),alarm()]);
    const {pending,history}=await terminalSnapshot(f);
    assert.equal(answerResponse.status,404);
    assert.equal(pending.status,"MISSED");
    assert.equal(history.filter(x=>x.callId===f.record.callId).length,1);
    assert.equal(history[0].status,"MISSED");
  }finally{Date.now=originalNow;}
});
test("Reject racing caller Cancel leaves exactly one terminal state",async()=>{
  const f=await fixture(),reject=await rejectRequest(f),cancel=cancelRequest(f);
  const [rejectResponse,cancelResponse]=await Promise.all([reject(),cancel()]);
  const {pending,history}=await terminalSnapshot(f);
  assert.ok(["REJECTED","CANCELLED"].includes(pending.status));
  assert.ok([200,404].includes(rejectResponse.status));
  assert.ok([200,409].includes(cancelResponse.status));
  assert.equal(history.filter(x=>x.callId===f.record.callId).length,1);
  assert.equal(history[0].status,pending.status);
  if(pending.status==="REJECTED")assert.equal(rejectResponse.status,200);
  else assert.equal(cancelResponse.status,200);
});
console.log("EZERO_CALL_QUEUE_TERMINAL_RACE_TESTS_PASS");

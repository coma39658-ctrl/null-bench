import test from "node:test";
import assert from "node:assert/strict";
import { EzeroFriendshipRelationship } from "../signaling/ezero-friendship-registry-v1/worker.mjs";

const b64url=bytes=>Buffer.from(bytes).toString("base64url");
const canonical=value=>{
  if(value===null||typeof value==="string"||typeof value==="boolean")return JSON.stringify(value);
  if(typeof value==="number"&&Number.isFinite(value))return JSON.stringify(value);
  if(Array.isArray(value))return "["+value.map(canonical).join(",")+"]";
  return "{"+Object.keys(value).sort().map(k=>JSON.stringify(k)+":"+canonical(value[k])).join(",")+"}";
};
const fp=async key=>{
  const bytes=new Uint8Array(await crypto.subtle.exportKey("spki",key));
  const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
  return Array.from(digest,b=>b.toString(16).padStart(2,"0").toUpperCase()).join(":");
};
class Storage{
  constructor(values={}){this.values=new Map(Object.entries(values));}
  async get(k){return this.values.get(k);}
  async put(k,v){this.values.set(k,structuredClone(v));}
}
async function fixture(){
  const caller=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
  const recipient=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
  const callerFp=await fp(caller.publicKey),recipientFp=await fp(recipient.publicKey);
  const callerSpki=b64url(new Uint8Array(await crypto.subtle.exportKey("spki",caller.publicKey)));
  const recipientSpki=b64url(new Uint8Array(await crypto.subtle.exportKey("spki",recipient.publicKey)));
  const relationshipId="c".repeat(64),callId="C".repeat(32),nonce="N".repeat(32);
  const origin="https://coma39658-ctrl.github.io",now=Date.now(),issuedAt=now-500,expiresAt=now+20_000;
  const record={relationshipId,status:"ACTIVE",transcript:{origin,participants:[
    {fingerprint:callerFp,publicKeySpki:callerSpki},
    {fingerprint:recipientFp,publicKeySpki:recipientSpki}
  ]}};
  const storage=new Storage({relationship:record});
  const ctx={storage,blockConcurrencyWhile:fn=>fn()};
  const relationship=new EzeroFriendshipRelationship(ctx);
  async function makeInvite(mode="audio"){
    const payload={v:1,protocol:"E-ZERO-SAVED-FRIEND-CALL-1",origin,relationshipId,
      callerFingerprint:callerFp,callerPublicKeySpki:callerSpki,
      recipientFingerprint:recipientFp,callId,nonce,mode,issuedAt,expiresAt};
    const signature=new Uint8Array(await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},
      caller.privateKey,new TextEncoder().encode(canonical(payload))));
    return {payload,signature:b64url(signature)};
  }
  async function send(signedInvite,mode="audio"){
    const body={protocol:"E-ZERO-SAVED-FRIEND-AUTH-1",relationshipId,callerFingerprint:callerFp,
      recipientFingerprint:recipientFp,callId,nonce,mode,expiresAt,signedInvite,expectedOrigin:origin};
    const response=await relationship.fetch(new Request("https://relationship.internal/authorize",{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)
    }));
    return {response,result:await response.json()};
  }
  return {storage,makeInvite,send};
}
test("exact same signed invite can retry after transient downstream failure without weakening replay protection",async()=>{
  const f=await fixture(),invite=await f.makeInvite();
  const first=await f.send(invite);
  assert.equal(first.response.status,200);
  assert.equal(first.result.authorized,true);
  assert.equal(first.result.idempotent,false);
  const retry=await f.send(invite);
  assert.equal(retry.response.status,200);
  assert.equal(retry.result.authorized,true);
  assert.equal(retry.result.idempotent,true);
  assert.equal((await f.storage.get("usedCalls")).length,1);
});
test("same call ID and nonce with a different valid signed invite remains replay rejected",async()=>{
  const f=await fixture();
  const first=await f.send(await f.makeInvite("audio"));
  assert.equal(first.response.status,200);
  const altered=await f.send(await f.makeInvite("video"),"video");
  assert.equal(altered.response.status,409);
  assert.equal(altered.result.error,"CALL_REPLAY_REJECTED");
});
console.log("EZERO_FRIENDSHIP_CALL_AUTH_IDEMPOTENCY_V1_PASS");

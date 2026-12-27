import test from "node:test";
import assert from "node:assert/strict";
import RegistryWorker, { EzeroFriendshipRelationship } from "../signaling/ezero-friendship-registry-v1/worker.mjs";

const secret = "staging-friendship-registry-internal-secret-32-bytes";
const relationshipId = "a".repeat(64);
const identityFingerprint = "01:".repeat(31) + "01";
const otherFingerprint = "02:".repeat(31) + "02";
const record = {
  relationshipId,status:"ACTIVE",
  transcript:{
    origin:"https://coma39658-ctrl.github.io",
    participants:[
      {fingerprint:identityFingerprint,publicKeySpki:"identity-spki-base64url"},
      {fingerprint:otherFingerprint,publicKeySpki:"other-spki-base64url"}
    ]
  }
};
function makeEnv(value=record) {
  const store = new Map(value ? [["relationship",structuredClone(value)]] : []);
  const relationship = new EzeroFriendshipRelationship({
    storage:{async get(key){return store.get(key);},async put(key,v){store.set(key,structuredClone(v));}},
    blockConcurrencyWhile:fn=>fn()
  });
  return {
    PUBLIC_ORIGIN:"https://coma39658-ctrl.github.io",
    REGISTRY_INTERNAL_ACCESS_SECRET:secret,
    RELATIONSHIPS:{
      idFromName(name){return name;},
      get(){return {fetch:(url,init)=>relationship.fetch(new Request(url,init))};}
    }
  };
}
function invoke(env,body,headers={}) {
  return RegistryWorker.fetch(new Request("https://friendship.internal/v1/bindings/resolve-participant",{
    method:"POST",headers:{"Content-Type":"application/json","X-EZERO-Registry-Internal":secret,...headers},
    body:JSON.stringify(body)
  }),env);
}
const requestBody={protocol:"EZERO-BINDING-REGISTRY-1",relationshipId,identityFingerprint};

test("private friendship resolver returns only the exact active participant identity",async()=>{
  const response=await invoke(makeEnv(),requestBody);
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{
    active:true,relationshipId,identityFingerprint,identitySpki:"identity-spki-base64url"
  });
});
test("private friendship resolver rejects missing secret, Origin and malformed requests",async()=>{
  let response=await invoke(makeEnv(),requestBody,{"X-EZERO-Registry-Internal":"wrong-secret-with-at-least-thirty-two-characters"});
  assert.equal(response.status,403);
  response=await invoke(makeEnv(),requestBody,{Origin:"https://evil.example"});
  assert.equal(response.status,403);
  response=await invoke(makeEnv(),{...requestBody,extra:true});
  assert.equal(response.status,400);
});
test("private friendship resolver rejects unknown participants and inactive relationships",async()=>{
  let response=await invoke(makeEnv(),{...requestBody,identityFingerprint:otherFingerprint+"x"});
  assert.equal(response.status,400);
  response=await invoke(makeEnv(),{...requestBody,identityFingerprint:"03:".repeat(31)+"03"});
  assert.equal(response.status,404);
  response=await invoke(makeEnv({...record,status:"REVOKED"}),requestBody);
  assert.equal(response.status,404);
  response=await invoke(makeEnv(null),requestBody);
  assert.equal(response.status,404);
});
console.log("EZERO_FRIENDSHIP_REGISTRY_BINDING_RESOLVE_V1_PASS");

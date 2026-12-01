const assert=require("node:assert/strict");
const fs=require("node:fs");
const {webcrypto}=require("node:crypto");

const records=new Map();
let failNextRead=false;
let aborted=false;
const db={
  objectStoreNames:{contains:()=>true},
  close(){},
  transaction(_name,_mode){
    aborted=false;
    const tx={
      abort(){aborted=true;setImmediate(()=>tx.onabort?.());},
      objectStore(){
        return {
          get(key){
            const request={};
            setImmediate(()=>{
              if(failNextRead){
                failNextRead=false;
                request.onerror?.();
                tx.onerror?.();
                tx.onabort?.();
                return;
              }
              request.result=records.get(key);
              request.onsuccess?.();
              setImmediate(()=>{if(!aborted)tx.oncomplete?.();});
            });
            return request;
          },
          put(value,key){records.set(key,value);return {};},
          delete(key){records.delete(key);return {};}
        };
      }
    };
    return tx;
  }
};
const indexedDB={
  open(){
    const request={};
    setImmediate(()=>{request.result=db;request.onsuccess?.();});
    return request;
  }
};
const window={indexedDB};
const source=fs.readFileSync("js/ezero_secure_connect_device_identity_v0_1.js","utf8");
new Function("window","indexedDB",source)(window,indexedDB);
const store=window.EZERO_DEVICE_IDENTITY_STORE;
const encode=bytes=>Buffer.from(bytes).toString("base64url");
async function makeIdentity(){
  const keys=await webcrypto.subtle.generateKey(
    {name:"ECDSA",namedCurve:"P-256"},false,["sign","verify"]);
  const bytes=new Uint8Array(await webcrypto.subtle.exportKey("spki",keys.publicKey));
  const spki=encode(bytes);
  const fingerprint=Buffer.from(await webcrypto.subtle.digest("SHA-256",bytes)).toString("hex");
  return {keys,spki,fingerprint};
}
(async()=>{
  assert.equal(await store.read(),null,"A genuinely empty store is reported as empty");
  const first=await makeIdentity();
  assert.equal(await store.save(first.keys,first.spki,first.fingerprint),true);
  assert.equal((await store.read()).fingerprint,first.fingerprint,
    "The first explicitly saved identity is readable");

  const proof="A".repeat(86);
  assert.equal(await store.savePermanentProof(proof),true);
  assert.equal(await store.save(first.keys,first.spki,first.fingerprint),true,
    "Saving the same identity is idempotent");
  assert.equal((await store.read()).permanentProof,proof,
    "Idempotent save preserves the permanent proof");

  const replacement=await makeIdentity();
  await assert.rejects(
    ()=>store.save(replacement.keys,replacement.spki,replacement.fingerprint),
    /IDENTITY_ALREADY_EXISTS/,
    "A different key cannot overwrite an existing valid identity");
  assert.equal((await store.read()).fingerprint,first.fingerprint,
    "The original fingerprint remains unchanged after rejected replacement");

  failNextRead=true;
  await assert.rejects(()=>store.read(),/STORAGE_TRANSACTION_FAILED/,
    "An IndexedDB read error is not reported as an empty store");
  await assert.rejects(
    ()=>store.save(replacement.keys,replacement.spki,replacement.fingerprint),
    /IDENTITY_ALREADY_EXISTS/,
    "After a transient read failure, a later save still cannot replace the old identity");

  records.set("current",{v:1,spki:"corrupt",fingerprint:"0".repeat(64)});
  await assert.rejects(()=>store.read(),/SAVED_DEVICE_IDENTITY_INVALID/,
    "A corrupt row is distinguishable from an empty database");
  await assert.rejects(
    ()=>store.save(replacement.keys,replacement.spki,replacement.fingerprint),
    /EXISTING_IDENTITY_UNVERIFIED/,
    "A corrupt row cannot be overwritten by a new identity");
  assert.equal(records.get("current").spki,"corrupt",
    "The unverifiable original row is left untouched");

  const engine=fs.readFileSync("js/ezero_saved_friend_stage_engine_v0_1.js","utf8");
  const start=engine.indexOf("  async function loadIdentity() {");
  const end=engine.indexOf("  identityPromise =",start);
  assert.ok(start>=0&&end>start,"Identity loader exists");
  const loader=engine.slice(start,end);
  assert.ok(loader.includes("const saved=await store.read();"),
    "Identity loader must read persistent storage before generating a key");
  assert.ok(!loader.includes("catch("),
    "Identity loader must not swallow storage or validation errors");
  assert.ok(loader.indexOf("const saved=await store.read();")<
    loader.indexOf("crypto.subtle.generateKey"),
    "A new temporary key may only be generated after a confirmed empty read");
  console.log("EZERO_DEVICE_IDENTITY_FAIL_CLOSED_ATOMIC_SAVE_RELOAD_ERROR_CORRUPT_ROW: PASS");
})().catch(error=>{console.error(error);process.exitCode=1;});

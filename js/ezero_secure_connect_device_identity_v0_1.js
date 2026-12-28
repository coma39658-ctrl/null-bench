/* E-ZERO saved-device identity v0.2 (isolated branch).
 * An opt-in, non-extractable P-256 private CryptoKey is persisted only in
 * browser-origin IndexedDB. Never place private keys in localStorage, URLs,
 * signaling payloads, QR codes or server data.
 *
 * This is a local trusted-device prerequisite, NOT a remote call inbox.
 * Existing identities are immutable: saves are idempotent for the same key
 * and fail closed if a different or unverifiable record already exists.
 */
(() => {
  "use strict";
  const DB_NAME="ezero_secure_connect_device_identity_staging_v0_1";
  const STORE_NAME="device";
  const KEY="current";
  function openDb(){
    return new Promise((resolve,reject)=>{
      if(!("indexedDB" in window))return reject(Error("STORAGE_UNAVAILABLE"));
      const request=indexedDB.open(DB_NAME,1);
      request.onupgradeneeded=()=>{
        const db=request.result;
        if(!db.objectStoreNames.contains(STORE_NAME))db.createObjectStore(STORE_NAME);
      };
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(Error("STORAGE_OPEN_FAILED"));
      request.onblocked=()=>reject(Error("STORAGE_BLOCKED"));
    });
  }
  async function transaction(mode,action,value){
    const db=await openDb();
    return new Promise((resolve,reject)=>{
      let result;
      let settled=false;
      const fail=()=>{
        if(settled)return;
        settled=true;
        try{db.close();}catch(_){}
        reject(Error("STORAGE_TRANSACTION_FAILED"));
      };
      try{
        const tx=db.transaction(STORE_NAME,mode);
        const store=tx.objectStore(STORE_NAME);
        const req=action==="put"?store.put(value,KEY):
          action==="delete"?store.delete(KEY):store.get(KEY);
        req.onsuccess=()=>{result=req.result;};
        req.onerror=fail;
        tx.onerror=fail;
        tx.onabort=fail;
        tx.oncomplete=()=>{
          if(settled)return;
          settled=true;
          db.close();
          resolve(action==="get"?(result??null):true);
        };
      }catch(_){fail();}
    });
  }
  const validRecord=r=>!!r&&typeof r==="object"&&r.v===1&&
    typeof r.spki==="string"&&/^[A-Za-z0-9_-]{50,240}$/.test(r.spki)&&
    typeof r.fingerprint==="string"&&/^[a-f0-9]{64}$/.test(r.fingerprint)&&
    r.keys?.publicKey?.type==="public"&&r.keys?.privateKey?.type==="private"&&
    r.keys.privateKey.extractable===false&&
    r.keys.privateKey.algorithm?.name==="ECDSA"&&
    r.keys.privateKey.algorithm?.namedCurve==="P-256"&&
    r.keys.privateKey.usages?.includes("sign")&&
    r.keys.publicKey.algorithm?.name==="ECDSA"&&
    r.keys.publicKey.usages?.includes("verify")&&
    (r.permanentProof===undefined||
      (typeof r.permanentProof==="string"&&/^[A-Za-z0-9_-]{80,120}$/.test(r.permanentProof)));
  async function saveOnlyIfEmptyOrSame(row){
    const db=await openDb();
    return new Promise((resolve,reject)=>{
      let failure=null,settled=false;
      const finish=(ok,value)=>{
        if(settled)return;
        settled=true;
        try{db.close();}catch(_){}
        ok?resolve(value):reject(value);
      };
      try{
        const tx=db.transaction(STORE_NAME,"readwrite");
        const store=tx.objectStore(STORE_NAME);
        const request=store.get(KEY);
        request.onerror=()=>{failure=Error("STORAGE_TRANSACTION_FAILED");};
        request.onsuccess=()=>{
          const current=request.result;
          if(current!==undefined){
            if(!validRecord(current)){
              failure=Error("EXISTING_IDENTITY_UNVERIFIED");
              try{tx.abort();}catch(_){}
              return;
            }
            if(current.spki!==row.spki||current.fingerprint!==row.fingerprint){
              failure=Error("IDENTITY_ALREADY_EXISTS");
              try{tx.abort();}catch(_){}
              return;
            }
            // Same identity: preserve the exact saved key and permanent proof.
            return;
          }
          try{store.put(row,KEY);}catch(_){
            failure=Error("STORAGE_TRANSACTION_FAILED");
            try{tx.abort();}catch(__){}
          }
        };
        tx.oncomplete=()=>finish(true,true);
        tx.onerror=()=>finish(false,failure||Error("STORAGE_TRANSACTION_FAILED"));
        tx.onabort=()=>finish(false,failure||Error("STORAGE_TRANSACTION_FAILED"));
      }catch(_){finish(false,Error("STORAGE_TRANSACTION_FAILED"));}
    });
  }
  async function saveProofAtomically(proof){
    const db=await openDb();
    return new Promise((resolve,reject)=>{
      let failure=null,settled=false;
      const finish=(ok,value)=>{
        if(settled)return;
        settled=true;
        try{db.close();}catch(_){}
        ok?resolve(value):reject(value);
      };
      try{
        const tx=db.transaction(STORE_NAME,"readwrite");
        const store=tx.objectStore(STORE_NAME);
        const request=store.get(KEY);
        request.onerror=()=>{failure=Error("STORAGE_TRANSACTION_FAILED");};
        request.onsuccess=()=>{
          const current=request.result;
          if(!validRecord(current)){
            failure=Error("DEVICE_IDENTITY_NOT_SAVED");
            try{tx.abort();}catch(_){}
            return;
          }
          try{store.put({...current,permanentProof:proof},KEY);}
          catch(_){failure=Error("STORAGE_TRANSACTION_FAILED");try{tx.abort();}catch(__){}}
        };
        tx.oncomplete=()=>finish(true,true);
        tx.onerror=()=>finish(false,failure||Error("STORAGE_TRANSACTION_FAILED"));
        tx.onabort=()=>finish(false,failure||Error("STORAGE_TRANSACTION_FAILED"));
      }catch(_){finish(false,Error("STORAGE_TRANSACTION_FAILED"));}
    });
  }
  window.EZERO_DEVICE_IDENTITY_STORE=Object.freeze({
    async read(){
      const row=await transaction("readonly","get");
      if(row===null)return null;
      if(!validRecord(row))throw Error("SAVED_DEVICE_IDENTITY_INVALID");
      return row;
    },
    async save(keys,spki,fingerprint){
      const row={v:1,keys,spki,fingerprint};
      if(!validRecord(row))throw Error("INVALID_DEVICE_IDENTITY");
      return saveOnlyIfEmptyOrSame(row);
    },
    async savePermanentProof(proof){
      if(typeof proof!=="string"||!/^[A-Za-z0-9_-]{80,120}$/.test(proof))
        throw Error("INVALID_PERMANENT_PROOF");
      return saveProofAtomically(proof);
    },
    async forget(){return transaction("readwrite","delete");}
  });
  // Called only from the user's explicit "Create permanent QR" action.
  // Existing device identities are immutable; this function never rotates or
  // deletes a key. The non-exportable private CryptoKey remains in IndexedDB.
  async function saveAfterConsent(){
    const store=window.EZERO_DEVICE_IDENTITY_STORE;
    if(!store?.read||!store?.save)throw Error("DEVICE_IDENTITY_STORE_NOT_LOADED");
    const existing=await store.read();
    if(existing)return true;
    const subtle=window.crypto?.subtle;
    if(!subtle?.generateKey)throw Error("CRYPTO_UNAVAILABLE");
    const keys=await subtle.generateKey(
      {name:"ECDSA",namedCurve:"P-256"},false,["sign","verify"]);
    const publicBytes=new Uint8Array(await subtle.exportKey("spki",keys.publicKey));
    let binary="";
    for(const byte of publicBytes)binary+=String.fromCharCode(byte);
    const spki=btoa(binary).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
    const digest=new Uint8Array(await subtle.digest("SHA-256",publicBytes));
    const fingerprint=Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("");
    await store.save(keys,spki,fingerprint);
    const saved=await store.read();
    if(!saved||saved.spki!==spki||saved.fingerprint!==fingerprint||
       saved.keys.privateKey.extractable!==false)
      throw Error("DEVICE_IDENTITY_READBACK_FAILED");
    return true;
  }
  window.EZERO_DEVICE_IDENTITY_CONTROL=Object.freeze({saveAfterConsent});
})();

"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const source=fs.readFileSync("js/ezero_friend_blocklist_v0_1.js","utf8");
const a="a".repeat(64),b="b".repeat(64);
const values=new Map();
const store={
 getItem(k){return values.has(k)?values.get(k):null;},
 setItem(k,v){values.set(k,String(v));},
 removeItem(k){values.delete(k);}
};
const events=[];
const context={
 localStorage:store,
 window:{},
 document:{dispatchEvent(e){events.push(e);},getElementById(){return null;}},
 CustomEvent:function(type,init){this.type=type;this.detail=init&&init.detail;},
 JSON,Set,Array,String,Error
};
vm.runInNewContext(source,context,{timeout:1000});
const api=context.window.EZERO_FRIEND_ACCESS;
const friendsKey="ezero_secure_connect_staging_fingerprints_v0_1";
const blockKey="ezero_secure_connect_blocked_peer_fingerprints_v0_1";
store.setItem(friendsKey,JSON.stringify([{fp:a,name:"A"},{fp:b,name:"B"}]));
assert.equal(api.isBlocked(a),false);
assert.equal(api.block(a),true);
assert.equal(api.isBlocked(a),true);
assert.equal(api.isBlocked(b),false,"blocking A must not block B");
assert.deepEqual(JSON.parse(store.getItem(friendsKey)).map(x=>x.fp),[b],
 "blocking A must preserve B's saved friend record");
assert.equal(api.listBlocked().length,1);
assert.equal(api.unblock(a),true);
assert.equal(api.isBlocked(a),false);
assert.equal(api.remove(b),true);
assert.deepEqual(JSON.parse(store.getItem(friendsKey)),[],
 "deleting B must only remove B after A was independently unblocked");
store.setItem(blockKey,"{corrupt");
assert.equal(api.isBlocked(a),true,"corrupt blocklist must deny calls");
assert.equal(api.listBlocked(),null,"corrupt blocklist must not look empty");
assert.equal(api.block(b),false,"do not overwrite corrupt deny-list state");
assert.equal(api.unblock(b),false,"do not rewrite corrupt deny-list state");
const deniedContext={...context,localStorage:{getItem(){throw Error("storage denied");},setItem(){throw Error("storage denied");}}};
vm.runInNewContext(source,deniedContext,{timeout:1000});
assert.equal(deniedContext.window.EZERO_FRIEND_ACCESS.isBlocked(b),true,
 "unavailable browser storage must fail closed");
console.log("FRIEND_BLOCKLIST_RUNTIME_CONTRACT: PASS");

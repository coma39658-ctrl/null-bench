const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const root=process.cwd();
const read=p=>fs.readFileSync(root+"/"+p,"utf8");
const access=read("js/ezero_friend_access_controls_v0_1.js");
const engine=read("js/ezero_saved_friend_stage_engine_v0_1.js");
const qr=read("js/ezero_permanent_identity_qr_staging_20261118.js");
const trusted=read("js/ezero_trusted_friends_controls_candidate_v0_1.js");
const html=read("ezero_trusted_friends_staging_20261106.html");
const css=read("css/ezero_friend_access_controls_v0_1.css");
const fpA="a".repeat(64),fpB="b".repeat(64);
const data=new Map(),events=[];
const localStorage={
 getItem:k=>data.has(k)?data.get(k):null,
 setItem:(k,v)=>data.set(k,String(v)),
 removeItem:k=>data.delete(k)
};
const document={
 readyState:"loading",documentElement:{lang:"ur"},
 addEventListener(){},dispatchEvent:e=>events.push(e)
};
class CustomEvent{constructor(type,init={}){this.type=type;this.detail=init.detail;}}
const window={};
const context={window,document,localStorage,CustomEvent,console,confirm:()=>true};
vm.runInNewContext(access,context,{timeout:1000});
const api=window.EZERO_FRIEND_ACCESS;
assert.ok(api,"access API exported");
assert.equal(api.isBlocked(fpA),false,"new identity is not blocked");
api.block(fpA);
assert.equal(api.isBlocked(fpA),true,"block persists");
api.block(fpA);
assert.deepEqual(Array.from(api.list()),[fpA],"duplicate block is idempotent");
assert.ok(events.some(e=>e.type==="ezero:friend-access-changed"),"block event emitted");
assert.ok(events.some(e=>e.type==="ezero:friend-access-updated"),"legacy contact dock receives access updates");
data.set("ezero_secure_connect_staging_fingerprints_v0_1",JSON.stringify([{fp:fpA,name:"A"},{fp:fpB,name:"B"}]));
assert.deepEqual(Array.from(api.listBlocked()),[fpA],"blocked-list compatibility returns blocked identities");
assert.equal(api.remove(fpB),true,"delete action removes selected friend");
assert.deepEqual(JSON.parse(data.get("ezero_secure_connect_staging_fingerprints_v0_1")).map(x=>x.fp),[fpA],"deleting another friend leaves selected records intact");
assert.equal(api.remove(fpA),true,"blocked friend can be deleted independently");
assert.deepEqual(JSON.parse(data.get("ezero_secure_connect_staging_fingerprints_v0_1")),[],"delete removes only saved friend data");
assert.equal(api.isBlocked(fpA),true,"deleting friend does not erase independent block");
data.set("ezero_secure_connect_staging_fingerprints_v0_1",JSON.stringify([{fp:fpA,name:"A"}]));
assert.equal(api.isBlocked(fpA),true,"re-added identity remains blocked");
api.unblock(fpA);
assert.equal(api.isBlocked(fpA),false,"explicit unblock clears block");
assert.throws(()=>api.block("not-a-fingerprint"),/INVALID_FINGERPRINT/,"invalid fingerprints rejected");
data.set("ezero_secure_connect_staging_blocked_fingerprints_v0_1","{bad");
assert.equal(api.isBlocked(fpA),true,"corrupt block store fails closed");
data.delete("ezero_secure_connect_staging_blocked_fingerprints_v0_1");
assert.ok(engine.includes('window.EZERO_FRIEND_ACCESS?.isBlocked?.(verified.from_fp)===true'),"signed v2 incoming signals consult blocklist");
assert.ok(engine.includes('window.EZERO_FRIEND_ACCESS?.isBlocked?.(s.fp)===true'),"signed legacy incoming signals consult blocklist");
assert.ok(qr.includes('window.EZERO_FRIEND_ACCESS?.isBlocked?.(verified.fingerprint)===true'),"QR re-add checks blocklist");
assert.ok(trusted.includes('window.EZERO_FRIEND_ACCESS?.isBlocked?.(x.fp)===true'),"saved call list excludes blocked friends");
assert.ok(access.includes("listBlocked:list")&&access.includes("remove:removeFriend"),"legacy friend dock API compatibility is retained");
assert.ok(read("js/ezero_contact_first_call_dock_v0_1.js").includes("window.EZERO_FRIEND_ACCESS?.isBlocked?.(x.fp)===true"),"contact-first selector excludes blocked identities");
assert.ok(html.indexOf("ezero_friend_access_controls_v0_1.js")<html.indexOf("ezero_saved_friend_stage_engine_v0_1.js"),"block API loads before call engine");
assert.ok(html.includes("ezero_friend_access_controls_v0_1.css"),"controls stylesheet linked");
assert.ok(css.includes("@media(max-width:380px)"),"small-screen layout exists");
assert.ok(css.includes(":focus-visible"),"keyboard focus is visible");
assert.ok(css.includes("#resetSavedFriends"),"bulk reset is hidden from normal UI");
assert.ok(!access.includes("localStorage.clear("),"new module never clears all browser storage");
assert.ok(!read("js/ezero_saved_friends_reset_staging_v0_1.js").includes("ezero_secure_connect_staging_blocked_fingerprints_v0_1"),"saved-friend reset never clears independent blocklist");
assert.ok(read("js/ezero_saved_friend_stage_people_v0_1.js").includes("item.dataset.friendFingerprint=x.fp"),"friend card binds actions to exact fingerprint");
assert.ok(read("js/ezero_contact_first_call_dock_v0_1.js").includes("confirmDelete")&&read("js/ezero_contact_first_call_dock_v0_1.js").includes("confirmBlock"),"selected-friend destructive actions require confirmation");
console.log("PASS: 31 E-ZERO friend-access contract checks");

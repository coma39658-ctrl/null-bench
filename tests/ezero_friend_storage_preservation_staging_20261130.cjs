const assert=require("node:assert/strict");
const fs=require("node:fs");

const people=fs.readFileSync("js/ezero_saved_friend_stage_people_v0_1.js","utf8");
const qr=fs.readFileSync("js/ezero_permanent_identity_qr_staging_20261118.js","utf8");

function extractFunction(source,marker){
  const start=source.indexOf(marker);
  assert.ok(start>=0,"Expected function "+marker);
  const brace=source.indexOf("{",start);
  let depth=0,inString=null,escape=false;
  for(let i=brace;i<source.length;i++){
    const ch=source[i];
    if(inString){
      if(escape){escape=false;continue;}
      if(ch==="\\"){escape=true;continue;}
      if(ch===inString)inString=null;
      continue;
    }
    if(ch==='"'||ch==="'"||ch==="\x60"){inString=ch;continue;}
    if(ch==="{")depth++;
    if(ch==="}"&&--depth===0)return source.slice(start,i+1);
  }
  throw Error("Unclosed function "+marker);
}
const helper=extractFunction(people,"function readFriendRecords()");
const memory=new Map();
const localStorage={
  getItem(k){return memory.has(k)?memory.get(k):null;},
  setItem(k,v){memory.set(k,String(v));}
};
const readRecords=new Function("localStorage",`
  const CONTACTS="ezero_secure_connect_staging_fingerprints_v0_1";
  const validFP=s=>typeof s==="string"&&/^[a-f0-9]{64}$/.test(s);
  const nameOf=s=>typeof s==="string"?s.trim().replace(/\\s+/g," ").slice(0,40):"";
  let friendStoreProblem=false,saveNotice=null;
  return ${helper};
`)(localStorage);

const fp="a".repeat(64);
const row={fp,name:"دوست",spki:"A".repeat(88),identityVersion:2,
  profileName:"Profile",nickname:false,customFlag:"retain-me"};
memory.set("ezero_secure_connect_staging_fingerprints_v0_1",JSON.stringify([row]));
const loaded=readRecords();
assert.deepEqual(loaded,[row],"All friend metadata survives read");
const updated={...loaded[0],name:"نیا نام"};
localStorage.setItem("ezero_secure_connect_staging_fingerprints_v0_1",JSON.stringify([updated]));
assert.equal(readRecords()[0].spki,row.spki,"SPKI survives a name update");
assert.equal(readRecords()[0].identityVersion,2,"Identity version survives a name update");
assert.equal(readRecords()[0].profileName,"Profile","Profile name survives a name update");
assert.equal(readRecords()[0].customFlag,"retain-me","Future metadata survives a name update");

memory.set("ezero_secure_connect_staging_fingerprints_v0_1","{broken");
assert.throws(()=>readRecords(),/BAD_FRIEND_STORE/,
  "Malformed JSON is an error, not an empty friend list");
memory.set("ezero_secure_connect_staging_fingerprints_v0_1",JSON.stringify([
  row,{...row,fp:"b".repeat(64),spki:"bad"}
]));
assert.throws(()=>readRecords(),/BAD_FRIEND_STORE/,
  "An invalid existing row blocks rewriting the friend list");
memory.set("ezero_secure_connect_staging_fingerprints_v0_1",JSON.stringify([row,row]));
assert.throws(()=>readRecords(),/BAD_FRIEND_STORE/,
  "Duplicate fingerprints are rejected rather than silently dropped");

assert.ok(people.includes("const updated={...(existing||{}),fp,name};"),
  "Connected-friend save merges with the full existing record");
assert.ok(people.includes("const current=readFriendRecords();"),
  "Friend removal reads the complete validated records before writing");
assert.ok(people.includes("const check=readFriendRecords();"),
  "Connected-friend save verifies its local read-back");
assert.ok(qr.includes('if(!Array.isArray(items)||items.length>50)throw Error("BAD_FRIEND_STORE");'),
  "Permanent QR save rejects invalid container structure");
assert.ok(qr.includes('throw Error("BAD_FRIEND_STORE");'),
  "Permanent QR save fails closed for malformed friend rows");
console.log("EZERO_FRIEND_STORAGE_PRESERVATION_AND_FAIL_CLOSED: PASS");

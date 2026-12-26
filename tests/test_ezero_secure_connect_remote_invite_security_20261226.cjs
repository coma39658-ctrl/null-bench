"use strict";
// E-ZERO remote invite security contract audit.
// Static source checks only: this is not browser, device, delivery, or WebRTC proof.
const fs=require("node:fs");
const path=require("node:path");
const assert=require("node:assert/strict");
const core=fs.readFileSync(path.join("js","ezero_secure_connect_public_qr_v0_2.js"),"utf8");
const invite=fs.readFileSync(path.join("js","ezero_secure_connect_remote_invite_v0_2.js"),"utf8");
const failures=[];
const passes=[];
function check(name,fn){
  try{fn();passes.push(name);console.log("PASS "+name);}
  catch(e){failures.push({name,message:e.message});console.log("FAIL "+name+" :: "+e.message);}
}
function bodyOf(source,name,next){
  const start=source.indexOf(name);
  assert.notEqual(start,-1,"missing function "+name);
  const end=source.indexOf(next,start+name.length);
  assert.notEqual(end,-1,"missing next boundary "+next);
  return source.slice(start,end);
}
const incoming=bodyOf(invite,"async function incomingFromFragment()","// Requests are never accepted automatically");
const accept=bodyOf(invite,"async function acceptIncoming()","$(\"acceptInviteButton\").addEventListener");
const remoteClick=bodyOf(invite,'$("remoteInviteButton").addEventListener',"async function acceptIncoming()");
const appClick=bodyOf(invite,'$("shareAppButton").addEventListener',"// Browsers cannot reliably detect");
const installClick=bodyOf(invite,'$("installAppButton").addEventListener',"function translate()");
check("CORE_PRIVATE_KEY_NON_EXTRACTABLE",()=>assert.match(core,/generateKey\(\{name:"ECDSA",namedCurve:"P-256"\},false,/));
check("CORE_EXPOSES_ONLY_NARROW_PUBLIC_IDENTITY_AND_BOUND_REPLY",()=>{
  assert.match(core,/window\.EZERO_PUBLIC_QR_CORE=Object\.freeze\(\{\s*identity:publicIdentity,verifySignedQr:verify,signBoundReply:signedRemoteReply\s*\}\)/);
  assert.match(core,/return Object\.freeze\(\{token:identity\.token,fp:identity\.fp\}\)/, "publicIdentity returns only public token and fingerprint");
});
check("REPLY_SIGNATURE_CREATED_ONLY_AFTER_EXPLICIT_ACCEPT",()=>{
  assert.doesNotMatch(incoming,/core\.signBoundReply\s*\(/,"incoming invite signs a reply before the Accept click");
  assert.match(accept,/core\.signBoundReply\s*\(/,"Accept handler must create the bound reply after user action");
});
check("ACCEPTED_REPLY_CANNOT_BE_SHARED_REPEATEDLY",()=>{
  assert.match(accept,/received\.accepted\s*=\s*true/,"successful handoff must lock the accepted invite");
  assert.match(accept,/if\(!received\|\|received\.accepted\)return/,"a second click must be ignored");
  assert.match(accept,/button\.hidden\s*=\s*true/,"hide Accept after share/copy/fallback handoff");
});
check("CANCELLED_SHARE_HAS_EXPLICIT_NON_SUCCESS_STATUS",()=>{
  for(const [name,body] of [["invite",remoteClick],["reply",accept],["app",appClick]])
    assert.match(body,/cancelled/,"missing explicit cancellation handling for "+name);
});
check("REGIONAL_LOCALES_NORMALIZE_TO_BASE_LANGUAGE",()=>{
  assert.match(invite,/document\.documentElement\.lang\|\|["']ur["']\)\.toLowerCase\(\)\.split\(["']-["']\)/,
    "ur-PK/en-US/ar-SA must map to ur/en/ar");
});
check("PWA_INSTALL_PROMPT_IS_AWAITED",()=>{
  assert.match(installClick,/await\s+event\.prompt\s*\(/,
    "await the prompt call before reading userChoice");
});
check("REPLY_SIGNATURE_BINDS_ORIGIN_AND_REQUEST_FIELDS",()=>{
  assert.match(invite,/\["E-ZERO-REPLY-1",location\.origin,id,a,b\]\.join\("\|"\)/);
  assert.match(invite,/encoder\.encode\(data\(fields\[0\],fields\[1\],person\.fingerprint\)\)/);
});
check("VERIFIED_REPLY_CONSUMES_PENDING_REQUEST",()=>{
  assert.match(invite,/if\(!correct\)throw Error\("BAD_SIGNATURE"\);\s*clearRequest\(fields\[0\]\)/);
});
check("REMOTE_INVITE_MODULE_DOES_NOT_ACCESS_CALL_MEDIA_OR_NETWORK",()=>{
  assert.doesNotMatch(invite,/\bfetch\s*\(|\bWebSocket\b|\bRTCPeerConnection\b|getUserMedia|MediaRecorder|navigator\.mediaDevices/);
});
console.log("SUMMARY passes="+passes.length+" failures="+failures.length);
if(failures.length){
  console.error("SECURITY_CONTRACT_GAPS_DETECTED");
  process.exitCode=1;
}else{
  console.log("REMOTE_INVITE_SECURITY_CONTRACT_PASS");
}

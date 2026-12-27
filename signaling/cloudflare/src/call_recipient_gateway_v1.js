const CALL_ID=/^[A-Za-z0-9_-]{8,128}$/;
const INSTALLATION_ID=/^[A-Za-z0-9_-]{32}$/;
const NONCE=/^[A-Za-z0-9_-]{16,128}$/;
const json=(value,status=200)=>new Response(JSON.stringify(value),{
  status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}
});
const exactKeys=(v,keys)=>!!v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).sort().join(",")===[...keys].sort().join(",");
function decode64url(value){
  if(typeof value!=="string"||!/^[A-Za-z0-9_-]+$/.test(value)||value.length>1024)throw new Error("BASE64URL_INVALID");
  const padded=value.replaceAll("-","+").replaceAll("_","/")+"=".repeat((4-value.length%4)%4);
  let binary;try{binary=atob(padded);}catch(_){throw new Error("BASE64URL_INVALID");}
  return Uint8Array.from(binary,c=>c.charCodeAt(0));
}
function derToP1363(der){
  if(!(der instanceof Uint8Array)||der.length<8||der.length>80||der[0]!==0x30||der[1]!==der.length-2)return null;
  let p=2;
  const integer=()=>{
    if(der[p++]!==0x02)return null;
    const n=der[p++];if(!n||p+n>der.length)return null;
    let v=der.slice(p,p+n);p+=n;
    if((v[0]&0x80)||(v.length>1&&v[0]===0&&!(v[1]&0x80)))return null;
    if(v[0]===0)v=v.slice(1);if(v.length>32)return null;
    const out=new Uint8Array(32);out.set(v,32-v.length);return out;
  };
  const r=integer(),s=integer();if(!r||!s||p!==der.length)return null;
  const out=new Uint8Array(64);out.set(r);out.set(s,32);return out;
}
async function verifyWake(env,wake,now){
  if(!exactKeys(wake,["wake_v","call_id","mode","expires_at","nonce","server_sig"])||
    wake.wake_v!=="1"||!CALL_ID.test(wake.call_id||"")||
    !["AUDIO","VIDEO"].includes(wake.mode)||
    !/^[0-9]{13}$/.test(wake.expires_at||"")||
    !NONCE.test(wake.nonce||"")||
    !Number.isSafeInteger(Number(wake.expires_at))||
    Number(wake.expires_at)<=now||Number(wake.expires_at)-now>120_000)return false;
  const pin=env.CALL_WAKE_PUBLIC_KEY_SPKI_BASE64URL||"";
  if(!pin)return false;
  try{
    const key=await crypto.subtle.importKey("spki",decode64url(pin),{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
    const der=decode64url(wake.server_sig),signature=derToP1363(der);
    if(!signature)return false;
    const canonical=new TextEncoder().encode("EZERO_CALL_WAKE_V1\n"+
      "wake_v=1\ncall_id="+wake.call_id+"\nmode="+wake.mode+
      "\nexpires_at="+wake.expires_at+"\nnonce="+wake.nonce+"\n");
    return await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},key,signature,canonical);
  }catch(_){return false;}
}
async function readJson(request){
  const raw=await request.text();
  if(new TextEncoder().encode(raw).length>8192)return null;
  try{return JSON.parse(raw);}catch(_){return null;}
}
async function forward(env,installationId,path,body){
  if(!env.CALL_QUEUE?.idFromName||typeof env.CALL_QUEUE.get!=="function")return json({error:"CALL_QUEUE_UNAVAILABLE"},503);
  try{
    const id=env.CALL_QUEUE.idFromName(installationId);
    return await env.CALL_QUEUE.get(id).fetch("https://queue.internal"+path,{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)
    });
  }catch(_){return json({error:"CALL_QUEUE_UNAVAILABLE"},503);}
}
export async function handleCallRecipientGateway(request,env,{now=Date.now()}={}){
  const url=new URL(request.url);
  const paths=["/v1/calls/challenge","/v1/calls/claim","/v1/calls/reject",
    "/v1/missed-calls/challenge","/v1/missed-calls"];
  if(!paths.includes(url.pathname))return json({error:"NOT_FOUND"},404);
  if(request.method!=="POST"||request.headers.has("Origin"))return json({error:"METHOD_OR_ORIGIN_REJECTED"},403);
  if(!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json"))
    return json({error:"CONTENT_TYPE"},415);
  const body=await readJson(request);
  if(!body)return json({error:"JSON_INVALID_OR_TOO_LARGE"},400);
  if(url.pathname==="/v1/missed-calls/challenge"){
    if(!exactKeys(body,["installationId"])||!INSTALLATION_ID.test(body.installationId||""))
      return json({error:"SYNC_REQUEST_INVALID"},400);
    return forward(env,body.installationId,"/v1/missed-calls/challenge",body);
  }
  if(url.pathname==="/v1/missed-calls"){
    if(!exactKeys(body,["installationId","issuedAt","nonce","signature"])||
      !INSTALLATION_ID.test(body.installationId||"")||!Number.isSafeInteger(body.issuedAt)||
      !/^[a-f0-9]{48}$/.test(body.nonce||"")||typeof body.signature!=="string")
      return json({error:"SYNC_PROOF_INVALID"},400);
    return forward(env,body.installationId,"/v1/missed-calls",body);
  }
  if(url.pathname==="/v1/calls/challenge"){
    if(!exactKeys(body,["installationId","wake"])||!INSTALLATION_ID.test(body.installationId||"")||
      !await verifyWake(env,body.wake,now))return json({error:"SIGNED_WAKE_INVALID"},403);
    return forward(env,body.installationId,"/v1/challenge",{
      callId:body.wake.call_id,installationId:body.installationId
    });
  }
  if(!exactKeys(body,["installationId","wake","issuedAt","nonce","signature"])||
    !INSTALLATION_ID.test(body.installationId||"")||
    !Number.isSafeInteger(body.issuedAt)||!NONCE.test(body.nonce||"")||
    typeof body.signature!=="string"||!await verifyWake(env,body.wake,now))
    return json({error:"SIGNED_WAKE_OR_DEVICE_PROOF_INVALID"},403);
  const path=url.pathname==="/v1/calls/claim"?"/v1/claim":"/v1/reject";
  return forward(env,body.installationId,path,{
    callId:body.wake.call_id,installationId:body.installationId,
    issuedAt:body.issuedAt,nonce:body.nonce,signature:body.signature
  });
}
export default {async fetch(request,env){return handleCallRecipientGateway(request,env);}};

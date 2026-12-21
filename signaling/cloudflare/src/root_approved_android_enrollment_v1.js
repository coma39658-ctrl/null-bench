/*
 * E-ZERO Root-approved Android enrollment Worker V1.
 * ISOLATED CANDIDATE ONLY — not in any active Wrangler entrypoint; do not deploy.
 * Requires server-provisioned ROOT_REGISTRY_JSON + ROOT_SESSION_HMAC_KEY secrets,
 * and ANDROID_PACKAGE_ALLOWLIST_JSON var. No push or token-routing surface exists here.
 */
import { DurableObject } from "cloudflare:workers";

const ORIGIN = "https://coma39658-ctrl.github.io";
const PURPOSE = "ANDROID_DEVICE_ENROLLMENT";
const CAPABILITY = "INCOMING_CALL_WAKE";
const MAX_BODY = 4096;
const CHALLENGE_MS = 60_000;
const FP = /^[a-f0-9]{64}$/;
const ID = /^[A-Za-z0-9_-]{22,64}$/;
const B64 = /^[A-Za-z0-9_-]+$/;
const enc = new TextEncoder();
const CHALLENGE_ORDER = ["challenge_id","nonce","root_fp","owner_id","device_fp","package_name","cert_sha256","capabilities","client_nonce","audience","issued_at","expires_at"];
const APPROVAL_ORDER = CHALLENGE_ORDER;

function json(body, status=200) {
  return new Response(JSON.stringify(body), {status, headers:{
    "Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store",
    "X-Content-Type-Options":"nosniff","Access-Control-Allow-Origin":ORIGIN,"Vary":"Origin"
  }});
}
function b64u(bytes) {
  let s=""; for (const b of bytes) s+=String.fromCharCode(b);
  return btoa(s).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
}
function unb64u(value,max=1024) {
  if(typeof value!=="string"||!B64.test(value)||value.length>max||value.length%4===1) return null;
  try {
    const raw=atob(value.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-value.length%4)%4));
    const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
    if(b64u(bytes)!==value) return null;
    return bytes;
  } catch { return null; }
}
function hex(bytes){return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");}
async function sha(bytes){return hex(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)));}
function canonical(tag,fields,order){
  return enc.encode(tag+"\n"+order.map(k=>k+"="+(Array.isArray(fields[k])?fields[k].join(","):fields[k])+"\n").join(""));
}
async function importP256(spki) {
  return crypto.subtle.importKey("spki",spki,{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
}
async function verifyP256(spki,signature,bytes) {
  const key=await importP256(spki);
  return crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},key,signature,bytes);
}
async function readBody(req) {
  const declared=req.headers.get("Content-Length");
  if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>MAX_BODY)) return null;
  const reader=req.body?.getReader();
  if(!reader) return null;
  const chunks=[];
  let total=0;
  try {
    while(true) {
      const {done,value}=await reader.read();
      if(done) break;
      total+=value.byteLength;
      if(total>MAX_BODY) {
        await reader.cancel("body too large");
        return null;
      }
      chunks.push(value);
    }
  } catch {
    try { await reader.cancel(); } catch {}
    return null;
  }
  const bytes=new Uint8Array(total);
  let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  let raw;
  try {raw=new TextDecoder("utf-8",{fatal:true}).decode(bytes);} catch {return null;}
  try{return JSON.parse(raw);}catch{return null;}
}
function parseJsonSecret(value) {
  if(typeof value!=="string"||!value) return null;
  try { const x=JSON.parse(value); return x&&typeof x==="object"&&!Array.isArray(x)?x:null; } catch{return null;}
}
async function verifyRootSession(request,env) {
  const header=request.headers.get("Authorization")||"";
  const match=/^Bearer ([A-Za-z0-9_.-]{20,4096})$/.exec(header);
  if(!match||!env.ROOT_SESSION_HMAC_KEY) return null;
  const parts=match[1].split(".");
  if(parts.length!==3) return null;
  const [h,p,s]=parts, hb=unb64u(h,1024), pb=unb64u(p,3072), sig=unb64u(s,256);
  if(!hb||!pb||!sig) return null;
  let head,claims;
  try {head=JSON.parse(new TextDecoder().decode(hb));claims=JSON.parse(new TextDecoder().decode(pb));}catch{return null;}
  if(head.alg!=="HS256"||head.typ!=="JWT"||!claims||typeof claims!=="object") return null;
  const key=await crypto.subtle.importKey("raw",enc.encode(env.ROOT_SESSION_HMAC_KEY),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
  if(!await crypto.subtle.verify("HMAC",key,sig,enc.encode(h+"."+p))) return null;
  const now=Math.floor(Date.now()/1000);
  if(claims.iss!=="ezero-root-session"||claims.aud!==ORIGIN||!Number.isSafeInteger(claims.exp)||claims.exp<=now||
     !Number.isSafeInteger(claims.iat)||claims.iat>now+30||claims.exp-claims.iat>900||
     typeof claims.owner_id!=="string"||claims.owner_id.length<8||claims.owner_id.length>128||!FP.test(claims.root_fp||"")) return null;
  const registry=parseJsonSecret(env.ROOT_REGISTRY_JSON);
  const root=registry?.roots?.[claims.root_fp];
  if(!root||root.active!==true||root.owner_id!==claims.owner_id||root.root_spki===undefined) return null;
  const spki=unb64u(root.root_spki,512);
  if(!spki||await sha(spki)!==claims.root_fp) return null;
  return {owner_id:claims.owner_id,root_fp:claims.root_fp,root_spki:spki};
}
function allowedDevice(env,packageName,cert) {
  const allow=parseJsonSecret(env.ANDROID_PACKAGE_ALLOWLIST_JSON);
  const certs=allow?.[packageName];
  return Array.isArray(certs)&&certs.includes(cert);
}
function validCaps(caps) {
  return Array.isArray(caps)&&caps.length===1&&caps[0]===CAPABILITY;
}

export default {
  async fetch(request,env) {
    const u=new URL(request.url), origin=request.headers.get("Origin");
    if(request.method==="OPTIONS"&&u.pathname.startsWith("/v1/android/enrollment/")){
      if(origin!==ORIGIN)return json({error:"ORIGIN_DENIED"},403);
      return new Response(null,{status:204,headers:{"Access-Control-Allow-Origin":ORIGIN,
        "Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"Content-Type, Authorization",
        "Access-Control-Max-Age":"300","Vary":"Origin"}});
    }
    const routes=["/v1/android/enrollment/start","/v1/android/enrollment/submit-proof","/v1/android/enrollment/root-approve"];
    if(!routes.includes(u.pathname))return json({error:"NOT_FOUND"},404);
    if(request.method!=="POST")return json({error:"METHOD_NOT_ALLOWED"},405);
    if(!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json"))return json({error:"CONTENT_TYPE"},415);
    if(u.pathname==="/v1/android/enrollment/root-approve"&&origin!==ORIGIN)return json({error:"ORIGIN_DENIED"},403);
    if(u.pathname!=="/v1/android/enrollment/root-approve"&&origin!==null&&origin!==ORIGIN)return json({error:"ORIGIN_DENIED"},403);
    if(!env.ENROLLMENT?.idFromName)return json({error:"UNAVAILABLE"},503);
    const body=await readBody(request); if(!body)return json({error:"BAD_BODY"},400);
    const id=env.ENROLLMENT.idFromName("root-approved-android-enrollment-v1");
    return env.ENROLLMENT.get(id).fetch(new Request("https://enrollment.internal"+u.pathname,{
      method:"POST",headers:{
        "Content-Type":"application/json",
        "Authorization":request.headers.get("Authorization")||"",
        "X-Client-IP":request.headers.get("CF-Connecting-IP")||"unknown"
      },body:JSON.stringify(body)
    }));
  }
};

export class RootApprovedAndroidEnrollment extends DurableObject {
  async rateLimit(request) {
    const ip=request.headers.get("X-Client-IP")||"unknown";
    const key="rate:"+await sha(enc.encode(ip));
    const now=Date.now(), windowStart=Math.floor(now/60_000)*60_000;
    return this.ctx.storage.transaction(async tx=>{
      const old=await tx.get(key),count=old?.window_start===windowStart?old.count:0;
      if(count>=20)return false;
      await tx.put(key,{window_start:windowStart,count:count+1});return true;
    });
  }
  async scheduleChallengeCleanup(expiresAt) {
    const current=await this.ctx.storage.getAlarm();
    if(current===null||expiresAt<current) await this.ctx.storage.setAlarm(expiresAt);
  }
  async alarm() {
    const now=Date.now();
    const pending=await this.ctx.storage.list({prefix:"challenge:"});
    let nextExpiry=null;
    for(const [key,value] of pending) {
      const expiresAt=Number(value?.challenge?.expires_at);
      if(!Number.isFinite(expiresAt)||expiresAt<=now) {
        await this.ctx.storage.delete(key);
      } else if(nextExpiry===null||expiresAt<nextExpiry) {
        nextExpiry=expiresAt;
      }
    }
    if(nextExpiry===null) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(nextExpiry);
  }
  async fetch(request) {
    const u=new URL(request.url),body=await readBody(request);
    if(!body)return json({error:"BAD_BODY"},400);
    if(!await this.rateLimit(request))return json({error:"RATE_LIMITED"},429);
    if(u.pathname==="/v1/android/enrollment/start")return this.start(body);
    if(u.pathname==="/v1/android/enrollment/submit-proof")return this.submitProof(body);
    if(u.pathname==="/v1/android/enrollment/root-approve")return this.rootApprove(request,body);
    return json({error:"NOT_FOUND"},404);
  }
  async start(body) {
    if(body.purpose!==PURPOSE||!FP.test(body.root_fp||"")||!B64.test(body.device_spki||"")||
       !/^[a-zA-Z0-9_.]{3,160}$/.test(body.package_name||"")||!FP.test(body.cert_sha256||"")||
       !validCaps(body.capabilities)||!ID.test(body.client_nonce||""))return json({error:"BAD_ENROLLMENT_REQUEST"},400);
    const registry=parseJsonSecret(this.env.ROOT_REGISTRY_JSON),root=registry?.roots?.[body.root_fp];
    if(!root||root.active!==true||typeof root.owner_id!=="string"||!root.owner_id)return json({error:"ROOT_NOT_AUTHORIZED"},403);
    if(!allowedDevice(this.env,body.package_name,body.cert_sha256))return json({error:"ANDROID_PACKAGE_NOT_ALLOWED"},403);
    const spki=unb64u(body.device_spki,512);
    if(!spki||spki.length<80||spki.length>160)return json({error:"BAD_DEVICE_KEY"},400);
    try {
      await importP256(spki);
      const deviceFp=await sha(spki),now=Date.now();
      const challenge={
        challenge_id:b64u(crypto.getRandomValues(new Uint8Array(24))),
        nonce:b64u(crypto.getRandomValues(new Uint8Array(24))),
        root_fp:body.root_fp,owner_id:root.owner_id,device_fp:deviceFp,
        package_name:body.package_name,cert_sha256:body.cert_sha256,
        capabilities:[CAPABILITY],client_nonce:body.client_nonce,audience:ORIGIN,issued_at:String(now),expires_at:String(now+CHALLENGE_MS)
      };
      await this.ctx.storage.put("challenge:"+challenge.challenge_id,{challenge,device_spki:body.device_spki,status:"AWAITING_DEVICE_PROOF"});
      await this.scheduleChallengeCleanup(Number(challenge.expires_at));
      return json({challenge,device_challenge:b64u(canonical("EZERO_ANDROID_DEVICE_ENROLL_CHALLENGE_V1",challenge,CHALLENGE_ORDER))});
    } catch {return json({error:"BAD_DEVICE_KEY"},400);}
  }
  async submitProof(body) {
    if(!ID.test(body.challenge_id||"")||typeof body.device_proof!=="string")return json({error:"BAD_DEVICE_PROOF"},400);
    const key="challenge:"+body.challenge_id,saved=await this.ctx.storage.get(key);
    if(!saved||saved.status!=="AWAITING_DEVICE_PROOF")return json({error:"CHALLENGE_UNKNOWN_OR_USED"},409);
    const c=saved.challenge,now=Date.now();
    if(Number(c.expires_at)<=now||Number(c.expires_at)-Number(c.issued_at)>CHALLENGE_MS)return json({error:"CHALLENGE_EXPIRED"},410);
    const sig=unb64u(body.device_proof,180),spki=unb64u(saved.device_spki,512);
    if(!sig||sig.length!==64||!spki)return json({error:"BAD_DEVICE_PROOF"},400);
    let valid=false;try{valid=await verifyP256(spki,sig,canonical("EZERO_ANDROID_DEVICE_ENROLL_CHALLENGE_V1",c,CHALLENGE_ORDER));}catch{}
    if(!valid)return json({error:"DEVICE_PROOF_INVALID"},403);
    const changed=await this.ctx.storage.transaction(async tx=>{
      const current=await tx.get(key);
      if(!current||current.status!=="AWAITING_DEVICE_PROOF"||Number(current.challenge.expires_at)<=Date.now())return false;
      current.status="AWAITING_ROOT_APPROVAL";current.device_proof=body.device_proof;
      await tx.put(key,current);return true;
    });
    return changed?json({ok:true,status:"AWAITING_ROOT_APPROVAL",challenge_id:c.challenge_id}):json({error:"CHALLENGE_ALREADY_USED"},409);
  }
  async rootApprove(request,body) {
    const session=await verifyRootSession(request,this.env);
    if(!session)return json({error:"ROOT_SESSION_INVALID"},401);
    if(!ID.test(body.challenge_id||"")||typeof body.root_approval!=="string")return json({error:"BAD_ROOT_APPROVAL"},400);
    const key="challenge:"+body.challenge_id,saved=await this.ctx.storage.get(key);
    if(!saved||saved.status!=="AWAITING_ROOT_APPROVAL")return json({error:"CHALLENGE_UNKNOWN_OR_USED"},409);
    const c=saved.challenge,now=Date.now();
    if(c.owner_id!==session.owner_id||c.root_fp!==session.root_fp)return json({error:"ROOT_OWNER_MISMATCH"},403);
    if(Number(c.expires_at)<=now||Number(c.expires_at)-Number(c.issued_at)>CHALLENGE_MS)return json({error:"CHALLENGE_EXPIRED"},410);
    const sig=unb64u(body.root_approval,180);
    if(!sig||sig.length!==64)return json({error:"BAD_ROOT_SIGNATURE"},400);
    let valid=false;try{valid=await verifyP256(session.root_spki,sig,canonical("EZERO_ROOT_APPROVE_ANDROID_DEVICE_V1",c,APPROVAL_ORDER));}catch{}
    if(!valid)return json({error:"ROOT_SIGNATURE_INVALID"},403);
    const enrollmentId=b64u(crypto.getRandomValues(new Uint8Array(24)));
    const committed=await this.ctx.storage.transaction(async tx=>{
      const current=await tx.get(key);
      if(!current||current.status!=="AWAITING_ROOT_APPROVAL"||current.challenge.owner_id!==session.owner_id||
         current.challenge.root_fp!==session.root_fp||Number(current.challenge.expires_at)<=Date.now())return false;
      const deviceKey="device:"+current.challenge.owner_id+":"+current.challenge.device_fp;
      const existingDevice=await tx.get(deviceKey);
      if(existingDevice?.status==="ACTIVE"||existingDevice?.status==="APPROVED_PENDING_FID")return false;
      await tx.delete(key);
      await tx.put(deviceKey,{enrollment_id:enrollmentId,owner_id:current.challenge.owner_id,root_fp:current.challenge.root_fp,
        device_fp:current.challenge.device_fp,device_spki:current.device_spki,package_name:current.challenge.package_name,
        cert_sha256:current.challenge.cert_sha256,capabilities:current.challenge.capabilities,
        approved_at:Date.now(),status:"APPROVED_PENDING_FID"});
      await tx.put("enrollment:"+enrollmentId,{owner_id:current.challenge.owner_id,device_fp:current.challenge.device_fp,
        root_fp:current.challenge.root_fp,status:"APPROVED_PENDING_FID"});
      return true;
    });
    return committed?json({ok:true,status:"APPROVED_PENDING_FID",enrollment_id:enrollmentId,device_fp:c.device_fp}):json({error:"CHALLENGE_ALREADY_USED_OR_DEVICE_EXISTS"},409);
  }
}

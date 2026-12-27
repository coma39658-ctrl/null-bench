import { DurableObject } from "cloudflare:workers";
import {
  issueIdentityInstallationBindingChallenge,
  completeIdentityInstallationBinding,
  resolveActiveIdentityInstallationBinding
} from "./identity_installation_binding_state_v1.mjs";

const RELATIONSHIP_ID = /^[a-f0-9]{64}$/;
const json = (value,status=200) => new Response(JSON.stringify(value),{
  status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}
});
function secretMatches(candidate,expected) {
  if(typeof candidate!=="string" || typeof expected!=="string" ||
     candidate.length<32 || expected.length<32 || candidate.length!==expected.length) return false;
  let diff=0;
  for(let i=0;i<candidate.length;i++) diff|=candidate.charCodeAt(i)^expected.charCodeAt(i);
  return diff===0;
}
async function readJson(request,max=16_384) {
  if(Number(request.headers.get("Content-Length")||0)>max) return null;
  const raw=await request.text();
  if(new TextEncoder().encode(raw).length>max) return null;
  try{return JSON.parse(raw);}catch(_){return null;}
}
function errorStatus(code) {
  if(code === "BINDING_CHALLENGE_RATE_LIMITED") return 429;
  if(/INVALID|MISMATCHED|UNKNOWN_USED|EXPIRED|SIGNATURE|ALREADY_EXISTS|NOT_ACTIVE/.test(code)) return 400;
  if(/UNAVAILABLE|STORAGE|REGISTRY/.test(code)) return 503;
  return 400;
}

export default {
  async fetch(request,env) {
    const url=new URL(request.url);
    const isChallenge=url.pathname==="/internal/v1/binding/challenge";
    const isComplete=url.pathname==="/internal/v1/binding/complete";
    const isResolveForCall=url.pathname==="/internal/v1/binding/resolve-for-call";
    if(!isChallenge&&!isComplete&&!isResolveForCall) return json({error:"NOT_FOUND"},404);
    if(request.method!=="POST" || request.headers.has("Origin") ||
       !secretMatches(request.headers.get("X-EZERO-Binding-Internal")||"",
         env.BINDING_INTERNAL_ACCESS_SECRET||"")) return json({error:"INTERNAL_ACCESS_REJECTED"},403);
    const body=await readJson(request);
    const relationshipId=isChallenge?body?.request?.relationshipId:
      isComplete?body?.statement?.relationshipId:body?.relationshipId;
    if(!RELATIONSHIP_ID.test(relationshipId||"")) return json({error:"BINDING_REQUEST_INVALID"},400);
    if(!env.BINDING_STATE?.idFromName || typeof env.BINDING_STATE.get!=="function")
      return json({error:"BINDING_STATE_UNAVAILABLE"},503);
    const doSecret=env.BINDING_DO_INTERNAL_SECRET||"";
    if(doSecret.length<32) return json({error:"BINDING_DO_SECRET_UNAVAILABLE"},503);
    const id=env.BINDING_STATE.idFromName(relationshipId);
    const targetPath=isChallenge?"challenge":isComplete?"complete":"resolve-for-call";
    return env.BINDING_STATE.get(id).fetch("https://binding.internal/"+targetPath,{
      method:"POST",
      headers:{"Content-Type":"application/json","X-EZERO-Binding-DO-Internal":doSecret},
      body:JSON.stringify(body)
    });
  }
};

export class IdentityInstallationBindingState extends DurableObject {
  async fetch(request) {
    const url=new URL(request.url);
    if(url.pathname!=="/challenge"&&url.pathname!=="/complete"&&url.pathname!=="/resolve-for-call") return json({error:"NOT_FOUND"},404);
    const secret=this.env.BINDING_DO_INTERNAL_SECRET||"";
    if(request.method!=="POST" || request.headers.has("Origin") ||
       !secretMatches(request.headers.get("X-EZERO-Binding-DO-Internal")||"",secret))
      return json({error:"INTERNAL_ACCESS_REJECTED"},403);
    const body=await readJson(request);
    if(!body) return json({error:"BINDING_BODY_INVALID"},400);
    try {
      if(url.pathname==="/challenge") {
        if(!body || Object.keys(body).sort().join(",")!=="request")
          return json({error:"BINDING_CHALLENGE_REQUEST_INVALID"},400);
        const result=await issueIdentityInstallationBindingChallenge({
          env:this.env,storage:this.ctx.storage,request:body.request
        });
        return json(result,201);
      }
      if(url.pathname==="/resolve-for-call") {
        if(!body || Object.keys(body).sort().join(",")!=="identityFingerprint,relationshipId")
          return json({error:"BINDING_RESOLVE_REQUEST_INVALID"},400);
        const result=await resolveActiveIdentityInstallationBinding({
          env:this.env,storage:this.ctx.storage,request:body
        });
        return json(result,200);
      }
      if(!body || Object.keys(body).sort().join(",")!=="identitySignature,installationSignature,statement")
        return json({error:"BINDING_COMPLETION_INVALID"},400);
      const result=await completeIdentityInstallationBinding({
        env:this.env,storage:this.ctx.storage,request:body
      });
      return json(result,200);
    } catch(error) {
      const code=error?.message||"BINDING_STATE_FAILED";
      return json({error:code},errorStatus(code));
    }
  }
}

const INSTALLATION_ID = /^[A-Za-z0-9_-]{32}$/;
const FP = /^[a-f0-9]{64}$/;
const json = (body,status=200) => new Response(JSON.stringify(body),{
  status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}
});
function exactKeys(value,keys) {
  return !!value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).sort().join(",") === [...keys].sort().join(",");
}
function secretMatches(candidate,expected) {
  if(typeof candidate!=="string" || typeof expected!=="string" ||
     candidate.length<32 || expected.length<32 || candidate.length!==expected.length) return false;
  let diff=0;
  for(let i=0;i<candidate.length;i++) diff|=candidate.charCodeAt(i)^expected.charCodeAt(i);
  return diff===0;
}
async function readJson(request) {
  const length=Number(request.headers.get("Content-Length")||0);
  if(length>2048) return null;
  const raw=await request.text();
  if(new TextEncoder().encode(raw).length>2048) return null;
  try{return JSON.parse(raw);}catch(_){return null;}
}

/**
 * Private, route-less Service Binding adapter. Wrangler must keep workers_dev=false
 * and bind directly to the enrollment Durable Object class using script_name.
 */
export default {
  async fetch(request,env) {
    const url=new URL(request.url);
    const isInstallationResolve=url.pathname==="/internal/v1/installations/resolve";
    const isPushTokenResolve=url.pathname==="/internal/v1/installations/push-token/resolve";
    if(!isInstallationResolve&&!isPushTokenResolve) return json({error:"NOT_FOUND"},404);
    const supplied=request.headers.get("X-EZERO-Registry-Internal")||"";
    if(request.method!=="POST" || request.headers.has("Origin") ||
       !secretMatches(supplied,env.ENROLLMENT_REGISTRY_INTERNAL_ACCESS_SECRET||"")) {
      return json({error:"INTERNAL_ACCESS_REJECTED"},403);
    }
    if(!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json"))
      return json({error:"CONTENT_TYPE"},415);
    const body=await readJson(request);
    const expectedProtocol=isPushTokenResolve?"EZERO-ANDROID-PUSH-TOKEN-RESOLVE-1":"EZERO-BINDING-REGISTRY-1";
    if(!exactKeys(body,["protocol","installationId","installationFingerprint"]) ||
       body.protocol!==expectedProtocol ||
       !INSTALLATION_ID.test(body.installationId||"") || !FP.test(body.installationFingerprint||"")) {
      return json({error:"INTERNAL_RESOLVE_REQUEST_INVALID"},400);
    }
    if(!env.ENROLLMENT?.idFromName || typeof env.ENROLLMENT.get!=="function")
      return json({error:"ENROLLMENT_REGISTRY_UNAVAILABLE"},503);
    const backendSecret=env.ENROLLMENT_INTERNAL_ACCESS_SECRET||"";
    if(backendSecret.length<32) return json({error:"ENROLLMENT_BACKEND_SECRET_UNAVAILABLE"},503);
    const id=env.ENROLLMENT.idFromName("global-root-enrollment-v1");
    const targetPath=isPushTokenResolve
      ? "/internal/v1/installations/push-token/resolve"
      : "/internal/v1/installations/resolve";
    return env.ENROLLMENT.get(id).fetch("https://enrollment.internal"+targetPath,{
      method:"POST",
      headers:{
        "Content-Type":"application/json",
        "X-EZERO-Enrollment-Internal":backendSecret
      },
      body:JSON.stringify(body)
    });
  }
};

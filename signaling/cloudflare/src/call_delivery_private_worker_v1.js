import { EzeroOfflineCallQueue } from "./offline_call_queue_do_v1.mjs";
import { sendSignedCallWake, sendSignedCallCancel } from "./fcm_call_wake_sender_v1.js";

export { EzeroOfflineCallQueue };

const FP = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/;
const INSTALLATION_ID = /^[A-Za-z0-9_-]{32}$/;
const RELATIONSHIP_ID = /^[a-f0-9]{64}$/;
const ID = /^[A-Za-z0-9_-]{32}$/;
const json = (value,status=200) => new Response(JSON.stringify(value),{
  status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}
});
const exactKeys = (value,keys) => !!value && typeof value==="object" && !Array.isArray(value) &&
  Object.keys(value).sort().join(",")===[...keys].sort().join(",");
function secretMatches(candidate,expected){
  if(typeof candidate!=="string"||typeof expected!=="string"||candidate.length<32||
     expected.length<32||candidate.length!==expected.length)return false;
  let diff=0;for(let i=0;i<candidate.length;i++)diff|=candidate.charCodeAt(i)^expected.charCodeAt(i);
  return diff===0;
}
async function readJson(request,max=16*1024){
  if(Number(request.headers.get("Content-Length")||0)>max)return null;
  const raw=await request.text();
  if(new TextEncoder().encode(raw).length>max)return null;
  try{return JSON.parse(raw);}catch(_){return null;}
}
function validRequest(body,now,expectedOrigin){
  const inviteKeys=["callerFingerprint","callerPublicKeySpki","callId","expiresAt","issuedAt","mode",
    "nonce","origin","protocol","recipientFingerprint","relationshipId","v"];
  if(!exactKeys(body,["protocol","relationshipId","callerFingerprint","recipientFingerprint","callId","nonce",
    "mode","expiresAt","signedInvite","installationId","installationFingerprint"])||
    body.protocol!=="EZERO-OFFLINE-CALL-DELIVERY-1"||
    !RELATIONSHIP_ID.test(body.relationshipId||"")||
    !FP.test(body.callerFingerprint||"")||!FP.test(body.recipientFingerprint||"")||
    body.callerFingerprint===body.recipientFingerprint||
    !ID.test(body.callId||"")||!ID.test(body.nonce||"")||
    !["audio","video"].includes(body.mode)||
    !Number.isSafeInteger(body.expiresAt)||body.expiresAt<=now||body.expiresAt>now+30_000||
    !exactKeys(body.signedInvite,["payload","signature"])||
    !exactKeys(body.signedInvite.payload,inviteKeys)||
    !/^[A-Za-z0-9_-]{86}$/.test(body.signedInvite.signature||"")||
    !INSTALLATION_ID.test(body.installationId||"")||
    !/^[a-f0-9]{64}$/.test(body.installationFingerprint||""))return false;
  const invite=body.signedInvite.payload;
  return invite.v===1&&invite.protocol==="E-ZERO-SAVED-FRIEND-CALL-1"&&
    invite.origin===expectedOrigin&&typeof invite.callerPublicKeySpki==="string"&&
    /^[A-Za-z0-9_-]{80,256}$/.test(invite.callerPublicKeySpki)&&
    invite.relationshipId===body.relationshipId&&invite.callId===body.callId&&
    invite.nonce===body.nonce&&invite.mode===body.mode&&invite.expiresAt===body.expiresAt&&
    invite.callerFingerprint===body.callerFingerprint&&invite.recipientFingerprint===body.recipientFingerprint&&
    Number.isSafeInteger(invite.issuedAt)&&invite.issuedAt<=now+5_000&&
    invite.expiresAt>invite.issuedAt&&invite.expiresAt-invite.issuedAt<=30_000;
}
function registryFingerprintFromHex(value){
  if(typeof value!=="string"||! /^[a-f0-9]{64}$/.test(value))throw new Error("INSTALLATION_FINGERPRINT_INVALID");
  return value.toUpperCase().match(/../g).join(":");
}

/**
 * Private service-to-service coordinator. It has no workers.dev/public route.
 * The caller must be the trusted signaling/call controller.
 */
export async function createPendingCall(request,env,{fetchImpl=fetch,now=Date.now(),sendWake=sendSignedCallWake}={}){
  const url=new URL(request.url);
  if(url.pathname!=="/internal/v1/calls/pending")return json({error:"NOT_FOUND"},404);
  if(request.method!=="POST"||request.headers.has("Origin")||
     !secretMatches(request.headers.get("X-EZERO-Call-Delivery-Internal")||"",
       env.CALL_DELIVERY_INTERNAL_ACCESS_SECRET||""))return json({error:"INTERNAL_ACCESS_REJECTED"},403);
  if(!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json"))
    return json({error:"CONTENT_TYPE"},415);
  const body=await readJson(request);
  if(!validRequest(body,now,env.PUBLIC_ORIGIN))return json({error:"CALL_DELIVERY_REQUEST_INVALID"},400);
  if(!env.PUBLIC_ORIGIN||!env.FRIENDSHIP_REGISTRY?.fetch||
     !env.ENROLLMENT_REGISTRY?.fetch||!env.CALL_QUEUE?.idFromName||!env.CALL_QUEUE?.get)
    return json({error:"CALL_DELIVERY_DEPENDENCY_UNAVAILABLE"},503);

  // First: verify the caller-signed invite and active mutual friendship.
  const authBody={
    protocol:"E-ZERO-SAVED-FRIEND-AUTH-1",
    relationshipId:body.relationshipId,callerFingerprint:body.callerFingerprint,
    recipientFingerprint:body.recipientFingerprint,callId:body.callId,nonce:body.nonce,
    mode:body.mode,expiresAt:body.expiresAt,signedInvite:body.signedInvite,
    expectedOrigin:env.PUBLIC_ORIGIN
  };
  let auth;
  try{
    const response=await env.FRIENDSHIP_REGISTRY.fetch("https://friendship.internal/v1/authorize-call",{
      method:"POST",headers:{"Content-Type":"application/json","Origin":env.PUBLIC_ORIGIN},
      body:JSON.stringify(authBody)
    });
    auth=await response.json().catch(()=>null);
    if(!response.ok||auth?.authorized!==true)return json({error:"SAVED_FRIEND_AUTHORIZATION_FAILED"},response.status>=500?503:403);
  }catch(_){return json({error:"FRIENDSHIP_REGISTRY_UNAVAILABLE"},503);}

  // Second: resolve the exact enrolled installation and its encrypted FCM token.
  let enrolled;
  try{
    const response=await env.ENROLLMENT_REGISTRY.fetch(
      "https://enrollment.internal/internal/v1/installations/push-token/resolve",{
        method:"POST",
        headers:{"Content-Type":"application/json",
          "X-EZERO-Registry-Internal":env.ENROLLMENT_REGISTRY_INTERNAL_ACCESS_SECRET||""},
        body:JSON.stringify({
          protocol:"EZERO-ANDROID-PUSH-TOKEN-RESOLVE-1",
          installationId:body.installationId,
          installationFingerprint:body.installationFingerprint
        })
      });
    enrolled=await response.json().catch(()=>null);
    if(!response.ok||enrolled?.active!==true||
       enrolled.installationId!==body.installationId||
       enrolled.installationFingerprint!==body.installationFingerprint||
       typeof enrolled.installationSpki!=="string"||
       typeof enrolled.fcmToken!=="string")return json({error:"RECIPIENT_INSTALLATION_NOT_ACTIVE"},response.status>=500?503:403);
  }catch(_){return json({error:"ENROLLMENT_REGISTRY_UNAVAILABLE"},503);}

  // Third: atomically store the caller-signed invite against this installation.
  const queueSecret=env.INTERNAL_QUEUE_SECRET||"";
  if(queueSecret.length<32)return json({error:"CALL_QUEUE_SECRET_UNAVAILABLE"},503);
  let queued;
  try{
    const id=env.CALL_QUEUE.idFromName(body.installationId);
    const response=await env.CALL_QUEUE.get(id).fetch("https://queue.internal/internal/v1/create",{
      method:"POST",headers:{"Content-Type":"application/json","X-EZERO-Queue-Internal":queueSecret},
      body:JSON.stringify({
        callId:body.callId,callerFingerprint:body.callerFingerprint,
        recipientIdentityFingerprint:body.recipientFingerprint,
        recipientInstallationFingerprint:registryFingerprintFromHex(enrolled.installationFingerprint),
        relationshipId:body.relationshipId,installationId:body.installationId,
        devicePublicKeySpki:enrolled.installationSpki,
        invite:JSON.stringify(body.signedInvite),mode:body.mode.toUpperCase(),
        nonce:body.nonce,expiresAt:body.expiresAt
      })
    });
    queued=await response.json().catch(()=>null);
    if(!response.ok||queued?.status!=="PENDING")return json({error:queued?.error||"CALL_QUEUE_CREATE_FAILED"},response.status||503);
    if(queued.dispatchRequired===false){
      return json({status:"PENDING",callId:body.callId,wakeStatus:"NOT_RESENT",idempotent:true},200);
    }
  }catch(_){return json({error:"CALL_QUEUE_UNAVAILABLE"},503);}

  // Last: FCM carries only a signed opaque wake hint; the invite stays in the Queue.
  try{
    await sendWake(env,{
      callId:body.callId,mode:body.mode.toUpperCase(),expiresAt:body.expiresAt,
      nonce:body.nonce,fcmToken:enrolled.fcmToken
    },{now,fetchImpl});
    return json({status:"PENDING",callId:body.callId,wakeStatus:"SENT"},201);
  }catch(_){
    // The durable invite remains queued, but no FCM delivery is claimed.
    return json({status:"PENDING",callId:body.callId,wakeStatus:"FAILED",
      error:"FCM_WAKE_NOT_CONFIRMED"},503);
  }
}

export async function cancelPendingCall(request,env,{now=Date.now(),fetchImpl=fetch,sendCancelWake=sendSignedCallCancel}={}){
  const url=new URL(request.url);
  if(url.pathname!=="/internal/v1/calls/cancel")return json({error:"NOT_FOUND"},404);
  if(request.method!=="POST"||request.headers.has("Origin")||
     !secretMatches(request.headers.get("X-EZERO-Call-Delivery-Internal")||"",
       env.CALL_DELIVERY_INTERNAL_ACCESS_SECRET||""))return json({error:"INTERNAL_ACCESS_REJECTED"},403);
  if(!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json"))
    return json({error:"CONTENT_TYPE"},415);
  const body=await readJson(request,4096);
  if(!exactKeys(body,["protocol","callId","nonce","callerFingerprint","relationshipId","installationId"])||
     body.protocol!=="EZERO-OFFLINE-CALL-CANCEL-1"||
     !ID.test(body.callId||"")||!ID.test(body.nonce||"")||
     !FP.test(body.callerFingerprint||"")||!RELATIONSHIP_ID.test(body.relationshipId||"")||
     !INSTALLATION_ID.test(body.installationId||""))
    return json({error:"CALL_CANCEL_REQUEST_INVALID"},400);
  if(!env.CALL_QUEUE?.idFromName||typeof env.CALL_QUEUE.get!=="function")
    return json({error:"CALL_QUEUE_UNAVAILABLE"},503);
  if(!env.ENROLLMENT_REGISTRY?.fetch)return json({error:"ENROLLMENT_REGISTRY_UNAVAILABLE"},503);
  const queueSecret=env.INTERNAL_QUEUE_SECRET||"";
  if(queueSecret.length<32)return json({error:"CALL_QUEUE_SECRET_UNAVAILABLE"},503);
  try{
    const id=env.CALL_QUEUE.idFromName(body.installationId);
    const queueResponse=await env.CALL_QUEUE.get(id).fetch("https://queue.internal/internal/v1/cancel",{
      method:"POST",
      headers:{"Content-Type":"application/json","X-EZERO-Queue-Internal":queueSecret},
      body:JSON.stringify({
        callId:body.callId,nonce:body.nonce,
        callerFingerprint:body.callerFingerprint,relationshipId:body.relationshipId
      })
    });
    const cancelled=await queueResponse.json().catch(()=>null);
    if(!queueResponse.ok||cancelled?.status!=="CANCELLED"){
      return json(cancelled||{error:"CALL_QUEUE_CANCEL_FAILED"},queueResponse.status||503);
    }
    if(cancelled.callId!==body.callId||cancelled.installationId!==body.installationId||
       typeof cancelled.callNonce!=="string"||
       typeof cancelled.installationFingerprint!=="string"||
       !FP.test(cancelled.installationFingerprint)) {
      return json({status:"CANCELLED",callId:body.callId,wakeStatus:"FAILED",
        error:"CANCEL_RECIPIENT_BINDING_INVALID"},503);
    }

    // Resolve the current token only after the queue has atomically cancelled this exact call.
    const installationFingerprint=cancelled.installationFingerprint.replaceAll(":","").toLowerCase();
    const enrollmentResponse=await env.ENROLLMENT_REGISTRY.fetch(
      "https://enrollment.internal/internal/v1/installations/push-token/resolve",{
        method:"POST",
        headers:{"Content-Type":"application/json",
          "X-EZERO-Registry-Internal":env.ENROLLMENT_REGISTRY_INTERNAL_ACCESS_SECRET||""},
        body:JSON.stringify({
          protocol:"EZERO-ANDROID-PUSH-TOKEN-RESOLVE-1",
          installationId:body.installationId,
          installationFingerprint
        })
      });
    const enrolled=await enrollmentResponse.json().catch(()=>null);
    if(!enrollmentResponse.ok||enrolled?.active!==true||
       enrolled.installationId!==body.installationId||
       enrolled.installationFingerprint!==installationFingerprint||
       typeof enrolled.fcmToken!=="string") {
      return json({status:"CANCELLED",callId:body.callId,wakeStatus:"FAILED",
        error:"CANCEL_PUSH_TOKEN_UNAVAILABLE"},503);
    }

    const random=crypto.getRandomValues(new Uint8Array(24));
    const cancelNonce=Array.from(random,b=>b.toString(16).padStart(2,"0")).join("");
    try{
      await sendCancelWake(env,{
        callId:body.callId,callNonce:cancelled.callNonce,
        cancelledAt:now,cancelNonce,fcmToken:enrolled.fcmToken
      },{now,fetchImpl});
      return json({status:"CANCELLED",callId:body.callId,wakeStatus:"SENT"});
    }catch(_){
      return json({status:"CANCELLED",callId:body.callId,wakeStatus:"FAILED",
        error:"FCM_CANCEL_WAKE_NOT_CONFIRMED"},503);
    }
  }catch(_){return json({error:"CALL_QUEUE_UNAVAILABLE"},503);}
}

export default {
  async fetch(request,env){
    const path=new URL(request.url).pathname;
    if(path==="/internal/v1/calls/cancel")return cancelPendingCall(request,env);
    return createPendingCall(request,env);
  }
};

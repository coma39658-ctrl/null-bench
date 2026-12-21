/*
 * E-ZERO Trusted Friend Inbox candidate V0.1 — ISOLATED PR261 STAGING WORKER ONLY.
 * Addressing/signaling for saved contacts, separate from the working QR pilot.
 * A recipient grants trust explicitly; sender must prove possession of a
 * persistent non-exportable P-256 device key before delivering ONE short call
 * invitation. No media, SDP, messages, photos, call logs or offline delivery.
 * A browser tab must stay open to receive a call at this stage.
 *
 * SECURITY: this module is intentionally NOT referenced by public HTML,
 * the deployed Worker, or existing wrangler.jsonc. Do not ship without
 * physical two-phone redial and abuse/security testing.
 */
import { DurableObject } from "cloudflare:workers";

const FP=/^[a-f0-9]{64}$/;
const B64=/^[A-Za-z0-9_-]+$/;
const CALL_ID=/^[a-f0-9]{32}$/;
const MAX_FRIENDS=50, MAX_CLIENTS=8;
const HELLO_MS=20000, COOLDOWN_MS=30000, REPLAY_MS=600000, PENDING_CALL_TTL_MS=90000;
const ROUTE=/^\/v1\/trusted\/([a-f0-9]{64})$/;
const ALLOWED_ORIGINS = new Set([
  "https://ezero-saved-friend-inbox-pr261-staging.onrender.com"
]);
const originAllowed = origin => typeof origin === "string" && ALLOWED_ORIGINS.has(origin);
const INVITE_PATH="/ezero_trusted_friends_staging_20261106.html";
const encoder=new TextEncoder();

function base64url(bytes){
  let raw="";
  for(const byte of bytes)raw+=String.fromCharCode(byte);
  return btoa(raw).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}
function fromB64(value,max=150){
  if(typeof value!=="string"||!B64.test(value)||value.length>max)return null;
  try{
    const b=atob(value.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-value.length%4)%4));
    return Uint8Array.from(b,c=>c.charCodeAt(0));
  }catch(_){return null;}
}
function hex(bytes){
  return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
}
function send(ws,thing){
  // An accepted frame is not proof of recipient application handling, but a
  // failed socket.send() must never produce a positive transport delivery ACK.
  if(ws?.readyState!==1)return false;
  try{ws.send(JSON.stringify(thing));return true;}catch(_){return false;}
}
function attach(ws){
  try{return ws.deserializeAttachment()||null;}catch(_){return null;}
}
function validInvite(value,kind,origin){
  if(typeof value!=="string"||value.length>240)return false;
  let u;
  try{u=new URL(value);}catch(_){return false;}
  return originAllowed(origin)&&u.origin===origin&&u.pathname===INVITE_PATH&&
    u.searchParams.size===1&&u.searchParams.get("mode")===kind&&
    /^#room=[A-Za-z0-9_-]{32}\.[A-Za-z0-9_-]{43}$/.test(u.hash);
}
async function verifyHello(s,hello,target){
  if(!s||s.role!=="pending"||!Number.isSafeInteger(s.opened)||
     s.opened>Date.now()+5000||Date.now()-s.opened>HELLO_MS ||
     s.target!==target||hello?.t!=="hello"||
     !["owner","caller"].includes(hello.role))return null;
  const pub=fromB64(hello.pub,240),sig=fromB64(hello.sig,180);
  if(!pub||pub.length<75||pub.length>140||!sig||
     typeof hello.fp!=="string"||!FP.test(hello.fp))return null;
  try{
    const fp=hex(new Uint8Array(await crypto.subtle.digest("SHA-256",pub)));
    if(fp!==hello.fp || (hello.role==="owner"&&fp!==target) ||
       (hello.role==="caller"&&fp===target))return null;
    const key=await crypto.subtle.importKey("spki",pub,
      {name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
    const msg=["EZERO-TRUSTED-INBOX-1",s.origin,target,hello.role,
      hello.fp,s.nonce,String(s.opened)].join("\n");
    const ok=await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},
      key,sig,encoder.encode(msg));
    return ok?{role:hello.role,fp}:null;
  }catch(_){return null;}
}

export default {
  async fetch(request,env){
    const u=new URL(request.url);
    const m=ROUTE.exec(u.pathname);
    const headers={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
    const origin=request.headers.get("Origin")||"";
    if(u.pathname==="/health"&&!u.search&&request.method==="GET")
      return new Response(JSON.stringify({status:"ok",purpose:"trusted-inbox-staging"}),
        {status:200,headers:{...headers,"Content-Type":"application/json; charset=utf-8",
          ...(originAllowed(origin)?{"Access-Control-Allow-Origin":origin}: {})}});
    if(!m||u.search||request.method!=="GET")
      return new Response("Not Found",{status:404,headers});
    if(!originAllowed(origin))
      return new Response("Forbidden",{status:403,headers});
    if(request.headers.get("Upgrade")?.toLowerCase()!=="websocket")
      return new Response("WebSocket required",{status:426,headers});
    if(!env.TRUSTED_INBOXES?.getByName)
      return new Response("Unavailable",{status:503,headers});
    return env.TRUSTED_INBOXES.getByName(m[1]).fetch(request);
  }
};

export class TrustedInbox extends DurableObject {
  members(){
    return this.ctx.getWebSockets().filter(ws=>ws.readyState===1);
  }
  owner(){
    return this.members().find(ws=>attach(ws)?.role==="owner")||null;
  }
  async trusted(){
    const f=await this.ctx.storage.get("trusted");
    return Array.isArray(f)?f.filter(x=>FP.test(x)).slice(0,MAX_FRIENDS):[];
  }
  async fetch(request){
    const u=new URL(request.url),m=ROUTE.exec(u.pathname);
    if(!m||u.search)return new Response("Not Found",{status:404});
    const origin=request.headers.get("Origin")||"";
    if(!originAllowed(origin))
      return new Response("Forbidden",{status:403});
    if(request.headers.get("Upgrade")?.toLowerCase()!=="websocket")
      return new Response("WebSocket required",{status:426});
    // Pending unauthenticated sockets cannot occupy every slot forever.
    // Reap challenges that have expired before evaluating connection limits.
    // No repeating timers: this is compatible with DO WebSocket hibernation.
    const now=Date.now();
    for(const socket of this.members()){
      const session=attach(socket);
      if(session?.role==="pending"&&now-session.opened>HELLO_MS){
        try{socket.close(1008,"challenge-expired");}catch(_){}
      }
    }
    if(this.members().length>=MAX_CLIENTS)return new Response("Busy",{status:429});
    const [client,server]=Object.values(new WebSocketPair());
    const nonce=base64url(crypto.getRandomValues(new Uint8Array(24)));
    const opened=Date.now();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({role:"pending",opened,nonce,target:m[1],origin});
    send(server,{t:"challenge",nonce,target:m[1],opened,expires:opened+HELLO_MS});
    return new Response(null,{status:101,webSocket:client});
  }
  async webSocketMessage(ws,raw){
    if(typeof raw!=="string"||raw.length>1800){
      send(ws,{t:"error",code:"BAD_SIZE"});
      try{ws.close(1008,"invalid");}catch(_){}
      return;
    }
    let msg;
    try{msg=JSON.parse(raw);}catch(_){return send(ws,{t:"error",code:"BAD_JSON"});}
    const a=attach(ws);
    if(!a)return ws.close(1008,"unauthorized");
    if(a.role==="pending"){
      const person=await verifyHello(a,msg,a.target);
      if(!person)return ws.close(1008,"unauthorized");
      if(person.role==="owner"){
        // The owner identity is already bound to this Durable Object target
        // and verifyHello() has verified its ECDSA proof. A freshly
        // authenticated owner replaces any older tab/socket for this same
        // device instead of being rejected as OWNER_BUSY.
        for(const previous of this.members()){
          if(previous!==ws&&attach(previous)?.role==="owner"){
            try{previous.close(4001,"owner-replaced");}catch(_){}
          }
        }
      }
      if(person.role==="caller"){
        const trust=await this.trusted();
        if(!trust.includes(person.fp))return ws.close(1008,"not-trusted");
      }
      ws.serializeAttachment({...person,target:a.target,origin:a.origin});
      send(ws,{t:"ready",role:person.role});
      if(person.role==="owner"){
        const pending=await this.ctx.storage.get("pendingCall");
        const now=Date.now();
        if(pending&&pending.expiresAt<=now){
          await this.ctx.storage.delete("pendingCall");
          await this.scheduleAlarm();
        }else if(pending&&pending.to===person.fp&&
          (await this.trusted()).includes(pending.from)&&
          validInvite(pending.invite,pending.kind,a.origin)){
          if(send(ws,{t:"incoming",from:pending.from,callId:pending.callId,
            kind:pending.kind,invite:pending.invite})){
            await this.ctx.storage.put("pendingCall",{...pending,deliveredAt:now});
          }
        }
      }
      return;
    }
    if(a.role==="owner"){
      if(msg?.t==="received"){
        // Delivery is acknowledged only after the authenticated owner's
        // browser parses, validates and surfaces this exact invitation.
        if(!CALL_ID.test(msg.callId||"")||!FP.test(msg.from||""))
          return send(ws,{t:"error",code:"BAD_RECEIPT"});
        const pending=await this.ctx.storage.get("pendingCall");
        if(!pending||pending.callId!==msg.callId||pending.from!==msg.from||
           pending.to!==a.fp||pending.expiresAt<=Date.now()||
           !(await this.trusted()).includes(msg.from))
          return send(ws,{t:"error",code:"UNKNOWN_RECEIPT"});
        await this.ctx.storage.delete("pendingCall");
        await this.scheduleAlarm();
        const caller=this.members().find(client=>{
          const c=attach(client);
          return c?.role==="caller"&&c.fp===msg.from&&
            c.target===a.fp&&c.pendingAck===msg.callId;
        });
        if(caller){
          const callerState=attach(caller);
          caller.serializeAttachment({...callerState,pendingAck:null});
          send(caller,{t:"delivered-to-active-tab",callId:msg.callId});
        }
        send(ws,{t:"received-ack",callId:msg.callId});
        return;
      }
      if(["trust","untrust"].includes(msg?.t)){
        if(!FP.test(msg.fp||"")||msg.fp===a.fp)
          return send(ws,{t:"error",code:"BAD_FRIEND"});
        const current=await this.trusted();
        if(msg.t==="trust"){
          if(!current.includes(msg.fp)&&current.length>=MAX_FRIENDS)
            return send(ws,{t:"error",code:"FRIENDS_LIMIT"});
          if(!current.includes(msg.fp))
            await this.ctx.storage.put("trusted",[...current,msg.fp]);
        }else{
          await this.ctx.storage.put("trusted",current.filter(fp=>fp!==msg.fp));
          const pending=await this.ctx.storage.get("pendingCall");
          if(pending?.from===msg.fp){
            await this.ctx.storage.delete("pendingCall");
            await this.scheduleAlarm();
          }
          for(const client of this.members()){
            if(attach(client)?.role==="caller"&&attach(client)?.fp===msg.fp)
              try{client.close(1000,"revoked");}catch(_){}
          }
        }
        send(ws,{t:"trust-updated",fp:msg.fp,trusted:msg.t==="trust"});
        return;
      }
      return send(ws,{t:"error",code:"UNSUPPORTED"});
    }
    if(a.role!=="caller")return ws.close(1008,"unauthorized");
    if(msg?.t!=="call")return send(ws,{t:"error",code:"UNSUPPORTED"});
    if(!CALL_ID.test(msg.callId||"")||!["audio","video"].includes(msg.kind)||
       !validInvite(msg.invite,msg.kind,a.origin))
      return send(ws,{t:"error",code:"BAD_INVITE"});
    if(a.called)return send(ws,{t:"error",code:"ONE_CALL_PER_SOCKET"});
    const current=await this.trusted();
    if(!current.includes(a.fp))return ws.close(1008,"revoked");
    const now=Date.now();
    const id="recent:"+a.fp;
    const prior=await this.ctx.storage.get(id);
    if(prior?.callId===msg.callId&&prior.expires>now)
      return send(ws,{t:"error",code:"REPLAY"});
    if(prior?.nextAt>now)
      return send(ws,{t:"error",code:"COOLDOWN"});
    const existing=await this.ctx.storage.get("pendingCall");
    if(existing&&existing.expiresAt>now&&existing.callId!==msg.callId)
      return send(ws,{t:"error",code:"PENDING_CALL_EXISTS"});
    const expiresAt=now+PENDING_CALL_TTL_MS;
    await this.ctx.storage.put(id,{
      callId:msg.callId,nextAt:now+COOLDOWN_MS,expires:now+REPLAY_MS
    });
    const pending={from:a.fp,to:a.target,callId:msg.callId,kind:msg.kind,
      invite:msg.invite,createdAt:now,expiresAt,deliveredAt:null};
    await this.ctx.storage.put("pendingCall",pending);
    await this.scheduleAlarm();
    ws.serializeAttachment({...a,called:true,pendingAck:msg.callId});
    const owner=this.owner();
    if(!owner){
      // Queue is not delivery. The sender may report "queued", never "delivered".
      send(ws,{t:"queued",callId:msg.callId,expiresAt});
      return;
    }
    const forwarded=send(owner,{t:"incoming",from:a.fp,callId:msg.callId,
      kind:msg.kind,invite:msg.invite});
    if(!forwarded){
      send(ws,{t:"queued",callId:msg.callId,expiresAt});
      return;
    }
    await this.ctx.storage.put("pendingCall",{...pending,deliveredAt:now});
    // The owner must acknowledge after the invite is actually rendered.
  }
    async scheduleAlarm(){
    const pending=await this.ctx.storage.get("pendingCall");
    if(pending&&Number.isSafeInteger(pending.expiresAt)&&pending.expiresAt>Date.now())
      await this.ctx.storage.setAlarm(pending.expiresAt);
    else{
      if(pending)await this.ctx.storage.delete("pendingCall");
      await this.ctx.storage.deleteAlarm();
    }
  }
  async alarm(){
    const pending=await this.ctx.storage.get("pendingCall");
    if(pending&&pending.expiresAt<=Date.now())
      await this.ctx.storage.delete("pendingCall");
    await this.scheduleAlarm();
  }
  async webSocketClose(){}
  async webSocketError(ws){
    try{ws.close(1011,"error");}catch(_){}
  }
}

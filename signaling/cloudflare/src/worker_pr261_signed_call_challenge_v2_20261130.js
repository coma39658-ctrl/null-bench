/* E-ZERO isolated WebRTC signaling pilot — NO media/chat storage.
 * Cloudflare Workers + one hibernatable Durable Object per random room.
 * Not deployed by committing code. Explicit live authorization is required.
 *
 * A room is limited to two independently authenticated WebSockets. The browser
 * creates cryptographically strong random room and bearer secrets. Secrets are
 * never in the request path, query string, logs, analytics or cookies.
 * We store only short-lived SHA-256 proofs on an active WebSocket attachment.
 * All transmitted SDP remains separately signed and verified by E-ZERO peers.
 */
import { DurableObject } from "cloudflare:workers";

const ROOM = /^[A-Za-z0-9_-]{32}$/;
const PROOF = /^[a-f0-9]{64}$/;
const SIGNAL_ID = /^[a-f0-9]{32}$/;
const SIGNAL_REJECT_CODES = new Set([
  "INVALID_SIGNATURE","REPLAY_DETECTED","BAD_SDP","REMOTE_DESC_FAILED",
  "MEDIA_PERMISSION_FAILED","INVALID_SIGNAL","CALL_BUSY"
]);
const TTL_MS = 10 * 60 * 1000;
const PENDING_TTL_MS = 20_000;
const MAX_PENDING = 2;
const MAX_SIGNAL = 145000;
const MAX_MESSAGE = MAX_SIGNAL + 300;
const CLOSE_REASON_ALLOWLIST = new Set([
  "alarm-unavailable","invalid","unauthorized","storage-unavailable",
  "expired","declined","left","host-left","peer-left","hello-timeout"
]);
const safeCloseReason = reason => reason === ""
  ? "empty"
  : CLOSE_REASON_ALLOWLIST.has(reason) ? reason : "other";
const json = (data) => JSON.stringify(data);
const send = (ws, data) => {
  try {
    if (ws.readyState !== 1) return false;
    ws.send(json(data));
    return true;
  } catch (_) {
    return false;
  }
};
const attachment = ws => {
  try { return ws.deserializeAttachment() || null; }
  catch (_) { return null; }
};
const sameProof = (a,b) => {
  if(!PROOF.test(a || "") || !PROOF.test(b || "")) return false;
  let xor=0;
  for(let i=0;i<a.length;i++) xor|=a.charCodeAt(i)^b.charCodeAt(i);
  return xor===0;
};

function inspectSignal(signal, expected, now) {
  const validSdp=typeof signal?.sdp==="string"&&signal.sdp.length>=100&&
    signal.sdp.length<=120000&&signal.sdp.startsWith("v=0")&&
    signal.sdp.includes("a=fingerprint:");
  if(signal?.v===1){
    return signal.type===expected&&validSdp&&
      /^[a-f0-9]{64}$/.test(signal.fp||"")&&
      Number.isSafeInteger(signal.issued)&&
      Math.abs(now-signal.issued)<=TTL_MS
      ? {version:1} : null;
  }
  if(signal?.v!==2||signal.alg!=="ECDSA-P256-SHA256"||
     signal.type!==expected||!validSdp||
     !/^[a-f0-9]{32}$/.test(signal.call_id||"")||
     !/^[a-f0-9]{32}$/.test(signal.nonce||"")||
     !/^[a-f0-9]{64}$/.test(signal.from_fp||"")||
     !/^[a-f0-9]{64}$/.test(signal.to_fp||"")||
     !/^[A-Za-z0-9_-]{50,240}$/.test(signal.pub||"")||
     !/^[a-f0-9]{64}$/.test(signal.sdp_hash||"")||
     !/^[A-Za-z0-9_-]{80,100}$/.test(signal.sig||"")||
     !Number.isSafeInteger(signal.issued)||
     !Number.isSafeInteger(signal.expires)||
     signal.expires<=now||signal.issued>now+60_000||
     now-signal.issued>150_000||
     signal.expires<=signal.issued||
     signal.expires-signal.issued>90_000) return null;
  if(expected==="offer"){
    if(Object.prototype.hasOwnProperty.call(signal,"offer_nonce"))return null;
  }else if(!/^[a-f0-9]{32}$/.test(signal.offer_nonce||"")||
           signal.offer_nonce===signal.nonce)return null;
  return {version:2,callId:signal.call_id,nonce:signal.nonce,
    fromFp:signal.from_fp,toFp:signal.to_fp,expires:signal.expires,
    offerNonce:signal.offer_nonce};
}

export default {
  async fetch(request, env) {
    const u = new URL(request.url);
    const headers = {"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
    if(request.method === "GET" && u.pathname === "/v1/health") {
      return new Response(json({status:"ok",version:"0.1",purpose:"signaling-only"}),
        {status:200,headers:{...headers,"Content-Type":"application/json"}});
    }
    const m = /^\/v1\/rooms\/([A-Za-z0-9_-]+)$/.exec(u.pathname);
    if(!m || !ROOM.test(m[1]) || u.search) return new Response("Not Found",{status:404,headers});
    // Browsers send Origin for WebSockets. Do not allow arbitrary sites to
    // connect to this signaling service or place tokens in URL parameters.
    if(request.headers.get("Origin") !== env.PUBLIC_ORIGIN)
      return new Response("Forbidden",{status:403,headers});
    if(request.method!=="GET" ||
       request.headers.get("Upgrade")?.toLowerCase()!=="websocket")
      return new Response("WebSocket required",{status:426,headers});
    if(!env.ROOMS?.getByName) return new Response("Unavailable",{status:503,headers});
    return env.ROOMS.getByName(m[1]).fetch(request);
  }
};

export class SignalRoom extends DurableObject {
  members() {
    return this.ctx.getWebSockets().filter(ws => ws.readyState === 1);
  }
  active(role) {
    return this.members().find(ws => attachment(ws)?.role === role) || null;
  }
  pending() {
    return this.members().filter(ws => attachment(ws)?.role === "pending");
  }
  async scheduleAlarm() {
    // Serialize alarm mutations within this live DO instance. Compute the
    // deadline only after acquiring the queue so a stale empty snapshot cannot
    // delete an alarm scheduled by a later concurrent event.
    const previous = this.alarmUpdate || Promise.resolve();
    const update = previous.catch(() => {}).then(async () => {
      try {
        const deadlines = this.pending()
          .map(ws => (attachment(ws)?.opened || Date.now()) + PENDING_TTL_MS);
        const roomAuth = await this.ctx.storage.get("roomAuth");
        if (Number.isSafeInteger(roomAuth?.expires)) deadlines.push(roomAuth.expires);
        if (deadlines.length) await this.ctx.storage.setAlarm(Math.min(...deadlines));
        else await this.ctx.storage.deleteAlarm();
      } catch (error) {
        // A room without a reliable expiry alarm must not remain usable.
        this.closeAll("alarm-unavailable");
        throw error;
      }
    });
    this.alarmUpdate = update;
    try {
      await update;
    } finally {
      if (this.alarmUpdate === update) this.alarmUpdate = null;
    }
  }
  closeAll(reason) {
    for(const ws of this.members()) {
      send(ws,{t:"closed",reason});
      try{ws.close(1000,reason);}catch(_){}
    }
  }
  async fetch(request) {
    if(request.headers.get("Origin") !== this.env.PUBLIC_ORIGIN)
      return new Response("Forbidden",{status:403});
    if(this.members().length >= 4)
      return new Response("Too many clients",{status:429});
    if(this.pending().length >= MAX_PENDING)
      return new Response("Too many pending clients",{status:429});
    if(request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
      return new Response("Upgrade required",{status:426});
    const pair = new WebSocketPair();
    const [client,server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    // No session is granted until a valid hello message is authenticated.
    server.serializeAttachment({role:"pending",opened:Date.now()});
    try {
      await this.scheduleAlarm();
    } catch (_) {
      try { server.close(1011,"alarm-unavailable"); } catch (_) {}
      return new Response("Unavailable",{status:503});
    }
    return new Response(null,{status:101,webSocket:client});
  }
  async webSocketMessage(ws,message) {
    if(typeof message!=="string" || message.length > MAX_MESSAGE) {
      send(ws,{t:"error",code:"BAD_SIZE"});
      ws.close(1008,"invalid");return;
    }
    let m;
    try{m=JSON.parse(message);}catch(_){send(ws,{t:"error",code:"BAD_JSON"});return;}
    if(!m || typeof m!=="object")return;
    const old=attachment(ws);
    if(!old)return ws.close(1008,"unauthorized");
    const now=Date.now();
    if(old.role==="pending"){
      if(m.t==="hello" && (m.role==="host" || m.role==="guest"))
        console.log("ezero_signal_stage",json({stage:"hello_received",role:m.role}));
      if(now-old.opened>=PENDING_TTL_MS || m.t!=="hello")
        return ws.close(1008,"unauthorized");
      if(m.role==="host"){
        if(this.active("host") || !PROOF.test(m.hostProof||"") ||
           !PROOF.test(m.guestProof||"") ||
           sameProof(m.hostProof,m.guestProof))
          return ws.close(1008,"unauthorized");
        // Bind a random room ID to its original host secret. Without this
        // reservation, a guest with an invite URL could impersonate the
        // host after disconnection and intercept the next guest's SDP.
        // Only metadata (proofs of random room secrets + expiry) is stored.
        let stored;
        try {
          stored=await this.ctx.storage.get("roomAuth");
          if(stored && (stored.closed===true || stored.expires<=now ||
             !sameProof(stored.hostProof,m.hostProof) ||
             !sameProof(stored.guestProof,m.guestProof)))
            return ws.close(1008,"unauthorized");
          const expires=stored?.expires||now+TTL_MS;
          if(!stored)await this.ctx.storage.put("roomAuth",{
            hostProof:m.hostProof,guestProof:m.guestProof,expires
          });
        } catch (_) {
          try { ws.close(1011,"storage-unavailable"); } catch (_) {}
          return;
        }
        const expires=stored?.expires||now+TTL_MS;
        ws.serializeAttachment({role:"host",hostProof:m.hostProof,
          guestProof:m.guestProof,expires,signals:0});
        try { await this.scheduleAlarm(); }
        catch (_) { return; } // scheduleAlarm closes all sockets on failure.
        send(ws,{t:"ready",role:"host",expires});
        console.log("ezero_signal_stage",json({stage:"hello_authenticated",role:"host"}));
        return;
      }
      if(m.role==="guest"){
        const host=this.active("host");
        const ha=host && attachment(host);
        let roomAuth;
        try {
          roomAuth=await this.ctx.storage.get("roomAuth");
        } catch (_) {
          try { ws.close(1011,"storage-unavailable"); } catch (_) {}
          return;
        }
        // A terminal room must reject new Guest sockets even during the
        // short interval before the Host's close event is fully processed.
        if(!ha || ha.expires<=now || !roomAuth || roomAuth.closed===true ||
           roomAuth.expires<=now ||
           !sameProof(roomAuth.hostProof,ha.hostProof) ||
           !sameProof(roomAuth.guestProof,ha.guestProof) ||
           this.active("guest") || !sameProof(m.guestProof,ha.guestProof))
          return ws.close(1008,"unauthorized");
        ws.serializeAttachment({role:"guest",expires:ha.expires,signals:0});
        try { await this.scheduleAlarm(); }
        catch (_) { return; } // scheduleAlarm closes all sockets on failure.
        send(ws,{t:"ready",role:"guest",expires:ha.expires});
        send(host,{t:"peer",state:"joined"});
        console.log("ezero_signal_stage",json({stage:"hello_authenticated",role:"guest"}));
        console.log("ezero_signal_stage",json({stage:"peer_joined_notified"}));
        return;
      }
      return ws.close(1008,"unauthorized");
    }
    if(old.expires<=now) {this.closeAll("expired");return;}
    const other=this.active(old.role==="host"?"guest":"host");
    if(m.t==="signal") {
      const kind=old.role==="host"?"offer":"answer";
      if(old.signals!==0||m.kind!==kind||!SIGNAL_ID.test(m.callId||"")||
         !SIGNAL_ID.test(m.signalId||"")||
         (old.role==="host"?m.inReplyToSignalId!==undefined:!SIGNAL_ID.test(m.inReplyToSignalId||""))||
         typeof m.payload!=="string"||m.payload.length<100||m.payload.length>MAX_SIGNAL){
        send(ws,{t:"error",code:"BAD_SIGNAL"});return;
      }
      let signal;
      try{signal=JSON.parse(m.payload);}catch(_){send(ws,{t:"error",code:"BAD_SIGNAL"});return;}
      const meta=inspectSignal(signal,kind,now);
      if(!meta||(meta.version===2&&meta.callId!==m.callId)){
        send(ws,{t:"error",code:"BAD_SIGNAL"});return;
      }
      if(!other){send(ws,{t:"error",code:"PEER_UNAVAILABLE"});return;}
      const otherOld=attachment(other);
      if(old.role==="host"){
        if(!otherOld||otherOld.role!=="guest")return send(ws,{t:"error",code:"PEER_UNAVAILABLE"});
        const senderNext={...old,signals:1,offerVersion:meta.version,
          offerCallId:m.callId,offerSignalId:m.signalId,offerStatus:"pending",
          ...(meta.version===2?{offerNonce:meta.nonce,offerFromFp:meta.fromFp,
            offerToFp:meta.toFp,offerExpires:meta.expires}:{})};
        const receiverNext={...otherOld,inboundOfferCallId:m.callId,
          inboundOfferSignalId:m.signalId,inboundOfferStatus:"pending"};
        ws.serializeAttachment(senderNext);other.serializeAttachment(receiverNext);
        if(!send(other,{t:"signal",role:"host",kind,callId:m.callId,
          signalId:m.signalId,payload:m.payload})){
          ws.serializeAttachment(old);other.serializeAttachment(otherOld);
          console.log("ezero_signal_stage",json({stage:"signal_relay_failed",role:"host",kind}));
          send(ws,{t:"error",code:"PEER_UNAVAILABLE"});return;
        }
      }else{
        const host=otherOld;
        if(!host||host.role!=="host"||host.signals!==1||
           host.offerVersion!==meta.version||host.offerCallId!==m.callId||
           host.offerSignalId!==m.inReplyToSignalId||host.offerStatus==="signal_rejected"){
          send(ws,{t:"error",code:"BAD_SIGNAL"});return;
        }
        if(meta.version===2&&(host.offerExpires<=now||meta.callId!==host.offerCallId||
           meta.offerNonce!==host.offerNonce||meta.fromFp!==host.offerToFp||
           meta.toFp!==host.offerFromFp||meta.nonce===host.offerNonce)){
          send(ws,{t:"error",code:"BAD_SIGNAL"});return;
        }
        const senderNext={...old,signals:1,answerCallId:m.callId,
          answerSignalId:m.signalId,answerStatus:"pending"};
        const receiverNext={...host,inboundAnswerCallId:m.callId,
          inboundAnswerSignalId:m.signalId,inboundAnswerStatus:"pending"};
        ws.serializeAttachment(senderNext);other.serializeAttachment(receiverNext);
        if(!send(other,{t:"signal",role:"guest",kind,callId:m.callId,
          signalId:m.signalId,inReplyToSignalId:m.inReplyToSignalId,payload:m.payload})){
          ws.serializeAttachment(old);other.serializeAttachment(host);
          console.log("ezero_signal_stage",json({stage:"signal_relay_failed",role:"guest",kind}));
          send(ws,{t:"error",code:"PEER_UNAVAILABLE"});return;
        }
      }
      console.log("ezero_signal_stage",json({stage:"signal_relay_queued",role:old.role,kind}));
      return;
    }
    if(m.t==="signal_stage") {
      const kind=old.role==="guest"?"offer":"answer";
      const toRole=old.role==="guest"?"host":"guest";
      const callId=old.role==="guest"?old.inboundOfferCallId:old.inboundAnswerCallId;
      const signalId=old.role==="guest"?old.inboundOfferSignalId:old.inboundAnswerSignalId;
      const receiverStatusKey=old.role==="guest"?"inboundOfferStatus":"inboundAnswerStatus";
      const senderStatusKey=old.role==="guest"?"offerStatus":"answerStatus";
      const senderCallId=old.role==="guest"?"offerCallId":"answerCallId";
      const senderSignalId=old.role==="guest"?"offerSignalId":"answerSignalId";
      const stage=m.stage;
      if(!other||m.fromRole!==old.role||m.toRole!==toRole||m.kind!==kind||
         !SIGNAL_ID.test(m.callId||"")||!SIGNAL_ID.test(m.signalId||"")||
         m.callId!==callId||m.signalId!==signalId||
         !["signal_received","signal_accepted","signal_rejected"].includes(stage))return;
      const sender=attachment(other);
      if(!sender||sender[senderCallId]!==callId||sender[senderSignalId]!==signalId)return;
      if(stage==="signal_rejected"&&!SIGNAL_REJECT_CODES.has(m.reason))return;
      const current=sender[senderStatusKey]||"pending";
      const receiverCurrent=old[receiverStatusKey]||"pending";
      let next="",duplicate=false;
      if(stage==="signal_received"){
        if(current==="pending"&&receiverCurrent==="pending")next="signal_received";
        else if(current==="signal_received"&&receiverCurrent==="signal_received")duplicate=true;
        else return;
      }else{
        if(current==="signal_received"&&receiverCurrent==="signal_received")next=stage;
        else if(current===stage&&receiverCurrent===stage)duplicate=true;
        else return;
      }
      const outgoing={t:"signal_stage",role:old.role,kind,callId,signalId,stage,
        ...(stage!=="signal_received"?{received:true}:{}),
        ...(stage==="signal_rejected"?{reason:m.reason}:{})};
      // A duplicate exact stage is deliberately re-forwarded: WebSocket.send()
      // can silently discard after transport loss even when it does not throw.
      if(!send(other,outgoing))return;
      if(!duplicate){
        other.serializeAttachment({...sender,[senderStatusKey]:next});
        ws.serializeAttachment({...old,[receiverStatusKey]:next});
      }
      console.log("ezero_signal_stage",json({stage,role:old.role,toRole,kind,duplicate,
        ...(stage==="signal_rejected"?{reason:m.reason}:{})}));
      return;
    }
    if(m.t==="signal_stage_receipt") {
      const kind=old.role==="host"?"offer":"answer";
      const toRole=old.role==="host"?"guest":"host";
      const callId=old.role==="host"?old.offerCallId:old.answerCallId;
      const signalId=old.role==="host"?old.offerSignalId:old.answerSignalId;
      const statusKey=old.role==="host"?"offerStatus":"answerStatus";
      const peerStatusKey=old.role==="host"?"inboundOfferStatus":"inboundAnswerStatus";
      if(!other||m.fromRole!==old.role||m.toRole!==toRole||m.kind!==kind||
         !SIGNAL_ID.test(m.callId||"")||!SIGNAL_ID.test(m.signalId||"")||
         m.callId!==callId||m.signalId!==signalId||
         !["signal_received","signal_accepted","signal_rejected"].includes(m.stage))return;
      const peer=attachment(other);
      if(!peer||peer.role!==toRole||peer[peerStatusKey]!==m.stage||
         attachment(ws)?.[statusKey]!==m.stage)return;
      if(!send(other,{t:"signal_stage_receipt",role:old.role,kind,callId,signalId,stage:m.stage}))return;
      console.log("ezero_signal_stage",json({stage:"signal_stage_receipt",role:old.role,
        toRole,kind,ackStage:m.stage}));
      return;
    }
    if(m.t==="decline" && old.role==="guest") {
      send(other,{t:"declined"});
      ws.close(1000,"declined");
      return;
    }
    if(m.t==="leave") {
      send(other,{t:"left"});
      ws.close(1000,"left");return;
    }
    if(m.t==="ping")send(ws,{t:"pong"});
  }
  async webSocketClose(ws, code, reason, wasClean) {
    const a=attachment(ws);
    console.log("ezero_signal_disconnect",json({
      stage:"websocket_close",
      role:a?.role==="host"||a?.role==="guest"||a?.role==="pending"?a.role:"unknown",
      closeCode:Number.isInteger(code)&&code>=0&&code<=4999?code:null,
      closeReason:typeof reason==="string"?safeCloseReason(reason):"unknown",
      wasClean:typeof wasClean==="boolean"?wasClean:null
    }));
    if(a?.role==="host") {
      // Host disconnect also terminally invalidates the one-shot room.
      // A later call must use a fresh room and fresh signed Offer.
      try {
        const roomAuth=await this.ctx.storage.get("roomAuth");
        if(roomAuth && Number.isSafeInteger(roomAuth.expires) && roomAuth.expires>Date.now()) {
          await this.ctx.storage.put("roomAuth",{...roomAuth,closed:true});
        }
      } catch (_) {
        this.closeAll("storage-unavailable");
      }
      this.closeAll("host-left");
    } else if(a?.role==="guest") {
      // A disconnected guest invalidates this one-shot room. The host must
      // create a fresh room and fresh signed Offer after an explicit new call.
      // Persist only a terminal marker; never retain SDP or signature payloads.
      try {
        const roomAuth=await this.ctx.storage.get("roomAuth");
        if(roomAuth && Number.isSafeInteger(roomAuth.expires) && roomAuth.expires>Date.now()) {
          await this.ctx.storage.put("roomAuth",{...roomAuth,closed:true});
        }
      } catch (_) {
        this.closeAll("storage-unavailable");
      }
      const host=this.active("host");
      if(host) {
        send(host,{t:"peer",state:"left",terminal:true});
        try{host.close(1000,"peer-left");}catch(_){}
      }
      // A reconnect may authenticate while the disconnect handler is awaiting
      // storage. Close every remaining socket after the terminal marker is
      // persisted, including any Guest that raced into the room.
      this.closeAll("peer-left");
    }
    try { await this.scheduleAlarm(); }
    catch (_) { /* scheduleAlarm closes all remaining sockets on failure. */ }
  }
  async webSocketError(ws, error) {
    const a=attachment(ws);
    console.error("ezero_signal_disconnect",json({
      stage:"websocket_error",
      role:a?.role==="host"||a?.role==="guest"||a?.role==="pending"?a.role:"unknown",
      errorType:error instanceof Error?"Error":typeof error
    }));
    await this.webSocketClose(ws);
  }
  async alarm() {
    const now=Date.now();
    for(const ws of this.pending()) {
      const opened=attachment(ws)?.opened;
      if(!Number.isSafeInteger(opened) || now-opened>=PENDING_TTL_MS) {
        send(ws,{t:"error",code:"HELLO_TIMEOUT"});
        try{ws.close(1008,"hello-timeout");}catch(_){}
      }
    }
    const roomAuth=await this.ctx.storage.get("roomAuth");
    if(Number.isSafeInteger(roomAuth?.expires) && roomAuth.expires<=now) {
      this.closeAll("expired");
      await this.ctx.storage.delete("roomAuth");
    }
    try { await this.scheduleAlarm(); }
    catch (_) { /* Fail closed; alarm scheduling failure already closed the room. */ }
  }
}

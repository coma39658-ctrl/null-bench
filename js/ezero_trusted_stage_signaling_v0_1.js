/* E-ZERO automatic browser-to-browser signaling PILOT (feature-flagged OFF).
 * No media is sent over signaling. WebRTC engine signs and verifies each SDP.
 * No clipboard codes; media always requires explicit user-initiated call consent.
 */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const cfg = window.EZERO_AUTO_SIGNALING_CONFIG;
  if(!$("ezeroAutoPilot") || !cfg?.enabled ||
     !/^wss:\/\/[a-z0-9.-]+(?::443)?$/i.test(cfg.websocketOrigin||"")) return;
  const ROOM=/^[A-Za-z0-9_-]{32}$/;
  const TOKEN=/^[A-Za-z0-9_-]{43}$/;
  const SIGNAL_ID=/^[a-f0-9]{32}$/;
  const SIGNAL_REJECT_CODES=new Set(["INVALID_SIGNATURE","REPLAY_DETECTED","BAD_SDP","REMOTE_DESC_FAILED","MEDIA_PERMISSION_FAILED","INVALID_SIGNAL","CALL_BUSY"]);
  const ACK_TIMEOUT_MS=5000;
  const ACK_MAX_RETRIES=2;
  const ACK_RETRY_MS=Math.ceil(ACK_TIMEOUT_MS/(ACK_MAX_RETRIES+1));
  // Keep the rejecting peer available through the sender's full retry window.
  const ACK_REJECTION_CLOSE_GRACE_MS=ACK_TIMEOUT_MS+ACK_RETRY_MS;
  // Sender timeout must outlast the rejecting peer's retry/receipt grace window.
  const ACK_OUTGOING_TIMEOUT_MS=ACK_REJECTION_CLOSE_GRACE_MS+1000;
  // Isolated diagnostic experiment: allow slower mobile WebSocket handshakes.
  const SIGNAL_HANDSHAKE_TIMEOUT_MS=20000;
  const ttl=10*60*1000;
  const copy={
    ur:{title:"محفوظ خودکار رابطہ — تجرباتی",start:"📞 محفوظ دعوت بنائیں",
      share:"↗ فرینڈ ریکویسٹ / دعوت شیئر کریں",join:"✓ قبول کریں اور دوست شامل کریں",
      decline:"✕ درخواست مسترد کریں",idle:"فون ملانے کے لیے دعوت تیار کریں۔",
      incoming:"فرینڈ ریکویسٹ موصول ہوئی ہے۔ قبول کرنے اور دستخط شدہ شناخت کی تصدیق پر دونوں فونوں میں دوست محفوظ ہوگا۔ کیمرہ/مائیک صرف آپ کی اجازت سے چلے گا۔",
      connecting:"محفوظ رابطے کی کوشش جاری ہے۔",
      inviteReady:"دعوت تیار ہے؛ قابلِ اعتماد دوست کو بھیجیں۔",
      waiting:"دوست کے رابطہ کھولنے کا انتظار ہے۔",
      peerFound:"دوست نے دعوت کھولی ہے؛ محفوظ جواب کی تصدیق ہوگی۔",
      received:"دوست کی درخواست آئی ہے؛ قبول کرنے پر تصدیق شدہ رابطہ دونوں فہرستوں میں محفوظ ہوگا۔ پہلے بھیجنے والے کی شناخت چیک کریں۔",
      finished:"✓ حقیقی WebRTC رابطے کی تصدیق ہوئی۔",
      noRoute:"رابطہ قائم نہیں ہوا۔ دونوں فونوں کا انٹرنیٹ اور STUN/TURN چیک کریں۔",
      noShare:"شیئرنگ کی اجازت نہیں ملی؛ پہلے دعوت پھر سے بنائیں۔",
      bad:"دعوت نامکمل یا پرانی ہے؛ نئی محفوظ دعوت منگوائیں۔",
      server:"خودکار رابطہ سرور دستیاب نہیں۔ دستی دعوت والا موجودہ نظام برقرار ہے۔",
      expired:"دعوت کی مدت ختم ہوگئی، نئی دعوت بنائیں۔",
      rejected:"دعوت مسترد ہو گئی؛ کوئی کال شروع نہیں ہوئی۔",
      remoteLeft:"دوسرا فون رابطے سے نکل گیا؛ کال کی حالت WebRTC سے الگ دیکھی جائے گی۔",
      stun:"دوسرے نیٹ ورک کے لیے اختیاری STUN (IP/نیٹ ورک میٹاڈیٹا ظاہر ہو سکتا ہے)"},
    en:{title:"Secure auto-connect — pilot",start:"📞 Create secure invite",
      share:"↗ Share friend request",join:"✓ Accept & add friend",decline:"✕ Decline",
      idle:"Create an invitation to connect phones.",
      incoming:"Friend request received. Accept to save the verified digital contact on both devices after signed key verification. Camera/mic still need permission.",
      connecting:"Secure connection in progress.",
      inviteReady:"Invitation ready. Share with a trusted friend.",
      waiting:"Waiting for your friend to open the link.",
      peerFound:"Your friend opened the invitation. Verifying the signed answer.",
      received:"Friend request: Accept to pair verified device IDs, not to prove real-world identity. Check who sent it.",
      finished:"✓ Actual WebRTC connection confirmed.",
      noRoute:"No connection. Check both phones' internet and STUN/TURN availability.",
      noShare:"Could not share the link. Create a fresh invitation.",
      bad:"Incomplete or expired invitation. Request a new secure link.",
      server:"Automatic signaling service unavailable. Existing manual calls remain available.",
      expired:"Invitation expired. Create a new one.",
      rejected:"Request declined; no call was started.",
      remoteLeft:"The other phone left signaling. WebRTC call state is checked separately.",
      stun:"Optional STUN for different networks (may expose IP/network metadata)"},
    ar:{title:"اتصال تلقائي آمن — تجريبي",start:"📞 إنشاء دعوة آمنة",
      share:"↗ مشاركة طلب صداقة",join:"✓ قبول وإضافة الصديق",decline:"✕ رفض الطلب",
      idle:"أنشئ دعوة لربط الهاتفين.",
      incoming:"وصل طلب صداقة. بعد القبول وتأكيد التوقيع تُحفظ الهوية الرقمية على الجهازين؛ يبقى إذن الكاميرا والميكروفون منفصلاً.",
      connecting:"جارٍ إنشاء الاتصال الآمن.",
      inviteReady:"الدعوة جاهزة. شاركها مع صديق موثوق.",
      waiting:"بانتظار فتح الصديق للرابط.",
      peerFound:"فتح الصديق الدعوة. يجري التحقق من الرد الموقّع.",
      received:"وصل طلب صداقة. قبولك يعني حفظ الهوية الرقمية بعد التحقق. تأكد من الشخص أولاً.",
      finished:"✓ تم التأكد من اتصال WebRTC حقيقي.",
      noRoute:"تعذر الاتصال. تحقق من إنترنت الهاتفين وتوافر STUN/TURN.",
      noShare:"تعذرت مشاركة الرابط. أنشئ دعوة جديدة.",
      bad:"الدعوة غير مكتملة أو منتهية؛ اطلب رابطًا جديدًا.",
      server:"خدمة الإشارة التلقائية غير متاحة. ما زالت الطريقة اليدوية موجودة.",
      expired:"انتهت صلاحية الدعوة؛ أنشئ دعوة جديدة.",
      rejected:"رُفض الطلب ولم تبدأ مكالمة.",
      remoteLeft:"غادر الطرف الآخر الإشارة. حالة المكالمة تتحقق عبر WebRTC بشكل منفصل.",
      stun:"STUN اختياري بين الشبكات (قد يكشف بيانات IP والشبكة)"}
  };
  const tr=key=>(copy[document.documentElement.lang]||copy.ur)[key]||key;
  const box=$("ezeroAutoPilot"),status=$("ezeroAutoStatus");
  const set=(key,kind="idle",diagnostic="")=>{
    // Diagnostics are bounded transport facts only; never expose room tokens,
    // invitation URLs, SDP, fingerprints, or arbitrary server text.
    const safe=String(diagnostic||"").match(/^SIGNAL_[A-Z0-9_]{1,48}$/)?.[0]||"";
    status.textContent=tr(key)+(safe?" ["+safe+"]":"");status.dataset.state=kind;
  };
  const random=length=>{
    const bytes=crypto.getRandomValues(new Uint8Array(length));
    let raw="";for(const b of bytes)raw+=String.fromCharCode(b);
    return btoa(raw).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
  };
  const sha=async token=>{
    const b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token));
    return Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,"0")).join("");
  };
  const invitation=(href=location.href,consume=false)=>{
    let u;try{u=new URL(href,location.href);}catch(_){return null;}
    if(u.origin!==location.origin||u.pathname!==location.pathname)return null;
    const h=/^#room=([A-Za-z0-9_-]{32})\.([A-Za-z0-9_-]{43})$/.exec(u.hash);
    if(!h)return null;
    const mode=u.searchParams.get("mode")||"audio";
    if(mode!=="audio"&&mode!=="video")return null;
    if(consume){
      const safe=new URL(location.href);safe.hash="";
      try{history.replaceState(null,"",safe.href);}catch(_){}
    }
    return {room:h[1],guestToken:h[2],mode};
  };
  let incoming=invitation(location.href,true);
  // A second QR link can arrive on the *same page* as a new #room fragment.
  // Browsers do not rerun deferred scripts on same-document hash navigation.
  // Re-enter once only after the previous call is fully ended; on reload
  // invitation() consumes the new fragment and strips it from the address.
  window.addEventListener("hashchange",()=>{
    if(!/^#room=[A-Za-z0-9_-]{32}\.[A-Za-z0-9_-]{43}$/.test(location.hash))return;
    // A signaling attempt is active from creation until closeRoom(), not
    // only after the WebSocket reaches OPEN. Never reload over a pending
    // invitation, CONNECTING socket, negotiation, or active WebRTC call.
    if(session||incoming||window.EZERO_PEER_PROFILE_TRANSPORT?.connected()===true){
      const notice=$("ezeroAutoStatus");
      if(notice){notice.textContent="پہلی کال ختم کریں، پھر نئی دعوت کھولیں۔";notice.dataset.state="error";}
      return;
    }
    location.reload();
  });
  let session=null;
  let localOffer="",answerSent=false;
  const active=()=>session&&session.ws?.readyState===WebSocket.OPEN;
  function clearSessionAckTimers(s){
    if(s?.rejectCloseTimer)clearTimeout(s.rejectCloseTimer);
    for(const mapName of ["incomingAckRecords","outgoingAckTimers"]){
      const map=s?.[mapName];
      if(!map)continue;
      for(const record of Object.values(map)){
        if(record?.timer)clearTimeout(record.timer);
      }
      s[mapName]=Object.create(null);
    }
  }
  function closeRoom(notify=true){
    if(!session){window.EZERO_ACTIVE_CALL_MODE=null;return;}
    const ws=session.ws;
    clearSessionAckTimers(session);
    if(notify&&ws?.readyState===WebSocket.OPEN){
      try{ws.send(JSON.stringify({t:"leave"}));}catch(_){}
    }
    try{ws?.close(1000,"finished");}catch(_){}
    session=null;localOffer="";answerSent=false;
    window.EZERO_ACTIVE_CALL_MODE=null;
    $("ezeroAutoShare").disabled=true;
  }
  // When the user explicitly requests a NEW QR after a completed call,
  // never replay a stale room or the previous recipient's invitation.
  // This does not run automatically and cannot interrupt a connected call.
  document.addEventListener("ezero:explicit-fresh-call-qr",()=>{
    if(window.EZERO_PEER_PROFILE_TRANSPORT?.connected()===true)return;
    closeRoom(true);
    // Release a stale, disconnected peer before a new offer. Keep the
    // original core media cleanup authoritative.
    $("hangup")?.click();
  });
  const signalError=(key,diagnostic="")=>{
    const safe=String(diagnostic||"").match(/^SIGNAL_[A-Z0-9_]{1,48}$/)?.[0]||"";
    set(key,"error",safe);
    document.dispatchEvent(new CustomEvent("ezero:auto-signal-error",{detail:{key,code:safe}}));
    if(!window.EZERO_PEER_PROFILE_TRANSPORT?.connected())closeRoom();
  };
  function beginHostOffer(s){
    if(!s||session!==s||s.role!=="host"||!s.peerJoined||s.offerStarted||localOffer)return false;
    s.offerStarted=true;
    // Start the signed 90-second challenge only after the guest has joined.
    $("createOffer").click();
    return true;
  }
  function secureSignal(raw,type){
    if(typeof raw!=="string"||raw.length>145000)return false;
    try{
      const v=JSON.parse(raw);
      const validSdp=typeof v?.sdp==="string"&&v.sdp.length>=100&&
        v.sdp.length<=120000&&v.sdp.startsWith("v=0")&&v.sdp.includes("a=fingerprint:");
      // Legacy v1 remains relay-compatible. V2 is shape/size checked only:
      // cryptographic signature, fingerprint, SDP hash and clock validation
      // are performed by the receiving WebRTC engine, never by this relay.
      if(v?.v===1)return v.type===type&&validSdp&&
        /^[a-f0-9]{64}$/.test(v.fp||"")&&
        /^[a-f0-9]{32}$/.test(v.nonce||"")&&
        Number.isSafeInteger(v.issued)&&Math.abs(Date.now()-v.issued)<ttl;
      const answerBinding=type==="answer"
        ? /^[a-f0-9]{32}$/.test(v.offer_nonce||"")&&v.nonce!==v.offer_nonce
        : !Object.prototype.hasOwnProperty.call(v,"offer_nonce");
      return v?.v===2&&v.alg==="ECDSA-P256-SHA256"&&v.type===type&&validSdp&&
        /^[a-f0-9]{32}$/.test(v.call_id||"")&&
        /^[a-f0-9]{32}$/.test(v.nonce||"")&&
        /^[a-f0-9]{64}$/.test(v.from_fp||"")&&
        /^[a-f0-9]{64}$/.test(v.to_fp||"")&&
        /^[A-Za-z0-9_-]{50,240}$/.test(v.pub||"")&&
        /^[a-f0-9]{64}$/.test(v.sdp_hash||"")&&
        /^[A-Za-z0-9_-]{80,100}$/.test(v.sig||"")&&
        Number.isSafeInteger(v.issued)&&Number.isSafeInteger(v.expires)&&
        v.expires>v.issued&&v.expires-v.issued<=90000&&answerBinding;
    }catch(_){return false;}
  }
  function armIncomingAckRetry(s,kind,record){
    record.timer=setTimeout(()=>{
      if(session!==s||s.incomingAckRecords?.[kind]!==record||!active())return;
      if(record.retries<ACK_MAX_RETRIES){
        record.retries++;
        try{s.ws.send(JSON.stringify(record.packet));}catch(_){}
        armIncomingAckRetry(s,kind,record);
        return;
      }
      delete s.incomingAckRecords[kind];
      signalError("server",record.stage==="signal_received"
        ?"SIGNAL_ACK_RECEIVED_TIMEOUT":"SIGNAL_ACK_FINAL_TIMEOUT");
    },ACK_RETRY_MS);
  }
  function armOutgoingAckTimeout(s,kind,expected,callId,signalId){
    s.outgoingAckTimers ||= Object.create(null);
    const previous=s.outgoingAckTimers[kind];
    if(previous?.timer)clearTimeout(previous.timer);
    const record={expected,callId,signalId,timer:null};
    record.timer=setTimeout(()=>{
      if(session!==s||s.outgoingAckTimers?.[kind]!==record)return;
      const current=s.signalStates?.[kind]||"sent";
      const stillWaiting=expected==="signal_received"
        ? current==="sent" : current==="signal_received";
      if(!stillWaiting)return;
      delete s.outgoingAckTimers[kind];
      signalError("server",expected==="signal_received"
        ?"SIGNAL_ACK_RECEIVED_TIMEOUT":"SIGNAL_ACK_FINAL_TIMEOUT");
    },ACK_OUTGOING_TIMEOUT_MS);
    s.outgoingAckTimers[kind]=record;
  }
  function clearOutgoingAckTimeout(s,kind){
    const record=s.outgoingAckTimers?.[kind];
    if(record?.timer)clearTimeout(record.timer);
    if(s.outgoingAckTimers)delete s.outgoingAckTimers[kind];
  }
  function sendSignalStage(kind,stage,callId,signalId,reason=""){
    const s=session;
    if(!active()||!s||!["offer","answer"].includes(kind)||
       !SIGNAL_ID.test(callId||"")||!SIGNAL_ID.test(signalId||"")||
       !["signal_received","signal_accepted","signal_rejected"].includes(stage))return false;
    const allowedReason=SIGNAL_REJECT_CODES.has(reason)?reason:"";
    if(stage==="signal_rejected"&&!allowedReason)return false;
    s.incomingSignalStates ||= Object.create(null);
    s.incomingAckRecords ||= Object.create(null);
    const previous=s.incomingSignalStates[kind]||"";
    if(stage==="signal_received"){
      if(previous)return false;
    }else if(previous!=="signal_received")return false;
    const packet={t:"signal_stage",stage,kind,callId,signalId,
      fromRole:s.role,toRole:s.role==="host"?"guest":"host",
      ...(stage==="signal_rejected"?{reason:allowedReason}:{})};
    try{s.ws.send(JSON.stringify(packet));}
    catch(_){return false;}
    const oldRecord=s.incomingAckRecords[kind];
    if(oldRecord?.timer)clearTimeout(oldRecord.timer);
    s.incomingSignalStates[kind]=stage;
    const record={stage,callId,signalId,reason:allowedReason,retries:0,packet,timer:null};
    s.incomingAckRecords[kind]=record;
    armIncomingAckRetry(s,kind,record);
    return true;
  }
  function forward(payload){
    const s=session,kind=s?.role==="host"?"offer":"answer";
    if(!active()||!s||!secureSignal(payload,kind))return false;
    let envelope;try{envelope=JSON.parse(payload);}catch(_){return false;}
    const signedCallId=envelope?.v===2?envelope.call_id:"";
    const callId=signedCallId||s.callId||randomHex();
    if(!SIGNAL_ID.test(callId)|| (s.callId&&s.callId!==callId))return false;
    if(s.role==="guest"&&!SIGNAL_ID.test(s.offerSignalId||""))return false;
    const signalId=randomHex();
    const packet={t:"signal",kind,callId,signalId,
      ...(s.role==="guest"?{inReplyToSignalId:s.offerSignalId}:{}),payload};
    try{s.ws.send(JSON.stringify(packet));}
    catch(_){return false;}
    s.callId=callId;
    s.signalIds ||= Object.create(null);
    s.signalStates ||= Object.create(null);
    s.signalIds[kind]=signalId;s.signalStates[kind]="sent";
    armOutgoingAckTimeout(s,kind,"signal_received",callId,signalId);
    if(kind==="offer")s.offerSignalId=signalId;
    else s.answerSignalId=signalId;
    return true;
  }
  function randomHex(){
    return Array.from(crypto.getRandomValues(new Uint8Array(16)),
      b=>b.toString(16).padStart(2,"0")).join("");
  }
  function updateLanguage(){
    for(const el of document.querySelectorAll("[data-auto]"))el.textContent=tr(el.dataset.auto);
    if(session?.stage)set(session.stage,session.state||"idle");
  }
  function chooseStun(){
    // Never silently opt users into a third party STUN service.
    const consent=$("ezeroAutoStun").checked;
    $("enableStun").checked=consent;
  }
  async function connectSocket(s){
    return new Promise(async(resolve,reject)=>{
      let finished=false;
      let ws,guard=null;
      const fail=code=>{
        if(finished)return;
        finished=true;clearTimeout(guard);
        reject(Error(String(code||"SIGNAL_WS_FAILED")));
      };
      try{ws=new WebSocket(cfg.websocketOrigin+"/v1/rooms/"+s.room);}
      catch(_){return fail("SIGNAL_WS_CONSTRUCTOR");}
      s.ws=ws;
      guard=setTimeout(()=>{try{ws.close(4000,"client-timeout");}catch(_){}fail("SIGNAL_WS_TIMEOUT");},SIGNAL_HANDSHAKE_TIMEOUT_MS);
      const settle=()=>{if(!finished){finished=true;clearTimeout(guard);resolve();}};
      const error=()=>{fail("SIGNAL_WS_ERROR");};
      ws.addEventListener("open",async()=>{
        try{
          const hello={t:"hello",role:s.role};
          if(s.role==="host"){
            hello.hostProof=await sha(s.hostToken);
            hello.guestProof=await sha(s.guestToken);
          }else hello.guestProof=await sha(s.guestToken);
          if(ws.readyState!==WebSocket.OPEN)return error();
          ws.send(JSON.stringify(hello));
        }catch(_){error();}
      });
      ws.addEventListener("message",event=>{
        if(typeof event.data!=="string"||event.data.length>146000)return;
        let m;try{m=JSON.parse(event.data);}catch(_){return;}
        if(!m||!session||session!==s)return;
        if(m.t==="ready"&&m.role===s.role){
          s.expires=Number(m.expires)||0;
          if(s.expires<=Date.now()||s.expires>Date.now()+ttl+10000)return fail("SIGNAL_READY_INVALID");
          settle();
          s.stage=s.role==="host"?"waiting":"connecting";
          set(s.stage);
          return;
        }
        if(m.t==="peer"&&s.role==="host"){
          if(m.state==="joined"){
            s.peerJoined=true;
            set("peerFound");
            if(localOffer&&!s.offerForwarded){
              s.offerForwarded=forward(localOffer);
            }else{
              beginHostOffer(s);
            }
          }else if(m.state==="left"&&m.terminal===true){
            // The Worker has permanently invalidated this one-shot room.
            // A subsequent user tap creates a new room and a new signed Offer.
            if(!window.EZERO_PEER_PROFILE_TRANSPORT?.connected())set("remoteLeft");
            s.peerJoined=false;
            closeRoom(false);
          }else if(m.state==="left"&&!window.EZERO_PEER_PROFILE_TRANSPORT?.connected()){
            set("remoteLeft");s.peerJoined=false;
          }
          return;
        }
        if(m.t==="signal_stage_receipt"){
          const kind=s.role==="guest"?"offer":"answer";
          const senderRole=s.role==="guest"?"host":"guest";
          const record=s.incomingAckRecords?.[kind];
          if(m.role!==senderRole||m.kind!==kind||!record||
             m.callId!==record.callId||m.signalId!==record.signalId||
             m.stage!==record.stage)return;
          if(record.timer)clearTimeout(record.timer);
          delete s.incomingAckRecords[kind];
          if(record.stage==="signal_rejected"){
            signalError("bad","SIGNAL_"+record.reason);
          }
          return;
        }
        if(m.t==="signal_stage"){
          const kind=s.role==="host"?"offer":"answer";
          const receiverRole=s.role==="host"?"guest":"host";
          const pending=s.signalIds?.[kind];
          if(m.role!==receiverRole||m.kind!==kind||m.callId!==s.callId||
             m.signalId!==pending||!["signal_received","signal_accepted","signal_rejected"].includes(m.stage))return;
          const current=s.signalStates?.[kind]||"sent";
          let duplicate=false,implicitReceived=false;
          if(m.stage==="signal_received"){
            if(current==="sent"){
              s.signalStates[kind]="signal_received";
              clearOutgoingAckTimeout(s,kind);
              armOutgoingAckTimeout(s,kind,"signal_accepted",m.callId,m.signalId);
            }else if(current==="signal_received")duplicate=true;
            else return;
          }else{
            if(m.stage==="signal_rejected"&&!SIGNAL_REJECT_CODES.has(m.reason))return;
            if(current==="signal_received"){
              s.signalStates[kind]=m.stage;
              clearOutgoingAckTimeout(s,kind);
            }else if(current==="sent"&&m.received===true){
              // The Worker only emits a final stage after it has recorded
              // signal_received. Recover if that earlier relay was dropped.
              implicitReceived=true;
              s.signalStates[kind]=m.stage;
              clearOutgoingAckTimeout(s,kind);
            }else if(current===m.stage)duplicate=true;
            else return;
          }
          // The ACK sender retries until this receipt returns through the Worker.
          try{s.ws.send(JSON.stringify({t:"signal_stage_receipt",fromRole:s.role,
            toRole:receiverRole,kind,callId:m.callId,signalId:m.signalId,stage:m.stage}));}catch(_){}
          if(!duplicate){
            if(implicitReceived){
              document.dispatchEvent(new CustomEvent("ezero:auto-signal-ack",{
                detail:{kind,stage:"signal_received",callId:m.callId,signalId:m.signalId,implicit:true}
              }));
            }
            document.dispatchEvent(new CustomEvent("ezero:auto-signal-ack",{
              detail:{kind,stage:m.stage,callId:m.callId,signalId:m.signalId,
                ...(m.stage==="signal_rejected"?{reason:m.reason}:{})}
            }));
          }
          if(!duplicate&&m.stage==="signal_rejected"&&!s.rejectCloseTimer){
            // Receipt is sent first; keep this socket alive while the peer retries
            // the rejection if that receipt was silently dropped.
            s.rejectCloseTimer=setTimeout(()=>{
              if(session===s)signalError("bad","SIGNAL_REMOTE_"+m.reason);
            },ACK_REJECTION_CLOSE_GRACE_MS);
          }
          return;
        }
        if(m.t==="signal"){
          const kind=s.role==="guest"?"offer":"answer";
          const senderRole=s.role==="guest"?"host":"guest";
          if(m.role!==senderRole||m.kind!==kind||
             !SIGNAL_ID.test(m.callId||"")||!SIGNAL_ID.test(m.signalId||"")||
             !secureSignal(m.payload,kind))return signalError("bad");
          let envelope;try{envelope=JSON.parse(m.payload);}catch(_){return signalError("bad");}
          if(envelope?.v===2&&envelope.call_id!==m.callId)return signalError("bad");
          if(kind==="offer"){
            if(s.callId&&s.callId!==m.callId)return signalError("bad");
            s.callId=m.callId;s.offerSignalId=m.signalId;
          }else{
            if(m.callId!==s.callId||m.inReplyToSignalId!==s.offerSignalId||
               s.answerSignalId)return signalError("bad");
            s.answerSignalId=m.signalId;
          }
          if(!sendSignalStage(kind,"signal_received",m.callId,m.signalId))return signalError("server");
          $("remoteSignal").value=m.payload;
          if(kind==="offer")chooseStun();
          const apply=window.EZERO_SIGNED_SIGNAL_CONTROL?.applyIncoming;
          if(typeof apply!=="function"){
            if(!sendSignalStage(kind,"signal_rejected",m.callId,m.signalId,"INVALID_SIGNAL"))
              signalError("bad","SIGNAL_ENGINE_UNAVAILABLE");
            return;
          }
          Promise.resolve().then(()=>apply(kind)).then(()=>{
            sendSignalStage(kind,"signal_accepted",m.callId,m.signalId);
          }).catch(error=>{
            const code=SIGNAL_REJECT_CODES.has(error?.code)?error.code:"INVALID_SIGNAL";
            if(!sendSignalStage(kind,"signal_rejected",m.callId,m.signalId,code))
              signalError("bad","SIGNAL_"+code);
          });
          return;
        }
        if(m.t==="declined"){signalError("rejected");return;}
        if(m.t==="closed"){signalError(m.reason==="expired"?"expired":"server");return;}
        if(m.t==="error"){
          const code=String(m.code||m.error||"").toUpperCase().replace(/[^A-Z0-9_]/g,"").slice(0,40);
          signalError("server",code?("SIGNAL_WORKER_"+code):"SIGNAL_WORKER_ERROR");return;
        }
      });
      ws.addEventListener("error",error);
      ws.addEventListener("close",event=>{
        clearTimeout(guard);
        const closeCode=Number.isInteger(event.code)?event.code:0;
        const reason=String(event.reason||"").toUpperCase().replace(/[^A-Z0-9_]/g,"").slice(0,14);
        const stage=String(s.stage||"connecting").toUpperCase().replace(/[^A-Z0-9_]/g,"").slice(0,12);
        const diagnostic=("SIGNAL_WS_CLOSE_"+closeCode+(reason?"_"+reason:"")+"_"+(stage||"UNKNOWN")).slice(0,48);
        if(!finished)fail(diagnostic);
        if(session===s && !window.EZERO_PEER_PROFILE_TRANSPORT?.connected() && closeCode!==1000){
          set("server","error",diagnostic);
          document.dispatchEvent(new CustomEvent("ezero:auto-signal-error",{
            detail:{key:"server",code:diagnostic,stage:stage||"UNKNOWN",closeCode,reason:reason||""}
          }));
        }
      });
    });
  }
  const shareLink=()=>{
    if(!session||session.role!=="host")return "";
    // When the user explicitly opens the opt-in lab, its one-request
    // invite uses the existing concise E-ZERO c.html public entry point.
    // Keep the invite on this exact staging page, but discard page-only query
    // parameters (for example stageBuild/lang). The trusted inbox protocol
    // accepts exactly one query key: mode. Carrying page metadata here makes
    // safeInvite() reject the invite before the caller ever opens its socket.
    const u=new URL("./ezero_trusted_friends_staging_20261106.html",location.href);
    u.hash="room="+session.room+"."+session.guestToken;
    const mode=session.mode||"audio";
    u.searchParams.set("mode",mode);
    return u.href;
  };

  async function start(){
    if(session){
      const existing=session;
      // Treat the whole attempt as active, including the interval before the
      // WebSocket opens. A second tap must not replace a CONNECTING attempt.
      if(!existing.ws||existing.ws.readyState===WebSocket.CONNECTING){
        set("connecting");
        return;
      }
      // Never discard a still-valid invitation merely because Audio/Video was
      // tapped twice. Instead restore the QR for the same active room.
      if(active()&&existing.role==="host"&&localOffer){
        set("inviteReady","ready");
        document.dispatchEvent(new CustomEvent("ezero:auto-invite-ready",{detail:{link:shareLink()}}));
        return;
      }
      // Do not interrupt an unfinished, active, user-authorized request.
      if(active()){
        set("connecting");
        return;
      }
      // A closed socket must never keep the single-call button locked forever.
      if(window.EZERO_PEER_PROFILE_TRANSPORT?.connected()){
        set("finished","connected");
        return;
      }
      closeRoom(false);
      // Dispose incomplete peer media/SDP before attempting another one-shot
      // call. This is an explicit new tap, never an automatic retry.
      $("hangup").click();
    }
    document.dispatchEvent(new CustomEvent("ezero:auto-call-starting"));
    const mode=document.querySelector('input[name="mode"]:checked')?.value||"audio";
    if(mode!=="audio"&&mode!=="video")return signalError("bad");
    window.EZERO_ACTIVE_CALL_MODE=mode;window.EZERO_SELECTED_CALL_MODE=mode;
    const room=random(24),hostToken=random(32),guestToken=random(32);
    if(!ROOM.test(room)||!TOKEN.test(hostToken)||!TOKEN.test(guestToken))return signalError("bad");
    session={role:"host",room,hostToken,guestToken,mode,callId:null,offerSignalId:"",
      signalIds:Object.create(null),signalStates:Object.create(null),incomingSignalStates:Object.create(null),
      offerForwarded:false,peerJoined:false};
    const attempt=session;
    // Show a pending QR immediately; it is not shareable/usable until signaling
    // is ready and the signed SDP offer has been produced.
    document.dispatchEvent(new CustomEvent("ezero:auto-invite-preview",{detail:{link:shareLink()}}));
    set("connecting");
    try{
      await connectSocket(attempt);
      // An older attempt may settle after it was explicitly closed. It must
      // never update or close a newer session.
      if(session!==attempt)return;
      chooseStun();
      document.dispatchEvent(new CustomEvent("ezero:call-intent",{detail:{
        direction:"outgoing",kind:attempt.mode
      }}));
      // Make the room invitation shareable first. The signed WebRTC Offer
      // (and its 90-second challenge lifetime) begins only after guest joins.
      attempt.stage="inviteReady";
      $("ezeroAutoShare").disabled=false;
      set("inviteReady","ready");
      document.dispatchEvent(new CustomEvent("ezero:auto-invite-ready",{detail:{link:shareLink()}}));
      if(attempt.peerJoined)beginHostOffer(attempt);
    }catch(error){
      // Ignore stale completion from an attempt that no longer owns session.
      if(session===attempt)signalError("server",error?.message);
    }
  }
  function openedInvite(){
    if(!incoming)return;
    $("ezeroAutoStart").hidden=true;
    $("ezeroAutoIncoming").hidden=false;
    set("received");
    document.dispatchEvent(new CustomEvent("ezero:auto-incoming-open"));
  }
  async function accept(){
    if(session||!incoming)return;
    // Consume the visible invitation synchronously before any async work.
    // The local frozen snapshot is the only copy used by this acceptance.
    const invite=Object.freeze({
      room:incoming.room,guestToken:incoming.guestToken,mode:incoming.mode
    });
    incoming=null;
    $("ezeroAutoIncoming").hidden=true;
    const mode=invite.mode||"audio";
    if(mode!=="audio"&&mode!=="video")return signalError("bad");
    window.EZERO_ACTIVE_CALL_MODE=mode;window.EZERO_SELECTED_CALL_MODE=mode;
    const modeRadio=document.querySelector('input[name="mode"][value="'+mode+'"]');
    if(modeRadio){modeRadio.checked=true;modeRadio.dispatchEvent(new Event("change",{bubbles:true}));}
    session={role:"guest",room:invite.room,guestToken:invite.guestToken,mode,callId:null,offerSignalId:"",
      signalIds:Object.create(null),signalStates:Object.create(null),incomingSignalStates:Object.create(null)};
    const attempt=session;
    set("connecting");
    try{await connectSocket(attempt);}
    catch(error){
      // A failed/obsolete acceptance never restores the consumed invitation
      // and cannot close a later session.
      if(session===attempt)signalError("server",error?.message);
    }
  }
  document.addEventListener("ezero:signal-ready",event=>{
    if(!session)return;
    const type=event.detail?.type;
    const raw=$("localSignal").value;
    if(session.role==="host"&&type==="offer"&&secureSignal(raw,"offer")){
      localOffer=raw;
      $("ezeroAutoShare").disabled=false;
      session.stage="inviteReady";
      set("inviteReady","ready");
      document.dispatchEvent(new CustomEvent("ezero:auto-invite-ready",{detail:{link:shareLink()}}));
      if(session.peerJoined&&!session.offerForwarded){
        session.offerForwarded=forward(raw);
      }
    }else if(session.role==="guest"&&type==="answer"&&!answerSent){
      answerSent=forward(raw);
      if(!answerSent)signalError("server");
    }
  });
  document.addEventListener("ezero:call-status",event=>{
    if(!session)return;
    const stage=event.detail?.stage;
    const videoReady=session.mode!=="video"||
      window.EZERO_PEER_PROFILE_TRANSPORT?.remoteVideoReady?.()===true;
    if(stage==="connected"&&window.EZERO_PEER_PROFILE_TRANSPORT?.connected()&&videoReady){
      set("finished","connected");
    }else if(["micDenied","iceNoRoute","signalInvalid","fingerprintMismatch","videoTrackMissing"].includes(stage)){
      set(stage==="iceNoRoute"?"noRoute":"bad","error");
      if(!window.EZERO_PEER_PROFILE_TRANSPORT?.connected())closeRoom();
    }else if(stage==="idle")closeRoom();
  });
  document.addEventListener("ezero:channel-state",event=>{
    if(!session)return;
    const videoReady=session.mode!=="video"||
      window.EZERO_PEER_PROFILE_TRANSPORT?.remoteVideoReady?.()===true;
    if(event.detail?.connected&&window.EZERO_PEER_PROFILE_TRANSPORT?.connected()&&videoReady)
      set("finished","connected");
  });
  $("ezeroAutoStart").addEventListener("click",start);
  $("ezeroAutoAccept").addEventListener("click",accept);
  function declineIncoming(){
    closeRoom();incoming=null;
    $("ezeroAutoIncoming").hidden=true;set("rejected");
  }
  $("ezeroAutoDecline").addEventListener("click",declineIncoming);
  $("ezeroAutoShare").addEventListener("click",async()=>{
    const link=shareLink();
    if(!link||!active()||session.role!=="host")return set("bad","error");
    try{
      if(typeof navigator.share==="function"){
        await navigator.share({title:"E-ZERO Secure Connect",url:link});
      }else if(navigator.clipboard?.writeText){
        await navigator.clipboard.writeText(link);
      }else throw Error("NO_SHARE");
      set("waiting");
    }catch(error){
      if(error?.name!=="AbortError")set("noShare","error");
    }
  });
  window.addEventListener("pagehide",()=>closeRoom());
  $("language").addEventListener("change",updateLanguage);
  window.EZERO_AUTO_CALL=Object.freeze({
    // A visible incoming invitation is still a call attempt; do not reload
    // while it is waiting for the user. A live signaling session also blocks.
    updateSafe:()=>session===null && incoming===null && $("ezeroAutoIncoming")?.hidden===true,
    openInvite(link){
      if(session||window.EZERO_PEER_PROFILE_TRANSPORT?.connected()===true)return false;
      const next=invitation(link,false);if(!next)return false;
      incoming=next;window.EZERO_SELECTED_CALL_MODE=next.mode;
      const modeRadio=document.querySelector('input[name="mode"][value="'+next.mode+'"]');
      if(modeRadio){modeRadio.checked=true;modeRadio.dispatchEvent(new Event("change",{bubbles:true}));}
      openedInvite();return true;
    },
    accept,decline:declineIncoming
  });
  box.hidden=false;
  updateLanguage();
  if(incoming)openedInvite();
  else set("idle");
})();

/*
 * E-ZERO saved-friend call controls, staging-only.
 * A verified friend-save event opts that friend into foreground call delivery;
 * the server must acknowledge trust before it is reported as enabled.
 * Incoming invitations open the existing single Accept/Reject prompt.
 * This is foreground-only; it does not claim locked-screen Android delivery.
 */
(() => {
  "use strict";
  const root=document.getElementById("ezeroTrustedFriendsLab");
  const api=window.EZERO_TRUSTED_FRIEND_LAB;
  if(!root||!api?.enabled?.())return;
  const FRIENDS_KEY="ezero_secure_connect_staging_fingerprints_v0_1";
  const FP=/^[a-f0-9]{64}$/;
  const $=tag=>document.createElement(tag);
  let active=false,pending=null,pendingTimer=null;
  let outgoingInFlight=false,outgoingResult=null,activeIncomingFp=null;
// Web Audio must be unlocked by a deliberate user gesture on mobile browsers.
// This is a foreground ringtone only; it does not claim background delivery.
let ringContext=null,ringTimer=null,ringLimit=null;
const ringNodes=new Set();
function unlockRingtone(){
  try{
    const Audio=window.AudioContext||window.webkitAudioContext;
    if(!Audio)return Promise.resolve(false);
    if(!ringContext)ringContext=new Audio();
    return ringContext.resume().then(()=>ringContext.state==="running").catch(()=>false);
  }catch(_){return Promise.resolve(false);}
}
function playBellBurst(){
  if(!ringContext||ringContext.state!=="running")return;
  const base=ringContext.currentTime;
  [880,660].forEach((frequency,index)=>{
    const oscillator=ringContext.createOscillator();
    const gain=ringContext.createGain();
    const start=base+index*0.24;
    oscillator.type="sine";oscillator.frequency.setValueAtTime(frequency,start);
    gain.gain.setValueAtTime(0.0001,start);
    gain.gain.exponentialRampToValueAtTime(0.16,start+0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001,start+0.20);
    oscillator.connect(gain);gain.connect(ringContext.destination);
    ringNodes.add(oscillator);
    oscillator.addEventListener("ended",()=>ringNodes.delete(oscillator),{once:true});
    oscillator.start(start);oscillator.stop(start+0.22);
  });
}
function stopRingtone(){
  if(ringTimer!==null){clearInterval(ringTimer);ringTimer=null;}
  if(ringLimit!==null){clearTimeout(ringLimit);ringLimit=null;}
  for(const node of ringNodes){try{node.stop();}catch(_){}}
  ringNodes.clear();
}
function startRingtone(){
  stopRingtone();
  if(!ringContext||ringContext.state!=="running")return false;
  playBellBurst();
  ringTimer=setInterval(playBellBurst,1800);
  // Avoid indefinite ringing if the user leaves the prompt untouched.
  ringLimit=setTimeout(stopRingtone,30000);
  return true;
}
  const copy={
    ur:{head:"🔐 محفوظ دوست — تجرباتی رابطہ",note:"دونوں طرف تصدیق شدہ دوست محفوظ ہونے پر کال کی اجازت خودکار فعال ہوگی۔ آنے والی کال کے لیے صفحہ کھلا رکھیں۔",
      empty:"ابھی کوئی تصدیق شدہ دوست محفوظ نہیں۔",
      audio:"📞 کال",video:"📹 ویڈیو",
      idle:"براہِ راست رابطہ سرور ابھی آزمائشی ہے؛ کال بننے کی تصدیق کے بغیر کامیابی ظاہر نہیں ہوگی۔",
      offline:"رابطہ سرور سے رابطہ نہیں ہوا؛ انٹرنیٹ چیک کریں یا موجودہ QR دعوت استعمال کریں۔",
        missingIdentity:"اس فون کی محفوظ شناخت دستیاب نہیں۔ QR سے دوبارہ تصدیق کرکے دوست محفوظ کریں۔",
      ownerOn:"✓ صفحہ کھلا ہے؛ محفوظ دوستوں کی کال اور گھنٹی کے لیے تیار ہے۔ پس منظر میں کال وصولی ابھی دستیاب نہیں۔",
      trusted:"✓ سرور نے دوست کی کال کی اجازت محفوظ کردی۔",
      preparing:"نئی محفوظ دعوت تیار کی جارہی ہے۔",
      sent:"درخواست سرور کو بھیجی؛ دوست کے فون پر پہنچنے کی تصدیق باقی ہے۔",
      delivered:"✓ دوست کے کھلے ہوئے صفحے تک دعوت پہنچی؛ کال ابھی قبول نہیں ہوئی۔",
      failed:"کال نہیں پہنچی۔ QR کوڈ یا شیئر لنک موجود ہے؛ اسی سے رابطہ کریں۔",
      },
    en:{head:"🔐 Trusted Friends — testing only",note:"After verified mutual friend saving, foreground call permission is enabled automatically. Keep this page open for incoming calls.",
      empty:"No verified saved friends yet.",audio:"📞 Call",video:"📹 Video",
      idle:"This addressable calling service is experimental; no success without evidence.",
      offline:"Unable to reach the calling server. Check internet or use the QR invitation.",
       missingIdentity:"Saved device identity unavailable. Verify again with QR and save the friend.",
      ownerOn:"✓ Page is open and ready for trusted calls with ringtone. Background delivery is not available yet.",
      trusted:"✓ Server confirmed call permission.",preparing:"Preparing a fresh signed invitation.",
      sent:"Request sent; delivery to recipient not confirmed.",
      delivered:"✓ Delivered to recipient's open page, not accepted or connected.",
      failed:"Call not delivered. Use the existing QR or share link.",
      },
    ar:{head:"🔐 الأصدقاء الموثوقون — تجريبي",note:"بعد حفظ الصديق والتحقق المتبادل تُفعّل صلاحية استقبال المكالمات تلقائياً. يجب إبقاء الصفحة مفتوحة.",
      empty:"لا يوجد أصدقاء محفوظون متحقق منهم.",
      audio:"📞 اتصال",video:"📹 فيديو",idle:"خدمة الاتصال التجريبية لا تعرض نجاحاً وهمياً.",
      offline:"تعذر الاتصال بالخادم؛ تحقق من الإنترنت أو استخدم QR.",
       missingIdentity:"هوية الجهاز المحفوظة غير متاحة؛ أعد التحقق عبر QR واحفظ الصديق.",
       ownerOn:"✓ الصفحة مفتوحة وجاهزة للمكالمات الموثوقة مع نغمة الرنين. الاستقبال في الخلفية غير متاح بعد.",
       trusted:"✓ أكد الخادم حفظ إذن الاتصال.",preparing:"تجهيز دعوة آمنة جديدة.",sent:"أُرسل الطلب دون إثبات الاستلام.",
      delivered:"✓ وصلت الدعوة للصفحة المفتوحة، ولم يتم قبولها بعد.",
      failed:"لم تصل الدعوة. استخدم QR أو رابط المشاركة.",
      }
  };
  const t=k=>(copy[document.documentElement.lang]||copy.ur)[k];
  const contacts=()=>{
    try{
      const arr=JSON.parse(localStorage.getItem(FRIENDS_KEY)||"[]");
      if(!Array.isArray(arr))return[];
      const unique=new Set();
      return arr.slice(0,50).filter(x=>{
        if(!x||!FP.test(x.fp)||typeof x.name!=="string"||
           !x.name.trim()||x.name.length>40||unique.has(x.fp))return false;
        unique.add(x.fp);return true;
      });
    }catch(_){return[];}
  };
  function decodeFriendSpki(value){
    if(typeof value!=="string"||!/^[A-Za-z0-9_-]{50,240}$/.test(value))return null;
    try{
      const raw=atob(value.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-value.length%4)%4));
      return Uint8Array.from(raw,c=>c.charCodeAt(0));
    }catch(_){return null;}
  }
  async function verifiedInboxFriend(fp){
    const access=window.EZERO_FRIEND_ACCESS;
    if(!FP.test(fp)||!access||typeof access.isBlocked!=="function"||
       access.isBlocked(fp)!==false)return null;
    const item=contacts().find(x=>x.fp===fp);
    if(!item||item.identityVersion!==2)return null;
    const bytes=decodeFriendSpki(item.spki);
    if(!bytes)return null;
    try{
      const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
      const actual=Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("");
      if(actual!==fp)return null;
      const key=await crypto.subtle.importKey("spki",bytes,
        {name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
      if(key.type!=="public"||key.algorithm?.name!=="ECDSA"||
         key.algorithm?.namedCurve!=="P-256"||!key.usages.includes("verify"))return null;
      const latest=contacts().find(x=>x.fp===fp);
      if(!latest||latest.spki!==item.spki||access.isBlocked(fp)!==false)return null;
      return item;
    }catch(_){return null;}
  }
  function status(key,err=false){
    const node=document.getElementById("ezeroTrustedStatus");
    if(node){node.textContent=t(key);node.dataset.status=err?"error":"info";}
  }
  function button(text,click){
    const node=$("button");
    node.type="button";node.textContent=text;
    node.addEventListener("click",click);return node;
  }
  function clearPending(){
    pending=null;
    if(pendingTimer!==null){clearTimeout(pendingTimer);pendingTimer=null;}
  }
  // One call path for both the saved-friend row  // One call path for both the saved-friend row and the new adjacent
  // contact-first controls. The user must explicitly select a saved friend.
  function prepareSavedCall(fp,kind){
    if(!["audio","video"].includes(kind)||pending||outgoingInFlight)return false;
    if(window.EZERO_PEER_PROFILE_TRANSPORT?.connected()===true)return false;
    const item=contacts().find(x=>x.fp===fp);
    if(!item)return false;
    pending={fp:item.fp,kind};
    document.dispatchEvent(new CustomEvent("ezero:expected-peer-fingerprint",{detail:{fingerprint:item.fp}}));
    pendingTimer=setTimeout(()=>{
      if(pending){clearPending();status("failed",true);}
    },30000);
    status("preparing");
    return true;
  }
  // Only prepares a named contact: the original guarded, signed WebRTC
  // start still runs via the normal, deliberate Audio/Video button tap.
  window.EZERO_TRUSTED_SAVED_CALL=Object.freeze({
    prepare:prepareSavedCall,
    hasContact:fp=>contacts().some(x=>x.fp===fp),
    isPending:()=>Boolean(pending||outgoingInFlight),
    cancelForQr:()=>{
      // Only after a deliberate user tap on New Call QR. Do not leave
      // a stale selected-contact receipt waiting across the new invitation.
      clearPending();outgoingInFlight=false;outgoingResult=null;
    }
  });
  function paint(){
    const title=document.getElementById("ezeroTrustedTitle");
    if(title)title.textContent=t("head");
    document.getElementById("ezeroTrustedHelp").textContent=t("note");
    const box=document.getElementById("ezeroTrustedList");
    box.replaceChildren();
    const items=contacts();
    if(!items.length){const p=$("p");p.textContent=t("empty");box.append(p);return;}
    for(const item of items){
      const line=$("div");line.className="ezero-trusted-friend-row";
      const name=$("strong");name.textContent=item.name;
      function call(kind){
        return ()=>{
          const feature=document.querySelector('[data-modern-select="'+kind+'"]');
          if(!feature)return status("failed",true);
          // New contact-first dock will route this through the shared
          // preparation API. Prevent duplicate preparation if the row is used.
          if(!prepareSavedCall(item.fp,kind))return;
          feature.click(); // explicit user's gesture; no automatic media access
        };
      }
      line.append(name,button(t("audio"),call("audio")),
        button(t("video"),call("video")));
      box.append(line);
    }
  }
  root.hidden=false;
  root.replaceChildren();
  const head=$("h2");head.id="ezeroTrustedTitle";
  const note=$("p");note.id="ezeroTrustedHelp";
  const list=$("div");list.id="ezeroTrustedList";
  const live=$("p");live.id="ezeroTrustedStatus";live.setAttribute("role","status");
  live.setAttribute("aria-live","polite");
  root.append(head,note,list,live);
  status("idle");paint();
  // A trusted user gesture unlocks foreground audio once; it is not a
  // substitute for Android native ringtone or background delivery.
  document.addEventListener("pointerdown",()=>{void unlockRingtone();},
    {capture:true,once:true});
  for(const id of ["ezeroAutoAccept","ezeroAutoDecline"])
    document.getElementById(id)?.addEventListener("click",()=>{stopRingtone();activeIncomingFp=null;},true);
  // Verified friend-save is the consent point for foreground call delivery.
  const RECEIVE_CONSENT_KEY="ezero_trusted_inbox_receive_consent_v1";
  const PENDING_TRUST_KEY="ezero_trusted_inbox_pending_auto_trust_v1";
  const TRUSTED_ACK_KEY="ezero_trusted_inbox_trust_ack_fingerprints_v1";
  const PENDING_REVOKE_KEY="ezero_trusted_inbox_pending_auto_revoke_v1";
  function hasReceiveConsent(){
    try{return localStorage.getItem(RECEIVE_CONSENT_KEY)==="1";}catch(_){return false;}
  }
  function readPendingTrust(){
    try{
      const value=JSON.parse(localStorage.getItem(PENDING_TRUST_KEY)||"[]");
      return Array.isArray(value)?value.filter((fp,i)=>FP.test(fp)&&value.indexOf(fp)===i).slice(0,50):[];
    }catch(_){return[];}
  }
  function writePendingTrust(values){
    try{localStorage.setItem(PENDING_TRUST_KEY,JSON.stringify(values));return true;}
    catch(_){status("offline",true);return false;}
  }
  function readTrustedAcknowledgements(){
    try{
      const value=JSON.parse(localStorage.getItem(TRUSTED_ACK_KEY)||"[]");
      return new Set(Array.isArray(value)?value.filter(fp=>FP.test(fp)).slice(0,50):[]);
    }catch(_){return new Set();}
  }
  function rememberTrustedAcknowledgement(fp){
    try{
      const saved=readTrustedAcknowledgements();
      saved.add(fp);
      localStorage.setItem(TRUSTED_ACK_KEY,JSON.stringify([...saved].slice(-50)));
      return true;
    }catch(_){status("offline",true);return false;}
  }
  function forgetTrustedAcknowledgement(fp){
    try{
      const saved=readTrustedAcknowledgements();
      saved.delete(fp);
      localStorage.setItem(TRUSTED_ACK_KEY,JSON.stringify([...saved].slice(-50)));
      return true;
    }catch(_){status("offline",true);return false;}
  }
  function readPendingRevocations(){
    try{
      const value=JSON.parse(localStorage.getItem(PENDING_REVOKE_KEY)||"[]");
      return Array.isArray(value)?value.filter((fp,i)=>FP.test(fp)&&value.indexOf(fp)===i).slice(0,50):[];
    }catch(_){return[];}
  }
  function writePendingRevocations(values){
    try{localStorage.setItem(PENDING_REVOKE_KEY,JSON.stringify(values));return true;}
    catch(_){status("offline",true);return false;}
  }
  function queueServerRevocation(fp){
    if(!FP.test(fp))return;
    const revocations=readPendingRevocations();
    if(!revocations.includes(fp))revocations.push(fp);
    if(!writePendingRevocations(revocations))return;
    writePendingTrust(readPendingTrust().filter(x=>x!==fp));
    forgetTrustedAcknowledgement(fp);
    if(active){
      if(trustDrainPending)revocationDrainRequested=true;
      else void drainPendingTrust();
    }else if(hasReceiveConsent()&&!document.hidden){
      void openConsentedInbox();
    }
  }
  let trustDrainPending=false,revocationDrainRequested=false;
  async function drainPendingTrust(){
    if(!active)return;
    if(trustDrainPending){if(readPendingRevocations().length)revocationDrainRequested=true;return;}
    trustDrainPending=true;
    try{
      let revocations=readPendingRevocations();
      for(const fp of [...revocations]){
        try{
          // Server revocation is retried after reconnect; local block already fails closed.
          await api.setFriendTrust(fp,false);
          if(!forgetTrustedAcknowledgement(fp))return;
          revocations=revocations.filter(x=>x!==fp);
          if(!writePendingRevocations(revocations))break;
        }catch(_){status("offline",true);return;}
      }
      if(readPendingRevocations().length)return;
      let queue=readPendingTrust();
      for(const fp of [...queue]){
        const access=window.EZERO_FRIEND_ACCESS;
        const stillSaved=await verifiedInboxFriend(fp);
        if(!stillSaved||!access||typeof access.isBlocked!=="function"||
           access.isBlocked(fp)!==false){
          queue=queue.filter(x=>x!==fp);
          if(!writePendingTrust(queue))break;
          continue;
        }
        try{
          // setFriendTrust resolves only after the Worker confirms persistence.
          await api.setFriendTrust(fp,true);
          const accessAfterAck=window.EZERO_FRIEND_ACCESS;
          if(!accessAfterAck||accessAfterAck.isBlocked(fp)!==false){
            queue=queue.filter(x=>x!==fp);
            if(!writePendingTrust(queue))break;
            continue;
          }
          if(!rememberTrustedAcknowledgement(fp))break;
          document.dispatchEvent(new CustomEvent("ezero:friend-inbox-trust-status",{detail:{fp,ok:true}}));
          queue=queue.filter(x=>x!==fp);
          if(!writePendingTrust(queue))break;
          status("trusted");
        }catch(_){
          document.dispatchEvent(new CustomEvent("ezero:friend-inbox-trust-status",{detail:{fp,ok:false}}));
          status("offline",true);
          break;
        }
      }
    }finally{
      trustDrainPending=false;
      if(revocationDrainRequested){revocationDrainRequested=false;void drainPendingTrust();}
    }
  }
  async function openConsentedInbox(){
    if(!hasReceiveConsent()||document.hidden)return;
    const eligible=await Promise.all(contacts().map(x=>verifiedInboxFriend(x.fp)));
    if(!eligible.some(Boolean)&&!readPendingRevocations().length)return;
    if(!active){
      try{await api.openOwnerInbox();}
      catch(error){
        active=false;
        const code=String(error?.message||"");
        status(/DEVICE_IDENTITY|IDENTITY|LAB_DISABLED/.test(code)?"missingIdentity":"offline",true);
        for(const fp of readPendingTrust())document.dispatchEvent(new CustomEvent("ezero:friend-inbox-trust-status",{detail:{fp,ok:false}}));
        return;
      }
    }
    await drainPendingTrust();
  }
  async function queueSavedFriendTrust(fp){
    if(!FP.test(fp)||!await verifiedInboxFriend(fp))return;
    const access=window.EZERO_FRIEND_ACCESS;
    if(!access||typeof access.isBlocked!=="function"||access.isBlocked(fp)!==false)return;
    const acknowledged=readTrustedAcknowledgements();
    if(acknowledged.has(fp)){
      try{localStorage.setItem(RECEIVE_CONSENT_KEY,"1");}catch(_){status("offline",true);return;}
      if(!document.hidden)void openConsentedInbox();
      return;
    }
    const queue=readPendingTrust();
    if(!queue.includes(fp))queue.push(fp);
    if(!writePendingTrust(queue))return;
    try{localStorage.setItem(RECEIVE_CONSENT_KEY,"1");}
    catch(_){status("offline",true);return;}
    if(!document.hidden)void openConsentedInbox();
  }
  async function queueExistingSavedFriends(){
    const existing=contacts();
    if(!existing.length)return;
    const verified=[];
    for(const item of existing)if(await verifiedInboxFriend(item.fp))verified.push(item);
    if(!verified.length)return;
    const acknowledged=readTrustedAcknowledgements();
    const queue=readPendingTrust().filter(fp=>verified.some(item=>item.fp===fp)&&!acknowledged.has(fp));
    for(const item of verified)if(!acknowledged.has(item.fp)&&!queue.includes(item.fp))queue.push(item.fp);
    if(!writePendingTrust(queue))return;
    try{localStorage.setItem(RECEIVE_CONSENT_KEY,"1");}
    catch(_){status("offline",true);return;}
    if(!document.hidden)void openConsentedInbox();
  }
  document.addEventListener("ezero:friend-access-updated",event=>{
    const packet=event.detail||{},fp=packet.fp;
    if(!FP.test(fp||""))return;
    if(packet.action==="blocked"||packet.action==="removed"){
      if(activeIncomingFp===fp){
        stopRingtone();
        document.getElementById("ezeroAutoDecline")?.click();
        activeIncomingFp=null;
      }
      queueServerRevocation(fp);
      paint();
    }else if(packet.action==="unblocked"){
      paint();
      void queueSavedFriendTrust(fp);
    }
  });
  api.on("inbox-online",()=>{
    active=true;
    status("ownerOn");
    void drainPendingTrust();
  });
  document.addEventListener("ezero:friend-local-saved",e=>{
    paint();
    void queueSavedFriendTrust(e.detail?.fp);
  });
  api.on("incoming",async e=>{
    const packet=e.detail;
    // Never ring or acknowledge an unseen/hidden or unrecognized invitation.
    if(document.hidden||!active||!packet||!api.safeInvite(packet.invite,packet.kind))return;
    const known=await verifiedInboxFriend(packet.from);
    if(!known||document.hidden||!active||
       window.EZERO_FRIEND_ACCESS?.isBlocked?.(packet.from)!==false)return;
    document.dispatchEvent(new CustomEvent("ezero:expected-peer-fingerprint",{
      detail:{fingerprint:packet.from}
    }));
    // Open the existing single Accept/Reject prompt directly. No intermediate
    // "open invitation" button and no automatic answer.
    if(window.EZERO_AUTO_CALL?.openInvite(packet.invite)!==true){
      status("failed",true);return;
    }
    const prompt=document.getElementById("ezeroAutoIncoming");
    if(!prompt||prompt.hidden){status("failed",true);return;}
    activeIncomingFp=packet.from;
    startRingtone();
    try{api.confirmIncomingVisible(packet.from,packet.callId);}
    catch(_){stopRingtone();activeIncomingFp=null;status("failed",true);}
  });
  async function restoreConsentedInbox(){
    if(!hasReceiveConsent()||document.hidden||active)return;
    await openConsentedInbox();
  }
  status("idle");paint();  api.on("outgoing-delivered",()=>{
    if(!outgoingInFlight)return;
    outgoingResult="delivered";outgoingInFlight=false;status("delivered");
  });
  api.on("outgoing-error",e=>{
    if(!outgoingInFlight)return;
    outgoingResult="failed";outgoingInFlight=false;status("failed",true);
    const code=String(e.detail?.code||"INBOX_DELIVERY_FAILED");
    const safe=code.match(/^[A-Z0-9_]{1,50}$/)?.[0];
    const node=document.getElementById("ezeroTrustedStatus");
    if(node&&safe)node.textContent += " ["+safe+"]";
  });
  api.on("offline",()=>{active=false;activeIncomingFp=null;stopRingtone();status("offline",true);});
  document.addEventListener("ezero:auto-invite-ready",async e=>{
    if(!pending)return;
    const {fp,kind}=pending;clearPending();
    const link=e.detail?.link;
    if(!api.safeInvite(link,kind))return status("failed",true);
    outgoingInFlight=true;outgoingResult=null;
    try{
      await api.callSavedFriend(fp,kind,link);
      // A fast ACK/ERROR may arrive before this Promise resolves.
      // Never replace a verified delivery or failure with a stale "Sent".
      if(outgoingResult==="delivered")status("delivered");
      else if(outgoingResult==="failed")status("failed",true);
      else status("sent");
    }catch(error){
      outgoingInFlight=false;outgoingResult="failed";status("failed",true);
      const code=String(error?.message||"INBOX_DELIVERY_FAILED");
      const safe=code.match(/^[A-Z0-9_]{1,50}$/)?.[0];
      const node=document.getElementById("ezeroTrustedStatus");
      if(node&&safe)node.textContent += " ["+safe+"]";
    }
  });
  // The first connected call can save a friend without reloading the page.
  document.getElementById("language")?.addEventListener("change",()=>{
    paint();
  });
  document.addEventListener("ezero:call-status",e=>{
    if(!pending)return;
    if(["micDenied","iceNoRoute","signalInvalid","fingerprintMismatch","idle"]
      .includes(e.detail?.stage)){clearPending();status("failed",true);}
  });
  // A previously consented, visible foreground tab restores its inbox after
  // reload. This is not background delivery: the browser page must remain open.
  void queueExistingSavedFriends();
  void restoreConsentedInbox();
  document.addEventListener("visibilitychange",()=>{
    if(document.hidden)stopRingtone();
    else void restoreConsentedInbox();
  });
  window.addEventListener("pagehide",()=>{
    stopRingtone();clearPending();outgoingInFlight=false;outgoingResult=null;
    api.closeOwnerInbox();
  });
})();
/*
 * E-ZERO saved-friend CALL CONTROLS -- PRIVATE LAB CANDIDATE ONLY.
 * Never included on current public page. Needs a reviewed foreground inbox
 * Cloudflare deployment, opted-in persistent identity and an authenticated
 * first-call Save Friend flow before physical end-to-end testing.
 *
 * "Ring" here is delivery to an active trusted browser tab only. Actual
 * connection and media are independently checked by existing signed WebRTC.
 */
(() => {
  "use strict";
  const root=document.getElementById("ezeroTrustedFriendsLab");
  const api=window.EZERO_TRUSTED_FRIEND_LAB;
  if(!root||!api?.enabled?.())return;
  const FRIENDS_KEY="ezero_secure_connect_staging_fingerprints_v0_1";
  const BLOCKLIST_KEY="ezero_secure_connect_blocked_peer_fingerprints_v0_1";
  const BLOCKLIST_INIT_KEY="ezero_secure_connect_blocklist_initialized_v1";
  const FP=/^[a-f0-9]{64}$/;
  const $=tag=>document.createElement(tag);
  let active=false,pending=null,incoming=null,pendingTimer=null;
  let outgoingInFlight=false,outgoingResult=null;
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
    ur:{head:"🔐 محفوظ دوست — تجرباتی رابطہ",start:"✓ کال وصول کرنا فعال کریں",
      note:"صرف اس وقت کال وصول ہوگی جب یہ صفحہ کھلا اور آپ نے اجازت دی ہو۔ پہلے QR سے تصدیق کے بعد دوست محفوظ کریں۔",
      empty:"ابھی کوئی تصدیق شدہ دوست محفوظ نہیں۔",
      allow:"✓ اجازت دیں",deny:"✕ اجازت ہٹائیں",audio:"📞 کال",video:"📹 ویڈیو",
      idle:"براہِ راست رابطہ سرور ابھی آزمائشی ہے؛ کال بننے کی تصدیق کے بغیر کامیابی ظاہر نہیں ہوگی۔",
      offline:"رابطہ سرور سے رابطہ نہیں ہوا؛ انٹرنیٹ چیک کریں یا موجودہ QR دعوت استعمال کریں۔",
       firstQr:"پہلے دو موبائلوں پر QR سے ایک کامیاب کال کریں اور دونوں طرف دوست محفوظ کریں؛ پھر یہ بٹن دبائیں۔",
       missingIdentity:"اس فون کی محفوظ شناخت دستیاب نہیں۔ QR سے دوبارہ تصدیق کرکے دوست محفوظ کریں۔",
      ownerOn:"✓ صفحہ کھلا ہے؛ محفوظ دوستوں کی کال اور گھنٹی کے لیے تیار ہے۔ پس منظر میں کال وصولی ابھی دستیاب نہیں۔",
      soundUnavailable:"گھنٹی فعال نہ ہوسکی؛ فون کی آواز اور براؤزر کی اجازت چیک کریں۔",
      trusted:"✓ سرور نے دوست کی کال کی اجازت محفوظ کردی۔",
      untrusted:"دوست کی کال کی اجازت واپس لینے کی درخواست بھیجی گئی۔",
      preparing:"نئی محفوظ دعوت تیار کی جارہی ہے۔",
      sent:"درخواست سرور کو بھیجی؛ دوست کے فون پر پہنچنے کی تصدیق باقی ہے۔",
      delivered:"✓ دوست کے کھلے ہوئے صفحے تک دعوت پہنچی؛ کال ابھی قبول نہیں ہوئی۔",
      failed:"کال نہیں پہنچی۔ QR کوڈ یا شیئر لنک موجود ہے؛ اسی سے رابطہ کریں۔",
      blocked:"یہ دوست بلاک ہے؛ کال روک دی گئی۔",blocklistUnavailable:"بلاک فہرست دستیاب نہیں؛ کال روک دی گئی۔",
      callIncoming:"📞 محفوظ دوست کی نئی کال",review:"دعوت کھولیں اور کال قبول کریں",
      dismiss:"✕ ابھی نہیں",notConnected:"صفحہ پہلے کال وصول کرنے کے لیے فعال کریں۔"},
    en:{head:"🔐 Trusted Friends — testing only",start:"✓ Enable incoming calls",
      note:"Calls arrive only while this page stays open and you opt in. Save a friend after verified QR pairing.",
      empty:"No verified saved friends yet.",allow:"✓ Allow",deny:"✕ Revoke",
      audio:"📞 Call",video:"📹 Video",
      idle:"This addressable calling service is experimental; no success without evidence.",
      offline:"Unable to reach the calling server. Check internet or use the QR invitation.",
       firstQr:"First complete one QR call on both phones and save each other as friends; then enable incoming calls.",
       missingIdentity:"Saved device identity unavailable. Verify again with QR and save the friend.",
      ownerOn:"✓ Page is open and ready for trusted calls with ringtone. Background delivery is not available yet.",
      soundUnavailable:"Ringtone could not be enabled; check device volume and browser audio permissions.",
      trusted:"✓ Server confirmed call permission.",untrusted:"Revocation request sent.",
      preparing:"Preparing a fresh signed invitation.",
      sent:"Request sent; delivery to recipient not confirmed.",
      delivered:"✓ Delivered to recipient's open page, not accepted or connected.",
      failed:"Call not delivered. Use the existing QR or share link.",
      blocked:"This friend is blocked; call denied.",blocklistUnavailable:"Blocklist unavailable; call denied for safety.",
      callIncoming:"📞 New call from a trusted friend",review:"Open invitation and accept",
      dismiss:"✕ Not now",notConnected:"Enable incoming calls first."},
    ar:{head:"🔐 الأصدقاء الموثوقون — تجريبي",start:"✓ تفعيل استقبال المكالمات",
      note:"تصل المكالمات فقط والصفحة مفتوحة وبعد موافقتك. احفظ الصديق بعد تحقق QR.",
      empty:"لا يوجد أصدقاء محفوظون متحقق منهم.",allow:"✓ السماح",deny:"✕ إلغاء السماح",
      audio:"📞 اتصال",video:"📹 فيديو",idle:"خدمة الاتصال التجريبية لا تعرض نجاحاً وهمياً.",
      offline:"تعذر الاتصال بالخادم؛ تحقق من الإنترنت أو استخدم QR.",
       firstQr:"أجرِ مكالمة QR ناجحة أولاً واحفظ الصديق على الجهازين، ثم فعّل استقبال المكالمات.",
       missingIdentity:"هوية الجهاز المحفوظة غير متاحة؛ أعد التحقق عبر QR واحفظ الصديق.",
       ownerOn:"✓ الصفحة مفتوحة وجاهزة للمكالمات الموثوقة مع نغمة الرنين. الاستقبال في الخلفية غير متاح بعد.",
       soundUnavailable:"تعذر تفعيل نغمة الرنين؛ تحقق من مستوى الصوت وأذونات المتصفح.",
      trusted:"✓ أكد الخادم حفظ إذن الاتصال.",untrusted:"أُرسل طلب الإلغاء.",
      preparing:"تجهيز دعوة آمنة جديدة.",sent:"أُرسل الطلب دون إثبات الاستلام.",
      delivered:"✓ وصلت الدعوة للصفحة المفتوحة، ولم يتم قبولها بعد.",
      failed:"لم تصل الدعوة. استخدم QR أو رابط المشاركة.",
      blocked:"هذا الصديق محظور؛ تم رفض الاتصال.",blocklistUnavailable:"قائمة الحظر غير متاحة؛ تم رفض الاتصال.",
      callIncoming:"📞 مكالمة جديدة من صديق موثوق",
      review:"افتح الدعوة ثم اقبل",dismiss:"✕ ليس الآن",
      notConnected:"فعّل استقبال المكالمات أولاً."}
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
  function friendBlockState(fp){
    const access=window.EZERO_FRIEND_ACCESS;
    if(!access||typeof access.isBlocked!=="function")return "unknown";
    try{
      const result=access.isBlocked(fp);
      return result===true?"blocked":result===false?"allowed":"unknown";
    }catch(_){return "unknown";}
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
  function paintIncoming(){
    const view=document.getElementById("ezeroTrustedIncoming");
    if(!view)return;
    view.replaceChildren();view.hidden=!incoming;
    if(!incoming)return;
    const heading=$("strong");heading.textContent=t("callIncoming")+" · "+incoming.name;
    const review=button(t("review"),()=>{
      const selected=incoming;
      if(!selected||friendBlockState(selected.from)!=="allowed"||
         !contacts().some(x=>x.fp===selected.from)){
        stopRingtone();incoming=null;paintIncoming();
        status("blocklistUnavailable",true);return;
      }
      stopRingtone();
      incoming=null;paintIncoming();
      // This is an EXPLICIT user click and only opens the existing
      // validated invitation. The next page still requires Accept.
      if(api.safeInvite(selected.invite,selected.kind)){
        document.dispatchEvent(new CustomEvent("ezero:expected-peer-fingerprint",{detail:{fingerprint:selected.from}}));
        if(window.EZERO_AUTO_CALL?.openInvite(selected.invite)!==true)
          status("failed",true);
      }
    });
    const dismiss=button(t("dismiss"),()=>{stopRingtone();incoming=null;paintIncoming();});
    view.append(heading,review,dismiss);
  }
  // One call path for both the saved-friend row and the new adjacent
  // contact-first controls. The user must explicitly select a saved friend.
  function prepareSavedCall(fp,kind){
    if(!["audio","video"].includes(kind)||pending||outgoingInFlight)return false;
    if(window.EZERO_PEER_PROFILE_TRANSPORT?.connected()===true)return false;
    const blockState=friendBlockState(fp);
    if(blockState!=="allowed"){
      status(blockState==="blocked"?"blocked":"blocklistUnavailable",true);
      return false;
    }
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
    document.getElementById("ezeroTrustedEnable").textContent=t("start");
    const box=document.getElementById("ezeroTrustedList");
    box.replaceChildren();
    const items=contacts();
    if(!items.length){const p=$("p");p.textContent=t("empty");box.append(p);return;}
    for(const item of items){
      const line=$("div");line.className="ezero-trusted-friend-row";
      const name=$("strong");name.textContent=item.name;
      const allow=button(t("allow"),async()=>{
        if(!active)return status("notConnected",true);
        try{await api.setFriendTrust(item.fp,true);status("trusted");}
        catch(_){status("offline",true);}
      });
      const deny=button(t("deny"),async()=>{
        if(!active)return status("notConnected",true);
        try{await api.setFriendTrust(item.fp,false);status("untrusted");}
        catch(_){status("offline",true);}
      });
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
      line.append(name,allow,deny,button(t("audio"),call("audio")),
        button(t("video"),call("video")));
      box.append(line);
    }
  }
  root.hidden=false;
  root.replaceChildren();
  const head=$("h2");head.id="ezeroTrustedTitle";
  const note=$("p");note.id="ezeroTrustedHelp";
  const enable=button(t("start"),async()=>{
    // This deliberate tap unlocks Web Audio before any incoming call arrives.
    const ringtoneReady=await unlockRingtone();
    // A first-time user has no persisted contact or device identity yet.
    // Do not misleadingly label this as a Cloudflare outage.
    if(!contacts().length){active=false;return status("firstQr",true);}
    try{
      await api.openOwnerInbox();active=true;
      status(ringtoneReady?"ownerOn":"soundUnavailable",!ringtoneReady);
    }
    catch(error){
      active=false;
      const code=String(error?.message||"");
      if(/^(DEVICE_IDENTITY_NOT_SAVED|DEVICE_IDENTITY_MISMATCH|DEVICE_IDENTITY_STORE_NOT_LOADED|LAB_DISABLED_OR_INSECURE)$/.test(code))
        status("missingIdentity",true);
      else {
        status("offline",true);
        // Keep the user-facing message safe, but expose the exact bounded
        // transport/authentication code so a timeout is not misdiagnosed.
        const diagnostic=code.match(/^[A-Z0-9_]{1,50}$/)?.[0];
        const node=document.getElementById("ezeroTrustedStatus");
        if(node&&diagnostic)node.textContent += " ["+diagnostic+"]";
      }
    }
  });
  enable.id="ezeroTrustedEnable";
  const list=$("div");list.id="ezeroTrustedList";
  const received=$("div");received.id="ezeroTrustedIncoming";received.hidden=true;
  const live=$("p");live.id="ezeroTrustedStatus";live.setAttribute("role","status");
  live.setAttribute("aria-live","polite");
  root.append(head,note,enable,list,received,live);
  status("idle");paint();
  // The permanent-QR Save Friend action can open the owner inbox itself
  // after the user explicitly taps "Save friend & allow calls". Keep this
  // page's foreground gate in sync with that authenticated, consented event;
  // otherwise packets arrive at the socket but the UI silently drops them.
  const RECEIVE_CONSENT_KEY="ezero_trusted_inbox_receive_consent_v1";
  function hasReceiveConsent(){
    try{return localStorage.getItem(RECEIVE_CONSENT_KEY)==="1";}catch(_){return false;}
  }
  async function restoreConsentedInbox(){
    if(!hasReceiveConsent()||!contacts().length||document.hidden||active)return;
    try{await api.openOwnerInbox();}
    catch(_){active=false;status("offline",true);}
  }
  api.on("inbox-online",()=>{
    // Persist only the explicit prior "Save friend & allow calls" / enable action.
    try{localStorage.setItem(RECEIVE_CONSENT_KEY,"1");}catch(_){}
    active=true;
    status("ownerOn");
  });
  function invalidateIncomingIfUnavailable(fp){
    if(!incoming||incoming.from!==fp)return;
    const state=friendBlockState(fp);
    if(state==="allowed")return;
    stopRingtone();incoming=null;paintIncoming();
    status(state==="blocked"?"blocked":"blocklistUnavailable",true);
  }
  document.addEventListener("ezero:friend-access-updated",e=>{
    const detail=e.detail||{};
    if(detail.action==="blocked")invalidateIncomingIfUnavailable(detail.fp);
  });
  // localStorage emits this event in every other same-origin tab, not in the
  // tab that performed the write. Re-read the authoritative blocklist and
  // fail closed immediately if the friend is blocked or access is unknown.
  window.addEventListener("storage",event=>{
    if(event.key!==BLOCKLIST_KEY&&event.key!==BLOCKLIST_INIT_KEY&&event.key!==null)return;
    if(!incoming)return;
    invalidateIncomingIfUnavailable(incoming.from);
  });
  api.on("incoming",e=>{
    const packet=e.detail;
    // A hidden/background tab must not claim the user saw a call prompt.
    if(document.hidden||!active||!packet)return;
    const blockState=friendBlockState(packet.from);
    if(blockState!=="allowed"){
      if(blockState==="unknown")status("blocklistUnavailable",true);
      return;
    }
    if(!contacts().some(x=>x.fp===packet.from)||
       !api.safeInvite(packet.invite,packet.kind))return;
    incoming=packet;paintIncoming();
    // Ring only after a verified saved-friend packet has passed the visible,
    // active-tab and safe-invite checks above.
    startRingtone();
    const visible=document.getElementById("ezeroTrustedIncoming");
    if(!visible||visible.hidden||incoming?.callId!==packet.callId)return;
    try{
      api.confirmIncomingVisible(packet.from,packet.callId);
    }catch(_){
      incoming=null;paintIncoming();status("failed",true);
    }
  });
  api.on("outgoing-delivered",()=>{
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
  api.on("offline",()=>{active=false;stopRingtone();status("offline",true);});
  document.addEventListener("ezero:auto-invite-ready",async e=>{
    if(!pending)return;
    const {fp,kind}=pending;clearPending();
    const blockState=friendBlockState(fp);
    if(blockState!=="allowed"){
      status(blockState==="blocked"?"blocked":"blocklistUnavailable",true);
      return;
    }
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
  document.addEventListener("ezero:friend-local-saved",paint);
  document.getElementById("language")?.addEventListener("change",()=>{
    paint();paintIncoming();
  });
  document.addEventListener("ezero:call-status",e=>{
    if(!pending)return;
    if(["micDenied","iceNoRoute","signalInvalid","fingerprintMismatch","idle"]
      .includes(e.detail?.stage)){clearPending();status("failed",true);}
  });
  // A previously consented, visible foreground tab restores its inbox after
  // reload. This is not background delivery: the browser page must remain open.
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
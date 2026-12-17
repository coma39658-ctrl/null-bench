/* E-ZERO Safe Update — PR262 isolated staging.
 * Read-only preflight: never writes IndexedDB or friend localStorage.
 * A reload is offered only after a newer same-origin build is verified.
 */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const KEY = "ezero_secure_connect_staging_fingerprints_v0_1";
  const PENDING = "ezero_safe_update_pending_v1";
  const words = {
    ur: {button:"محفوظ اپڈیٹ چیک کریں",checking:"نیا ورژن چیک ہو رہا ہے…",same:"آپ کا ورژن تازہ ہے۔ شناخت اور دوست محفوظ ہیں۔",ready:"نیا ورژن دستیاب ہے۔ محفوظ اپڈیٹ کے لیے دوبارہ لوڈ کریں؟",reload:"اپڈیٹ لاگو ہو رہی ہے…",verified:"اپڈیٹ کے بعد شناخت اور محفوظ دوستوں کی تصدیق PASS۔",failed:"اپڈیٹ کی تصدیق نہیں ہوئی؛ کوئی مقامی ڈیٹا تبدیل نہیں کیا گیا۔",blocked:"کال، دعوت یا رابطے کی کوشش جاری/زیرِ انتظار ہے؛ اسے مکمل بند کریں، پھر اپڈیٹ کریں۔",error:"اپڈیٹ دستیاب یا محفوظ ثابت نہیں ہوئی۔ دوبارہ کوشش کریں۔"},
    en: {button:"Check Safe Update",checking:"Checking for a newer version…",same:"You are up to date. Identity and friends are preserved.",ready:"A newer version is available. Reload safely now?",reload:"Applying update…",verified:"Post-update identity and saved-friend checks PASS.",failed:"Update verification failed; no local data was changed.",blocked:"A call, invitation, or connection attempt is active or pending. Fully end it before updating.",error:"A safe update could not be verified. Try again."},
    ar: {button:"التحقق من التحديث الآمن",checking:"جارٍ التحقق من إصدار أحدث…",same:"الإصدار محدث. الهوية والأصدقاء محفوظون.",ready:"يتوفر إصدار أحدث. هل تريد إعادة التحميل بأمان؟",reload:"جارٍ تطبيق التحديث…",verified:"نجح التحقق بعد التحديث من الهوية والأصدقاء المحفوظين.",failed:"فشل التحقق من التحديث؛ لم تتغير البيانات المحلية.",blocked:"هناك مكالمة أو دعوة أو محاولة اتصال نشطة أو معلقة. أنهها تماماً قبل التحديث.",error:"تعذر التحقق من تحديث آمن. حاول مرة أخرى."}
  };
  const lang = () => words[$("language")?.value] ? $("language").value : "ur";
  const say = key => words[lang()][key];
  const status = key => { const el=$("ezeroSafeUpdateStatus"); if(el) el.textContent=say(key); };
  const buildId = () => document.querySelector('meta[name="ezero-build-id"]')?.content || "";
  const hex = bytes => Array.from(new Uint8Array(bytes), b=>b.toString(16).padStart(2,"0")).join("");
  async function snapshot() {
    const store=window.EZERO_DEVICE_IDENTITY_STORE;
    if(!store || typeof store.read!=="function") throw Error("IDENTITY_STORE_UNAVAILABLE");
    const row=await store.read();
    if(!row || typeof row.fingerprint!=="string" || !/^[a-f0-9]{64}$/.test(row.fingerprint) ||
       typeof row.spki!=="string" || row.keys?.privateKey?.extractable!==false)
      throw Error("IDENTITY_NOT_VERIFIABLE");
    const encoded=row.spki.replace(/-/g,"+").replace(/_/g,"/");
    const binary=atob(encoded+"=".repeat((4-encoded.length%4)%4));
    const spki=Uint8Array.from(binary,ch=>ch.charCodeAt(0));
    if(hex(await crypto.subtle.digest("SHA-256",spki))!==row.fingerprint)
      throw Error("IDENTITY_FINGERPRINT_MISMATCH");
    const challenge=crypto.getRandomValues(new Uint8Array(32));
    const signature=await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},row.keys.privateKey,challenge);
    if(!await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},row.keys.publicKey,signature,challenge))
      throw Error("IDENTITY_KEY_PAIR_MISMATCH");
    const stored=localStorage.getItem(KEY);
    const raw=stored===null ? "<NO_FRIEND_STORE>" : stored;
    const friends=stored===null ? [] : JSON.parse(stored);
    if(!Array.isArray(friends) || friends.length>50) throw Error("FRIEND_STORE_INVALID");
    const seen=new Set();
    for(const f of friends){
      if(!f || typeof f!=="object" || !/^[a-f0-9]{64}$/.test(f.fp) ||
         typeof f.name!=="string" || !f.name.trim() || f.name.length>40 || seen.has(f.fp))
        throw Error("FRIEND_STORE_INVALID");
      seen.add(f.fp);
    }
    const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(raw));
    return {origin:location.origin,path:location.pathname,fingerprint:row.fingerprint,
      friendDigest:hex(digest),friendCount:friends.length};
  }
  async function verifyPending() {
    let pending;
    try { pending=JSON.parse(sessionStorage.getItem(PENDING)||"null"); }
    catch(_) { status("failed"); return; }
    if(!pending) return;
    try {
      const now=await snapshot();
      const ok=pending.origin===location.origin && pending.path===location.pathname &&
        pending.targetBuildId===buildId() && pending.fingerprint===now.fingerprint &&
        pending.friendDigest===now.friendDigest && pending.friendCount===now.friendCount;
      sessionStorage.removeItem(PENDING);
      status(ok?"verified":"failed");
    } catch(_) {
      try{sessionStorage.removeItem(PENDING);}catch(__){}
      status("failed");
    }
  }
  function callStateSafe() {
    const peerTransport=window.EZERO_PEER_PROFILE_TRANSPORT;
    const callController=window.EZERO_AUTO_CALL;
    // Fail closed: both call layers must positively confirm complete teardown.
    // Missing APIs, an in-progress offer, a pending invite, a live/closing peer,
    // or an open data channel all block page reload.
    return !!peerTransport && typeof peerTransport.updateSafe==="function" &&
      !!callController && typeof callController.updateSafe==="function" &&
      peerTransport.updateSafe()===true && callController.updateSafe()===true &&
      peerTransport.connected?.()!==true && window.EZERO_VOICE_TRANSPORT?.connected?.()!==true;
  }
  async function check() {
    const button=$("ezeroSafeUpdateButton");
    if(button)button.disabled=true;
    status("checking");
    try {
      if(!callStateSafe()) { status("blocked"); return; }
      const before=await snapshot();
      const current=buildId();
      if(!current) throw Error("BUILD_ID_MISSING");
      const response=await fetch(location.href,{cache:"no-store",credentials:"same-origin",
        redirect:"error",headers:{"Cache-Control":"no-cache"}});
      if(!response.ok || new URL(response.url).origin!==location.origin) throw Error("UPDATE_FETCH_FAILED");
      const html=await response.text();
      const doc=new DOMParser().parseFromString(html,"text/html");
      const target=doc.querySelector('meta[name="ezero-build-id"]')?.content || "";
      if(!target) throw Error("TARGET_BUILD_ID_MISSING");
      if(target===current){status("same");return;}
      // A call may start while the network request or identity check is pending.
      // Recheck immediately before prompting and again before the actual reload.
      if(!callStateSafe()) { status("blocked"); return; }
      const pending={...before,targetBuildId:target};
      sessionStorage.setItem(PENDING,JSON.stringify(pending));
      if(window.confirm(say("ready"))){
        if(!callStateSafe()) {
          sessionStorage.removeItem(PENDING);
          status("blocked"); return;
        }
        status("reload");
        location.reload();
      } else {
        sessionStorage.removeItem(PENDING);
        status("same");
      }
    } catch(_) { status("error"); }
    finally { if(button)button.disabled=false; }
  }
  function init(){
    const button=$("ezeroSafeUpdateButton");
    if(!button)return;
    button.textContent=say("button");
    button.addEventListener("click",check);
    $("language")?.addEventListener("change",()=>{button.textContent=say("button");});
    verifyPending();
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});
  else init();
})();
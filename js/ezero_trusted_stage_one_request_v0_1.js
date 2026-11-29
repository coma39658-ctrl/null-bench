/* E-ZERO one-request test: one caller sends QR/link; receiver accepts once.
 * Server autonomously relays signed WebRTC answer; no second share/paste step.
 * This script never creates a call on page load, never automatically captures
 * camera/microphone, and never claims a connected friend without RTC evidence.
 */
(() => {
  "use strict";
  const $=id=>document.getElementById(id);
  const choices=Array.from(document.querySelectorAll("[data-modern-select]"));
  const status=$("ezeroOneScanStatus");
  const qrBox=$("ezeroOneQrBox"), qrTarget=$("ezeroOneQr");
  const copyBtn=$("ezeroOneCopyInvite");
  const scanner=$("ezeroOneScannerVideo");
  const stopBtn=$("ezeroOneStopScan");
  let link="",stream=null,scanTimer=null,scanSerial=0,callIntent=null;
  const words={
    ur:{ready:"✓ مختصر دعوت تیار ہے۔ دوست QR اسکین کرے یا لنک کھولے؛ جواب خود واپس آئے گا۔",
      copied:"✓ صرف عارضی دعوتی لنک کاپی ہوا۔ اسے قابلِ اعتماد دوست کو بھیجیں۔",
      copyFail:"لنک کاپی نہیں ہوا؛ «دعوت شیئر کریں» دبائیں۔",
      invalid:"یہ E-ZERO کال دعوت کا صحیح QR نہیں۔",oldPage:"یہ دوسرے ورژن کا QR ہے۔ دونوں موبائلوں میں ایک ہی نیا E-ZERO Secure App ٹیسٹ لنک کھولیں اور نیا کال QR بنائیں۔",identityOnly:"یہ شناختی QR ہے، کال کی دعوت نہیں۔ پہلے فون پر 📞 یا 📹 دبائیں اور اس کا «دوست یہ QR اسکین کرے» والا QR دکھائیں۔",identityVerified:"✓ مستقل QR اور SHA-256 فنگرپرنٹ درست ہیں۔ دوست محفوظ کرنے کے لیے نام درج کریں۔",unsupported:"اس براؤزر میں لائیو کیمرہ دستیاب نہیں؛ اسی خانے میں «تصویر سے QR پڑھیں» استعمال کریں یا Chrome میں کھولیں۔",cameraDenied:"کیمرے کی اجازت بند ہے۔ Chrome میں اجازت دیں یا تصویر سے QR پڑھیں۔",cameraBusy:"کیمرہ مصروف ہے یا اس فون میں دستیاب نہیں؛ QR کی تصویر منتخب کریں۔",imageChoose:"🖼️ تصویر / گیلری سے QR پڑھیں",imageInvalid:"درست QR تصویر منتخب کریں (8 MB سے کم)۔",imageNoQr:"اس تصویر میں QR نہیں پڑھا جا سکا؛ واضح تصویر یا دعوتی لنک استعمال کریں۔",sameVersion:"↗ یہی ٹیسٹ ورژن دوسرے فون پر شیئر کریں",
      scanning:"📷 کیمرہ فعال ہے؛ دوست کی E-ZERO کال QR سامنے رکھیں۔",stopped:"کیمرہ بند ہے۔",
      failure:"QR اسکین ناکام؛ لنک کھولنے کا طریقہ استعمال کریں۔",timeout:"20 سیکنڈ میں QR نہیں ملا؛ کیمرہ بند ہے۔",
      starting:"کال شروع کرنے کی درخواست۔ مائیک/کیمرے کی اجازت آپ سے مانگی جائے گی۔",
      qrFail:"کال کی دعوت بن گئی مگر QR تصویر نہیں بن سکی۔ «دعوت شیئر کریں» یا «مختصر لنک کاپی کریں» استعمال کریں۔",
      inviteFail:"کال QR نہیں بنا۔ دوبارہ 📞 آڈیو کال دبائیں؛ خرابی برقرار ہو تو رابطہ سرور چیک کریں۔"},
    en:{ready:"✓ One short invite ready. Your friend scans QR or opens link; the answer returns automatically.",preview:"QR generated; signaling server verification is pending. Scanning now will not connect the call.",offline:"QR is visible, but the signaling server is unavailable. Do not share it yet.",
      copied:"✓ Invitation link copied. Share only with someone you trust.",
      copyFail:"Cannot copy link; tap Share Invitation.",invalid:"This is not a valid E-ZERO call invitation QR.",oldPage:"This QR belongs to a different version. Open the same new E-ZERO Secure App test link on both phones and create a fresh call QR.",identityOnly:"This QR verifies identity only. On the first phone tap Audio or Video, then scan the call invitation QR.",identityVerified:"✓ Permanent QR and SHA-256 fingerprint verified. Enter a name to save this friend.",
      unsupported:"Live camera unavailable here. Use Scan QR from image in this tile, or open in Chrome.",cameraDenied:"Camera permission denied. Allow it in Chrome or choose a QR image.",cameraBusy:"Camera unavailable or busy; select a QR image.",imageChoose:"🖼️ Scan QR from image",imageInvalid:"Choose an image smaller than 8 MB.",imageNoQr:"No readable QR found. Try a clearer image or invite link.",sameVersion:"↗ Share this test version to the other phone",scanning:"📷 Camera ready; scan friend's call QR.",
      stopped:"Camera off.",failure:"QR failed. Open the invitation link instead.",timeout:"No QR in 20 seconds; camera stopped.",
      starting:"Calling: camera/microphone permission will be requested.",
      qrFail:"Invite is ready but the QR image failed. Use Share Invitation or Copy Link.",
      inviteFail:"Call QR not created. Tap Audio again; check signaling if this persists."},
    ar:{ready:"✓ الدعوة المختصرة جاهزة؛ يفتحها الصديق ويعود الرد تلقائياً.",preview:"تم إنشاء QR، لكن التحقق من خادم الاتصال لم يكتمل. المسح الآن لن يوصل المكالمة.",offline:"رمز QR ظاهر لكن خادم الاتصال غير متاح؛ لا تشاركه الآن.",
      copied:"✓ نُسخ الرابط المؤقت. شاركه مع شخص موثوق فقط.",copyFail:"تعذر النسخ؛ اضغط مشاركة الدعوة.",
      invalid:"هذا ليس رمز QR صالحاً لدعوة مكالمة E-ZERO.",oldPage:"هذا QR لنسخة مختلفة. افتح رابط اختبار E-ZERO Secure App الجديد على الهاتفين ثم أنشئ رمز مكالمة جديداً.",identityOnly:"هذا رمز هوية فقط. اضغط مكالمة صوتية أو فيديو في الهاتف الأول وامسح رمز دعوة الاتصال.",identityVerified:"✓ تم التحقق من QR الدائم وبصمة SHA-256. أدخل اسماً لحفظ الصديق.",unsupported:"الكاميرا غير متاحة في هذا المتصفح؛ اختر صورة QR أو افتح في Chrome.",cameraDenied:"إذن الكاميرا مرفوض؛ اسمح به أو اختر الصورة.",cameraBusy:"الكاميرا مشغولة؛ اختر صورة QR.",imageChoose:"🖼️ قراءة QR من صورة",imageInvalid:"اختر صورة أصغر من 8 ميغابايت.",imageNoQr:"لم يتم العثور على QR واضح. حاول بصورة أخرى.",sameVersion:"↗ مشاركة هذا الإصدار للهاتف الآخر",
      scanning:"📷 الكاميرا تعمل. امسح رمز دعوة صديقك.",stopped:"تم إيقاف الكاميرا.",
      failure:"فشل المسح؛ افتح الرابط مباشرة.",timeout:"لم يُعثر على QR خلال 20 ثانية.",
      starting:"بدء المكالمة؛ سيطلب المتصفح إذن الميكروفون أو الكاميرا.",
      qrFail:"الدعوة جاهزة لكن صورة QR لم تظهر. استخدم المشاركة أو نسخ الرابط.",
      inviteFail:"لم يُنشأ QR للمكالمة. اضغط صوت مرة أخرى وتحقق من الخادم."}
  };
  const t=k=>(words[document.documentElement.lang]||words.ur)[k];
  function info(k,error=false){
    if(status){status.textContent=t(k);status.dataset.kind=error?"error":"info";}
  }
  function stopScan(){
    ++scanSerial;
    if(scanTimer!==null){clearTimeout(scanTimer);scanTimer=null;}
    if(stream){stream.getTracks().forEach(track=>track.stop());stream=null;}
    if(scanner){scanner.pause();scanner.srcObject=null;scanner.hidden=true;}
    if(stopBtn)stopBtn.hidden=true;
    const start=$("ezeroOneScanInvite");if(start)start.disabled=false;
  }
  function safeInvite(value){
    let url;
    try{url=new URL(value);}catch(_){return false;}
    const validOrigin=url.origin===location.origin;
    const validPage=url.pathname.endsWith("/ezero_trusted_friends_staging_20261106.html");
    return validOrigin&&validPage&&/^#room=[A-Za-z0-9_-]{32}\.[A-Za-z0-9_-]{43}$/.test(url.hash);
  }
  function scannedQrError(value){
    if(value.startsWith("EZERO1."))return "identityOnly";
    try{
      const url=new URL(value);
      if(url.protocol==="https:"&&
        url.pathname.endsWith("/ezero_trusted_friends_staging_20261106.html")&&
        url.origin!==location.origin)return "oldPage";
    }catch(_){}
    return "invalid";
  }
  // A call button initiates a real connection attempt, not a sticky choice.
  // Legacy JS changes its presentation first; we clear the selected state
  // unless a genuine authenticated WebRTC channel becomes connected.
  function resetSelection(){
    for(const button of choices)button.setAttribute("aria-pressed","false");
  }
  resetSelection();
  for(const button of choices){
    if(!["audio","video"].includes(button.dataset.modernSelect))continue;
    button.addEventListener("click",()=>{
      callIntent=button.dataset.modernSelect;
      const modeRadio=document.querySelector('input[name="mode"][value="'+callIntent+'"]');
      if(modeRadio){modeRadio.checked=true;modeRadio.dispatchEvent(new Event("change",{bubbles:true}));}
      resetSelection();
      const auto=$("ezeroAutoPilot");
      if(auto?.hidden===false && $("ezeroAutoIncoming").hidden &&
         $("ezeroAutoStart") && !$("ezeroAutoStart").disabled){
        info("starting");
        $("ezeroAutoStart").click();
        // No automatic page jump: this call's status/QR is rendered by the tapped control.
      }
    });
  }
  function updateConnected(){
    const connected=window.EZERO_PEER_PROFILE_TRANSPORT?.connected()===true;
    resetSelection();
    if(connected && callIntent){
      const button=choices.find(x=>x.dataset.modernSelect===callIntent);
      button?.setAttribute("aria-pressed","true");
    }
  }
  document.addEventListener("ezero:channel-state",updateConnected);
  document.addEventListener("ezero:call-status",e=>{
    if(e.detail?.stage==="idle"||["iceNoRoute","signalInvalid","micDenied","failed"].includes(e.detail?.stage)){
      if(e.detail.stage==="idle")callIntent=null;
      resetSelection();
    }else if(e.detail?.stage==="connected")updateConnected();
  });
  // Reset stale QR only when a genuinely fresh one-shot call begins.
  document.addEventListener("ezero:auto-call-starting",()=>{
    link="";copyBtn.disabled=true;qrBox.hidden=true;qrTarget.replaceChildren();
    info("starting");
  });
  function renderInviteQr(candidate,ready){
    if(typeof candidate!=="string"||!safeInvite(candidate)){info("inviteFail",true);return;}
    link=candidate;
    // A pending QR is visible for diagnosis, but cannot be copied/shared until
    // the signaling socket and signed SDP offer are both ready.
    if(ready&&window.EZERO_TRUSTED_SAVED_CALL?.isPending?.()===true){
      qrBox.hidden=true;copyBtn.disabled=true;qrTarget.replaceChildren();
      $("ezeroAutoShare").disabled=true;return;
    }
    qrBox.hidden=false;copyBtn.disabled=!ready;qrTarget.replaceChildren();
    let rendered=false;
    if(typeof window.qrcode==="function"){
      try{
        const qr=window.qrcode(0,"M");qr.addData(link);qr.make();
        qrTarget.innerHTML=qr.createSvgTag(6,24);
        const svg=qrTarget.querySelector("svg");
        if(svg){svg.setAttribute("aria-label","E-ZERO single-request call invite");
          svg.setAttribute("shape-rendering","crispEdges");rendered=true;}
      }catch(_){/* Report failure honestly. */}
    }
    if(!rendered){qrTarget.replaceChildren();qrTarget.textContent=t("qrFail");info("qrFail",true);return;}
    info(ready?"ready":"preview");
  }
  document.addEventListener("ezero:auto-invite-preview",e=>renderInviteQr(e.detail?.link,false));
  document.addEventListener("ezero:auto-invite-ready",e=>renderInviteQr(e.detail?.link,true));
  document.addEventListener("ezero:auto-signal-error",()=>{
    if(!qrBox.hidden&&link)info("offline",true);
  });
  copyBtn?.addEventListener("click",async()=>{
    if(!link)return;
    try{await navigator.clipboard.writeText(link);info("copied");}
    catch(_){info("copyFail",true);}
  });
  function hasIncoming(){
    const incoming=$("ezeroAutoIncoming");
    return incoming&&!incoming.hidden;
  }
  const incomingShell=$("ezeroOneIncomingShell"),progress=$("ezeroOneCallProgress");
  const messages={
    ur:{connecting:"درخواست قبول کر لی گئی؛ دونوں فونوں کا محفوظ رابطہ قائم کیا جا رہا ہے…",
        connected:"✓ دونوں فونوں کا حقیقی WebRTC کنکشن قائم ہوگیا۔",
        failed:"رابطہ مکمل نہیں ہوا۔ دونوں فونوں کی انٹرنیٹ اور STUN/TURN حالت چیک کریں۔",
        rejected:"درخواست مسترد ہو گئی۔ کال شروع نہیں ہوئی۔"},
    en:{connecting:"Request accepted; establishing the secure connection on both phones…",
        connected:"✓ Both phones are connected over WebRTC.",
        failed:"Connection not established. Check the two phones and STUN/TURN.",
        rejected:"Request declined. No call started."},
    ar:{connecting:"تم قبول الطلب؛ جارٍ توصيل الهاتفين بأمان…",
        connected:"✓ تم اتصال WebRTC الحقيقي بين الهاتفين.",
        failed:"تعذر الاتصال. تحقق من الإنترنت وخوادم STUN/TURN.",
        rejected:"رُفض الطلب؛ لم تبدأ مكالمة."}
  };
  const msg=k=>(messages[document.documentElement.lang]||messages.ur)[k];
  function showProgress(key){
    if(!progress)return;
    progress.hidden=false;
    progress.textContent=msg(key);
    progress.dataset.state=key;
  }
  function jumpIncoming(){
    if(!hasIncoming())return;
    incomingShell.hidden=false;
    // A trusted-inbox invite may be opened in-place without changing the
    // page URL. Prefer the mode from the validated invite, not stale location.search.
    const selectedMode=window.EZERO_SELECTED_CALL_MODE;
    const queryMode=new URLSearchParams(location.search).get("mode");
    const type=selectedMode==="video"||(!selectedMode&&queryMode==="video")?"video":"audio";
    $("ezeroOneIncomingHeading").textContent=type==="video"?
      "📹 آنے والی ویڈیو کال — قبول کریں؟":"📞 آنے والی آڈیو کال — قبول کریں؟";
    // Incoming Accept/Decline remain next to the on-screen Scan action.
  }
  document.addEventListener("ezero:auto-incoming-open",jumpIncoming);
  jumpIncoming();
  // Keep both Android phones on the unified green page after a language
  // switch; only the Back control returns to E-ZERO's parent website.
  function unifyNavigation(){
    const back=$("modernBack"),qr=$("modernQrLink");
    if(back){back.href="./index.html";back.textContent="↩ E-ZERO مرکزی ویب سائٹ";}
    if(qr)qr.href="./ezero_trusted_friends_staging_20261106.html";
  }
  unifyNavigation();
  $("language")?.addEventListener("change",unifyNavigation);
  // Accept/reject is a single user action. The answer travels on WebSocket,
  // never through an extra copied invite or a second acceptance tap.
  $("ezeroAutoAccept")?.addEventListener("click",()=>{
    incomingShell.hidden=true;
    showProgress("connecting");
    // A connection result must remain where the user pressed Accept.
  });
  $("ezeroAutoDecline")?.addEventListener("click",()=>{
    incomingShell.hidden=true;
    showProgress("rejected");
  });
  function showPeerResult(){
    if(window.EZERO_PEER_PROFILE_TRANSPORT?.connected()===true)
      showProgress("connected");
  }
  document.addEventListener("ezero:channel-state",showPeerResult);
  document.addEventListener("ezero:call-status",e=>{
    const stage=e.detail?.stage;
    if(stage==="connected")showPeerResult();
    else if(["iceNoRoute","signalInvalid","micDenied","fingerprintMismatch","failed"].includes(stage))
      showProgress("failed");
  });
  // Self-hosted jsQR is bundled in staging. Browser-native BarcodeDetector is
  // an optional fast path, NOT required for Android WebViews or other browsers.
  // Decoding is entirely local; signed-invite origin and room validation remain
  // unchanged and the other phone still must explicitly approve.
  const scannerSlot=$("ezeroFrontScannerSlot")||$("ezeroOneJoinPanel");
  const fileButton=document.createElement("button");
  fileButton.type="button";fileButton.id="ezeroOneImageScan";
  fileButton.className="secondary ezero-qr-image-scan";
  const fileInput=document.createElement("input");
  fileInput.id="ezeroOneImageScanInput";fileInput.type="file";
  fileInput.accept="image/*";fileInput.hidden=true;
  fileInput.setAttribute("aria-label","Choose a QR image from gallery");
  const sameVersion=document.createElement("button");
  sameVersion.type="button";sameVersion.id="ezeroOneSameVersion";
  sameVersion.className="secondary ezero-qr-same-version";
  sameVersion.hidden=false;
  const refreshScannerLabels=()=>{
    fileButton.textContent=t("imageChoose");
    sameVersion.textContent=t("sameVersion");
  };
  refreshScannerLabels();
  $("language")?.addEventListener("change",refreshScannerLabels);
  scannerSlot?.append(fileButton,fileInput,sameVersion);
  fileButton.addEventListener("click",()=>fileInput.click());
  sameVersion.addEventListener("click",async()=>{
    // Share only the public app URL, NEVER a private QR room token.
    const target=new URL("./ezero_trusted_friends_staging_20261106.html",location.href);
    const stage=document.querySelector(".ezero-stage-banner")?.textContent||"";
    const build=/SHA:\s*([a-f0-9]{12})/i.exec(stage)?.[1];
    if(build)target.searchParams.set("stageBuild",build);
    const url=target.href; // no private room token or contact fingerprint
    try{
      if(navigator.share)await navigator.share({title:"E-ZERO Secure App TEST",url});
      else if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(url);
      else throw Error("NO_SHARE");
    }catch(_){info("unsupported",true);}
  });
  const canvas=document.createElement("canvas");
  const ctx=canvas.getContext("2d",{willReadFrequently:true});
  let detector=null, detectorReady=false;
  async function nativeDetector(){
    if(detectorReady)return detector;
    detectorReady=true;
    if(typeof window.BarcodeDetector!=="function")return null;
    try{
      if(typeof BarcodeDetector.getSupportedFormats==="function"){
        const formats=await BarcodeDetector.getSupportedFormats();
        if(!formats.includes("qr_code"))return null;
      }
      detector=new BarcodeDetector({formats:["qr_code"]});
    }catch(_){detector=null;}
    return detector;
  }
  function qrFromCanvas(element,limit=1100){
    if(!ctx||typeof window.jsQR!=="function")return "";
    const width=element.videoWidth||element.naturalWidth||element.width||0;
    const height=element.videoHeight||element.naturalHeight||element.height||0;
    if(width<2||height<2)return "";
    const scale=Math.min(1,limit/Math.max(width,height));
    const w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
    canvas.width=w;canvas.height=h;
    // Imported PNG/SVG QR may be transparent. Composite onto WHITE before
    // decoding so alpha-zero pixels do not become false black QR modules.
    ctx.fillStyle="#ffffff";
    ctx.fillRect(0,0,w,h);
    ctx.drawImage(element,0,0,w,h);
    const data=ctx.getImageData(0,0,w,h);
    return window.jsQR(data.data,w,h,{inversionAttempts:"attemptBoth"})?.data||"";
  }
  async function decodeQr(element){
    const native=await nativeDetector();
    if(native){
      try{
        const results=await native.detect(element);
        if(results?.[0]?.rawValue)return results[0].rawValue;
      }catch(_){detector=null;}
    }
    return qrFromCanvas(element);
  }
  async function handleScanResult(raw){
    const candidate=String(raw||"").trim();
    if(candidate.startsWith("EZERO2.")){
      stopScan();
      try{
        const verified=await window.EZERO_PERMANENT_IDENTITY_QR?.verifyToken?.(candidate);
        if(!verified?.verified||verified.permanent!==true)throw Error("BAD_PERMANENT_IDENTITY");
        document.dispatchEvent(new CustomEvent("ezero:friend-verification",{detail:{
          ok:true,signed:true,permanent:true,source:"permanent-qr",
          token:candidate,fingerprint:verified.fingerprint
        }}));
        info("identityVerified",false);
      }catch(_){
        document.dispatchEvent(new CustomEvent("ezero:friend-verification",{detail:{
          ok:false,signed:false,permanent:true,source:"permanent-qr"
        }}));
        info("identityOnly",true);
      }
      return;
    }
    if(safeInvite(candidate)){
      stopScan();
      location.assign(candidate); // Opens visible request; never auto-accepts.
    }else{
      stopScan();
      const reason=scannedQrError(candidate);
      sameVersion.hidden=false;
      info(reason,true);
    }
  }
  fileInput.addEventListener("change",async()=>{
    fileInput.dataset.scanPhase="selected";
    const file=fileInput.files?.[0];fileInput.value="";
    if(!file)return;
    if(!file.type.startsWith("image/")||file.size>8*1024*1024){
      info("imageInvalid",true);return;
    }
    stopScan();
    // Respect img-src 'self' data: CSP. Blob URLs for images are blocked by
    // our strong policy; FileReader's local data URL does not leave the phone.
    const img=new Image();
    try{
      fileInput.dataset.scanPhase="reading";
      const dataUrl=await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(String(reader.result||""));
        reader.onerror=()=>reject(Error("BAD_IMAGE_FILE"));
        reader.readAsDataURL(file);
      });
      fileInput.dataset.scanPhase="loaded-bytes";
      await new Promise((resolve,reject)=>{
        img.onload=resolve;img.onerror=()=>reject(Error("BAD_IMAGE"));
        img.src=dataUrl;
      });
      // Maximum decoded canvas size bounds memory use on low-end phones.
      fileInput.dataset.scanPhase="decoding";
      const raw=await decodeQr(img);
      fileInput.dataset.scanPhase=raw?"found":"unreadable";
      if(raw)handleScanResult(raw);
      else info("imageNoQr",true);
    }catch(_){
      fileInput.dataset.scanPhase="failed";
      info("imageNoQr",true);
    }
  });
  async function scan(){
    const start=$("ezeroOneScanInvite");
    sameVersion.hidden=false;
    if(!navigator.mediaDevices?.getUserMedia){
      info("unsupported",true);return;
    }
    stopScan();
    const serial=scanSerial;
    start.disabled=true;
    try{
      const media=await navigator.mediaDevices.getUserMedia({
        video:{facingMode:{ideal:"environment"}},audio:false
      });
      if(serial!==scanSerial||document.hidden){
        media.getTracks().forEach(x=>x.stop());return;
      }
      stream=media;scanner.srcObject=media;scanner.hidden=false;
      await scanner.play();
      stopBtn.hidden=false;info("scanning");
      let failures=0;
      const expires=Date.now()+45000;
      async function frame(){
        if(serial!==scanSerial||!stream)return;
        if(Date.now()>expires){stopScan();info("timeout",true);return;}
        try{
          const raw=await decodeQr(scanner);
          if(serial!==scanSerial||!stream)return;
          if(raw){handleScanResult(raw);return;}
          failures=0;
        }catch(_){
          if(++failures>=5){stopScan();info("failure",true);return;}
        }
        scanTimer=setTimeout(frame,420);
      }
      scanTimer=setTimeout(frame,250);
    }catch(error){
      if(serial===scanSerial){
        stopScan();
        info(error?.name==="NotAllowedError"||error?.name==="SecurityError"?
          "cameraDenied":error?.name==="NotFoundError"||error?.name==="NotReadableError"?
          "cameraBusy":"failure",true);
      }
    }
  }
  // Decode a QR screenshot locally; never upload the photo or auto-accept.
  const galleryBtn=$("ezeroOneGalleryInvite"),galleryInput=$("ezeroOneGalleryFile");
  galleryBtn?.addEventListener("click",()=>galleryInput?.click());
  galleryInput?.addEventListener("change",async()=>{
    const file=galleryInput.files?.[0];galleryInput.value="";
    if(!file)return;
    if(!file.type.startsWith("image/")||file.size>8*1024*1024){info("invalid",true);return;}
    galleryBtn.disabled=true;
    let bitmap;
    try{
      bitmap=await createImageBitmap(file);
      const max=1600,scale=Math.min(1,max/Math.max(bitmap.width,bitmap.height));
      const canvas=document.createElement("canvas");
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));
      canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      const ctx=canvas.getContext("2d",{willReadFrequently:true});
      if(!ctx)throw Error("Canvas unavailable");
      ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
      let raw="";
      if(typeof BarcodeDetector==="function"){
        try{const results=await new BarcodeDetector({formats:["qr_code"]}).detect(canvas);raw=results?.[0]?.rawValue||"";}catch(_){}
      }
      if(!raw&&typeof window.jsQR==="function"){
        const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
        raw=window.jsQR(pixels.data,pixels.width,pixels.height,{inversionAttempts:"attemptBoth"})?.data||"";
      }
      if(!raw){info("failure",true);return;}
      if(!safeInvite(raw)){info(raw.startsWith("EZERO1.")?"identityOnly":"invalid",true);return;}
      // Same-origin, signed temporary call invite only. Acceptance remains explicit.
      location.assign(raw);
    }catch(_){info("failure",true);}
    finally{bitmap?.close?.();galleryBtn.disabled=false;}
  });
  $("ezeroOneScanInvite")?.addEventListener("click",scan);
  stopBtn?.addEventListener("click",()=>{stopScan();info("stopped");});
  document.addEventListener("visibilitychange",()=>{if(document.hidden)stopScan();});
  window.addEventListener("pagehide",stopScan);
  $("modernHangup")?.addEventListener("click",()=>{
    resetSelection();callIntent=null;link="";copyBtn.disabled=true;
    qrBox.hidden=true;qrTarget.replaceChildren();
  });
})();
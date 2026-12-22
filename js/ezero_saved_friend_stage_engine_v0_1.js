/*
 * E-ZERO Secure Connect v0.1 — real peer-to-peer WebRTC lab.
 * NO account backend, no automatic friend discovery, no billing, no recording.
 * Explicit camera/microphone consent, manual SDP signaling, signed ephemeral identity.
 * This is NOT a security-audited production messenger.
 */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const te = new TextEncoder();
  const langs = {
    ur: {
      idle:"ابھی کوئی کال شروع نہیں ہوئی۔", connected:"WebRTC کنکشن قائم ہوا؛ دوست کی شناخت خود تصدیق کریں۔",
      waiting:"دوسرے فون کے جواب کا انتظار؛ اپنا کوڈ بھیجیں۔", connecting:"دوسرے فون سے رابطہ قائم ہو رہا ہے…",
      offline:"رابطہ ٹوٹ گیا یا ناکام ہوا؛ کال بند کرکے دوبارہ آزمائیں۔",
      micDenied:"کیمرہ یا مائک کی اجازت نہیں ملی، یا یہ دستیاب نہیں۔",videoTrackMissing:"ویڈیو ٹریک دستیاب نہیں؛ ویڈیو کال آڈیو میں تبدیل نہیں کی گئی۔",
      signalInvalid:"کوڈ غلط، پرانا یا بغیر تصدیق شدہ ہے؛ کنکشن قائم نہیں ہوا۔",
      needCode:"مکمل دعوت یا جواب کوڈ پیسٹ کریں۔", needConnected:"پہلے دو فون آپس میں جوڑیں۔",
      copied:"کوڈ کاپی ہوگیا۔",shareUnavailable:"شیئرنگ دستیاب نہیں؛ براہِ کرم کوڈ کاپی کریں۔",
      scanUnavailable:"اس براؤزر میں QR کیمرہ اسکین نہیں چل سکتا؛ کوڈ پیسٹ کریں۔",
      scanActive:"اسکینر فعال ہے؛ E-ZERO کا ایک QR کیمرے کے سامنے رکھیں۔",
      scanStopped:"کیمرہ اسکینر بند کردیا گیا۔", identityNotAccount:"یہ عارضی دستخط شدہ شناخت ہے؛ مستقل اکاؤنٹ یا اصل انسان کی شناخت کی تصدیق نہیں۔",
      verifiedSelf:"ڈیجیٹل دستخط درست ہے؛ انسان کی شناخت الگ سے تصدیق کریں۔",
      identityMismatch:"کال کی شناخت اسکین کردہ QR/کوڈ سے مختلف ہے؛ کنکشن بند کردیا گیا۔",
      confirmPeer:"دوسرے فون کا خود دستخط شدہ کوڈ ملا ہے؛ SHA-256 فنگرپرنٹ الگ سے ملائیں۔",
      arrived:"عارضی پیغام ملا ہے؛ ایک بار کھولنے کے لیے بٹن دبائیں۔",
      opened:"اس فون پر پیغام کھولا گیا؛ یہ انسان کے پڑھنے کا ثبوت نہیں۔",
      expired:"عارضی پیغام ختم کردیا گیا۔",
      sent:"پیغام encrypted DataChannel میں بھیجا گیا؛ انسان کے پڑھنے کا ثبوت نہیں۔",
      notConnected:"میسج کے لیے دونوں فونوں کا کنکشن ضروری ہے۔",
      easyTitle:"دوست سے رابطہ — صرف دو طریقے",
      easyExplain:"نزدیک ہوں تو QR اسکین کریں۔ دور ہوں تو شناختی کوڈ میسج میں بھیج کر پیسٹ کریں۔",
      nearby:"📷 نزدیک · QR اسکین",
      remote:"📩 دور · کاپی / پیسٹ",
      easyTrust:"SHA-256 ڈیجیٹل شناخت کی تصدیق کرتا ہے، انسان کی شناخت یا خودکار کال نہیں۔ حقیقی کال کے لیے ایک دعوت اور جواب بھی درکار ہے۔",
      nearbyHint:"میرا QR دوست کو دکھائیں، پھر اس کا QR اسکین کریں۔",
      remoteHint:"میرا کوڈ کاپی یا میسج کریں؛ دوست کا موصولہ کوڈ پیسٹ کرکے تصدیق کریں۔",
      qrOnly:"QR میں نجی چابی نہیں ہے؛ یہ عارضی شناخت کا دستخط شدہ کوڈ ہے۔",
      shareIdentity:"↗ شناختی کوڈ میسج کریں",
      showMyCode:"میرا کوڈ دیکھیں (اختیاری)",
      nearCopy:"📋 اسکین نہ ہو تو کوڈ کاپی کریں",
      pasteFriend:"📋 آیا ہوا میسج پیسٹ کریں",
      callSetupSummary:"📞 شناخت ملنے کے بعد کال آزمائیں",
      callSetupTruth:"ابھی سرور نہیں؛ دو فونوں کو جوڑنے کے لیے دعوت اور جواب شیئر کرنا ضروری ہے۔",
      guidedTitle:"دعوت میسج کریں یا آیا ہوا جواب پیسٹ کریں",
      guidedHelp:"فون A دعوت بھیجے؛ فون B اسے پیسٹ کرے، جواب واپس بھیجے؛ فون A جواب پیسٹ کرے۔ بٹن خود دعوت یا جواب پہچانے گا۔",
      guidedOffer:"📩 کال کی دعوت تیار کریں",
      guidedShare:"↗ دعوت/جواب میسج کریں",
      guidedCopy:"📋 دعوت/جواب کاپی کریں",
      guidedIncoming:"دوسرے فون سے آیا ہوا میسج یہاں پیسٹ کریں",
      guidedContinue:"✓ میسج پیسٹ کرکے جاری رکھیں",
      guidedWaiting:"دعوت تیار کریں یا دوسرے فون کا میسج پیسٹ کریں۔",
      expertSummary:"تفصیلی تکنیکی کوڈ (ضرورت نہیں)",guidedPrivacy:"دعوت/جواب میں آپ کے IP یا نیٹ ورک کی معلومات ہوسکتی ہیں؛ صرف قابلِ اعتماد دوست کو شیئر کریں۔",
      diagStart:"QR شناخت مکمل ہونے سے کال نہیں ملتی۔ فون A دعوت بھیجے اور فون B جواب واپس بھیجے۔",
      offerReady:"دعوت تیار ہے؛ اسے دوسرے فون کو میسج کریں، پھر اس کا جواب یہاں پیسٹ کریں۔",
      answerReady:"جواب تیار ہے؛ اسے پہلے فون کو واپس میسج کریں۔",
      iceChecking:"دعوت اور جواب مل گئے؛ دونوں فونوں کے نیٹ ورک کے راستے چیک ہو رہے ہیں۔",
      iceNoRoute:"NETWORK_NO_ROUTE — اس بار کوئی قابلِ استعمال نیٹ ورک راستہ نہیں ملا۔ پہلے دونوں فون ایک ہی Wi-Fi پر آزمائیں۔ مختلف موبائل نیٹ ورکس کے لیے TURN ریلے درکار ہوسکتا ہے؛ وہ ابھی فعال نہیں۔",
      missingOffer:"پہلے فون A پر دعوت بنائیں؛ جواب اسی فون پر لگایا جاسکتا ہے جس نے دعوت بنائی۔",
      fingerprintMismatch:"دوست کا SHA-256 فنگرپرنٹ مختلف ہے؛ حفاظتی وجہ سے رابطہ نہیں ہوا۔",
      qrInstruction:"QR اسکین کریں؛ نتیجہ اور اگلا قدم یہاں نظر آئے گا۔",
      qrScannedOk:"✓ QR کامیابی سے اسکین ہوگیا؛ دستخط شدہ SHA-256 شناخت درست ہے۔ دوست کا نام لکھ کر محفوظ کرسکتے ہیں۔",
      qrVerified:"✓ دستخط شدہ شناخت درست ہے۔ دوست کا نام لکھ کر محفوظ کریں۔ یہ انسان کی ذاتی شناخت کی ضمانت نہیں۔",
      fingerprintOnly:"SHA-256 فنگرپرنٹ درج ہوا، لیکن QR کا ڈیجیٹل دستخط تصدیق نہیں ہوا۔ اسے ابھی تصدیق شدہ دوست کے طور پر محفوظ نہیں کیا جاسکتا۔",
      qrInvalid:"یہ کوڈ درست نہیں۔ E-ZERO کا مکمل دستخط شدہ QR یا شناختی میسج دوبارہ حاصل کریں۔",
      qrExpired:"اس QR کی مدت ختم ہوگئی ہے؛ دوست سے نیا QR بنوائیں، پھر دوبارہ اسکین کریں۔",
      qrSignatureBad:"QR کا ڈیجیٹل دستخط درست نہیں؛ حفاظت کے لیے شناخت مسترد کردی گئی۔",
      qrMismatch:"QR میں SHA-256 فنگرپرنٹ اور عوامی چابی نہیں ملتے؛ شناخت مسترد ہوگئی۔",
      qrSelf:"یہ آپ کے اپنے فون کی شناخت ہے؛ اسے دوست کے طور پر شامل نہیں کیا جاسکتا۔",
      qrUnsupported:"یہ براؤزر QR کیمرہ اسکین کو سپورٹ نہیں کرتا؛ دوسرے فون سے شناختی کوڈ کاپی یا شیئر کروائیں۔",
      qrNotFound:"20 سیکنڈ میں کوئی QR نظر نہیں آیا۔ کیمرہ قریب کریں، روشنی بڑھائیں یا کاپی/پیسٹ استعمال کریں۔",
      qrWrongType:"کیمرے نے QR پڑھ لیا، مگر یہ E-ZERO کا شناختی کوڈ نہیں۔ درست QR دکھائیں۔",
      qrDecodeFailed:"کیمرے سے بار بار QR پڑھنے میں خرابی آئی۔ کیمرہ بند ہوگیا؛ دوبارہ آزمائیں یا کوڈ پیسٹ کریں۔",
      qrCameraDenied:"کیمرے کی اجازت نہیں ملی۔ براؤزر میں Camera اجازت دیں یا کاپی/پیسٹ استعمال کریں۔",
      qrCameraMissing:"اس فون پر قابلِ استعمال کیمرہ نہیں ملا۔ کوڈ کاپی/پیسٹ کریں۔",
      qrCameraBusy:"کیمرہ کسی دوسری ایپ میں مصروف ہے۔ وہ ایپ بند کرکے دوبارہ آزمائیں۔",
      qrCameraFailure:"کیمرہ شروع نہ ہوسکا۔ وجہ یقینی نہیں؛ دوبارہ کوشش کریں یا کاپی/پیسٹ کریں۔"
    },
    en: {
      back:"↩ Back", language:"Language", welcome:"Welcome — test a real 1:1 call", intro:"A two-browser trial of real voice, video, and one-view messages.",
      free:"No charge",ads:"No advertising",consent:"Mic/camera only with permission",labWarning:"Experimental two-phone connection: QR verifies a digital key, but calls still require sharing one invite and one answer by message. No permanent friend directory or automatic incoming calls yet.",
      policyButton:"🔒 Clear privacy policy",closeEverything:"✕ Hang up and clear temporary content",step1:"Choose call type and network",
      audioCall:"📞 Voice call",videoCall:"📹 Video call",stunConsent:"Optional public STUN server — it may see IP/network metadata. Without a TURN relay, some calls will not connect.",
      quality:"Video quality",autoQuality:"Auto · Network hint",saverQuality:"Data Saver · 360p",hdQuality:"HD · 720p",fullQuality:"Full HD · prefer 1080p",
      step2:"Phone A makes an offer; Phone B answers",step2Help:"Phone A: create an offer and send the entire code to Phone B. Phone B: paste it and accept. Send the answer back to Phone A. Phone A: paste it to finish connecting.",
      makeOffer:"1 · Create offer (Phone A)",acceptOffer:"2 · Accept offer (Phone B)",applyAnswer:"3 · Apply answer (Phone A)",receivedCode:"Offer/answer received from other phone",
      yourCode:"Your offer/answer — send to other phone",copy:"📋 Copy code",share:"↗ Share code",codeWarning:"Signaling includes network/IP details. Share only with a trusted person. This is not a permanent account ID or automatic friend QR.",
      idle:"No call has started.",liveCall:"Live call",myMedia:"My camera",peerMedia:"Friend's voice / video",playRemote:"🔊 Play incoming audio",mute:"🎙️ Mute microphone",cameraOff:"📷 Turn camera off",hangup:"📴 Hang up",
      callTruth:"Only a WebRTC Connected state confirms a network path. The device shows its own mic/camera permission indicator. No call recording.",
      oneView:"One-view message",messageHelp:"Send only through the direct DataChannel while connected. No server chat archive. After the first view, it expires within five minutes. Export is available only if the sender explicitly opts in; it remains optional for the receiver.",
      compose:"Write a message",send:"Send private message",notConnected:"Connect two phones before sending.",privatePending:"A temporary message has arrived.",viewOnce:"Open once",
      nextPhase:"Future phases: persistent accounts, QR friends, groups",nextHelp:"Persistent identity, registered SHA-256 QR friends, automatic signaling, voice notes, private groups and TURN relay are not yet enabled or independently audited.",
      identityLink:"Try local SHA-256 identity",footer:"E-ZERO · Community service, no ads, no hidden recording.",policyTitle:"E-ZERO: simple privacy policy",close:"Close",
      policy1:"We do not run ads or sell contacts or conversations. The goal is a public service funded transparently, not profit.",
      policy2:"This experimental page creates no central call or chat archive. Both browsers exchange media directly through WebRTC. One-view text is kept only temporarily in page memory.",
      policy3:"We do not secretly record, transcribe or inspect calls. Camera/microphone require deliberate action and permission. A participant can make an external recording, which we cannot fully prevent.",
      policy4:"Shared SDP signaling may contain network/IP information. Optional public STUN infrastructure may see connection metadata. Hosting and apps used to pass codes may retain their own logs.",
      policy5:"WebRTC encrypts audio/video on the transport path, but there is no independent identity certification or security audit in this trial. Do not rely on it for highly sensitive secrets.",
      policy6:"Software playback/read receipts do not prove a human listened/read. Removing content from app memory does not ensure external screenshots, OS buffers or copies are erased.",
      policy7:"No payments, subscriptions or ads are active. Any future small cost-recovery fee must be disclosed and approved in advance.",
      identityTitle:"Your automatically generated digital ID (temporary)",identityHelp:"Each page session makes a new cryptographic signing key and SHA-256 fingerprint. It is not a registered account: it disappears on reload. Scan the other phone's QR or paste its ID to compare. Both sides must verify before trusting the person.",
      identityPending:"Generating a unique digital ID…",identityCopy:"📋 Copy my digital ID",identityCamera:"📷 Scan friend's QR",identityStop:"■ Stop scanning",identityInput:"Paste the friend's signed ID or 64-character SHA-256 fingerprint",identityVerify:"Verify friend ID",identityNotAccount:"QR verification checks a cryptographic self-signature, not who the human is. It cannot automatically add a permanent friend without an account server.",
      identityPeer:"Friend's ID check",verifiedSelf:"Self-signature valid; compare with the person independently.",identityMismatch:"The peer's call identity does not match the checked QR/code.",peerFinger:"Other side's SHA-256 ID",localFinger:"My SHA-256 ID",
      scanUnavailable:"QR camera scanning is unavailable in this browser. Paste the ID instead.",scanActive:"Scanner active. Point at a single E-ZERO QR code.",scanStopped:"Scanner stopped.",copied:"Copied.",shareUnavailable:"Sharing not supported here; copy the code.",
      needCode:"Paste the complete signal code.",needConnected:"Connect the two browsers first.",signalInvalid:"Invalid, stale or unsigned signal. No connection was made.",waiting:"Waiting for the other phone; send your code.",connecting:"Connecting to the other phone…",connected:"WebRTC connected. Confirm your friend's ID independently.",offline:"Peer connection closed or failed; use Hang up to reset.",micDenied:"Microphone/camera permission denied or unavailable.",videoTrackMissing:"The video track is unavailable; the video call was not downgraded to audio.",sent:"Encrypted DataChannel send completed. Not proof of a human reading.",arrived:"A private message arrived; tap Open once.",opened:"Message opened on this browser; this does not prove a human read it.",expired:"The temporary message has expired.",confirmPeer:"The remote key is self-signed, not verified as a person. Compare its SHA-256 ID.",
      easyTitle:"Connect with a friend — only two ways",
      easyExplain:"Together? Scan QR. Far apart? Copy your signed ID into a message, then paste theirs.",
      nearby:"📷 Nearby · Scan QR",
      remote:"📩 Far away · Copy / paste",
      easyTrust:"SHA-256 verifies a digital key, not a person's identity or an automatic call. A live call still needs one invitation and one answer.",
      nearbyHint:"Show your QR to your friend, then scan theirs.",
      remoteHint:"Copy or share your signed ID. Paste your friend's ID here and verify.",
      qrOnly:"The QR contains no private key; it is a signed temporary identity.",
      shareIdentity:"↗ Message my ID",
      showMyCode:"Show my ID code (optional)",
      nearCopy:"📋 Can't scan? Copy my ID",
      pasteFriend:"📋 Paste friend's message",
      callSetupSummary:"📞 After checking ID: test audio / video call",
      callSetupTruth:"No signaling server yet. For a real call, the two phones must share an invitation and an answer.",
      guidedTitle:"Message an invite or paste the reply",
      guidedHelp:"Phone A shares an invite. Phone B pastes it and sends back the answer. Phone A pastes the answer. The system identifies either type.",
      guidedOffer:"📩 Create call invite",
      guidedShare:"↗ Message invite/answer",
      guidedCopy:"📋 Copy invite/answer",
      guidedIncoming:"Paste the message from the other phone",
      guidedContinue:"✓ Continue with pasted message",
      guidedWaiting:"Create an invitation or paste the message from the other phone.",
      expertSummary:"Advanced technical code (optional)",guidedPrivacy:"Call invitations/answers may reveal IP or network details. Share only with a trusted friend, not a public group.",
      diagStart:"A verified QR ID does not start a call. Phone A must share one invite and Phone B must return the answer.",
      offerReady:"Invitation ready. Message it to the other phone, then paste its answer here.",
      answerReady:"Answer ready. Message it back to Phone A.",
      iceChecking:"Invitation and answer received; checking for a viable network route.",
      iceNoRoute:"NETWORK_NO_ROUTE — no usable network path found. First test with both phones on the same Wi-Fi. Different mobile networks may require a TURN relay, which is not enabled.",
      missingOffer:"First create the invitation on Phone A. Apply the answer only on that same phone.",
      fingerprintMismatch:"The friend's SHA-256 fingerprint does not match. Connection blocked for safety.",
      qrInstruction:"Scan the friend's QR; a clear result and next step will appear here.",
      qrScannedOk:"✓ QR scanned successfully; its signed SHA-256 identity is valid. Add a name to save this contact.",
      qrVerified:"✓ Valid cryptographically signed identity. Enter a name to save. This does not prove the person's real-world identity.",
      fingerprintOnly:"A SHA-256 fingerprint was entered, but no digital signature was verified. You cannot save it as a verified friend yet.",
      qrInvalid:"Invalid code. Ask the friend for a fresh complete E-ZERO signed QR or identity message.",
      qrExpired:"This QR has expired. Ask your friend to generate a fresh QR and scan again.",
      qrSignatureBad:"The QR's digital signature is invalid. The identity was rejected for safety.",
      qrMismatch:"SHA-256 fingerprint does not match the QR public key. Identity rejected.",
      qrSelf:"This is your own phone's identity and cannot be added as a friend.",
      qrUnsupported:"This browser cannot scan QR with its camera. Use the signed copy/paste identity instead.",
      qrNotFound:"No QR detected within 20 seconds. Move closer, improve lighting or use copy/paste.",
      qrWrongType:"A QR was read, but it is not an E-ZERO identity code. Show the correct QR.",
      qrDecodeFailed:"Camera QR decoding repeatedly failed. The camera stopped; retry or paste the code.",
      qrCameraDenied:"Camera access was denied. Allow Camera in browser settings or use copy/paste.",
      qrCameraMissing:"No usable camera was found on this phone. Use copy/paste.",
      qrCameraBusy:"Camera is busy in another app. Close it and retry.",
      qrCameraFailure:"Could not start the camera; exact cause unknown. Retry or use copy/paste."
    },
    ar: {
      back:"↩ رجوع",language:"اللغة",welcome:"مرحباً — جرّب اتصالاً حقيقياً بين هاتفين",intro:"اختبار مباشر للمكالمات الصوتية والمرئية والرسائل التي تُعرض مرة واحدة.",
      free:"دون رسوم",ads:"دون إعلانات",consent:"الكاميرا والميكروفون بإذن منك",labWarning:"اتصال تجريبي بين هاتفين: يتحقق QR من المفتاح الرقمي، لكن المكالمة ما زالت تتطلب إرسال دعوة ورد عبر الرسائل. لا توجد حسابات أصدقاء دائمة أو مكالمات واردة تلقائية بعد.",
      policyButton:"🔒 سياسة الخصوصية الواضحة",closeEverything:"✕ إنهاء الاتصال ومسح البيانات المؤقتة",step1:"اختر نوع الاتصال والشبكة",
      audioCall:"📞 مكالمة صوتية",videoCall:"📹 مكالمة فيديو",stunConsent:"خادم STUN عام اختياري — قد يرى بيانات IP والشبكة. قد تفشل المكالمة دون خادم TURN.",
      quality:"جودة الفيديو",autoQuality:"تلقائي · إشارة الشبكة",saverQuality:"توفير البيانات · 360p",hdQuality:"عالية الدقة · 720p",fullQuality:"1080p إن توفرت",
      step2:"الهاتف أ ينشئ الدعوة والهاتف ب يرد",step2Help:"الهاتف أ: أنشئ الدعوة وأرسل الرمز كاملاً إلى الهاتف ب. الهاتف ب: الصق الرمز واضغط قبول. أعد الرد إلى الهاتف أ ليكمل الاتصال.",
      makeOffer:"1 · إنشاء دعوة (الهاتف أ)",acceptOffer:"2 · قبول دعوة (الهاتف ب)",applyAnswer:"3 · تطبيق الرد (الهاتف أ)",receivedCode:"رمز الدعوة أو الرد من الهاتف الآخر",
      yourCode:"رمزك لإرساله إلى الهاتف الآخر",copy:"📋 نسخ الرمز",share:"↗ مشاركة الرمز",codeWarning:"قد يحتوي الرمز على معلومات IP والشبكة. شاركه مع شخص موثوق فقط. ليس حساباً دائماً ولا دعوة صداقة آلية.",
      idle:"لم تبدأ مكالمة.",liveCall:"مكالمة مباشرة",myMedia:"كاميرتي",peerMedia:"صوت / فيديو الطرف الآخر",playRemote:"🔊 تشغيل صوت الطرف الآخر",mute:"🎙️ كتم الميكروفون",cameraOff:"📷 إغلاق الكاميرا",hangup:"📴 إنهاء المكالمة",
      callTruth:"لا نعتبر الاتصال ناجحاً إلا عند حالة Connected في WebRTC. لا نسجل المكالمات.",oneView:"رسالة تظهر مرة واحدة",
      messageHelp:"إرسال مباشر عبر DataChannel عند الاتصال. لا أرشيف رسائل على الخادم. تنتهي الرسالة خلال خمس دقائق من أول فتح. لا يتاح التنزيل إلا بإذن صريح من المرسل، ويظل اختيارياً للمستلم.",
      compose:"اكتب رسالة",send:"إرسال رسالة خاصة",notConnected:"صل الهاتفين أولاً.",privatePending:"وصلت رسالة مؤقتة.",viewOnce:"فتح مرة واحدة",
      nextPhase:"المراحل القادمة: حسابات دائمة وأصدقاء QR ومجموعات",nextHelp:"هوية دائمة وإضافة أصدقاء برمز SHA-256 واتصال تلقائي وملاحظات صوتية ومجموعات وخادم TURN ليست مفعلة أو مدققة بعد.",
      identityLink:"اختبار هوية SHA-256 محلية",footer:"E-ZERO · خدمة عامة بلا إعلانات ولا تسجيل خفي.",policyTitle:"سياسة الخصوصية المبسطة",close:"إغلاق",
      policy1:"لا نعرض إعلانات ولا نبيع جهات الاتصال أو المحادثات. غايتنا الخدمة العامة مع إظهار النفقات بشفافية لا الربح.",
      policy2:"هذا الاختبار لا ينشئ أرشيف مكالمات أو رسائل مركزياً. ينقل المتصفحان الوسائط عبر WebRTC. نصوص العرض الواحد مؤقتة في ذاكرة الصفحة فقط.",
      policy3:"لا نسجل أو ننسخ أو نفحص المكالمات سراً. يتطلب الميكروفون والكاميرا إجراء واضحاً وإذناً. قد يسجل الطرف الآخر خارج التطبيق ولا يمكننا منع ذلك تماماً.",
      policy4:"قد تتضمن رموز SDP عناوين IP. قد يرى خادم STUN الاختياري بيانات اتصال. قد تحتفظ خدمات الاستضافة وتطبيقات مشاركة الأكواد بسجلاتها الخاصة.",
      policy5:"يشفر WebRTC نقل الصوت والفيديو، لكن هذه التجربة لم تحصل على توثيق مستقل للهويات أو تدقيق أمني. لا تستخدمها للأسرار شديدة الحساسية.",
      policy6:"إشعار تشغيل الصوت أو فتح الرسالة لا يثبت أن إنساناً سمع أو قرأ. المسح من الذاكرة لا يضمن محو لقطات الشاشة أو النسخ الخارجية.",
      policy7:"لا توجد رسوم أو اشتراكات أو إعلانات مفعلة. لا تُضاف رسوم مستقبلية بسيطة لتغطية التكلفة دون إعلان وموافقة مسبقين.",
      identityTitle:"هويتك الرقمية التلقائية (مؤقتة)",identityHelp:"تنشئ الجلسة مفتاح توقيع جديداً وبصمة SHA-256 فريدة. لا يوجد حساب مسجل؛ تختفي الهوية عند إعادة التحميل. امسح QR للطرف الآخر أو الصق هويته ثم قارنا البصمتين.",
      identityPending:"جارٍ إنشاء هوية رقمية…",identityCopy:"📋 نسخ هويتي",identityCamera:"📷 مسح QR للصديق",identityStop:"■ إيقاف المسح",identityInput:"ألصق هوية الصديق الموقعة أو بصمة SHA-256 المكونة من 64 حرفاً",identityVerify:"تحقق من هوية الصديق",
      identityNotAccount:"يؤكد QR صحة التوقيع الذاتي وليس هوية الشخص الواقعية. إضافة صديق دائم تتطلب خادم حسابات.",
      identityPeer:"التحقق من هوية الصديق",verifiedSelf:"التوقيع الذاتي صحيح. تحقق من الشخص بطريقة مستقلة.",identityMismatch:"هوية الاتصال لا تطابق رمز QR / البصمة المدخلة.",peerFinger:"بصمة الطرف الآخر",localFinger:"بصمتي SHA-256",
      scanUnavailable:"مسح QR بالكاميرا غير مدعوم في هذا المتصفح. ألصق الرمز بدلاً من ذلك.",scanActive:"الماسح يعمل. وجّه الكاميرا نحو QR واحد من E-ZERO.",scanStopped:"توقف المسح.",copied:"تم النسخ.",shareUnavailable:"المشاركة غير متاحة؛ انسخ الرمز.",
      needCode:"ألصق رمز الإشارة الكامل.",needConnected:"صل المتصفحين أولاً.",signalInvalid:"رمز غير صالح أو منتهي الصلاحية أو غير موقع. لم يتصل الهاتفان.",waiting:"بانتظار الهاتف الآخر؛ أرسل الرمز.",connecting:"جارٍ الاتصال بالطرف الآخر…",connected:"اتصل WebRTC. تحقق من هوية الصديق بشكل مستقل.",offline:"أُغلق الاتصال أو فشل؛ اضغط إنهاء لإعادة الضبط.",micDenied:"الميكروفون/الكاميرا غير متاح أو لم يُسمح به.",videoTrackMissing:"مسار الفيديو غير متاح؛ لم يتم تحويل مكالمة الفيديو إلى صوت.",sent:"أُرسلت البيانات عبر قناة مشفرة؛ لا يثبت ذلك قراءة الإنسان.",arrived:"وصلت رسالة خاصة؛ اضغط فتح مرة واحدة.",opened:"فُتحت الرسالة على هذا الجهاز؛ ليس دليلاً على قراءة الإنسان.",expired:"انتهت صلاحية الرسالة المؤقتة.",confirmPeer:"المفتاح موقّع ذاتياً ولا يثبت هوية الشخص. قارن بصمة SHA-256.",
      easyTitle:"تواصل مع صديق — بطريقتين فقط",
      easyExplain:"إذا كنتما قريبين فامسح QR. وإذا كنتما بعيدين فانسخ الهوية الموقعة في رسالة ثم الصق هوية الصديق.",
      nearby:"📷 قريب · مسح QR",
      remote:"📩 بعيد · نسخ / لصق",
      easyTrust:"تؤكد بصمة SHA-256 المفتاح الرقمي، ولا تثبت هوية الإنسان أو تُنشئ مكالمة تلقائياً. تتطلب المكالمة دعوة ورداً.",
      nearbyHint:"اعرض رمز QR لصديقك ثم امسح رمزه.",
      remoteHint:"انسخ هويتك الموقعة أو شاركها ثم الصق هوية صديقك للتحقق.",
      qrOnly:"لا يحتوي QR على المفتاح السري؛ هو رمز هوية مؤقت موقّع.",
      shareIdentity:"↗ إرسال رمز الهوية",
      showMyCode:"عرض رمز هويتي (اختياري)",
      nearCopy:"📋 لا يمكن المسح؟ انسخ هويتي",
      pasteFriend:"📋 لصق رسالة الصديق",
      callSetupSummary:"📞 بعد التحقق: تجربة مكالمة صوت وفيديو",
      callSetupTruth:"لا يوجد خادم إشارات بعد. تتطلب المكالمة الحقيقية تبادل دعوة ورد بين الهاتفين.",
      guidedTitle:"أرسل الدعوة أو الصق الرد",
      guidedHelp:"يرسل الهاتف أ الدعوة. يلصقها الهاتف ب ويرسل الرد. يلصق الهاتف أ الرد. يحدد النظام النوع تلقائياً.",
      guidedOffer:"📩 إنشاء دعوة اتصال",
      guidedShare:"↗ إرسال الدعوة/الرد",
      guidedCopy:"📋 نسخ الدعوة/الرد",
      guidedIncoming:"ألصق رسالة الهاتف الآخر هنا",
      guidedContinue:"✓ متابعة باستخدام الرسالة",
      guidedWaiting:"أنشئ دعوة أو الصق رسالة الهاتف الآخر.",
      expertSummary:"الأكواد التقنية المتقدمة (اختياري)",guidedPrivacy:"قد تحتوي دعوة الاتصال أو الرد على بيانات IP والشبكة؛ شاركها مع صديق موثوق فقط.",
      diagStart:"التحقق من QR لا يبدأ المكالمة. يرسل الهاتف أ الدعوة ويعيد الهاتف ب الرد.",
      offerReady:"الدعوة جاهزة؛ أرسلها إلى الهاتف الآخر ثم الصق رده هنا.",
      answerReady:"الرد جاهز؛ أرسله إلى الهاتف أ.",
      iceChecking:"وصلت الدعوة والرد؛ يجري التحقق من مسار الشبكة.",
      iceNoRoute:"NETWORK_NO_ROUTE — لم يُعثر على مسار شبكة صالح. جرّب أولاً الهاتفين على شبكة Wi-Fi واحدة. قد تتطلب شبكات الجوال المختلفة خادم TURN غير متاح الآن.",
      missingOffer:"أنشئ الدعوة أولاً على الهاتف أ. الصق الرد على الهاتف الذي أنشأ الدعوة فقط.",
      fingerprintMismatch:"بصمة SHA-256 للصديق لا تطابق الهوية المتوقعة. مُنع الاتصال لحمايتك.",
      qrInstruction:"امسح QR للصديق؛ ستظهر النتيجة والخطوة التالية هنا.",
      qrScannedOk:"✓ تم مسح QR بنجاح والتحقق من توقيع هوية SHA-256. أدخل اسماً لحفظ الصديق.",
      qrVerified:"✓ توقيع الهوية الرقمية صحيح. أضف اسماً للحفظ. هذا لا يثبت هوية الشخص الحقيقية.",
      fingerprintOnly:"تم إدخال بصمة SHA-256 لكن دون التحقق من التوقيع الرقمي. لا يمكن حفظها كصديق موثّق بعد.",
      qrInvalid:"الرمز غير صحيح. اطلب من الصديق QR موقّعاً جديداً أو رسالة الهوية كاملة.",
      qrExpired:"انتهت صلاحية QR. اطلب رمزاً جديداً وامسحه مرة أخرى.",
      qrSignatureBad:"توقيع QR الرقمي غير صحيح. تم رفض الهوية للحماية.",
      qrMismatch:"بصمة SHA-256 لا تطابق المفتاح العام في QR. تم رفض الهوية.",
      qrSelf:"هذه هوية هاتفك أنت ولا يمكن إضافتها كصديق.",
      qrUnsupported:"هذا المتصفح لا يدعم مسح QR بالكاميرا. استخدم النسخ واللصق للهوية الموقعة.",
      qrNotFound:"لم يُكتشف QR خلال 20 ثانية. قرّب الكاميرا وحسّن الإضاءة أو انسخ الرمز.",
      qrWrongType:"تمت قراءة QR لكنه ليس رمز هوية E-ZERO. اعرض الرمز الصحيح.",
      qrDecodeFailed:"فشل فك QR بالكاميرا عدة مرات. توقف المسح؛ أعد المحاولة أو الصق الرمز.",
      qrCameraDenied:"تم رفض إذن الكاميرا. اسمح بها من المتصفح أو استخدم النسخ واللصق.",
      qrCameraMissing:"لم تتوفر كاميرا صالحة على هذا الهاتف. استخدم النسخ واللصق.",
      qrCameraBusy:"الكاميرا مستخدمة في تطبيق آخر. أغلقه وحاول مجدداً.",
      qrCameraFailure:"تعذّر تشغيل الكاميرا والسبب غير مؤكد. حاول مجدداً أو الصق الرمز."
    }
  };
  const $all = selector => Array.from(document.querySelectorAll(selector));
  let currentLang = "ur", identityPromise = null, identity = null, expectedPeerFingerprint = null;
  document.addEventListener("ezero:expected-peer-fingerprint",event=>{
    const fp=event.detail?.fingerprint;
    if(!/^[a-f0-9]{64}$/.test(fp||"")||peer)return;
    expectedPeerFingerprint=fp;
  });
  let peer = null, channel = null, localStream = null, remoteStream = null, role = null;
  let activeCallChallenge = null, callChallengeReplayCache = null;
  function signedCallV2Api() {
    const api=window.EZERO_SIGNED_CALL_CHALLENGE_V2;
    if(!api||typeof api.createSignedCallChallengeV2!=="function"||
       typeof api.verifySignedCallChallengeV2!=="function"||
       typeof api.createSignedCallChallengeV2ReplayCache!=="function")
      throw Error("V2_HELPER_UNAVAILABLE");
    if(!callChallengeReplayCache)
      callChallengeReplayCache=api.createSignedCallChallengeV2ReplayCache({maxEntries:256,ttlMs:90000});
    return api;
  }
  const voiceTransfers=new Map();
  let remoteVideoTrackReady=false,remoteVideoGuardTimer=null,peerDisconnectGuardTimer=null;
  let incoming = null, unreadExpiry = null, viewedExpiry = null, scanStream = null, scanTimeout = null, scanGeneration = 0;
  let micMuted = false, cameraMuted = false;
  const me = key => (langs[currentLang] || {})[key] || $("fallbackNever") || null;
  const t = key => typeof me(key) === "string" ? me(key) : ($all('[data-i18n="' + key + '"]')[0]?.textContent || key);
  let lastCallStatus = null;
  const status = (key, detail) => {
    lastCallStatus = {key,detail};
    $("connectionStatus").textContent = t(key) + (detail ? " · " + detail : "");
    // Status is an observation, not a claim that a human heard or a server delivered media.
    document.dispatchEvent(new CustomEvent("ezero:call-status",{detail:{stage:key}}));
  };
  // Retain the original Urdu labels to restore every visible control on language return.
  const urOriginals = new WeakMap();
  $all("[data-i18n]").forEach(el => urOriginals.set(el,el.textContent));
  function langChange(lang) {
    currentLang = ["ur","en","ar"].includes(lang) ? lang : "ur";
    document.documentElement.lang = currentLang;
    document.documentElement.dir = currentLang === "en" ? "ltr" : "rtl";
    $("language").value = currentLang;
    $all("[data-i18n]").forEach(el => {
      const value = langs[currentLang]?.[el.dataset.i18n] ??
        (currentLang === "ur" ? urOriginals.get(el) : null);
      if (typeof value === "string" && value.length) el.textContent = value;
    });
    if (currentLang !== "ur") {
      const ph = currentLang === "ar" ? "ألصق الدعوة / الرد" : "Paste offer / answer";
      $("remoteSignal").placeholder = ph;
      $("friendIdInput").placeholder = currentLang === "ar" ? "QR أو SHA-256" : "Signed QR ID or SHA-256 fingerprint";
    } else {
      $("friendIdInput").placeholder = "QR کوڈ یا SHA-256 فنگرپرنٹ";
    }
    if(lastCallStatus) status(lastCallStatus.key,lastCallStatus.detail);
  }
  $("language").addEventListener("change", e => langChange(e.target.value));
  langChange(new URLSearchParams(location.search).get("lang") || "ur");

  function randomBytes(n) { const b = new Uint8Array(n); crypto.getRandomValues(b); return b; }
  const hex = bytes => Array.from(bytes, x => x.toString(16).padStart(2,"0")).join("");
  const toB64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
  function fromB64(input) {
    if (!/^[a-zA-Z0-9_-]+$/.test(input) || input.length > 100000) throw Error("BAD_ENCODING");
    const x = atob(input.replace(/-/g,"+").replace(/_/g,"/") + "=".repeat((4 - input.length % 4) % 4));
    return Uint8Array.from(x, c => c.charCodeAt(0));
  }
  async function sha256(bytes) { return hex(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))); }
  async function loadIdentity() {
    if (!window.isSecureContext || !crypto?.subtle) throw Error("HTTPS_REQUIRED");
    if (identity) return identity;
    // A storage read failure or corrupt row is NOT an empty store. Stop here:
    // never generate a replacement key that could later overwrite the saved one.
    const store=window.EZERO_DEVICE_IDENTITY_STORE;
    if(!store||typeof store.read!=="function")throw Error("STORAGE_UNAVAILABLE");
    const saved=await store.read();
    let keys=null,spki=null,fingerprint=null;
    if(saved){
      const publicBytes=new Uint8Array(await crypto.subtle.exportKey("spki",saved.keys.publicKey));
      const publicFingerprint=await sha256(publicBytes);
      const challenge=randomBytes(32);
      const signature=await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},
        saved.keys.privateKey,challenge);
      const pairMatches=await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},
        saved.keys.publicKey,signature,challenge);
      if(pairMatches&&publicFingerprint===saved.fingerprint&&
         toB64(publicBytes)===saved.spki){
        keys=saved.keys;spki=saved.spki;fingerprint=saved.fingerprint;
      }else throw Error("SAVED_DEVICE_IDENTITY_INVALID");
    }
    if(!keys){
      // A genuinely empty store may use a temporary key for QR verification.
      // It is not persisted until the user's explicit Save action.
      keys=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},false,["sign","verify"]);
      const bytes=new Uint8Array(await crypto.subtle.exportKey("spki",keys.publicKey));
      spki=toB64(bytes);fingerprint=await sha256(bytes);
    }
    const result={keys,spki,fingerprint,code:hex(randomBytes(12)),expires:Date.now()+600000};
    identity=result;
    await refreshMyQr();
    return result;
  }
  identityPromise = loadIdentity().catch(error => {
    const message=String(error?.message||"STORAGE_UNAVAILABLE");
    $("identityStatus").textContent=
      message==="HTTPS_REQUIRED"?"محفوظ شناخت کے لیے محفوظ HTTPS/Web Crypto درکار ہے۔":
      "مستقل شناخت کا ذخیرہ دستیاب نہیں یا قابلِ تصدیق نہیں؛ نئی شناخت نہیں بنائی گئی۔";
    const warning=$("ezeroFriendSaveStatus");
    if(warning)warning.textContent="پرانا فنگرپرنٹ محفوظ رکھنے کے لیے شناختی عمل روک دیا گیا ہے۔";
    return null;
  });
  window.EZERO_DEVICE_IDENTITY_CONTROL=Object.freeze({
    async saveAfterConsent(){
      const i=await identityPromise;
      if(!i||!window.EZERO_DEVICE_IDENTITY_STORE)return false;
      // The store atomically permits only an empty record or this same identity.
      // A different/corrupt record is never overwritten.
      return (await window.EZERO_DEVICE_IDENTITY_STORE.save(i.keys,i.spki,i.fingerprint))===true;
    }
  });
  function identityPayload(i) { return ["EZERO-IDENTITY-1",location.origin,i.spki,i.fingerprint,i.code,i.expires].join("|"); }
  async function signedIdentity() {
    const i = await identityPromise; if (!i) throw Error("NO_IDENTITY");
    const sig = await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},i.keys.privateKey,te.encode(identityPayload(i)));
    return ["EZERO1",i.spki,i.fingerprint,i.code,String(i.expires),toB64(sig)].join(".");
  }
  function showQr(textValue) {
    const element = $("myQr");
    if (!element) return;
    if (typeof window.qrcode !== "function") { element.textContent = "QR library unavailable"; return; }
    try {
      const qr = window.qrcode(0,"L");
      qr.addData(textValue);
      qr.make();
      element.innerHTML = qr.createSvgTag(3,4);
      const svg = element.querySelector("svg");
      if (svg) {svg.setAttribute("role","img");svg.setAttribute("aria-label","E-ZERO temporary signed identity QR");}
    } catch (_) {element.textContent = "QR generation unavailable"; }
  }
  async function refreshMyQr() {
    if (!identity) return;
    const signed = await signedIdentityInternal(identity);
    $("myFingerprint").textContent = identity.fingerprint;
    $("myDigitalId").value = signed;
    $("identityStatus").textContent = t("identityNotAccount");
    showQr(signed);
  }
  async function signedIdentityInternal(i) {
    const sig = await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},i.keys.privateKey,te.encode(identityPayload(i)));
    return ["EZERO1",i.spki,i.fingerprint,i.code,String(i.expires),toB64(sig)].join(".");
  }
  async function verifyInvite(value) {
    const supplied = value.trim();
    // Permanent identity is a separate, non-expiring public-key QR. Call
    // invitations remain short-lived EZERO1 session material.
    const permanent = supplied.match(/EZERO2\.[A-Za-z0-9_-]{50,240}\.[0-9a-f]{64}\.[A-Za-z0-9_-]{80,120}/);
    const found = supplied.match(/EZERO1\.[A-Za-z0-9_-]+\.[0-9a-f]{64}\.[0-9a-f]{24}\.\d{13}\.[A-Za-z0-9_-]+/);
    const raw = permanent ? permanent[0] : (found ? found[0] : supplied);
    if (raw.startsWith("EZERO2.")) {
      const verified = await window.EZERO_PERMANENT_IDENTITY_QR?.verifyToken(raw);
      if (!verified?.verified) throw Error("BAD_PERMANENT_SIGNATURE");
      return {fingerprint:verified.fingerprint,verified:true,permanent:true};
    }
    if (/^[0-9a-fA-F]{64}$/.test(raw)) return {fingerprint:raw.toLowerCase(),verified:false};
    if (raw.length > 1300) throw Error("BAD_SIZE");
    const parts = raw.split(".");
    if (parts.length !== 6 || parts[0] !== "EZERO1" || !/^[0-9a-f]{64}$/.test(parts[2]) ||
        !/^[0-9a-f]{24}$/.test(parts[3]) || !/^\d{13}$/.test(parts[4])) throw Error("BAD_ID");
    const expires = Number(parts[4]);
    if (expires < Date.now() || expires > Date.now()+610000) throw Error("EXPIRED_ID");
    const spki = fromB64(parts[1]);if (spki.length > 140) throw Error("BAD_KEY");
    const fp = await sha256(spki);
    if (fp !== parts[2]) throw Error("FP_MISMATCH");
    const pub = await crypto.subtle.importKey("spki",spki,{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
    const msg = ["EZERO-IDENTITY-1",location.origin,parts[1],parts[2],parts[3],expires].join("|");
    if (!await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},pub,fromB64(parts[5]),te.encode(msg))) throw Error("BAD_SIGNATURE");
    return {fingerprint:fp,verified:true};
  }
  // Distinguish an actual cryptographically valid QR from an arbitrary copied fingerprint.
  function scanMessage(key,kind="info") {
    const el=$("qrScanStatus");
    if(el){el.textContent=t(key);el.dataset.kind=kind;}
    return t(key);
  }
  function checkMessage(key,kind="info") {
    const el=$("identityPeerStatus");
    el.textContent=t(key);el.dataset.kind=kind;
  }
  const idErrors = {
    BAD_SIZE:"qrInvalid",BAD_ID:"qrInvalid",BAD_ENCODING:"qrInvalid",BAD_KEY:"qrInvalid",
    EXPIRED_ID:"qrExpired",BAD_SIGNATURE:"qrSignatureBad",FP_MISMATCH:"qrMismatch",
    BAD_SIGNATURE_ENCODING:"qrSignatureBad",BAD_PERMANENT_SIGNATURE:"qrSignatureBad",SELF_ID:"qrSelf",
    FP_MISMATCH_CALL:"fingerprintMismatch"
  };
  async function confirmFriend(value,source="paste") {
    const el=$("identityPeerStatus");
    try {
      const candidate=String(value || $("friendIdInput").value || "").trim();
      const r=await verifyInvite(candidate);
      if(r.fingerprint===identity?.fingerprint)throw Error("SELF_ID");
      const other=peer?.__ezeroPeerFP;
      if(other && other!==r.fingerprint)throw Error("FP_MISMATCH_CALL");
      expectedPeerFingerprint=r.fingerprint;
      $("peerFingerprint").textContent=r.fingerprint;
      if(r.verified){
        checkMessage("qrVerified","success");
        if(source==="scan")scanMessage("qrScannedOk","success");
      }else{
        checkMessage("fingerprintOnly","warning");
        if(source==="scan")scanMessage("fingerprintOnly","warning");
      }
      document.dispatchEvent(new CustomEvent("ezero:friend-verification",{
        detail:{ok:true,signed:r.verified,permanent:r.permanent===true,fingerprint:r.fingerprint,token:r.permanent?candidate:"",source}
      }));
      return true;
    }catch(error){
      const reason=String(error?.message||"INVALID");
      const key=idErrors[reason] || "qrInvalid";
      const msg=t(key);
      el.textContent=msg;el.dataset.kind="error";
      if(source==="scan")scanMessage(key,"error");
      document.dispatchEvent(new CustomEvent("ezero:friend-verification",{detail:{ok:false,reason:key,source}}));
      return false;
    }
  }
  $("verifyFriend").addEventListener("click",()=>confirmFriend(undefined,"paste"));
  $("copyIdentity").addEventListener("click", async () => {
    const ok=await copyValue($("myDigitalId"));
    $("identityPeerStatus").textContent = ok ? t("copied") : t("shareUnavailable");
  });
  let scanDeadlineTimer=null;
  function stopScanner() {
    scanGeneration++;
    if(scanTimeout){clearTimeout(scanTimeout);scanTimeout=null;}
    if(scanDeadlineTimer){clearTimeout(scanDeadlineTimer);scanDeadlineTimer=null;}
    if(scanStream){scanStream.getTracks().forEach(track=>track.stop());scanStream=null;}
    $("scanVideo").srcObject=null;$("scanVideo").hidden=true;
    $("stopScan").disabled=true;$("scanQR").disabled=false;
  }
  $("stopScan").addEventListener("click",()=>{
    stopScanner();scanMessage("scanStopped");checkMessage("scanStopped");
  });
  $("scanQR").addEventListener("click",async()=>{
    const nativeAvailable=typeof window.BarcodeDetector==="function";
    const fallbackAvailable=typeof window.jsQR==="function";
    if((!nativeAvailable&&!fallbackAvailable)||!navigator.mediaDevices?.getUserMedia){
      scanMessage("qrUnsupported","error");checkMessage("qrUnsupported","error");return;
    }
    stopScanner();const gen=scanGeneration;
    try{
      let detector=null;
      if(nativeAvailable){try{detector=new BarcodeDetector({formats:["qr_code"]});}catch(_){detector=null;}}
      const decodeCanvas=document.createElement("canvas");
      const decodeContext=decodeCanvas.getContext("2d",{willReadFrequently:true});
      if(!decodeContext)throw Error("QR_CANVAS_UNAVAILABLE");
      scanStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"}},audio:false});
      if(gen!==scanGeneration||document.hidden){stopScanner();return;}
      $("scanVideo").srcObject=scanStream;$("scanVideo").hidden=false;
      await $("scanVideo").play();
      $("stopScan").disabled=false;$("scanQR").disabled=true;
      scanMessage("scanActive");
      scanDeadlineTimer=setTimeout(()=>{
        if(gen!==scanGeneration||!scanStream)return;
        stopScanner();
        scanMessage("qrNotFound","warning");checkMessage("qrNotFound","warning");
      },20000);
      let framesFailed=0;
      const frame=async()=>{
        if(gen!==scanGeneration||!scanStream)return;
        try{
          let code="";
          if(detector){
            try{
              const codes=await detector.detect($("scanVideo"));
              code=String(codes?.[0]?.rawValue||"");
            }catch(_){detector=null;}
          }
          if(!code&&typeof window.jsQR==="function"){
            const video=$("scanVideo");
            const vw=video.videoWidth||640,vh=video.videoHeight||480;
            const scale=Math.min(1,720/Math.max(vw,vh));
            const width=Math.max(1,Math.round(vw*scale)),height=Math.max(1,Math.round(vh*scale));
            if(decodeCanvas.width!==width||decodeCanvas.height!==height){
              decodeCanvas.width=width;decodeCanvas.height=height;
            }
            decodeContext.fillStyle="#ffffff";
            decodeContext.fillRect(0,0,width,height);
            decodeContext.drawImage(video,0,0,width,height);
            const pixels=decodeContext.getImageData(0,0,width,height);
            code=String(window.jsQR(pixels.data,width,height,{inversionAttempts:"attemptBoth"})?.data||"");
          }
          framesFailed=0;
          if(code){
            stopScanner();
            if(!code.startsWith("EZERO1.")&&!code.startsWith("EZERO2.")){
              scanMessage("qrWrongType","error");checkMessage("qrWrongType","error");
              document.dispatchEvent(new CustomEvent("ezero:friend-verification",{
                detail:{ok:false,reason:"qrWrongType",source:"scan"}
              }));
              return;
            }
            $("friendIdInput").value=code;
            await confirmFriend(code,"scan");
            return;
          }
        }catch(_){
          framesFailed++;
          if(framesFailed>=5){
            stopScanner();scanMessage("qrDecodeFailed","error");
            checkMessage("qrDecodeFailed","error");return;
          }
        }
        if(gen===scanGeneration)scanTimeout=setTimeout(frame,280);
      };
      scanTimeout=setTimeout(frame,350);
    }catch(error){
      stopScanner();
      const name=String(error?.name||"");
      const key=name==="NotAllowedError"||name==="SecurityError"?"qrCameraDenied":
        name==="NotFoundError"?"qrCameraMissing":
        name==="NotReadableError"?"qrCameraBusy":"qrCameraFailure";
      scanMessage(key,"error");checkMessage(key,"error");
    }
  });

  function quality() {
    const wanted = $("quality").value;
    const c = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (wanted !== "auto") return wanted;
    if (c?.saveData || /^(2g|slow-2g|3g)$/.test(c?.effectiveType || "") || (c?.downlink > 0 && c?.downlink < 1.5)) return "saver";
    return "hd";
  }
  function mediaConstraints() {
    const radioMode=document.querySelector('input[name="mode"]:checked')?.value||"audio";
    const requestedMode=window.EZERO_ACTIVE_CALL_MODE||window.EZERO_SELECTED_CALL_MODE||radioMode;
    if(requestedMode!==radioMode)throw Error("CALL_MODE_MISMATCH");
    const requested=quality();
    const profiles={saver:[640,360,15],hd:[1280,720,30],full:[1920,1080,30]};
    const v=profiles[requested]||profiles.hd;
    return {audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},
      video:requestedMode==="video"?{facingMode:{ideal:"user"},width:{ideal:v[0]},height:{ideal:v[1]},frameRate:{ideal:v[2],max:v[2]}}:false};
  }
  async function initPeer() {
    if(peer)throw Error("HANGUP_FIRST");
    if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia||!window.RTCPeerConnection)
      throw Error("WEBRTC_UNAVAILABLE");
    await identityPromise;
    const cfg={iceServers:$("enableStun").checked?[{urls:"stun:stun.cloudflare.com:3478"}]:[]};
    const p=new RTCPeerConnection(cfg);peer=p;
    remoteVideoTrackReady=false;
    if(remoteVideoGuardTimer){clearTimeout(remoteVideoGuardTimer);remoteVideoGuardTimer=null;}
    const iceCounts={host:0,srflx:0,prflx:0,relay:0};
    p.__ezeroIceCounts=iceCounts;
    const emitIce=()=>{
      if(peer!==p)return;
      document.dispatchEvent(new CustomEvent("ezero:ice-diagnostic",{
        detail:{state:p.iceConnectionState,gathering:p.iceGatheringState,counts:{...iceCounts}}
      }));
    };
    const emitIceConnected=()=>{
      if(peer!==p||p.__ezeroIceConnected||
         !["connected","completed"].includes(p.iceConnectionState))return;
      p.__ezeroIceConnected=true;
      document.dispatchEvent(new CustomEvent("ezero:ice-connected",{
        detail:{state:p.iceConnectionState,connectionState:p.connectionState}
      }));
    };
    const emitMediaVerified=()=>{
      if(peer!==p||p.connectionState!=="connected"||p.__ezeroMediaVerified)return;
      const mode=window.EZERO_ACTIVE_CALL_MODE||window.EZERO_SELECTED_CALL_MODE||"audio";
      const requiredKind=mode==="video"?"video":"audio";
      const live=(remoteStream?.getTracks?.()||[]).some(track=>
        track.kind===requiredKind&&track.readyState==="live");
      if(!live)return;
      p.__ezeroMediaVerified=true;
      document.dispatchEvent(new CustomEvent("ezero:media-verified",{
        detail:{kind:requiredKind,evidence:"remote-track-live",physicalOutputVerified:false}
      }));
    };
    p.addEventListener("icecandidate",event=>{
      if(peer!==p||!event.candidate)return;
      const candidate=event.candidate;
      const kind=candidate.type||
        /(?:^|\s)typ\s(host|srflx|prflx|relay)(?:\s|$)/.exec(candidate.candidate||"")?.[1];
      if(Object.hasOwn(iceCounts,kind))iceCounts[kind]=Math.min(999,iceCounts[kind]+1);
      emitIce();
    });
    p.addEventListener("icegatheringstatechange",emitIce);
    remoteStream=new MediaStream();$("remoteVideo").srcObject=remoteStream;
    p.ontrack=event=>{
      if(peer!==p)return;
      if(event.streams?.[0]){$("remoteVideo").srcObject=event.streams[0];remoteStream=event.streams[0];}
      else remoteStream.addTrack(event.track);
      emitMediaVerified();
      if(event.track?.kind==="video"){
        remoteVideoTrackReady=true;
        if(remoteVideoGuardTimer){clearTimeout(remoteVideoGuardTimer);remoteVideoGuardTimer=null;}
        event.track.addEventListener("ended",()=>{
          remoteVideoTrackReady=false;
          if(window.EZERO_ACTIVE_CALL_MODE==="video"){
            hardHangup(false);
            status("videoTrackMissing");
            document.dispatchEvent(new CustomEvent("ezero:call-status",{detail:{stage:"videoTrackMissing"}}));
          }
        },{once:true});
        if(p.connectionState==="connected")
          document.dispatchEvent(new CustomEvent("ezero:call-status",{detail:{stage:"connected"}}));
      }
      $("remoteVideo").play().catch(()=>$("playRemote").disabled=false);
    };
    p.onconnectionstatechange=()=>{
      if(peer!==p)return;
      emitIce();
      if(p.connectionState==="connected"){
        emitIceConnected();emitMediaVerified();
        if(peerDisconnectGuardTimer){clearTimeout(peerDisconnectGuardTimer);peerDisconnectGuardTimer=null;}
        status("connected",p.__ezeroPeerFP?.slice(0,16));
      }else if(p.connectionState==="failed"){
        if(peerDisconnectGuardTimer){clearTimeout(peerDisconnectGuardTimer);peerDisconnectGuardTimer=null;}
        status("iceNoRoute",iceSummary(p));
      }else if(p.connectionState==="disconnected"){
        status("offline",iceSummary(p));
        if(peerDisconnectGuardTimer)clearTimeout(peerDisconnectGuardTimer);
        // Give transient mobile-network handoffs 15 seconds to recover. Do not
        // claim reconnection or silently restart a call when the path is lost.
        peerDisconnectGuardTimer=setTimeout(()=>{
          peerDisconnectGuardTimer=null;
          if(peer===p&&p.connectionState==="disconnected")status("offline","recovery window expired; hang up and retry");
        },15000);
      }else if(p.connectionState==="connecting"){
        if(peerDisconnectGuardTimer){clearTimeout(peerDisconnectGuardTimer);peerDisconnectGuardTimer=null;}
        status("iceChecking");
      }
    };
    p.oniceconnectionstatechange=()=>{
      if(peer!==p)return;
      emitIce();emitIceConnected();emitMediaVerified();
      if(p.iceConnectionState==="failed")status("iceNoRoute",iceSummary(p));
      else if(p.iceConnectionState==="checking")status("iceChecking",iceSummary(p));
    };
    p.ondatachannel=e=>attachChannel(e.channel);
    const radioMode=document.querySelector('input[name="mode"]:checked')?.value||"audio";
    const requestedMode=window.EZERO_ACTIVE_CALL_MODE||window.EZERO_SELECTED_CALL_MODE||radioMode;
    if(requestedMode!=="audio"&&requestedMode!=="video")throw Error("CALL_MODE_MISMATCH");
    window.EZERO_ACTIVE_CALL_MODE=requestedMode;
    localStream=await navigator.mediaDevices.getUserMedia(mediaConstraints());
    if(peer!==p){localStream.getTracks().forEach(track=>track.stop());return;}
    if(requestedMode==="video"&&localStream.getVideoTracks().length===0){
      localStream.getTracks().forEach(track=>track.stop());localStream=null;
      throw Error("VIDEO_TRACK_REQUIRED");
    }
    $("localVideo").srcObject=localStream;
    localStream.getTracks().forEach(track=>p.addTrack(track,localStream));
    if(requestedMode==="video"){
      remoteVideoGuardTimer=setTimeout(()=>{
        if(peer===p&&!remoteVideoTrackReady){
          hardHangup(false);
          status("videoTrackMissing");
          document.dispatchEvent(new CustomEvent("ezero:call-status",{detail:{stage:"videoTrackMissing"}}));
        }
      },20000);
    }
    micMuted=false;cameraMuted=false;
    $("muteMic").disabled=false;$("toggleCamera").disabled=localStream.getVideoTracks().length===0;
    role="peer";
    return p;
  }
  function attachChannel(c) {
    channel=c;
    c.onopen=()=>{
      $("sendMessage").disabled=false;$("messageStatus").textContent=t("connected");
      document.dispatchEvent(new CustomEvent("ezero:channel-state",{detail:{connected:true}}));
    };
    c.onclose=()=>{
      clearVoiceTransfers();
      $("sendMessage").disabled=true;$("messageStatus").textContent=t("notConnected");
      document.dispatchEvent(new CustomEvent("ezero:channel-state",{detail:{connected:false}}));
    };
    c.onmessage=e=>{
      if (typeof e.data!=="string" || e.data.length>38000) return;
      try {
        const m=JSON.parse(e.data);
        // A peer profile is displayed only after a real encrypted DataChannel
        // opens and a signed call envelope has established the remote key.
        // Name/photo are self-declared, not verified legal identity.
        if(m?.v===3 && m.kind==="public-profile" &&
           typeof m.name==="string" && m.name.trim().length>=1 &&
           m.name.trim().length<=40 &&
           typeof m.avatar==="string" && m.avatar.length<=12000 &&
           (m.avatar==="" || /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(m.avatar)) &&
           /^[a-f0-9]{64}$/.test(peer?.__ezeroPeerFP||"") &&
           c.readyState==="open"){
          document.dispatchEvent(new CustomEvent("ezero:profile-received",{
            detail:{name:m.name.trim(),avatar:m.avatar,
              peerFingerprint:peer.__ezeroPeerFP,connected:true}
          }));
          return;
        }
        // Chunked voice notes support up to 256 KiB without exceeding the
        // browser DataChannel's per-message limit. Partial notes stay in memory
        // only and expire after 60 seconds; playback still requires a user tap.
        if(m?.v===3&&m.kind==="voice-abort"&&/^[a-f0-9]{32}$/.test(m.id||"")){
          const old=voiceTransfers.get(m.id);if(old)clearTimeout(old.timer);
          voiceTransfers.delete(m.id);return;
        }
        if(m?.v===3&&m.kind==="voice-chunk"&&
           /^[a-f0-9]{32}$/.test(m.id||"")&&
           ["audio/webm","audio/mp4","audio/ogg"].includes(m.mime)&&
           Number.isInteger(m.total)&&m.total>=1&&m.total<=30&&
           Number.isInteger(m.seq)&&m.seq>=0&&m.seq<m.total&&
           typeof m.audio==="string"&&m.audio.length>0&&m.audio.length<=12000&&
           /^[A-Za-z0-9+/=]+$/.test(m.audio)){
          let transfer=voiceTransfers.get(m.id);
          if(!transfer){
            if(voiceTransfers.size>=3)return;
            transfer={mime:m.mime,total:m.total,parts:new Array(m.total),received:0,
              bytes:0,exportAllowed:m.exportAllowed===true,timer:null};
            voiceTransfers.set(m.id,transfer);
          }
          if(transfer.mime!==m.mime||transfer.total!==m.total)return;
          if(transfer.parts[m.seq]!==undefined)return;
          transfer.parts[m.seq]=m.audio;transfer.received++;transfer.bytes+=m.audio.length;
          if(transfer.bytes>350000){
            clearTimeout(transfer.timer);voiceTransfers.delete(m.id);return;
          }
          clearTimeout(transfer.timer);
          transfer.timer=setTimeout(()=>voiceTransfers.delete(m.id),60000);
          if(transfer.received===transfer.total){
            const audio=transfer.parts.join("");
            clearTimeout(transfer.timer);voiceTransfers.delete(m.id);
            if(audio.length<=350000&&audio.length%4===0&&/^[A-Za-z0-9+/=]+$/.test(audio)){
              document.dispatchEvent(new CustomEvent("ezero:voice-note-received",{
                detail:{id:m.id,mime:m.mime,audio,exportAllowed:transfer.exportAllowed,chunked:true}
              }));
            }
          }
          return;
        }
        // Backward compatibility for short voice notes sent by earlier staging builds.
        if(m.v===2 && m.kind==="voice-once" &&
           /^[a-f0-9]{32}$/.test(m.id) &&
           ["audio/webm","audio/mp4","audio/ogg"].includes(m.mime) &&
           typeof m.audio==="string" && m.audio.length>0 &&
           m.audio.length<=32000 && /^[A-Za-z0-9+/=]+$/.test(m.audio)){
          document.dispatchEvent(new CustomEvent("ezero:voice-note-received",{
            detail:{id:m.id,mime:m.mime,audio:m.audio,
               exportAllowed:m.exportAllowed===true}
          }));
          return;
        }
        // Explicit per-call recording permission on an encrypted peer channel.
         // A peer-UI consent indication is NOT a government-certified signature.
         if(m?.v===5&&m.kind==="record-consent"&&
            ["request","allow","deny","start","stop"].includes(m.action)&&
            /^[a-f0-9]{32}$/.test(m.id||"")&&
            peer?.connectionState==="connected"&&
            /^[a-f0-9]{64}$/.test(peer?.__ezeroPeerFP||"")){
           document.dispatchEvent(new CustomEvent("ezero:record-consent",{
             detail:{action:m.action,id:m.id,
               peerFingerprint:peer.__ezeroPeerFP,
               verifiedChannel:true}
           }));
           return;
         }
         if (m.v===1 && m.kind==="once" && typeof m.text==="string" && m.text.length<=2000 &&
            /^[a-f0-9]{32}$/.test(m.id)) {
          discardIncoming();
          incoming={id:m.id,text:m.text,opened:false,exportAllowed:m.exportAllowed===true};
          $("incomingItem").hidden=false;$("viewMessage").hidden=false;
          $("seenMessage").hidden=true;$("seenMessage").textContent="";
          $("messageTimer").textContent="";
          $("messageStatus").textContent=t("arrived");
          unreadExpiry=setTimeout(discardIncoming,600000);
        }
      }catch(_){}
    };
  }
  function iceSummary(p=peer) {
    const c=p?.__ezeroIceCounts||{};
    return "ICE state="+String(p?.iceConnectionState||"unknown")+
      " gathering="+String(p?.iceGatheringState||"unknown")+
      " host="+Number(c.host||0)+" srflx="+Number(c.srflx||0)+
      " prflx="+Number(c.prflx||0)+" relay="+Number(c.relay||0);
  }
  async function iceComplete(p) {
    if (p.iceGatheringState==="complete")return true;
    return new Promise(resolve=>{
      let done=false;
      const settle = ok => {if(done)return;done=true;clearTimeout(timer);p.removeEventListener("icegatheringstatechange",check);resolve(ok);};
      const check=()=>{if(p.iceGatheringState==="complete")settle(true);};
      p.addEventListener("icegatheringstatechange",check);
      const timer=setTimeout(()=>settle(false),12000);
      check();
    });
  }
  function signedSignalText(type,sdp,issued,nonce) {return ["E-ZERO-RTC-SIGNED-1",type,sdp,String(issued),nonce].join("\n");}
  async function makeLegacySignal(type) {
    const i=await identityPromise;if(!i||!peer?.localDescription)throw Error("NO_SESSION");
    const sdp=peer.localDescription.sdp;
    const issued=Date.now(),nonce=hex(randomBytes(16));
    const signature=await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},i.keys.privateKey,te.encode(signedSignalText(type,sdp,issued,nonce)));
    return JSON.stringify({v:1,type,sdp,issued,nonce,pub:i.spki,fp:i.fingerprint,sig:toB64(signature)});
  }
  async function makeSignal(type) {
    const i=await identityPromise;if(!i||!peer?.localDescription)throw Error("NO_SESSION");
    const sdp=peer.localDescription.sdp;
    // Accepting a legacy v1 Offer keeps its matching v1 Answer compatible.
    if(type==="answer"&&activeCallChallenge?.version===1&&activeCallChallenge.role==="answerer")
      return makeLegacySignal(type);
    if(type==="offer"&&!/^[a-f0-9]{64}$/.test(expectedPeerFingerprint||""))
      throw Error("EXPECTED_PEER_REQUIRED");
    const api=signedCallV2Api();
    const issued=Date.now(),expires=issued+90000,nonce=hex(randomBytes(16));
    let callId,toFp,offerNonce;
    if(type==="offer"){
      if(!/^[a-f0-9]{64}$/.test(expectedPeerFingerprint||""))throw Error("EXPECTED_PEER_REQUIRED");
      callId=hex(randomBytes(16));toFp=expectedPeerFingerprint;
    }else if(type==="answer"&&activeCallChallenge?.version===2&&activeCallChallenge.role==="answerer"){
      callId=activeCallChallenge.callId;toFp=activeCallChallenge.peerFp;
      offerNonce=activeCallChallenge.offerNonce;
    }else{
      throw Error("NO_PENDING_V2_OFFER");
    }
    const envelope=await api.createSignedCallChallengeV2({
      type,callId,issued,expires,nonce,fromFp:i.fingerprint,toFp,
      publicKeySpki:i.spki,sdp,privateKey:i.keys.privateKey,
      ...(type==="answer"?{offerNonce}:{})
    });
    if(type==="offer"){
      if(!callChallengeReplayCache.rememberOffer(callId,nonce,{
        from_fp:i.fingerprint,to_fp:toFp,expires
      }))throw Error("CALL_CHALLENGE_CACHE_ERROR");
      activeCallChallenge={version:2,role:"offerer",callId,offerNonce:nonce,peerFp:toFp};
    }
    return JSON.stringify(envelope);
  }
  function dispatchVerifiedPeer(type,s) {
    const fp=s.from_fp||s.fp;
    $("peerFingerprint").textContent=fp;
    $("identityPeerStatus").textContent=expectedPeerFingerprint?t("verifiedSelf"):t("confirmPeer");
    // Signature verification is identity evidence only, not delivery or media proof.
    // Keep the exact verified public-key handoff consumed by friend persistence.
    document.dispatchEvent(new CustomEvent("ezero:peer-signed-verified",{
      detail:{peerFingerprint:fp,peerSpki:s.pub,signalType:type,signatureVerified:true}
    }));
  }
  async function parseSignal(type) {
    const raw=$("remoteSignal").value.trim();
    if (!raw || raw.length>145000)throw Error("INVALID_CODE");
    let s;try{s=JSON.parse(raw);}catch(_){throw Error("INVALID_JSON");}
    if(s?.v===2){
      if(s.type!==type)throw Error("WRONG_MESSAGE_TYPE");
      const i=await identityPromise;if(!i)throw Error("NO_IDENTITY");
      if(!/^[a-f0-9]{64}$/.test(expectedPeerFingerprint||""))throw Error("EXPECTED_PEER_REQUIRED");
      const api=signedCallV2Api();
      const options={
        expectedType:type,expectedToFp:i.fingerprint,expectedFromFp:expectedPeerFingerprint,
        now:Date.now(),replayCache:callChallengeReplayCache
      };
      if(type==="answer"){
        if(activeCallChallenge?.version!==2||activeCallChallenge.role!=="offerer")
          throw Error("NO_PENDING_V2_OFFER");
        options.expectedCallId=activeCallChallenge.callId;
        options.expectedOfferNonce=activeCallChallenge.offerNonce;
      }
      const verified=await api.verifySignedCallChallengeV2(s,options);
      const friendAccess=window.EZERO_FRIEND_ACCESS;
      if(!friendAccess||typeof friendAccess.isBlocked!=="function")
        throw Error("BLOCKLIST_UNAVAILABLE");
      const blocked=friendAccess.isBlocked(verified.from_fp);
      if(blocked!==false)throw Error(blocked===true?"FRIEND_BLOCKED":"BLOCKLIST_UNAVAILABLE");
      if(type==="offer"){
        activeCallChallenge={
          version:2,role:"answerer",callId:verified.call_id,
          offerNonce:verified.nonce,peerFp:verified.from_fp
        };
      }
      dispatchVerifiedPeer(type,s);
      return {type,sdp:verified.sdp,fp:verified.from_fp,version:2};
    }
    // Legacy v1 stays isolated and is never accepted as the Answer to a v2 Offer.
    if (s?.v!==1 || s.type!==type || typeof s.sdp!=="string" ||
        s.sdp.length>120000 || s.sdp.length<100 ||
        !s.sdp.startsWith("v=0") || !s.sdp.includes("a=fingerprint:") ||
        !/^[0-9a-f]{64}$/.test(s.fp||"") || !/^[0-9a-f]{32}$/.test(s.nonce||"") ||
        !Number.isSafeInteger(s.issued) || Math.abs(Date.now()-s.issued)>1800000)throw Error("INVALID_ENVELOPE");
    if(type==="answer"&&activeCallChallenge?.version===2)throw Error("V2_ANSWER_REQUIRED");
    const spki=fromB64(s.pub),fp=await sha256(spki);
    if(spki.length>140||fp!==s.fp)throw Error("FINGERPRINT_ERROR");
    const pub=await crypto.subtle.importKey("spki",spki,{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
    if(!await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},pub,fromB64(s.sig),
      te.encode(signedSignalText(s.type,s.sdp,s.issued,s.nonce))))throw Error("BAD_SIGNATURE");
    const friendAccess=window.EZERO_FRIEND_ACCESS;
    if(!friendAccess||typeof friendAccess.isBlocked!=="function")
      throw Error("BLOCKLIST_UNAVAILABLE");
    const blocked=friendAccess.isBlocked(s.fp);
    if(blocked!==false)throw Error(blocked===true?"FRIEND_BLOCKED":"BLOCKLIST_UNAVAILABLE");
    if(expectedPeerFingerprint&&expectedPeerFingerprint!==s.fp)throw Error("FRIEND_ID_MISMATCH");
    if(type==="offer")activeCallChallenge={version:1,role:"answerer",peerFp:s.fp};
    dispatchVerifiedPeer(type,s);
    return {type,sdp:s.sdp,fp:s.fp,version:1};
  }
  let busy=false;
  function incomingSignalErrorCode(error){
    const raw=String(error?.message||"").toUpperCase();
    const name=String(error?.name||"").toUpperCase();
    if(error?.ezeroSignalPhase==="remote-description")return "REMOTE_DESC_FAILED";
    if(/REPLAY|NONCE_REUSE|CHALLENGE_ALREADY_USED/.test(raw))return "REPLAY_DETECTED";
    if(/BAD_SIGNATURE|SIGNATURE|FINGERPRINT|FRIEND_ID|FRIEND_BLOCKED|PUBLIC_KEY/.test(raw))return "INVALID_SIGNATURE";
    if(/NOTALLOWEDERROR|NOTFOUNDERROR|NOTREADABLEERROR|OVERCONSTRAINEDERROR/.test(name+" "+raw))return "MEDIA_PERMISSION_FAILED";
    if(/SDP|DESCRIPTION/.test(raw))return "BAD_SDP";
    return "INVALID_SIGNAL";
  }
  async function withBusy(fn,propagate=false) {
    if(busy){if(propagate)throw Object.assign(new Error("CALL_BUSY"),{code:"CALL_BUSY"});return;}
    busy=true;
    ["createOffer","acceptOffer","applyAnswer"].forEach(id=>$(id).disabled=true);
    try{return await fn();}catch(error) {
      const msg=String(error?.message||"").slice(0,85);
      const name=String(error?.name||"");
      const stage=msg.includes("VIDEO_TRACK_REQUIRED")?"videoTrackMissing":
        /NotAllowedError|NotFoundError|NotReadableError|OverconstrainedError/.test(name+" "+msg)
        ? "micDenied" : msg.includes("OFFER_REQUIRED") ? "missingOffer" :
          msg.includes("FRIEND_ID_MISMATCH") ? "fingerprintMismatch" : "signalInvalid";
      status(stage,msg);
      if(propagate){
        const code=incomingSignalErrorCode(error);
        if(!peer||peer.connectionState!=="connected")hardHangup(false);
        throw Object.assign(new Error(code),{code});
      }
      if(peer && peer.connectionState!=="connected") hardHangup(false);
    }finally{busy=false;["createOffer","acceptOffer","applyAnswer"].forEach(id=>$(id).disabled=false);}
  }
  function applyIncomingSignal(type){
    if(type!=="offer"&&type!=="answer")
      return Promise.reject(Object.assign(new Error("INVALID_SIGNAL"),{code:"INVALID_SIGNAL"}));
    return withBusy(async()=>{
      let phase="verification";
      try{
        if(type==="offer"){
          const signed=await parseSignal("offer");
          phase="media";
          const p=await initPeer();role="answerer";p.__ezeroPeerFP=signed.fp;
          phase="remote-description";
          await p.setRemoteDescription({type:"offer",sdp:signed.sdp});
          phase="answer-generation";
          await p.setLocalDescription(await p.createAnswer());
          const complete=await iceComplete(p);
          $("localSignal").value=await makeSignal("answer");
          document.dispatchEvent(new CustomEvent("ezero:signal-ready",{detail:{type:"answer"}}));
          status("answerReady",complete?"":"ICE_GATHERING_PARTIAL "+iceSummary(p));
        }else{
          if(!peer||role!=="offerer"||peer.signalingState!=="have-local-offer")throw Error("OFFER_REQUIRED");
          const signed=await parseSignal("answer");
          peer.__ezeroPeerFP=signed.fp;
          phase="remote-description";
          await peer.setRemoteDescription({type:"answer",sdp:signed.sdp});
          status("iceChecking");
        }
        return true;
      }catch(error){
        const wrapped=new Error(String(error?.message||"INVALID_SIGNAL"));
        wrapped.name=error?.name||"Error";wrapped.ezeroSignalPhase=phase;
        throw wrapped;
      }
    },true);
  }
  $("createOffer").addEventListener("click",()=>withBusy(async()=>{
    const p=await initPeer();role="offerer";
    const dc=p.createDataChannel("ezero-ephemeral",{ordered:true});attachChannel(dc);
    await p.setLocalDescription(await p.createOffer());
    const complete=await iceComplete(p);
    $("localSignal").value=await makeSignal("offer");
    document.dispatchEvent(new CustomEvent("ezero:signal-ready",{detail:{type:"offer"}}));
    status("offerReady",complete?"":"ICE_GATHERING_PARTIAL "+iceSummary(p));
  }));
  $("acceptOffer").addEventListener("click",()=>{applyIncomingSignal("offer").catch(()=>{});});
  $("applyAnswer").addEventListener("click",()=>{applyIncomingSignal("answer").catch(()=>{});});
  async function copyValue(element) {
    const value=element.value;
    if(!value) return false;
    try{await navigator.clipboard.writeText(value);return true;}
    catch(_){
      // Permission-safe user-gesture fallback even when the raw-code details are closed.
      const temp=document.createElement("textarea");
      temp.value=value;temp.readOnly=true;
      temp.style.cssText="position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none";
      document.body.appendChild(temp);
      temp.focus();temp.select();
      let copied=false;
      try{copied=document.execCommand?.("copy")===true;}catch(_){}
      temp.remove();
      return copied;
    }
  }
  $("copySignal").addEventListener("click",async()=>{
    const success=await copyValue($("localSignal"));
    status(success?"copied":"shareUnavailable");
    document.dispatchEvent(new CustomEvent("ezero:copy-result",{detail:{success}}));
  });
  $("shareSignal").addEventListener("click",async()=>{
    const textValue=$("localSignal").value;
    if(!textValue)return status("needCode");
    if(navigator.share) {
      try{await navigator.share({title:"E-ZERO WebRTC experimental invite",text:textValue});}
      catch(error){if(error?.name!=="AbortError")status("shareUnavailable");}
    }else status("shareUnavailable");
  });
  $("playRemote").addEventListener("click",()=>{
    const el=$("remoteVideo");el.muted=false;el.play().catch(()=>status("offline","Playback not allowed"));
  });
  $("muteMic").addEventListener("click",()=>{
    if(!localStream)return;
    micMuted=!micMuted;
    localStream.getAudioTracks().forEach(x=>{x.enabled=!micMuted;});
    $("muteMic").textContent=micMuted?"🎙️ Unmute / مائک کھولیں":t("mute");
  });
  $("toggleCamera").addEventListener("click",()=>{
    if(!localStream)return;
    cameraMuted=!cameraMuted;localStream.getVideoTracks().forEach(x=>{x.enabled=!cameraMuted;});
    $("toggleCamera").textContent=cameraMuted?"📷 Camera On / کیمرہ کھولیں":t("cameraOff");
  });
  function discardIncoming() {
    if(unreadExpiry){clearTimeout(unreadExpiry);unreadExpiry=null;}
    if(viewedExpiry){clearTimeout(viewedExpiry);viewedExpiry=null;}
    incoming=null;$("seenMessage").textContent="";$("seenMessage").hidden=true;
    $("incomingItem").hidden=true;$("messageTimer").textContent="";
    $("viewMessage").hidden=false;
  }
  $("sendMessage").addEventListener("click",()=>{
    const textValue=$("sendText").value.trim();
    if(!channel || channel.readyState!=="open")return $("messageStatus").textContent=t("needConnected");
    if(!textValue || textValue.length>2000)return;
    channel.send(JSON.stringify({v:1,kind:"once",id:hex(randomBytes(16)),
      text:textValue,exportAllowed:$("ezeroTextAllowDownload")?.checked===true}));
    $("sendText").value="";
    if($("ezeroTextAllowDownload"))$("ezeroTextAllowDownload").checked=false;
    $("messageStatus").textContent=t("sent");
  });
  $("viewMessage").addEventListener("click",()=>{
    if(!incoming||incoming.opened)return;
    incoming.opened=true;if(unreadExpiry){clearTimeout(unreadExpiry);unreadExpiry=null;}
    $("seenMessage").textContent=incoming.text;$("seenMessage").hidden=false;$("viewMessage").hidden=true;
    // Preserve one-view default. Export only after sender specifically
    // allows it and the recipient explicitly opens the ephemeral message.
    if(incoming.exportAllowed===true){
      document.dispatchEvent(new CustomEvent("ezero:evidence-text-opened",{
        detail:{text:incoming.text,exportAllowed:true,consentSource:"P2P_SENDER_EXPORT_ALLOWED"}
      }));
    }
    incoming.text="";
    $("messageStatus").textContent=t("opened");
    let deadline=Date.now()+300000;
    const countdown=()=>{
      if(!incoming)return;
      const left=Math.max(0,Math.ceil((deadline-Date.now())/1000));
      $("messageTimer").textContent="One view · "+left+"s";
      if(left<=0){discardIncoming();$("messageStatus").textContent=t("expired");return;}
      viewedExpiry=setTimeout(countdown,1000);
    };
    countdown();
  });
  function clearVoiceTransfers() {
    // Hangup detaches the DataChannel close handler before closing it, so
    // pending chunk timers must be cleared synchronously here as well.
    for(const transfer of voiceTransfers.values()){
      if(transfer?.timer)clearTimeout(transfer.timer);
    }
    voiceTransfers.clear();
  }
  function hardHangup(show=true) {
    clearVoiceTransfers();
    if(remoteVideoGuardTimer){clearTimeout(remoteVideoGuardTimer);remoteVideoGuardTimer=null;}
    if(peerDisconnectGuardTimer){clearTimeout(peerDisconnectGuardTimer);peerDisconnectGuardTimer=null;}
    remoteVideoTrackReady=false;
    window.EZERO_ACTIVE_CALL_MODE=null;
    window.EZERO_SELECTED_CALL_MODE=null;
    stopScanner();
    document.dispatchEvent(new CustomEvent("ezero:channel-state",{detail:{connected:false}}));
    if(channel){channel.onmessage=channel.onopen=channel.onclose=null;try{channel.close();}catch(_){}channel=null;}
    if(peer){peer.ontrack=peer.ondatachannel=peer.onconnectionstatechange=null;try{peer.close();}catch(_){}peer=null;}
    if(localStream){localStream.getTracks().forEach(x=>x.stop());localStream=null;}
    remoteStream=null;
    ["localVideo","remoteVideo"].forEach(id=>{const el=$(id);el.pause();el.srcObject=null;});
    $("localSignal").value="";$("remoteSignal").value="";role=null;
    activeCallChallenge=null;
    // A completed, declined, or failed call must not pin the next peer to an old friend.
    expectedPeerFingerprint=null;
    $("sendMessage").disabled=true;$("muteMic").disabled=true;$("toggleCamera").disabled=true;
    discardIncoming();$("sendText").value="";
    $("messageStatus").textContent=t("notConnected");
    if(show)status("idle");
  }
  // Narrow Promise interface for the isolated signaling transport. It exposes
  // only completion/error state; no SDP, keys, fingerprints, or media handles.
  window.EZERO_SIGNED_SIGNAL_CONTROL=Object.freeze({
    applyIncoming:applyIncomingSignal
  });
  // Narrow, size-limited interface: no public SDP APIs or media-track access.
  // The voice recorder exists separately and only uses this connected DataChannel.
  // Minimal peer-profile channel, never a public photo upload endpoint.
  // The peer's fingerprint comes from the cryptographically signed call
  // envelope, NEVER from an untrusted name/photo or incoming profile object.
  window.EZERO_PEER_PROFILE_TRANSPORT=Object.freeze({
    connected:()=>!!channel&&channel.readyState==="open" &&
      peer?.connectionState==="connected" &&
      /^[a-f0-9]{64}$/.test(peer?.__ezeroPeerFP||""),
    remoteVideoReady:()=>remoteVideoTrackReady&&!!peer&&
      peer.getReceivers().some(receiver=>receiver.track?.kind==="video"&&receiver.track.readyState==="live"),
    peerFingerprint:()=>!!channel&&channel.readyState==="open" &&
      peer?.connectionState==="connected"?peer.__ezeroPeerFP||"": "",
    send:(name,avatar)=>{
      if(!window.EZERO_PEER_PROFILE_TRANSPORT.connected())return false;
      if(typeof name!=="string"||name.trim().length<1||name.trim().length>40 ||
         typeof avatar!=="string" || avatar.length>12000 ||
         (avatar!=="" && !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(avatar)))
        return false;
      const encoded=JSON.stringify({v:3,kind:"public-profile",
        name:name.trim(),avatar});
      if(encoded.length>14000)return false;
      channel.send(encoded);return true;
    }
  });
  // Staging only. No camera/mic access, recording, or local storage here.
   // Any recording must be started by the separately consent-gated UI.
   window.EZERO_RECORD_CONSENT_TRANSPORT=Object.freeze({
     connected:()=>window.EZERO_PEER_PROFILE_TRANSPORT.connected(),
     peerFingerprint:()=>window.EZERO_PEER_PROFILE_TRANSPORT.peerFingerprint(),
     send:(action,id)=>{
       if(!["request","allow","deny","start","stop"].includes(action)||
          !/^[a-f0-9]{32}$/.test(id)||!channel||
          channel.readyState!=="open"||
          !window.EZERO_PEER_PROFILE_TRANSPORT.connected())return false;
       channel.send(JSON.stringify({v:5,kind:"record-consent",action,id}));
       return true;
     }
   });
   window.EZERO_VOICE_TRANSPORT=Object.freeze({
    connected:()=>!!channel&&channel.readyState==="open",
    send:(mime,encoded,exportAllowed=false)=>{
      if(!channel||channel.readyState!=="open")return false;
      if(!["audio/webm","audio/mp4","audio/ogg"].includes(mime)||
         typeof encoded!=="string"||encoded.length<4||encoded.length>350000||
         encoded.length%4!==0||!/^[A-Za-z0-9+/=]+$/.test(encoded))return false;
      const chunkSize=12000,total=Math.ceil(encoded.length/chunkSize);
      if(total<1||total>30)return false;
      const id=hex(randomBytes(16)),payloads=[];
      for(let seq=0;seq<total;seq++){
        payloads.push(JSON.stringify({v:3,kind:"voice-chunk",id,mime,seq,total,
          audio:encoded.slice(seq*chunkSize,(seq+1)*chunkSize),
          exportAllowed:exportAllowed===true}));
      }
      const queued=payloads.reduce((sum,item)=>sum+item.length,0);
      if((Number(channel.bufferedAmount)||0)+queued>512*1024)return false;
      try{for(const payload of payloads)channel.send(payload);return true;}
      catch(_){try{channel.send(JSON.stringify({v:3,kind:"voice-abort",id}));}catch(__){}
        return false;}
    }
  });
  $("hangup").addEventListener("click",()=>hardHangup());
  $("closeAll").addEventListener("click",()=>hardHangup());
  const dialog=$("policyDialog");
  $("openPolicy").addEventListener("click",()=>{
    dialog.hidden=false;document.body.classList.add("dialogOpen");$("closePolicy").focus();
  });
  function closePolicy(){dialog.hidden=true;document.body.classList.remove("dialogOpen");$("openPolicy").focus();}
  $("closePolicy").addEventListener("click",closePolicy);
  document.addEventListener("keydown",e=>{
    if(dialog.hidden)return;
    if(e.key==="Escape"){e.preventDefault();closePolicy();}
    if(e.key==="Tab") {
      const list=[...dialog.querySelectorAll("button:not([disabled])")];
      if(!list.length)return;
      if(e.shiftKey && document.activeElement===list[0]) {e.preventDefault();list[list.length-1].focus();}
      if(!e.shiftKey && document.activeElement===list[list.length-1]) {e.preventDefault();list[0].focus();}
    }
  });
  document.addEventListener("visibilitychange",()=>{if(document.hidden)stopScanner();});
  window.addEventListener("pagehide",()=>{hardHangup(false);identity=null;expectedPeerFingerprint=null;activeCallChallenge=null;});
})();
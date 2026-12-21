# E-ZERO Identity & Device Security Contract V2.1
**Date:** 2026-12-21  
**Status:** DESIGN ONLY — NOT IMPLEMENTED — NOT APPROVED FOR DEPLOYMENT  
**Baseline:** main at 477b98aebb5b9a08aeadf57b386a161c42860aed  
**Branch:** ezero-identity-security-contract-v2-docs-20261221

## 1. مقصد اور محفوظ حدود

یہ دستاویز مستقبل کے E-ZERO account، Root authority، device enrollment، recovery اور backup کے لیے مختصر حفاظتی معاہدہ ہے۔

- یہ صرف دستاویز ہے؛ کوئی ایپ، Worker، API، database، key، secret، FID، FCM، Android، Render یا Cloudflare setting تبدیل نہیں کی گئی۔
- کامیاب a05 calling baseline، permanent friend QR، saved friends، fingerprints، audio/video، block/delete اور موجودہ فون کا data محفوظ رہے گا۔
- کوئی reset، migration، redesign، STUN/TURN/ICE تبدیلی یا deployment اس دستاویز سے منظور نہیں۔
- CI، static test، branch یا design حقیقی سرور یا دو فون پر کامیابی کا ثبوت نہیں۔

## 2. مجوزہ اختیار کا ماڈل — Hybrid

یہ V2 کی مجوزہ architecture decision ہے؛ ابھی نافذ نہیں۔

**A. E-ZERO Platform Administration**
- پلیٹ فارم، سرور، availability، abuse response، infrastructure اور عمومی security policy سنبھالے۔
- کسی صارف کی private messages، private keys یا Root key تک رسائی نہ ہو۔
- کسی صارف کا Root بدلنے، اس کے فون کو خاموشی سے approve کرنے یا اس کے دوستوں کو reset کرنے کا اختیار نہ ہو۔
- بڑے platform-wide حساس کام دو مجاز administrators کی منظوری اور audit کے ساتھ ہوں۔
- ہنگامی platform suspension صرف سروس کی حفاظت کے لیے ہو؛ اسے user Root/device ownership تبدیل کرنے کا راستہ نہ بنایا جائے۔

**B. ہر صارف کا اپنا User Root**
- صرف اپنے account کے trusted devices، Root recovery اور حساس account فیصلوں کا اختیار رکھے۔
- دوسرے صارفین یا E-ZERO infrastructure کو administer نہ کرے۔
- Root کی منظوری ہر بار واضح، تازہ challenge اور مخصوص device/action سے بندھی ہو۔

**C. مرکزی E-ZERO verification service**
- account، Root، device اور revocation records کی authoritative جانچ کرے۔
- کسی client کے دعوے یا AI کی سفارش پر اعتماد نہ کرے۔
- service operator اور user Root کے اختیارات الگ رکھے؛ کوئی hidden admin bypass نہ ہو۔

**بنیادی اصول:** Platform Admin پلیٹ فارم چلاتا ہے؛ User Root اپنا account/device اختیار چلاتا ہے۔ دونوں ایک دوسرے کی جگہ نہیں لے سکتے۔

## 3. تین الگ شناختیں — انہیں کبھی نہ ملائیں

| حصہ | کام | کیا نہیں ہے |
|---|---|---|
| Account Passkey / WebAuthn | صارف کا account login | Root key یا کسی خاص فون کی منظوری نہیں |
| User Root Key | اپنے account کے حساس فیصلوں کی منظوری | عام login passkey یا فون کی Device Key نہیں |
| Device Key | ہر installation/فون کی الگ شناخت | account owner یا Root authority کا ثبوت نہیں |

### لازمی اصول
- WebAuthn صرف standard registration/assertion اور server challenge کے ذریعے استعمال ہو۔ اس کی private key کو DPoP/JWT یا عام app signing key نہ سمجھیں۔
- IndexedDB میں non-extractable key کو hardware-backed یا محفوظ recovery والی key قرار نہ دیں۔ XSS یا same-origin malicious script اس key سے operation چلا سکتی ہے۔
- Android Device Key ہر installation کے لیے نئی ہو؛ Android Keystore استعمال ہو، hardware backing صرف تب claim ہو جب device پر verify ہو۔
- Device یا Root private key کو cloud backup، export یا دوسرے فون پر copy نہ کریں۔
- نئی installation یا نیا فون نیا Device Key بنائے اور دوبارہ enrollment کرے۔

## 4. Account login اور WebAuthn

- Server fresh، مختصر مدت اور single-use challenge بنائے۔
- Server challenge، exact expected origin، RP ID، signature، credential/account binding، expiry اور credential status خود verify کرے۔
- ہر account میں متعدد authenticators/passkeys کی گنجائش ہو؛ جہاں ممکن ہو دوسری passkey یا FIDO security key پہلے سے register کی جائے۔
- passkey add/remove، recovery بدلنے، نیا device approve کرنے یا Root action سے پہلے recent re-authentication لازم ہو۔
- صارف کو اپنے authenticators دیکھنے، نام دینے اور revoke کرنے کا آسان صفحہ ملے؛ تبدیلی پر اطلاع دی جائے۔
- Synced passkey سہولت ہے؛ یہ کسی مخصوص E-ZERO فون کو trusted ثابت نہیں کرتی۔ Google login لازمی نہ ہو۔

## 5. Device enrollment اور Root approval

1. صارف پہلے سے registered authenticator سے account میں login کرے۔
2. نئی installation مقامی طور پر نیا Device Key بنائے۔
3. Server account، device public-key fingerprint، مقصد اور expiry سے بندھا single-use challenge دے۔
4. Device private key کے possession کا ثبوت دے۔
5. User Root اسی مخصوص device اور action کو الگ تازہ challenge کے ساتھ approve کرے۔
6. Server account، Root، device، challenge اور revocation کو ایک atomic عمل میں verify اور record کرے۔
7. صارف کو اطلاع ملے اور وہ device دیکھ یا revoke کر سکے۔

**ناکامی کا اصول:** کوئی بھی لازمی check ناکام یا unavailable ہو تو device trusted نہ بنے۔ Client کا verified=true یا خود بتایا ہوا account/device ID کافی نہیں۔

### Attestation
- عام استعمال میں ہر فون سے attestation لازمی نہ بنائیں۔
- high-risk enrollment/Root کارروائی میں صرف وہاں attestation لیں جہاں supported، ضروری اور server پر verify ہو سکے۔
- unsupported attestation کو کامیاب نہ دکھائیں؛ واضح متبادل verification یا محدود access دیں۔
- Attestation فون/key کے ماحول کا ثبوت ہے؛ یہ انسان، Root approval یا محفوظ app behavior کا مکمل ثبوت نہیں۔

### Root Session issuer اور enrollment کے لازمی blockers — V2.1 review

یہ حصہ موجودہ source review کے نتائج درج کرتا ہے؛ یہ کسی candidate کو فعال یا محفوظ قرار نہیں دیتا۔

**1. Root Session issuer — BLOCKED / UNKNOWN_NOT_PROVEN**
- موجودہ `main` میں فعال Root Session issuer یا قابلِ تصدیق issuance endpoint ثابت نہیں۔
- Root Session جاری کرنے والے service، اس کے مالک/اختیار، Root identity proof، Root registry bootstrap اور signing-key custody کی تحریری و source-level تصدیق پہلے لازم ہے۔
- `ROOT_SESSION_HMAC_KEY` یا کوئی دوسرا secret بنا دینا issuer، Root ownership یا محفوظ session issuance کا متبادل نہیں۔
- جب تک issuer اور registry کی authority ثابت نہ ہو، Root Session format، secret provisioning یا runtime implementation شروع نہ ہو۔

**2. Challenge سے پہلے Root authentication — FAIL in reviewed candidate**
- زیرِ جائزہ الگ Worker candidate میں `start()`، Root Session verify کیے بغیر Android enrollment challenge بنا سکتا ہے؛ `rootApprove()` پر بعد میں session check ہونا کافی نہیں۔
- درست اصول: challenge جاری کرنے سے پہلے server-side account binding، valid Root Session، Root-to-account ownership، active Root status اور revocation لازماً verify ہوں۔
- کوئی check ناکام، unavailable یا stale ہو تو default نتیجہ DENY ہو؛ challenge نہ بنے اور device pending/trusted نہ ہو۔
- یہ finding candidate کے reviewed source سے متعلق ہے؛ اسے موجودہ active Worker کی خصوصیت نہ سمجھا جائے۔

**3. ایک canonical signed transcript — FAIL / protocol mismatch**
- زیرِ جائزہ historical browser signer اور Worker candidate کے domain tag اور signed fields مختلف ہیں؛ اس لیے انہیں ایک ہی compatible protocol نہیں سمجھا جا سکتا۔
- implementation سے پہلے ایک versioned canonical transcript مقرر ہو، جس میں کم از کم protocol/version، purpose، account/Root binding، device public-key fingerprint، challenge/nonce، expiry، action اور key identifier واضح ہوں۔
- Browser، Worker اور Android ایک ہی byte-level canonicalization، field ordering/encoding، domain separation اور signature profile استعمال کریں۔
- unknown field، duplicate field، alternate encoding، missing binding، wrong purpose، expired/replayed nonce یا version mismatch کو reject کیا جائے۔
- صرف tag یا header بدل کر مسئلہ حل شدہ نہ سمجھیں؛ مشترک positive/negative test vectors تینوں clients پر لازمی ہیں۔

**4. Authority boundaries — implementation سے پہلے ثابت کریں**
- Root registry کا پہلا اندراج کون بناتا ہے، Root key rotation/recovery کون منظور کرتا ہے، اور compromised Root کو کون revoke کر سکتا ہے—ہر عمل کا واضح owner اور audit trail ہو۔
- Platform Admin operational service suspend کر سکتا ہے، مگر user Root کو خاموشی سے replace، impersonate یا user device approve نہیں کر سکتا۔
- Root اپنے account کے devices approve/revoke کرتا ہے؛ مرکزی verification service ہر request پر ownership اور revocation چیک کرتی ہے۔
- Root recovery یا registry migration میں کوئی emergency bypass نہ ہو؛ اگر محفوظ ثبوت دستیاب نہ ہو تو کارروائی روک دی جائے۔

**5. Implementation gate**
- پہلے issuer authority، registry bootstrap، revocation source، canonical transcript، session lifetime/rotation اور key custody کا منظور شدہ architecture record مکمل ہو۔
- پھر الگ isolated implementation، protocol vectors، concurrency/replay/revocation tests اور independent review ہوں۔
- یہ دستاویز کسی Worker candidate، API، secret، database، deployment یا main branch کو activate کرنے کی اجازت نہیں دیتی۔

## 6. Root اور Account recovery

Recovery login کا آسان bypass نہیں؛ یہ الگ high-risk کارروائی ہے۔

- صارف کو پہلے سے دوسری passkey/authenticator register کرنے کی ترغیب دیں۔
- recovery codes high-entropy، single-use اور rate-limited ہوں؛ server صرف مناسب one-way hash رکھے؛ استعمال ایک atomic transaction میں consume ہو اور پھر rotate ہوں۔
- E-ZERO کا مجوزہ ہدف کم از کم 128-bit randomness فی code ہے؛ یہ E-ZERO کا ہدف ہے، NIST کی لازمی حد نہیں۔
- SMS یا email اکیلے Root approval یا high-risk device checks کو bypass نہ کر سکیں۔
- recovery contact پہلے سے register اور verify ہو؛ اسے بعد میں recovery کے دوران شامل کرکے فوری اعتماد نہ دیا جائے۔
- ہر recovery پر موجود trusted channel کو اطلاع، audit record اور active devices/sessions کا review دیا جائے۔
- Root recovery کے لیے عام account recovery سے زیادہ مضبوط ثبوت لازم ہو۔ ثبوت ناکافی ہو تو Root خاموشی سے reset نہ ہو؛ حساس کارروائیاں محدود رہیں۔
- concurrent recovery میں صرف ایک transaction کامیاب ہو؛ replay، expired challenge اور duplicate code ناکام ہوں۔

## 7. Backup اور restore

- صرف صارف کی منظور شدہ عام معلومات، مثلاً display names/preferences، backup کے قابل ہوں۔
- Backup client-side encrypt ہو؛ encryption key random اور high-entropy ہو، الگ محفوظ recovery/envelope scheme کے ذریعے protect ہو۔
- Server کو plaintext backup یا Device/Root private keys نہ ملیں۔
- Device/Root private keys کبھی backup نہ ہوں؛ restored data سے device trust خودکار طور پر واپس نہ آئے۔
- Restore کے بعد friend trust، block، device revocation اور authorization دوبارہ authoritative records سے verify ہوں۔
- versioning، integrity، rollback protection، key rotation، deletion اور failed restore کا طریقہ implementation سے پہلے test ہو۔
- Android Restore Credentials صرف optional سہولت ہے؛ یہ Root recovery، attestation یا cross-platform حل نہیں۔

## 8. QR، دوست اور calling کی حفاظت

- Permanent friend QR صرف identity discovery/friend request کے لیے ہے؛ یہ login، secret، recovery یا device approval نہیں۔
- QR scan سے دوستی خودکار نہ ہو؛ شناخت/fingerprint دکھا کر صارف کی واضح save/accept کارروائی لازم ہو۔
- Call invite الگ، عارضی، محدود مقصد والا اور expiry/replay protection کے ساتھ ہو۔
- ایک دوست کو block/delete کرنے سے دوسرے دوست یا fingerprints متاثر نہ ہوں۔
- Restore یا نئی identity feature موجودہ دوستوں، block records یا a05 calling کو reset نہ کرے۔

## 9. Sessions، server اور data protection

- Account، Root، device اور revocation کے لیے ایک واضح authoritative service منتخب ہو؛ متعدد Workers میں غیر مربوط authority نہ بنائیں۔
- Sessions مختصر مدت، server-issued، revocable اور privilege change کے بعد rotate ہوں۔
- Browser same-origin session کے لیے مناسب host-only Secure، HttpOnly، SameSite cookies اور CSRF protection استعمال کریں۔
- Bearer tokens، passwords، recovery codes یا secrets URL، logs، localStorage، IndexedDB، notifications یا crash reports میں نہ رکھیں۔
- ہر protected operation پر server-side authorization ہو؛ login ہونا Root approval یا trusted device ہونے کے برابر نہیں۔
- WebAuthn origin/RP ID اور browser request origins exact verify ہوں؛ permissive CORS workaround نہ ہو۔
- Revocation کا ایک authoritative version/state ہو؛ اسے پڑھنا ممکن نہ ہو تو high-risk action fail closed ہو۔
- enrollment، recovery، revoke اور sensitive state change atomic ہوں؛ partial database failure میں approval نہ بچے۔
- challenge purpose، expiry، one-time use، replay defense، idempotency، rate limits، account/device limits اور audit retention واضح ہوں۔
- ایک مشترک HMAC secret کئی services میں پھیلانے سے گریز؛ issuer، key custody اور token profile طے ہونے کے بعد ہی standard asymmetric design منتخب ہو۔
- HTTPS/TLS لازمی؛ certificate error یا insecure HTTP پر خاموش fallback نہیں۔
- Wi-Fi، router، DNS اور captive portal کو غیر معتبر سمجھیں؛ کسی جعلی E-ZERO page کو secret نہ دیں۔
- Links/QR کے destination کی جانچ، allowlist، redirect، expiry اور replay checks ہوں۔
- صرف reviewed E-ZERO endpoints اور واضح طور پر منظور شدہ providers کو data بھیجا جائے؛ hidden analytics/ads/tracking نہ ہوں۔
- Server-side requests کو private networks اور cloud metadata endpoints تک پہنچنے سے روکا جائے۔
- logs میں صرف ضرورت کا کم سے کم data؛ access، retention اور secret redaction واضح ہوں۔

### IP اور WebRTC
Signaling relay بذاتِ خود caller کا IP دوسرے caller سے نہیں چھپاتا۔ Server بھی connecting IP دیکھ سکتا ہے؛ direct WebRTC میں peer کو network معلومات ظاہر ہو سکتی ہیں۔ کسی مکمل anonymity کا وعدہ نہ کریں۔ Relay-only یا STUN/TURN/ICE کی تبدیلی الگ privacy review، دو حقیقی فون کے test اور الگ منظوری کے بغیر نہیں ہوگی۔ a05 calling settings اس دستاویز سے تبدیل نہیں ہوں گی۔

## 10. AI کی حد

- AI صرف کم سے کم، privacy-filtered event metadata سے خطرے کی وضاحت اور انسانی review کی سفارش دے سکتا ہے۔
- AI کبھی Root approve، device enroll/revoke، account recover/reset، unblock یا security policy تبدیل نہیں کرے گا۔
- private keys، recovery codes، session tokens، raw FCM token، full FID، call invite secrets، SDP، audio/video یا private messages AI کو نہ بھیجیں۔
- اصل فیصلہ deterministic server-side checks اور واضح مجاز انسانی کارروائی کریں۔
- untrusted event text سے prompt injection اور monitoring access/retention کے خطرات بھی test ہوں۔

## 11. لازمی threat tests

کم از کم یہ حملے/غلطیاں test ہوں:

- فون گم/چوری، unlocked phone، reinstall، restore اور پرانے فون کی revocation۔
- passkey provider compromise، تمام authenticators کا ضائع ہونا، recovery fraud۔
- Root key چوری/گم، غلط replacement، دو متضاد Root approvals۔
- QR screenshot/replay، جعلی identity، غلط QR purpose، invite leakage۔
- غلط WebAuthn origin/RP ID/challenge، credential/account substitution۔
- XSS، malicious extension، client-side key misuse۔
- FID duplicate/rotation، FCM delayed/duplicate/stale wake، expired/revoked invite۔
- concurrent enrollment/recovery/revocation، database failure، outbox failure۔
- server/Worker compromise، secret leak، stale cache، cross-service revocation delay۔
- attestation unavailable/downgrade، backup rollback، AI false positive۔

## 12. Release سے پہلے لازمی منظوری

ہر مرحلہ الگ ثبوت دے؛ ایک green CI کافی نہیں۔

1. **Architecture:** Platform Admin، User Root، account authority، issuer، canonical origin/RP ID، data ownership اور key custody منظور ہوں۔
2. **Protocol:** WebAuthn positive/negative vectors، origin، challenge، expiry، replay اور credential lifecycle tests۔
3. **Atomicity:** concurrent approvals/recovery/revocation، injected database failure اور restart کے بعد replay tests۔
4. **Recovery:** lost device، lost authenticators، consumed/duplicate codes، notification اور Root recovery abuse tests۔
5. **Android:** supported phones پر Keystore matrix، attestation behavior، new-install key اور no-key-backup test۔
6. **Backup:** wrong key، corruption، rollback، delete، interrupted restore اور trust revalidation۔
7. **Privacy:** CSP/XSS، CSRF، logs، analytics، crash reports، outbound destinations، TLS اور malicious QR/link tests۔
8. **Real network:** public Wi-Fi/mobile data، دو حقیقی فون پر WebRTC IP visibility اور provider visibility کی دستاویز۔
9. **Compatibility:** supported Android/browser versions، non-GMS path، Urdu/English/Arabic، accessible recovery اور no forced Google account۔
10. **Independent review:** residual risks، incident response، monitoring، cost/abuse limits اور owner approval۔

Release evidence الگ label ہو:
- **SOURCE:** code inspection
- **CI:** automated tests/build
- **WORKER/SERVER:** deployed endpoint and runtime evidence
- **RENDER:** actual deployed build/config evidence
- **REAL PHONE:** actual device behavior

ایک درجے کا PASS دوسرے درجے کا PASS نہیں بنتا۔

## 13. موجودہ حقیقت اور فیصلے

| موضوع | فیصلہ | موجودہ ثبوت |
|---|---|---|
| Platform Admin + User Root hybrid | PROPOSED | design only؛ نافذ نہیں |
| Account Passkey/WebAuthn service | FUTURE | active account authority ثابت نہیں |
| Root key/issuer | BLOCKED | موجودہ main میں active Root Session issuer ثابت نہیں |
| Android Device Key enrollment | FUTURE | isolated design/tests؛ end-to-end trust ثابت نہیں |
| Attestation | FUTURE / RISK-BASED | policy design only |
| Recovery/backup | FUTURE | active service ثابت نہیں |
| DPoP | DEFER | الگ key اور protocol review درکار |
| AI security monitor | ADVISORY ONLY | کوئی فیصلہ سازی اختیار نہیں |
| Permanent friend QR | PRESERVE | موجودہ workflow نہ بدلے |
| a05 calling/friends | PRESERVE | کوئی تبدیلی منظور نہیں |

### ممنوع فیصلے
- Platform Admin کو user Root یا private keys کا hidden access دینا۔
- email/SMS یا friend QR/call invite سے Root/device approval bypass کرنا۔
- Device/Root private key cloud backup کرنا۔
- IndexedDB non-extractable کو hardware-backed کہنا۔
- WebAuthn private key کو arbitrary DPoP/JWT signing کے لیے استعمال کرنا۔
- AI کو security authority بنانا۔
- غیر ثابت Root issuer کو deploy یا active کہنا۔
- اس design کی بنیاد پر a05، دوستوں، fingerprints یا فون کا data reset کرنا۔

## 14. اگلا محفوظ قدم

اگلا قدم صرف read-only architecture/source review ہے: User Root کی اصل authority، issuer ownership، authoritative registry اور revocation boundary کی تصدیق۔ اس کے بعد الگ threat review اور implementation plan پیش ہو۔ کوئی endpoint، secret، database، FID، FCM، Android runtime، a05 یا deployment تبدیل نہیں ہوگا جب تک اس کے لیے الگ واضح منظوری نہ ہو۔

**No merge. No deployment. No runtime changes. No claim of real-phone verification.**

## 15. معتبر حوالہ جات

- NIST SP 800-63B-4 (2025): https://csrc.nist.gov/pubs/sp/800/63/B/4/final
- NIST Account Recovery: https://pages.nist.gov/800-63-4/sp800-63b.html
- OWASP Authentication: https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html
- OWASP Authorization: https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html
- OWASP Passkey Security: https://cheatsheetseries.owasp.org/cheatsheets/Passkey_Security_Cheat_Sheet.html
- OWASP Session Management: https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
- W3C WebAuthn Level 3: https://www.w3.org/TR/webauthn-3/
- W3C WebRTC IP considerations: https://www.w3.org/TR/webrtc/#ip-addresses
- OWASP TLS: https://cheatsheetseries.owasp.org/cheatsheets/Transport_Layer_Security_Cheat_Sheet.html
- OWASP CSP/HTTP Headers: https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html
- OWASP SSRF: https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html
- OWASP Logging: https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html
- Android Network Security Config: https://developer.android.com/privacy-and-security/security-config
- W3C WebAuthn Level 3 Recommendation (2026): https://www.w3.org/TR/webauthn-3/
- OWASP Key Management: https://cheatsheetseries.owasp.org/cheatsheets/Key_Management_Cheat_Sheet.html
- Android Credential Manager / Restore Credentials: https://developer.android.com/identity/credential-manager

**Evidence note:** یہ standards design کی رہنمائی ہیں؛ یہ E-ZERO implementation یا deployment کا ثبوت نہیں۔

/* E-ZERO contact-first calling | isolated preview.
 * The saved-friend selection controls only previously verified local contacts.
 * Existing signed WebRTC, QR, permissions and trusted inbox remain authoritative.
 * No camera/mic access, persistence, polling or network on selection.
 */
(()=>{"use strict";
const $=id=>document.getElementById(id);
const root=$("ezeroContactFirstDock");
const featureGrid=document.querySelector("#ezeroUnifiedCard .modern-feature-grid");
if(!root||!featureGrid)return;
const KEY="ezero_secure_connect_staging_fingerprints_v0_1";
const FP=/^[a-f0-9]{64}$/;
const copy={
  ur:{head:"👥 دوست منتخب کریں",hint:"پہلے دوست منتخب کریں، پھر اسی دوست کو آڈیو یا ویڈیو کال کریں۔",
    select:"دوستوں کی فہرست",hide:"فہرست بند کریں",search:"دوست تلاش کریں",
    empty:"ابھی کوئی دوست محفوظ نہیں۔ پہلی محفوظ کال کے لیے QR استعمال کریں۔",
    qr:"＋ نئے دوست کو QR سے ملائیں",unnamed:"دوست منتخب نہیں",saved:"محفوظ شناخت · آن لائن ہونے کی تصدیق نہیں",
    audio:"📞 آڈیو کال",video:"📹 ویڈیو کال",receive:"🔔 کال وصول کرنا فعال کریں",
    selected:"منتخب دوست",pick:"پہلے فہرست سے دوست منتخب کریں۔",
    pending:"درخواست شروع ہو گئی؛ دوسرا فون قبول کرے گا تو رابطہ بنے گا۔",
    busy:"پچھلی کال یا درخواست ختم کریں۔",
    noService:"محفوظ دوستوں کی کال سروس دستیاب نہیں؛ QR استعمال کریں۔",
    deleteFriend:"🗑️ دوست حذف کریں",blockFriend:"⛔ بلاک کریں",unblockFriend:"بلاک ختم کریں",blockedFriends:"بلاک کردہ شناختیں",blockedEmpty:"کوئی بلاک کردہ دوست نہیں",blockedUnavailable:"بلاک فہرست دستیاب نہیں؛ کال روک دی گئی ہے",legacyMigrationWarning:"اصل a05 کے محفوظ دوست ملے ہیں، مگر اس ورژن میں Blocklist موجود نہیں تھی۔ صرف تب تصدیق کریں جب یہ فون اصل a05 سے آ رہا ہو اور آپ نے نئی Block سہولت استعمال نہ کی ہو۔ اگر پہلے نئی Block سہولت استعمال کی تھی تو آگے نہ بڑھیں؛ پرانے بلاک ریکارڈ واپس نہیں لائے جا سکتے۔",legacyMigrationConfirm:"اصل a05 سے محفوظ منتقلی کی تصدیق",legacyMigrationDone:"منتقلی مکمل؛ پرانے دوست محفوظ ہیں اور نئی خالی Blocklist تیار ہے۔",savedAction:"فہرست اپ ڈیٹ ہوگئی",actionError:"اس فون کی مقامی فہرست اپ ڈیٹ نہیں ہوئی",
    peerName:"دوست کا اپنا پروفائل نام",rename:"✎ اپنا رکھا نام",nickname:"اپنا نام رکھیں",saveName:"✓ نام محفوظ کریں",cancelName:"منسوخ",
    fresh:"🔁 نئی کال کا QR بنائیں",freshChoose:"آڈیو یا ویڈیو QR منتخب کریں",freshAudio:"📞 نیا آڈیو QR",freshVideo:"📹 نیا ویڈیو QR",freshBusy:"جاری کال ختم کرنے کے بعد نیا QR بنائیں۔"},
  en:{head:"👥 Choose a friend",hint:"Select a friend first; then call that friend by audio or video.",
    select:"Friends list",hide:"Close list",search:"Search friends",
    empty:"No saved friends yet. Pair the first friend using QR.",
    qr:"＋ Add a friend via QR",unnamed:"No friend selected",saved:"Saved device ID · not verified online",
    audio:"📞 Audio call",video:"📹 Video call",receive:"🔔 Enable incoming calls",
    selected:"Selected friend",pick:"Choose a friend from the list first.",
    pending:"Calling request started; your friend still needs to accept.",
    busy:"Finish the existing call or request first.",
    noService:"Saved-friend service unavailable; use QR instead.",
    deleteFriend:"🗑️ Delete friend",blockFriend:"⛔ Block",unblockFriend:"Unblock",blockedFriends:"Blocked identities",blockedEmpty:"No blocked friends",blockedUnavailable:"Blocklist unavailable; calls are blocked for safety",legacyMigrationWarning:"Saved friends from the original a05 profile were found, but that version had no blocklist. Confirm only if this phone is being upgraded from original a05 and you have never used the newer Block feature. If you used the newer Block feature before, do not continue; missing block records cannot be recovered.",legacyMigrationConfirm:"Confirm safe migration from original a05",legacyMigrationDone:"Migration complete; saved friends are preserved and a new empty blocklist is ready.",savedAction:"Friends list updated",actionError:"Unable to update local friends storage",
    peerName:"Friend's shared profile name",rename:"✎ My nickname",nickname:"Choose nickname",saveName:"✓ Save nickname",cancelName:"Cancel",
    fresh:"🔁 Create new call QR",freshChoose:"Choose an audio or video invitation",freshAudio:"📞 New audio QR",freshVideo:"📹 New video QR",freshBusy:"Hang up the current call before creating a new QR."},
  ar:{head:"👥 اختر صديقًا",hint:"اختر صديقًا أولاً، ثم اضغط الاتصال الصوتي أو المرئي بجواره.",
    select:"قائمة الأصدقاء",hide:"إغلاق القائمة",search:"ابحث عن صديق",
    empty:"لا يوجد أصدقاء محفوظون. استخدم QR للاتصال الأول.",
    qr:"＋ إضافة صديق عبر QR",unnamed:"لم تختر صديقًا",saved:"هوية جهاز محفوظة · حالة الاتصال غير مؤكدة",
    audio:"📞 اتصال صوتي",video:"📹 مكالمة فيديو",receive:"🔔 تفعيل استقبال المكالمات",
    selected:"الصديق المختار",pick:"اختر صديقًا من القائمة أولاً.",
    pending:"بدأ طلب المكالمة؛ يلزم قبول الطرف الآخر.",
    busy:"أنهِ المكالمة أو الطلب الجاري أولاً.",
    noService:"خدمة الأصدقاء غير متاحة؛ استخدم QR.",
    deleteFriend:"🗑️ حذف الصديق",blockFriend:"⛔ حظر",unblockFriend:"إلغاء الحظر",blockedFriends:"الهويات المحظورة",blockedEmpty:"لا توجد هويات محظورة",blockedUnavailable:"قائمة الحظر غير متاحة؛ تم إيقاف الاتصال",legacyMigrationWarning:"تم العثور على أصدقاء محفوظين من إصدار a05 الأصلي، لكنه لم يتضمن قائمة حظر. أكّد فقط إذا كان هذا الهاتف ينتقل من a05 الأصلي ولم تستخدم ميزة الحظر الجديدة من قبل. إذا استخدمت ميزة الحظر الجديدة فلا تتابع؛ لا يمكن استعادة سجلات الحظر المفقودة.",legacyMigrationConfirm:"تأكيد النقل الآمن من a05 الأصلي",legacyMigrationDone:"اكتمل النقل؛ تم الحفاظ على الأصدقاء وإنشاء قائمة حظر فارغة جديدة.",savedAction:"تم تحديث القائمة",actionError:"تعذر تحديث قائمة الأصدقاء المحلية",
    peerName:"اسم ملف الصديق",rename:"✎ الاسم لدي",nickname:"لقب محلي",saveName:"✓ حفظ الاسم",cancelName:"إلغاء",
    fresh:"🔁 إنشاء QR لمكالمة جديدة",freshChoose:"اختر دعوة صوتية أو فيديو",freshAudio:"📞 QR صوتي جديد",freshVideo:"📹 QR فيديو جديد",freshBusy:"أنهِ المكالمة الحالية قبل إنشاء QR جديد."}
};
const tr=k=>(copy[document.documentElement.lang]||copy.ur)[k];
function contacts(){
  try{
    const saved=JSON.parse(localStorage.getItem(KEY)||"[]");
    if(!Array.isArray(saved))return[];
    const seen=new Set();
    return saved.slice(0,50).filter(x=>{
      if(!x||!FP.test(x.fp)||typeof x.name!=="string"||
         !x.name.trim()||x.name.length>40||seen.has(x.fp))return false;
      seen.add(x.fp);return true;
    }).map(x=>({fp:x.fp,spki:typeof x.spki==="string"?x.spki:"",name:x.name.trim(),
      profileName:typeof x.profileName==="string"?x.profileName.trim().slice(0,40):"",
      nickname:x.nickname===true,
      avatar:typeof x.avatar==="string"&&x.avatar.length<=12000&&
        /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(x.avatar)?
          x.avatar:""}));
  }catch(_){return[];}
}
let selected=null,open=false;
const el=(tag,id,cls)=>{
  const node=document.createElement(tag);
  if(id)node.id=id;if(cls)node.className=cls;
  return node;
};
const bar=el("div",null,"ezero-contact-first-bar");
const heading=el("strong","ezeroContactFirstHeading");
const toggle=el("button","ezeroFriendListToggle");
toggle.type="button";toggle.setAttribute("aria-controls","ezeroFriendSidePanel");
toggle.setAttribute("aria-expanded","false");
bar.append(heading,toggle);
const selectedCard=el("div","ezeroSelectedFriendCard","ezero-selected-friend-card");
selectedCard.setAttribute("aria-live","polite");
const initial=el("span","ezeroSelectedFriendInitial","ezero-friend-monogram");
const identity=el("div",null,"ezero-selected-friend-info");
const selectedName=el("strong","ezeroSelectedFriendName");
const selectedNote=el("small","ezeroSelectedFriendNote");
const selectedFingerprint=el("code","ezeroSelectedFriendFingerprint","ezero-peer-fingerprint");
identity.append(selectedName,selectedNote,selectedFingerprint);
selectedCard.append(initial,identity);
const editName=el("button","ezeroSelectedFriendRename","ezero-contact-name-edit");
editName.type="button";editName.hidden=true;
const nameEditPanel=el("div","ezeroContactNameEdit","ezero-contact-name-edit-panel");
nameEditPanel.hidden=true;
const nameInput=el("input","ezeroContactNickname");
nameInput.type="text";nameInput.maxLength=40;nameInput.autocomplete="off";
const saveNickname=el("button","ezeroContactNicknameSave");
saveNickname.type="button";
const cancelNickname=el("button","ezeroContactNicknameCancel");
cancelNickname.type="button";
nameEditPanel.append(nameInput,saveNickname,cancelNickname);
const contactManagement=el("div","ezeroContactManagement","ezero-contact-management");
const removeFriend=el("button","ezeroDeleteSelectedFriend");
const blockFriend=el("button","ezeroBlockSelectedFriend");
removeFriend.type=blockFriend.type="button";removeFriend.hidden=blockFriend.hidden=true;
contactManagement.append(removeFriend,blockFriend);
const actions=el("div","ezeroContactCallActions","ezero-contact-call-actions");
const audio=el("button","ezeroContactAudio"),video=el("button","ezeroContactVideo");
audio.type=video.type="button";
audio.dataset.contactCall="audio";video.dataset.contactCall="video";
actions.append(audio,video);
const fresh=el("button","ezeroFreshQrToggle","ezero-fresh-qr-toggle");
fresh.type="button";fresh.setAttribute("aria-controls","ezeroFreshQrModes");
fresh.setAttribute("aria-expanded","false");
const freshModes=el("div","ezeroFreshQrModes","ezero-fresh-qr-modes");
freshModes.hidden=true;
const freshAudio=el("button","ezeroFreshQrAudio");
const freshVideo=el("button","ezeroFreshQrVideo");
freshAudio.type=freshVideo.type="button";
freshModes.append(freshAudio,freshVideo);
const legacyMigration=el("section","ezeroLegacyA05Migration","ezero-legacy-a05-migration");
legacyMigration.hidden=true;
const legacyWarning=el("p","ezeroLegacyA05MigrationWarning");
const legacyConfirm=el("button","ezeroLegacyA05MigrationConfirm");
legacyConfirm.type="button";
legacyMigration.append(legacyWarning,legacyConfirm);
const notice=el("p","ezeroContactFirstStatus","ezero-contact-first-status");
notice.setAttribute("role","status");notice.setAttribute("aria-live","polite");
const backdrop=el("button","ezeroFriendBackdrop","ezero-friend-backdrop");
backdrop.type="button";backdrop.hidden=true;backdrop.setAttribute("aria-label","Close friends list");
const side=el("aside","ezeroFriendSidePanel","ezero-friend-side-panel");
side.setAttribute("aria-label","Saved friends");
side.hidden=true;
const sideHead=el("div",null,"ezero-friend-side-heading");
const sideTitle=el("strong","ezeroFriendSideTitle");
const close=el("button","ezeroFriendSideClose");
close.type="button";
sideHead.append(sideTitle,close);
const search=el("input","ezeroFriendSideSearch");
search.type="search";search.maxLength=40;search.autocomplete="off";
const list=el("div","ezeroFriendSideList","ezero-friend-side-list");
list.setAttribute("role","listbox");list.setAttribute("aria-label","Saved friends");
const receive=el("button","ezeroFriendEnableIncoming");
receive.type="button";
const qr=el("button","ezeroFriendNewQr");
qr.type="button";
const blockedHeading=el("strong","ezeroBlockedHeading");
const blockedList=el("div","ezeroBlockedIdentities");
side.append(sideHead,search,list,receive,qr,blockedHeading,blockedList);
root.append(legacyMigration,bar,selectedCard,editName,nameEditPanel,contactManagement,actions,fresh,freshModes,notice,backdrop,side);
// Keep the actual invitation QR beside the friend's actions, not under the
// scanner and not halfway down a long settings page. All existing listeners
// refer to these nodes by id; only their visual parent changes.
const callInvitation=$("ezeroAutoPilot");
if(callInvitation)root.append(callInvitation);
let explicitQrIntent=null;
function message(key){notice.textContent=tr(key);}
legacyConfirm.addEventListener("click",()=>{
  const access=window.EZERO_FRIEND_ACCESS;
  if(access?.migrateLegacyA05?.(true)!==true){message("blockedUnavailable");paint();return;}
  paint();message("legacyMigrationDone");
});
function showSide(yes){
  open=Boolean(yes);side.hidden=!open;backdrop.hidden=!open;
  toggle.setAttribute("aria-expanded",String(open));
  // Do not auto-open the Android keyboard over the friend list.
}
toggle.addEventListener("click",()=>showSide(!open));
close.addEventListener("click",()=>showSide(false));
backdrop.addEventListener("click",()=>showSide(false));
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&open)showSide(false);});
function friendAvatar(holder,friend){
  holder.replaceChildren();
  if(friend?.avatar){
    const pic=document.createElement("img");
    pic.src=friend.avatar;pic.alt="";pic.loading="lazy";
    holder.append(pic);
  }else holder.textContent=friend?.name?.charAt(0).toLocaleUpperCase()||"?";
}
const pickFriend=fp=>{
  const person=contacts().find(x=>x.fp===fp);
  if(!person)return;
  selected=fp;message("");nameEditPanel.hidden=true;paint();showSide(false);
};
function paint(){
  const people=contacts();
  if(selected&&!people.some(x=>x.fp===selected))selected=null;
  const person=people.find(x=>x.fp===selected);
  heading.textContent=tr("head");toggle.textContent=tr("select");
  const access=window.EZERO_FRIEND_ACCESS;
  const migrationNeeded=access?.needsLegacyA05Migration?.()===true;
  legacyMigration.hidden=!migrationNeeded;
  legacyWarning.textContent=tr("legacyMigrationWarning");
  legacyConfirm.textContent=tr("legacyMigrationConfirm");
  sideTitle.textContent=tr("select");close.textContent="✕";
  search.placeholder=tr("search");search.setAttribute("aria-label",tr("search"));
  friendAvatar(initial,person);
  selectedName.textContent=person?.name||tr("unnamed");
  selectedNote.textContent=person?
    (person.profileName&&person.profileName!==person.name?
      tr("peerName")+": "+person.profileName+" · ":"")+tr("saved"):
    tr("hint");
  selectedFingerprint.hidden=!person;
  selectedFingerprint.textContent=person?"SHA-256 · "+person.fp:"";
  editName.hidden=!person;
  removeFriend.hidden=blockFriend.hidden=!person;
  editName.textContent=tr("rename");
  removeFriend.textContent=tr("deleteFriend");
  blockFriend.textContent=tr("blockFriend");
  nameInput.placeholder=tr("nickname");
  saveNickname.textContent=tr("saveName");
  cancelNickname.textContent=tr("cancelName");
  audio.textContent=tr("audio");video.textContent=tr("video");
  receive.textContent=tr("receive");qr.textContent=tr("qr");
  fresh.textContent=tr("fresh");
  freshAudio.textContent=tr("freshAudio");
  freshVideo.textContent=tr("freshVideo");
  audio.disabled=video.disabled=!person;
  toggle.setAttribute("aria-label",tr("select"));
  blockedHeading.textContent=tr("blockedFriends");
  blockedList.replaceChildren();
  let blocked=[];
  try{
    const access=window.EZERO_FRIEND_ACCESS;
    if(!access||typeof access.listBlocked!=="function")throw new Error("BLOCKLIST_UNAVAILABLE");
    blocked=access.listBlocked();
  }catch(_){const unavailable=el("small");unavailable.textContent=tr("blockedUnavailable");blockedList.append(unavailable);}
  if(!blocked.length&&!blockedList.childNodes.length){const empty=el("small");empty.textContent=tr("blockedEmpty");blockedList.append(empty);}
  for(const fp of blocked){
    const row=el("div",null,"ezero-blocked-row");
    const hint=el("code");hint.textContent=fp.slice(0,10)+"…"+fp.slice(-7);
    const undo=el("button");undo.type="button";undo.textContent=tr("unblockFriend");
    undo.addEventListener("click",()=>{
      if(window.EZERO_FRIEND_ACCESS?.unblock?.(fp))paint();
      else message("actionError");
    });
    row.append(hint,undo);blockedList.append(row);
  }
  const query=search.value.trim().toLocaleLowerCase();
  const found=people.filter(x=>
    x.name.toLocaleLowerCase().includes(query)||
    x.profileName.toLocaleLowerCase().includes(query));
  list.replaceChildren();
  if(!found.length){
    const p=el("p");p.className="ezero-contact-empty";
    p.textContent=people.length?tr("pick"):tr("empty");list.append(p);
  }
  for(const friend of found){
    const button=el("button",null,"ezero-friend-option");
    button.type="button";button.setAttribute("role","option");
    button.setAttribute("aria-selected",String(friend.fp===selected));
    button.dataset.friendFp=friend.fp;
    const avatar=el("span",null,"ezero-friend-monogram");
    friendAvatar(avatar,friend);
    const names=el("span");names.className="ezero-friend-names";
    const name=el("strong");name.textContent=friend.name;
    const peerFp=el("code",null,"ezero-peer-fingerprint");
    peerFp.textContent="SHA-256 · "+friend.fp;
    names.append(name,peerFp);
    if(friend.profileName&&friend.profileName!==friend.name){
      const own=el("small");own.textContent=tr("peerName")+": "+friend.profileName;
      names.append(own);
    }
    button.append(avatar,names);
    button.addEventListener("click",()=>pickFriend(friend.fp));
    list.append(button);
  }
}
function ensureSignedCallReady(){
  const workspace=$("ezeroAutoPilot");
  if(workspace)workspace.hidden=false;
}
function contactCall(kind){
  if(!selected)return message("pick");
  const api=window.EZERO_TRUSTED_SAVED_CALL;
  if(!api?.prepare)return message("noService");
  // This explicit click is the sole trigger; the original call button
  // starts authenticated signaling and requests camera/mic as appropriate.
  if(!api.prepare(selected,kind))return message("busy");
  message("pending");showSide(false);
  ensureSignedCallReady();
  const feature=featureGrid.querySelector('[data-modern-select="'+kind+'"]');
  if(feature)feature.click();
}
editName.addEventListener("click",()=>{
  const friend=contacts().find(x=>x.fp===selected);if(!friend)return;
  nameInput.value=friend.name;nameEditPanel.hidden=false;
  nameInput.focus();
});
cancelNickname.addEventListener("click",()=>{nameEditPanel.hidden=true;});
saveNickname.addEventListener("click",()=>{
  const nick=nameInput.value.trim().replace(/\s+/g," ").slice(0,40);
  if(!nick||!selected)return;
  try{
    const list=JSON.parse(localStorage.getItem(KEY)||"[]");
    if(!Array.isArray(list)||!list.some(x=>x.fp===selected))return;
    const next=list.map(x=>x.fp===selected?{...x,name:nick,nickname:true}:x);
    localStorage.setItem(KEY,JSON.stringify(next));
    nameEditPanel.hidden=true;paint();
  }catch(_){message("noService");}
});
function updateSelectedAccess(action){
  if(!selected)return;
  const fp=selected;
  const api=window.EZERO_FRIEND_ACCESS;
  if(!api?.[action]?.(fp)){message("actionError");return;}
  selected=null;nameEditPanel.hidden=true;
  paint();message("savedAction");
}
removeFriend.addEventListener("click",()=>updateSelectedAccess("remove"));
blockFriend.addEventListener("click",()=>updateSelectedAccess("block"));
audio.addEventListener("click",()=>contactCall("audio"));
video.addEventListener("click",()=>contactCall("video"));
fresh.addEventListener("click",()=>{
  const expanded=freshModes.hidden;
  freshModes.hidden=!expanded;
  fresh.setAttribute("aria-expanded",String(expanded));
  if(expanded)message("freshChoose");
});
function startFreshQr(kind){
  const feature=featureGrid.querySelector('[data-modern-select="'+kind+'"]');
  if(!feature||!["audio","video"].includes(kind))return;
  if(window.EZERO_PEER_PROFILE_TRANSPORT?.connected()===true)
    return message("freshBusy");
  showSide(false);
  // A fresh QR is an explicit alternative to calling a saved friend. It
  // must never route through the old selected-contact preparation/receipt.
  window.EZERO_TRUSTED_SAVED_CALL?.cancelForQr?.();
  document.dispatchEvent(new CustomEvent("ezero:explicit-fresh-call-qr",{
    detail:{kind}
  }));
  explicitQrIntent=kind;
  if(callInvitation)callInvitation.hidden=false;
  // Dispatch one synchronous deliberate click to the existing guarded
  // camera/microphone + signed WebRTC signaling engine.
  try{feature.click();}
  finally{explicitQrIntent=null;}
  freshModes.hidden=true;
  fresh.setAttribute("aria-expanded","false");
  message("");
  // Keep position fixed; the QR hub presents the same signed invitation in place.
}
freshAudio.addEventListener("click",()=>startFreshQr("audio"));
freshVideo.addEventListener("click",()=>startFreshQr("video"));
search.addEventListener("input",paint);
receive.addEventListener("click",()=>{
  showSide(false);
  const enable=$("ezeroTrustedEnable");
  if(enable)enable.click();
  else message("noService");
});
qr.addEventListener("click",()=>{
  showSide(false);
  freshModes.hidden=false;
  fresh.setAttribute("aria-expanded","true");
  message("freshChoose");
  // No automatic scroll to a second hidden QR menu.
});
// A top Audio/Video tile is routed to the SELECTED saved friend.
// With saved friends but no selection, show the list instead of
// inadvertently calling an arbitrary contact or starting a QR room.
// With NO saved friends retain the original first-QR workflow.
featureGrid.addEventListener("click",e=>{
  const target=e.target.closest?.('[data-modern-select="audio"],[data-modern-select="video"]');
  if(!target||!featureGrid.contains(target))return;
  // A deliberate fresh QR must bypass selected-contact routing even when
  // several trusted friends are already saved. It is still user-initiated.
  if(explicitQrIntent===target.dataset.modernSelect)return;
  const api=window.EZERO_TRUSTED_SAVED_CALL;
  if(api?.isPending?.())return; // already prepared by nearby contact button
  if(!contacts().length)return; // first QR pairing still works
  if(!selected){
    e.preventDefault();e.stopImmediatePropagation();message("pick");showSide(true);return;
  }
  if(!api?.prepare?.(selected,target.dataset.modernSelect)){
    e.preventDefault();e.stopImmediatePropagation();message(api?"busy":"noService");return;
  }
  ensureSignedCallReady();
  message("pending");
},true);
document.addEventListener("ezero:friend-local-saved",paint);
document.addEventListener("ezero:friend-local-removed",paint);
document.addEventListener("ezero:friend-access-updated",paint);
window.addEventListener("storage",e=>{if(e.key===KEY)paint();});
$("language")?.addEventListener("change",paint);
document.addEventListener("ezero:call-status",e=>{
  if(["idle","micDenied","iceNoRoute","signalInvalid","fingerprintMismatch"].includes(e.detail?.stage))
    message("");
});
paint();
})();

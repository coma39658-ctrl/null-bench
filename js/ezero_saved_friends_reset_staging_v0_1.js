/* E-ZERO: narrowly scoped, device-local saved-friend reset.
 * Clears only the two verified saved-friend stores. It never clears the
 * device identity, profile, call history/consent, block list, or call state.
 * Reset participates in the same exclusive Web Lock as every friend writer.
 */
(()=>{"use strict";
const FRIEND_KEYS=Object.freeze([
  "ezero_secure_connect_staging_fingerprints_v0_1",
  "ezero_secure_connect_staging_identity_contacts_v0_1"
]);
function resetUnlocked(storage){
  let before;
  try{
    before=FRIEND_KEYS.map(key=>[key,storage.getItem(key)]);
  }catch(_){
    return {ok:false,rollbackOk:true,reason:"read-failed"};
  }
  try{
    for(const key of FRIEND_KEYS)storage.removeItem(key);
    for(const key of FRIEND_KEYS){
      if(storage.getItem(key)!==null)throw Error("RESET_VERIFY_FAILED");
    }
    return {ok:true,rollbackOk:true};
  }catch(_){
    let rollbackOk=true;
    for(const [key,value] of before){
      try{
        if(value===null)storage.removeItem(key);
        else storage.setItem(key,value);
        if(storage.getItem(key)!==value)rollbackOk=false;
      }catch(__){rollbackOk=false;}
    }
    return {ok:false,rollbackOk,reason:"remove-or-verify-failed"};
  }
}
async function resetFriendStores(storage){
  const coordinator=window.EZERO_FRIEND_STORE;
  if(!coordinator||typeof coordinator.withLock!=="function")
    return {ok:false,rollbackOk:true,reason:"lock-unavailable"};
  const locked=await coordinator.withLock(()=>resetUnlocked(storage));
  if(!locked||locked.ok!==true)
    return {ok:false,rollbackOk:true,reason:locked?.error||"lock-unavailable"};
  return locked.value;
}
const api=Object.freeze({reset:resetFriendStores,keys:FRIEND_KEYS});
window.EZERO_SAVED_FRIENDS_RESET=api;
const button=document.getElementById("resetSavedFriends");
const status=document.getElementById("resetSavedFriendsStatus");
if(button&&status){
  const words={
    ur:{
      label:"🧹 محفوظ دوست ری سیٹ کریں",
      confirm:"صرف اس فون کی محفوظ دوستوں کی فہرست اور ان کے فنگرپرنٹس صاف ہوں گے۔ مستقل فون شناخت، آپ کی پروفائل، کال ہسٹری، بلاک فہرست اور کال سسٹم محفوظ رہیں گے۔ دوسرے فون پر یہ عمل الگ کرنا ہوگا۔ کیا جاری رکھیں؟",
      done:"اس فون کی محفوظ دوستوں کی دونوں فہرستیں صاف ہوگئیں۔ نیا QR اسکین کرنے کے لیے صفحہ تازہ ہورہا ہے۔",
      failed:"دوستوں کی فہرست محفوظ طریقے سے صاف نہیں ہوسکی۔ کوئی نیا دوست محفوظ نہ کریں؛ دوبارہ کوشش سے پہلے اسٹوریج کی حالت دیکھیں۔",
      cancelled:"ری سیٹ منسوخ ہوگیا؛ کوئی تبدیلی نہیں ہوئی۔"
    },
    en:{
      label:"🧹 Reset saved friends",
      confirm:"This clears only this phone's two saved-friend lists and their fingerprints. Device identity, profile, call history, block list and calling system remain untouched. Repeat separately on the other phone. Continue?",
      done:"Both saved-friend lists on this phone were cleared. Reloading for a fresh QR scan.",
      failed:"Saved friends could not be safely cleared. No new friend was saved; check browser storage before retrying.",
      cancelled:"Reset cancelled; nothing changed."
    },
    ar:{
      label:"🧹 إعادة ضبط الأصدقاء المحفوظين",
      confirm:"سيتم مسح قائمتي الأصدقاء المحفوظتين وبصماتهما على هذا الهاتف فقط. ستبقى هوية الجهاز والملف الشخصي وسجل المكالمات وقائمة الحظر ونظام الاتصال دون تغيير. كرر العملية على الهاتف الآخر بشكل منفصل. هل تريد المتابعة؟",
      done:"تم مسح قائمتي الأصدقاء على هذا الهاتف. جارٍ تحديث الصفحة لمسح QR جديد.",
      failed:"تعذر مسح الأصدقاء بأمان. تحقق من تخزين المتصفح قبل إعادة المحاولة.",
      cancelled:"أُلغيت إعادة الضبط؛ لم يتغير شيء."
    }
  };
  const wordsFor=()=>words[document.documentElement.lang]||words.ur;
  const localize=()=>{button.textContent=wordsFor().label;};
  button.addEventListener("click",async()=>{
    const w=wordsFor();
    if(!window.confirm(w.confirm)){status.textContent=w.cancelled;return;}
    button.disabled=true;
    const result=await resetFriendStores(window.localStorage);
    if(!result.ok){
      button.disabled=false;
      status.textContent=w.failed+(result.rollbackOk?"":" Rollback could not be fully verified.");
      return;
    }
    status.textContent=w.done;
    window.location.reload();
  });
  document.getElementById("language")?.addEventListener("change",localize);
  localize();
}
window.addEventListener("storage",event=>{
  if(FRIEND_KEYS.includes(event.key)&&event.newValue===null)
    window.location.reload();
});
})();
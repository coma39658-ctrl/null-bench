/* E-ZERO: narrowly scoped, device-local saved-friend reset.
 * Clears only the two verified saved-friend stores. It never clears the
 * device identity, profile, call history/consent, block list, or call state.
 */
(()=>{"use strict";
const friendStore=window.EZERO_FRIEND_STORE;
async function resetFriendStores(){
 if(!friendStore||typeof friendStore.reset!=="function")
  return {ok:false,error:"FRIEND_STORE_UNAVAILABLE",rollbackOk:true};
 return await friendStore.reset();
}
const api=Object.freeze({reset:resetFriendStores});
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
    const result=await resetFriendStores();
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
  if(friendStore?.keys?.includes(event.key)&&event.newValue===null)
    window.location.reload();
});
})();
/* E-ZERO per-friend access controls.
 * Block records are independent from saved-friend records and survive deletion.
 * The call engine checks EZERO_FRIEND_ACCESS before accepting signed signals.
 */
(()=>{"use strict";
const FRIENDS="ezero_secure_connect_staging_fingerprints_v0_1";
const BLOCKS="ezero_secure_connect_staging_blocked_fingerprints_v0_1";
const FP=/^[a-f0-9]{64}$/;
const $=id=>document.getElementById(id);
const lang=()=>document.documentElement.lang==="en"?"en":document.documentElement.lang==="ar"?"ar":"ur";
const words={
 ur:{blocked:"بلاک شدہ دوست",block:"بلاک",unblock:"ان بلاک",del:"حذف",audio:"آڈیو کال",video:"ویڈیو کال",confirmBlock:"کیا اس دوست کو بلاک کرنا ہے؟",confirmDelete:"صرف اس دوست کا محفوظ ریکارڈ حذف ہوگا۔ بلاک ریکارڈ برقرار رہے گا۔ کیا جاری رکھیں؟",empty:"کوئی دوست بلاک نہیں۔",blockedTag:"بلاک شدہ",blockedDone:"دوست بلاک ہوگیا۔",unblockedDone:"دوست ان بلاک ہوگیا۔",deleted:"صرف منتخب دوست کا ریکارڈ حذف ہوگیا۔",storeError:"محفوظ ریکارڈ تبدیل نہیں ہوسکا؛ کوئی تبدیلی مکمل تصور نہ کریں۔",callUnavailable:"محفوظ کال کنٹرول دستیاب نہیں۔",callBlocked:"یہ دوست بلاک ہے؛ پہلے ان بلاک کریں۔"},
 en:{blocked:"Blocked friends",block:"Block",unblock:"Unblock",del:"Delete",audio:"Audio call",video:"Video call",confirmBlock:"Block this friend?",confirmDelete:"Only this friend's saved record will be deleted. The block record will remain. Continue?",empty:"No blocked friends.",blockedTag:"Blocked",blockedDone:"Friend blocked.",unblockedDone:"Friend unblocked.",deleted:"Only the selected friend's record was deleted.",storeError:"The saved record could not be changed safely; do not assume the change succeeded.",callUnavailable:"Saved-call controls are unavailable.",callBlocked:"This friend is blocked. Unblock them first."},
 ar:{blocked:"الأصدقاء المحظورون",block:"حظر",unblock:"إلغاء الحظر",del:"حذف",audio:"مكالمة صوتية",video:"مكالمة فيديو",confirmBlock:"هل تريد حظر هذا الصديق؟",confirmDelete:"سيُحذف سجل هذا الصديق فقط، وسيبقى الحظر محفوظاً. هل تريد المتابعة؟",empty:"لا يوجد أصدقاء محظورون.",blockedTag:"محظور",blockedDone:"تم حظر الصديق.",unblockedDone:"تم إلغاء الحظر.",deleted:"تم حذف سجل الصديق المحدد فقط.",storeError:"تعذر تعديل السجل بأمان؛ لا تفترض نجاح العملية.",callUnavailable:"عناصر الاتصال المحفوظ غير متاحة.",callBlocked:"هذا الصديق محظور؛ ألغِ الحظر أولاً."}
};
const t=k=>words[lang()][k]||k;
function read(key,limit){
 let raw;try{raw=localStorage.getItem(key);}catch(_){throw Error("STORAGE_READ_FAILED");}
 if(raw===null)return[];
 let arr;try{arr=JSON.parse(raw);}catch(_){throw Error("STORAGE_INVALID");}
 if(!Array.isArray(arr)||arr.length>limit)throw Error("STORAGE_INVALID");
 const seen=new Set(),out=[];
 for(const fp of arr){if(!FP.test(fp)||seen.has(fp))throw Error("STORAGE_INVALID");seen.add(fp);out.push(fp);}
 return out;
}
function restore(key,before){
 try{
  if(before===null)localStorage.removeItem(key);else localStorage.setItem(key,before);
  if(localStorage.getItem(key)!==before)throw Error("ROLLBACK_READBACK_FAILED");
  return true;
 }catch(_){return false;}
}
function write(key,items){
 const before=localStorage.getItem(key);
 try{
  localStorage.setItem(key,JSON.stringify(items));
  const check=read(key,500);
  if(check.length!==items.length||check.some((v,i)=>v!==items[i]))throw Error("READBACK_FAILED");
  return true;
 }catch(error){
  if(!restore(key,before))throw Error("STORAGE_ROLLBACK_FAILED");
  throw error;
 }
}
function list(){return read(BLOCKS,500);}
function isBlocked(fp){if(!FP.test(fp||""))return false;try{return list().includes(fp);}catch(_){return true;}}
function block(fp){if(!FP.test(fp||""))throw Error("INVALID_FINGERPRINT");const a=list();if(!a.includes(fp))a.push(fp);write(BLOCKS,a);dispatch("blocked",fp);return true;}
function unblock(fp){if(!FP.test(fp||""))throw Error("INVALID_FINGERPRINT");write(BLOCKS,list().filter(x=>x!==fp));dispatch("unblocked",fp);return true;}
function dispatch(action,fp){const detail={action,fingerprint:fp};document.dispatchEvent(new CustomEvent("ezero:friend-access-changed",{detail}));document.dispatchEvent(new CustomEvent("ezero:friend-access-updated",{detail}));}
window.EZERO_FRIEND_ACCESS=Object.freeze({isBlocked,list,listBlocked:list,block,unblock,remove:removeFriend});
function friendRecords(){let a;try{a=JSON.parse(localStorage.getItem(FRIENDS)||"[]");}catch(_){throw Error("FRIENDS_INVALID");}if(!Array.isArray(a)||a.length>50)throw Error("FRIENDS_INVALID");const seen=new Set();for(const x of a){if(!x||!FP.test(x.fp)||typeof x.name!=="string"||!x.name.trim()||x.name.length>40||seen.has(x.fp))throw Error("FRIENDS_INVALID");seen.add(x.fp);}return a;}
function removeFriend(fp){
 const before=friendRecords(),next=before.filter(x=>x.fp!==fp);
 if(next.length===before.length)return false;
 const old=localStorage.getItem(FRIENDS);
 try{
  localStorage.setItem(FRIENDS,JSON.stringify(next));
  const check=friendRecords();if(check.some(x=>x.fp===fp)||check.length!==next.length)throw Error("DELETE_READBACK_FAILED");
  document.dispatchEvent(new CustomEvent("ezero:friend-local-removed",{detail:{fp}}));
  return true;
 }catch(error){if(!restore(FRIENDS,old))throw Error("FRIEND_DELETE_ROLLBACK_FAILED");throw error;}
}
const statusNode=()=>$("ezeroPeopleStatus");
function announce(msg){const n=statusNode();if(n)n.textContent=msg;}
function button(label,cls,fn){const b=document.createElement("button");b.type="button";b.className=cls;b.textContent=label;b.addEventListener("click",fn);return b;}
let blockedMode=false,toolbar=null,observer=null;
function ensureToolbar(){
 const listNode=$("ezeroPeopleList");if(!listNode||toolbar)return;
 toolbar=document.createElement("div");toolbar.className="ezero-friend-access-toolbar";
 const toggle=button(t("blocked")+" (0)","ezero-friend-blocked-toggle",()=>{
  blockedMode=!blockedMode;toggle.setAttribute("aria-pressed",String(blockedMode));renderBlocked();
 });
 toggle.id="ezeroBlockedFriendsToggle";toolbar.append(toggle);
 listNode.parentNode.insertBefore(toolbar,listNode);
 updateToggle();
}
function updateToggle(){const b=$("ezeroBlockedFriendsToggle");if(!b)return;let n=0;try{n=list().length;}catch(_){}b.textContent=t("blocked")+" ("+n+")";b.setAttribute("aria-pressed",String(blockedMode));}
function renderBlocked(){
 const listNode=$("ezeroPeopleList");if(!listNode)return;
 updateToggle();listNode.replaceChildren();
 if(!blockedMode){document.dispatchEvent(new CustomEvent("ezero:friend-access-render-normal"));return;}
 let blocked;try{blocked=list();}catch(_){announce(t("storeError"));return;}
 let saved=[];try{saved=friendRecords();}catch(_){}
 const search=$("ezeroPeopleSearch")?.value.trim().toLocaleLowerCase()||"";
 const rows=blocked.map(fp=>({fp,name:saved.find(x=>x.fp===fp)?.name||fp.slice(0,12)+"…"}))
  .filter(x=>x.name.toLocaleLowerCase().includes(search)||x.fp.includes(search));
 if(!rows.length){const p=document.createElement("p");p.className="ezero-people-empty";p.textContent=t("empty");listNode.append(p);return;}
 for(const item of rows){
  const card=document.createElement("article");card.className="ezero-person-card ezero-friend-access-card";
  const avatar=document.createElement("div");avatar.className="ezero-person-avatar";avatar.textContent=Array.from(item.name)[0]||"E";
  const info=document.createElement("div");info.className="ezero-person-info";
  const name=document.createElement("strong");name.textContent=item.name;
  const small=document.createElement("small");small.textContent=item.fp.slice(0,16)+"… · "+t("blockedTag");
  info.append(name,small);card.append(avatar,info);
  const actions=document.createElement("div");actions.className="ezero-friend-access-actions";
  actions.append(button(t("unblock"),"ezero-friend-unblock",()=>{
   try{unblock(item.fp);announce(t("unblockedDone"));renderBlocked();}catch(_){announce(t("storeError"));}
  }));
  actions.append(button(t("del"),"ezero-friend-delete",()=>{
   if(!confirm(t("confirmDelete")))return;
   try{removeFriend(item.fp);announce(t("deleted"));renderBlocked();}catch(_){announce(t("storeError"));}
  }));
  card.append(actions);listNode.append(card);
 }
}
function refreshDecorations(){const listNode=$("ezeroPeopleList");if(!listNode)return;for(const card of listNode.querySelectorAll(".ezero-person-card")){card.querySelector(".ezero-friend-access-actions")?.remove();delete card.dataset.friendAccessReady;}decorate();}
function decorate(){
 ensureToolbar();if(blockedMode){renderBlocked();return;}
 const listNode=$("ezeroPeopleList");if(!listNode)return;
 let saved;try{saved=friendRecords();}catch(_){announce(t("storeError"));return;}
 for(const card of listNode.querySelectorAll(".ezero-person-card")){
  if(card.dataset.friendAccessReady==="1")continue;
  const small=card.querySelector(".ezero-person-info small");if(!small)continue;
  const exact=card.dataset.friendFingerprint;
  const match=small.textContent.match(/([a-f0-9]{10})/i);
  const item=(exact&&FP.test(exact)?saved.find(x=>x.fp===exact):null)||
    (match?saved.find(x=>x.fp.startsWith(match[1].toLowerCase())):null);
  if(!item)continue;
  card.dataset.friendAccessReady="1";
  const oldRemove=card.querySelector(".ezero-friend-remove");if(oldRemove)oldRemove.hidden=true;
  const actions=document.createElement("div");actions.className="ezero-friend-access-actions";
  const blocked=isBlocked(item.fp);
  const audio=button(t("audio"),"ezero-friend-call-audio",()=>{
   if(isBlocked(item.fp))return announce(t("callBlocked"));
   const api=window.EZERO_TRUSTED_SAVED_CALL;
   const feature=document.querySelector('[data-modern-select="audio"]');
   if(!api?.prepare||!feature)return announce(t("callUnavailable"));
   if(api.prepare(item.fp,"audio"))feature.click();
  });
  const video=button(t("video"),"ezero-friend-call-video",()=>{
   if(isBlocked(item.fp))return announce(t("callBlocked"));
   const api=window.EZERO_TRUSTED_SAVED_CALL;
   const feature=document.querySelector('[data-modern-select="video"]');
   if(!api?.prepare||!feature)return announce(t("callUnavailable"));
   if(api.prepare(item.fp,"video"))feature.click();
  });
  audio.disabled=blocked;video.disabled=blocked;
  const access=button(blocked?t("unblock"):t("block"),blocked?"ezero-friend-unblock":"ezero-friend-block",()=>{
   try{if(isBlocked(item.fp)){unblock(item.fp);announce(t("unblockedDone"));}else{if(!confirm(t("confirmBlock")))return;block(item.fp);announce(t("blockedDone"));}decorate();}
   catch(_){announce(t("storeError"));}
  });
  const del=button(t("del"),"ezero-friend-delete",()=>{
   if(!confirm(t("confirmDelete")))return;
   try{removeFriend(item.fp);announce(t("deleted"));card.remove();updateToggle();}catch(_){announce(t("storeError"));}
  });
  actions.append(audio,video,access,del);card.append(actions);
 }
 updateToggle();
}
function init(){
 ensureToolbar();
 const listNode=$("ezeroPeopleList");
 if(listNode&&window.MutationObserver){observer=new MutationObserver(()=>{if(!blockedMode)decorate();});observer.observe(listNode,{childList:true});}
 $("ezeroPeopleSearch")?.addEventListener("input",()=>{if(blockedMode)renderBlocked();});
 $("ezeroTabFriends")?.addEventListener("click",()=>{blockedMode=false;updateToggle();});
 $("ezeroTabCalls")?.addEventListener("click",()=>{blockedMode=false;updateToggle();});
 $("ezeroTabMissed")?.addEventListener("click",()=>{blockedMode=false;updateToggle();});
 document.addEventListener("ezero:friend-access-render-normal",()=>{blockedMode=false;decorate();});
 document.addEventListener("ezero:friend-access-changed",()=>{updateToggle();if(blockedMode)renderBlocked();else refreshDecorations();});
 document.addEventListener("ezero:friend-local-saved",()=>{if(!blockedMode)decorate();});
 document.addEventListener("ezero:friend-local-removed",()=>{updateToggle();});
 window.addEventListener("storage",e=>{if(e.key===BLOCKS||e.key===FRIENDS){updateToggle();if(blockedMode)renderBlocked();else refreshDecorations();}});
 $("language")?.addEventListener("change",()=>{toolbar=null;const old=$("ezeroBlockedFriendsToggle")?.parentElement;if(old)old.remove();ensureToolbar();if(blockedMode)renderBlocked();else refreshDecorations();});
 decorate();
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
})();
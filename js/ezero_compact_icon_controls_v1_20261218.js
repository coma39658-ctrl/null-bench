/* E-ZERO compact icon controls v1.
 * Presentation/localization only: preserves existing handlers, consent gates,
 * friend records, QR identity, media permissions, signaling and WebRTC.
 */
(()=>{"use strict";
const $=id=>document.getElementById(id);
const language=()=>["ur","en","ar"].includes(document.documentElement.lang)?document.documentElement.lang:"ur";
const words={
 ur:{save:"محفوظ کریں",friendName:"دوست کا نام",friends:"دوست",add:"شامل کریں",audio:"آڈیو",video:"ویڈیو",chat:"چیٹ",history:"ہسٹری",settings:"ترتیبات",home:"گھر",back:"واپس",voice:"وائس",profile:"پروفائل",security:"سکیورٹی",offline:"آف لائن",call:"کال",block:"بلاک",unblock:"اَن بلاک",delete:"حذف",rename:"نام",saveName:"محفوظ",cancel:"منسوخ",receive:"وصول",clear:"صاف",missed:"مس کالز",privacy:"🛡 پرائیویسی اور محفوظ شناخت"},
 en:{save:"Save",friendName:"Friend name",friends:"Friends",add:"Add",audio:"Audio",video:"Video",chat:"Chat",history:"History",settings:"Settings",home:"Home",back:"Back",voice:"Voice",profile:"Profile",security:"Security",offline:"Offline",call:"Call",block:"Block",unblock:"Unblock",delete:"Delete",rename:"Name",saveName:"Save",cancel:"Cancel",receive:"Receive",clear:"Clear",missed:"Missed",privacy:"🛡 Privacy & device identity"},
 ar:{save:"حفظ",friendName:"اسم الصديق",friends:"الأصدقاء",add:"إضافة",audio:"صوت",video:"فيديو",chat:"دردشة",history:"السجل",settings:"الإعدادات",home:"الرئيسية",back:"رجوع",voice:"صوت",profile:"الملف",security:"الأمان",offline:"دون اتصال",call:"اتصال",block:"حظر",unblock:"إلغاء الحظر",delete:"حذف",rename:"الاسم",saveName:"حفظ",cancel:"إلغاء",receive:"استقبال",clear:"مسح",missed:"الفائتة",privacy:"🛡 الخصوصية وهوية الجهاز"}
};
const t=k=>words[language()][k]||k;
const set=(node,icon,key)=>{
 if(!node)return;
 const label=t(key),value=icon+" "+label;
 if(node.textContent!==value)node.textContent=value;
 node.setAttribute("aria-label",label);
};
function privacyPanel(){
 const help=$("ezeroFriendSaveHelp"),settings=document.querySelector('#ezeroViewShell [data-ezero-view="settings"]');
 if(!help||!settings||$("ezeroFriendPrivacyDetails"))return;
 const details=document.createElement("details");
 details.id="ezeroFriendPrivacyDetails";details.className="ezero-privacy-details";
 const summary=document.createElement("summary");summary.textContent=t("privacy");
 details.append(summary,help);
 const tools=settings.querySelector(".ezero-tools-grid");
 if(tools)tools.after(details);else settings.append(details);
}
function apply(){
 set($("ezeroSaveConnectedFriend"),"✓","save");
 const saveLabel=document.querySelector('label[for="ezeroFriendSaveName"]');
 if(saveLabel)saveLabel.textContent="👤 "+t("friendName");
 if($("ezeroFriendSaveName"))$("ezeroFriendSaveName").placeholder=t("friendName");
 set($("ezeroHomeFriends"),"👥","friends");set($("ezeroHomeAddFriend"),"＋","add");
 set($("ezeroViewBack"),"←","back");
 const navIcons={home:"⌂",friends:"👥",chat:"💬",history:"🕘",settings:"⚙"};
 document.querySelectorAll("#ezeroViewNav button[data-ezero-route]").forEach(b=>{
  const key=b.dataset.ezeroRoute;if(navIcons[key])set(b,navIcons[key],key);
 });
 const featureIcons={audio:"☎",video:"▣"};
 document.querySelectorAll(".modern-feature-button[data-modern-select]").forEach(b=>{
  const kind=b.dataset.modernSelect;if(!featureIcons[kind])return;
  const icon=b.querySelector(".modern-feature-icon"),name=b.querySelector(".modern-feature-name");
  if(icon&&icon.textContent!==featureIcons[kind])icon.textContent=featureIcons[kind];
  if(name&&name.textContent!==t(kind))name.textContent=t(kind);
  const note=b.querySelector(".modern-feature-note");if(note)note.hidden=true;
  b.setAttribute("aria-label",t(kind));
 });
 const tools={call:["☎","call"],voice:["🎙","voice"],qr:["＋","add"],profile:["👤","profile"],security:["🔐","security"],offline:["⌁","offline"]};
 document.querySelectorAll(".ezero-tools-grid button[data-ezero-tool]").forEach(b=>{
  const item=tools[b.dataset.ezeroTool];if(!item)return;
  const icon=b.querySelector("span"),label=b.querySelector("strong");
  if(icon&&icon.textContent!==item[0])icon.textContent=item[0];
  if(label&&label.textContent!==t(item[1]))label.textContent=t(item[1]);
  b.setAttribute("aria-label",t(item[1]));
 });
 document.querySelectorAll(".ezero-friend-call-audio,.ezeroContactAudio").forEach(n=>set(n,"☎","audio"));
 document.querySelectorAll(".ezero-friend-call-video,.ezeroContactVideo").forEach(n=>set(n,"▣","video"));
 document.querySelectorAll(".ezero-friend-block,.ezeroBlockSelectedFriend").forEach(n=>set(n,"🚫","block"));
 document.querySelectorAll(".ezero-friend-unblock,.ezeroBlockedIdentities button").forEach(n=>set(n,"🔓","unblock"));
 document.querySelectorAll(".ezero-friend-delete,.ezeroDeleteSelectedFriend").forEach(n=>set(n,"🗑","delete"));
 set($("ezeroSelectedFriendRename"),"✎","rename");
 set($("ezeroContactNicknameSave"),"✓","saveName");set($("ezeroContactNicknameCancel"),"✕","cancel");
 set($("ezeroFriendListToggle"),"👥","friends");
 set($("ezeroFriendEnableIncoming"),"🔔","receive");set($("ezeroFriendNewQr"),"＋","add");
 set($("ezeroFreshQrToggle"),"▦","add");set($("ezeroFreshQrAudio"),"☎","audio");set($("ezeroFreshQrVideo"),"▣","video");
 set($("ezeroTabFriends"),"👥","friends");set($("ezeroTabCalls"),"☎","call");
 set($("ezeroTabMissed"),"🕘","missed");set($("ezeroHistoryClear"),"🗑","clear");
 const addVerified=document.querySelector(".ezero-add-verified-friend");
 if(addVerified&&addVerified.textContent!=="＋ "+t("add"))addVerified.textContent="＋ "+t("add");
 const summary=$("ezeroFriendPrivacyDetails")?.querySelector("summary");
 if(summary&&summary.textContent!==t("privacy"))summary.textContent=t("privacy");
 privacyPanel();
}
let scheduled=false;
const observer=new MutationObserver(()=>{
 if(scheduled)return;scheduled=true;
 queueMicrotask(()=>{scheduled=false;apply();});
});
function init(){
 privacyPanel();apply();
 observer.observe(document.body,{subtree:true,childList:true});
 $("language")?.addEventListener("change",apply);
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
})();
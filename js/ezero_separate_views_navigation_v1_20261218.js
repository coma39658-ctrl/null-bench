/* E-ZERO separate-screen navigation v1.
 * Moves existing live DOM nodes (never clones them), preserving listeners,
 * device identity, QR handlers, call/signaling handlers and media elements.
 * Navigation only: no permissions, signaling, storage reset or auto-answer.
 */
(()=>{"use strict";
const $=id=>document.getElementById(id);
const root=$("ezeroUnifiedCard");
if(!root||root.dataset.ezeroViewsReady==="1")return;
root.dataset.ezeroViewsReady="1";
const lang=()=> $("language")?.value||"ur";
const labels={
 ur:{home:"گھر",call:"کالز",friends:"میرے دوست",chat:"چیٹ",voice:"وائس",qr:"QR / نیا دوست",profile:"پروفائل",history:"کال ہسٹری",security:"سکیورٹی",offline:"آف لائن",settings:"ترتیبات",back:"← واپس",title:"E-ZERO محفوظ دوست",hint:"اپنے دوست منتخب کریں یا ایک سہولت کھولیں۔"},
 en:{home:"Home",call:"Calls",friends:"My Friends",chat:"Chat",voice:"Voice",qr:"QR / Add Friend",profile:"Profile",history:"Call History",security:"Security",offline:"Offline",settings:"Settings",back:"← Back",title:"E-ZERO Secure Connect",hint:"Choose a friend or open a feature."},
 ar:{home:"الرئيسية",call:"المكالمات",friends:"أصدقائي",chat:"الدردشة",voice:"الصوت",qr:"QR / إضافة صديق",profile:"الملف الشخصي",history:"سجل المكالمات",security:"الأمان",offline:"دون اتصال",settings:"الإعدادات",back:"← رجوع",title:"E-ZERO اتصال آمن",hint:"اختر صديقاً أو افتح ميزة."}
};
const shell=document.createElement("section");
shell.id="ezeroViewShell";shell.className="ezero-view-shell";
shell.innerHTML='<div class="ezero-view-heading"><div><strong id="ezeroViewTitle"></strong><p id="ezeroViewHint"></p></div><button type="button" id="ezeroViewBack" class="ezero-view-back"></button></div><nav id="ezeroViewNav" class="ezero-view-nav" aria-label="E-ZERO screens"></nav><div id="ezeroViewStage"></div>';
const heading=root.querySelector(".ezero-unified-heading");
(heading||root.firstElementChild)?.after(shell);
const stage=$("ezeroViewStage"),nav=$("ezeroViewNav");
const routeDefs=[
 ["home","home","Home"],["call","call","Calls"],["friends","friends","Friends"],["chat","chat","Chat"],
 ["voice","voice","Voice"],["qr","qr","QR"],["profile","profile","Profile"],
 ["history","history","History"],["security","security","Security"],
 ["offline","offline","Offline"],["settings","settings","Settings"]
];
const views={};
for(const [id,label] of routeDefs){
 const view=document.createElement("section");
 view.className="ezero-view";view.dataset.ezeroView=id;view.hidden=true;
 view.setAttribute("aria-label",label);
 stage.appendChild(view);views[id]=view;
 const b=document.createElement("button");b.type="button";b.dataset.ezeroRoute=id;
 b.textContent=(labels[lang()]||labels.ur)[label.toLowerCase()]||label;
 nav.appendChild(b);
}
const put=(viewId,ids)=>{
 for(const id of ids){const node=$(id);if(node&&node!==shell&&!views[viewId].contains(node)){
   node.classList.remove("ezero-simple-collapsed");
   views[viewId].appendChild(node);
 }}
};
// Home contains the minimal profile-first landing controls.
put("friends",["ezeroContactFirstDock"]);
const featureGrid=root.querySelector(".modern-feature-grid");
const simplePanel=root.querySelector(".ezero-simple-home");
if(simplePanel){
 views.home.appendChild(simplePanel);
 // Keep Home focused on Friends plus the two call actions.
 for(const selector of ['[data-ezero-home="add"]','[data-ezero-home="chat"]','[data-ezero-home="voice"]','#ezeroSimpleSearch','.ezero-simple-search-label']){
  const node=simplePanel.querySelector(selector);if(node)node.hidden=true;
 }
}
if(featureGrid){
 views.home.appendChild(featureGrid);
 for(const type of ["chat","voice"]){
  const button=featureGrid.querySelector('[data-modern-select="'+type+'"]');
  if(button)button.hidden=true;
 }
}
// Keep the descriptive hero heading visible at the top of Home only.
if(heading)views.home.insertBefore(heading,views.home.firstChild);
// Existing friend records and controls are reused in place.
put("friends",["ezeroPeopleHub","ezeroFriendSavePanel","ezeroTrustedFriendsLab"]);
put("chat",["modernChatPanel"]);
put("voice",["modernVoicePanel"]);
put("qr",["ezeroOneJoinPanel","secureAdvanced"]);
put("profile",["ezeroProfileEditor"]);
put("security",["ezeroEvidencePanel"]);
put("offline",["modernOfflinePanel"]);
const safeWrap=document.querySelector(".ezero-safe-update-wrap");
if(safeWrap)views.settings.appendChild(safeWrap);
// Call view holds the existing invite, incoming-call and WebRTC media DOM.
const common=$("modernFeatureTitle")?.closest("section");
put("home",[]);
put("call",["ezeroOneJoinPanel","ezeroAutoPilot","modernCallPanel","ezeroCallSetupSlot"]);
if(common&&!views.call.contains(common)){
 common.classList.remove("ezero-simple-collapsed");views.call.appendChild(common);
}
function setPeopleTab(tab){
 const id=tab==="calls"?"ezeroTabCalls":tab==="missed"?"ezeroTabMissed":"ezeroTabFriends";
 $(id)?.click();
}
let current="home",previous="home";
function route(id){
 if(!views[id])return;
 if(id==="history"){
  if(current!=="history")previous=current;
  current="history";
  const hub=$("ezeroPeopleHub");
  if(hub&&!views.history.contains(hub))views.history.appendChild(hub);
  if(hub)hub.open=true;
  for(const [k,v] of Object.entries(views))v.hidden=(k!=="history");
  setPeopleTab("calls");
 }else{
  previous=current;current=id;
  if(id==="friends"){
   const hub=$("ezeroPeopleHub");
   if(hub&&!views.friends.contains(hub))views.friends.insertBefore(hub,views.friends.firstChild);
   if(hub)hub.open=true;
   setPeopleTab("friends");
  }
  for(const [k,v] of Object.entries(views))v.hidden=(k!==id);
 }
 if(id==="chat"||id==="voice"){
  const panel=$(id==="chat"?"modernChatPanel":"modernVoicePanel");
  if(panel)panel.hidden=false;
 }
 const t=labels[lang()]||labels.ur;
 $("ezeroViewTitle").textContent=t[id]||t.home;
 $("ezeroViewHint").textContent=id==="home"?t.hint:"";
 $("ezeroViewBack").textContent=t.back;
 $("ezeroViewBack").hidden=id==="home";
 for(const b of nav.querySelectorAll("button"))b.setAttribute("aria-current",b.dataset.ezeroRoute===id?"page":"false");
 // Native disclosure elements need to be open when their dedicated view is shown.
 if(id==="friends"&&$("ezeroPeopleHub"))$("ezeroPeopleHub").open=true;
 if(id==="profile"&&$("ezeroProfileEditor"))$("ezeroProfileEditor").open=true;
 if(id==="qr"&&$("secureAdvanced"))$("secureAdvanced").open=true;
}
nav.addEventListener("click",e=>{const b=e.target.closest("button[data-ezero-route]");if(b)route(b.dataset.ezeroRoute);});
$("ezeroViewBack").addEventListener("click",()=>route(current==="history"?"friends":previous==="home"?"home":previous));
$("ezeroQuickProfile")?.addEventListener("click",()=>route("profile"));
const langSelect=$("language");
langSelect?.addEventListener("change",()=>{
 const t=labels[lang()]||labels.ur;
 for(const b of nav.querySelectorAll("button")){const k=b.dataset.ezeroRoute;b.textContent=t[k]||k;}
 route(current);
});
// Intercept home-panel actions before the legacy compact-home click handler.
simplePanel?.addEventListener("click",e=>{
 const b=e.target.closest("[data-ezero-home]");if(!b)return;
 const action=b.dataset.ezeroHome;
 const map={friends:"friends",chat:"chat",voice:"voice",add:"qr"};
 if(map[action]){e.preventDefault();e.stopImmediatePropagation();route(map[action]);}
},true);
featureGrid?.addEventListener("click",e=>{
 const b=e.target.closest("[data-modern-select]");if(!b)return;
 const type=b.dataset.modernSelect;
 // The legacy home handler runs first and moves these same nodes into its
 // inline slot. Re-home them into the dedicated screen immediately after it.
 if(type==="audio"||type==="video"){
  if(common&&!views.call.contains(common))views.call.appendChild(common);
  const media=$("modernCallPanel");if(media&&!views.call.contains(media))views.call.appendChild(media);
  route("call");
 }else if(type==="chat"||type==="voice"){
  const target=$(type==="chat"?"modernChatPanel":"modernVoicePanel");
  if(target&&!views[type].contains(target))views[type].appendChild(target);
  route(type);
 }
});
$("ezeroSimpleSearch")?.addEventListener("focus",()=>route("friends"));
$("ezeroFriendSaveHelp")?.addEventListener("click",()=>route("qr"));
const incoming=$("ezeroOneIncomingShell");
if(incoming){
 const mo=new MutationObserver(()=>{if(!incoming.hidden)route("call");});
 mo.observe(incoming,{attributes:true,attributeFilter:["hidden"]});
}
const incomingTrusted=$("ezeroTrustedIncoming");
if(incomingTrusted){
 const mo=new MutationObserver(()=>{if(!incomingTrusted.hidden)route("friends");});
 mo.observe(incomingTrusted,{attributes:true,attributeFilter:["hidden"]});
}
route("home");
})();
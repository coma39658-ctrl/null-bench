/* E-ZERO separate-screen navigation v2.
 * Moves existing live DOM nodes (never clones them), preserving listeners,
 * device identity, QR handlers, call/signaling handlers and media elements.
 * Navigation only: no permissions, signaling, storage reset or auto-answer.
 */
(()=>{"use strict";
const $=id=>document.getElementById(id);
const root=$("ezeroUnifiedCard");
if(!root||root.dataset.ezeroViewsReady==="3")return;
root.dataset.ezeroViewsReady="3";
const legacyHome=root.querySelector(".ezero-simple-home");
const lang=()=> $("language")?.value||"ur";
const labels={
 ur:{home:"گھر",call:"کالز",friends:"میرے دوست",chat:"چیٹ",voice:"وائس",qr:"QR / نیا دوست",profile:"پروفائل",history:"کال ہسٹری",security:"سکیورٹی",offline:"آف لائن",settings:"ترتیبات",back:"→ واپس",navLabel:"بنیادی نیویگیشن",hint:"اپنی پروفائل، دوست یا سہولت منتخب کریں۔",myFriends:"میرے دوست",audio:"آڈیو کال",video:"ویڈیو کال",profileEdit:"پروفائل کھولیں",profileName:"اپنا نام اور تصویر",toolsLabel:"مزید E-ZERO سہولتیں",identityPending:"مقامی SHA-256 شناخت تیار ہو رہی ہے…"},
 en:{home:"Home",call:"Calls",friends:"My Friends",chat:"Chat",voice:"Voice",qr:"QR / Add Friend",profile:"Profile",history:"Call History",security:"Security",offline:"Offline",settings:"Settings",back:"← Back",navLabel:"Primary navigation",hint:"Choose your profile, a friend, or a feature.",myFriends:"My Friends",audio:"Audio call",video:"Video call",profileEdit:"Open profile",profileName:"Your name and photo",toolsLabel:"More E-ZERO features",identityPending:"Preparing local SHA-256 identity…"},
 ar:{home:"الرئيسية",call:"المكالمات",friends:"أصدقائي",chat:"الدردشة",voice:"الصوت",qr:"QR / إضافة صديق",profile:"الملف الشخصي",history:"سجل المكالمات",security:"الأمان",offline:"دون اتصال",settings:"الإعدادات",back:"→ رجوع",navLabel:"التنقل الرئيسي",hint:"اختر ملفك أو صديقاً أو ميزة.",myFriends:"أصدقائي",audio:"مكالمة صوتية",video:"مكالمة فيديو",profileEdit:"فتح الملف الشخصي",profileName:"اسمك وصورتك",toolsLabel:"المزيد من ميزات E-ZERO",identityPending:"جارٍ إعداد هوية SHA-256 المحلية…"}
};
const shell=document.createElement("section");
shell.id="ezeroViewShell";shell.className="ezero-view-shell";
shell.innerHTML='<div class="ezero-view-heading"><div><strong id="ezeroViewTitle"></strong><p id="ezeroViewHint"></p></div><button type="button" id="ezeroViewBack" class="ezero-view-back"></button></div><div id="ezeroViewStage" class="ezero-view-stage"></div><nav id="ezeroViewNav" class="ezero-view-nav" aria-label="E-ZERO primary navigation"></nav>';
const heading=root.querySelector(".ezero-unified-heading");
(heading||root.firstElementChild)?.after(shell);
const stage=$("ezeroViewStage"),nav=$("ezeroViewNav");
const routeDefs=[
 ["home","home"],["call","call"],["friends","friends"],["chat","chat"],
 ["voice","voice"],["qr","qr"],["profile","profile"],["history","history"],
 ["security","security"],["offline","offline"],["settings","settings"]
];
const views={};
for(const [id,label] of routeDefs){
 const view=document.createElement("section");
 view.className="ezero-view";view.dataset.ezeroView=id;view.hidden=true;
 view.setAttribute("aria-label",label);
 stage.appendChild(view);views[id]=view;
 const b=document.createElement("button");b.type="button";b.dataset.ezeroRoute=id;
 b.textContent=(labels[lang()]||labels.ur)[label]||label;if(["home","friends","chat","history","settings"].includes(id))nav.appendChild(b);
}
const put=(viewId,ids)=>{
 for(const id of ids){const node=$(id);if(node&&node!==shell&&!views[viewId].contains(node)){
  node.classList.remove("ezero-simple-collapsed");views[viewId].appendChild(node);
 }}
};
const moveNode=(viewId,node)=>{
 if(node&&!views[viewId].contains(node)){
  node.classList.remove("ezero-simple-collapsed");
  views[viewId].appendChild(node);
 }
};
// Home: concise identity card and only Friends, Audio and Video actions.
const homeProfile=document.createElement("section");
homeProfile.className="ezero-home-profile";
homeProfile.innerHTML='<button type="button" id="ezeroHomeProfileButton" class="ezero-home-profile-button"><span class="ezero-home-avatar"><img id="ezeroHomeAvatar" alt="" hidden><span id="ezeroHomeInitial">E</span></span><span class="ezero-home-profile-copy"><strong id="ezeroHomeName"></strong><small id="ezeroHomeProfileHint"></small><small id="ezeroHomeIdentity"></small></span><span class="ezero-home-profile-arrow">›</span></button>';
views.home.appendChild(homeProfile);
const featureGrid=root.querySelector(".modern-feature-grid");
if(featureGrid){
 views.home.appendChild(featureGrid);
 for(const type of ["voice","chat"]){
  const b=featureGrid.querySelector('[data-modern-select="'+type+'"]');if(b)b.hidden=true;
 }
}
const homeActions=document.createElement("div");homeActions.className="ezero-home-actions";
const friendsButton=document.createElement("button");
friendsButton.type="button";friendsButton.className="ezero-home-friends";
friendsButton.id="ezeroHomeFriends";friendsButton.textContent=(labels[lang()]||labels.ur).myFriends;
const addFriendButton=document.createElement("button");
addFriendButton.type="button";addFriendButton.className="ezero-home-add-friend";
addFriendButton.id="ezeroHomeAddFriend";addFriendButton.textContent=lang()==="en"?"＋ Add Friend":lang()==="ar"?"＋ إضافة صديق":"＋ دوست شامل کریں";
homeActions.append(friendsButton,addFriendButton);views.home.appendChild(homeActions);
if(heading)views.home.insertBefore(heading,views.home.firstChild);
function syncHomeProfile(){
 const t=labels[lang()]||labels.ur;
 const name=String($("ezeroMyName")?.value||"").trim();
 const source=$("ezeroMyAvatar"),img=$("ezeroHomeAvatar"),initial=$("ezeroMyInitial");
 $("ezeroHomeName").textContent=name||((labels[lang()]||labels.ur).profileName);
 $("ezeroHomeProfileHint").textContent=(labels[lang()]||labels.ur).profileEdit;
 const fingerprint=String($("myFingerprint")?.textContent||"").trim().replace(/\s+/g,"");
 $("ezeroHomeIdentity").textContent=fingerprint&&fingerprint!=="…"?"SHA-256 · "+fingerprint.slice(0,16)+"…":t.identityPending;
 if(source?.getAttribute("src")){img.src=source.getAttribute("src");img.hidden=source.hidden;}
 else img.hidden=true;
 $("ezeroHomeInitial").textContent=initial?.textContent||"E";
}
$("ezeroMyName")?.addEventListener("input",syncHomeProfile);
$("ezeroMyName")?.addEventListener("change",syncHomeProfile);
const avatarSource=$("ezeroMyAvatar");
if(avatarSource)new MutationObserver(syncHomeProfile).observe(avatarSource,{attributes:true,attributeFilter:["src","hidden"]});
const initialSource=$("ezeroMyInitial");
if(initialSource)new MutationObserver(syncHomeProfile).observe(initialSource,{childList:true,characterData:true,subtree:true});
const fingerprintSource=$("myFingerprint");
if(fingerprintSource)new MutationObserver(syncHomeProfile).observe(fingerprintSource,{childList:true,characterData:true,subtree:true});
$("ezeroHomeProfileButton").addEventListener("click",()=>route("profile"));
friendsButton.addEventListener("click",()=>route("friends"));
// Friends view owns saved contacts and per-friend controls.
put("friends",["ezeroContactFirstDock","ezeroPeopleHub","ezeroFriendSavePanel","ezeroFriendSaveStatus","ezeroTrustedFriendsLab"]);
// Chat and Voice keep their original live nodes and handlers.
put("chat",["modernChatPanel"]);
put("voice",["modernVoicePanel"]);
// QR view contains the identity QR workflow and its advanced sharing/add-friend controls.
// It deliberately does NOT contain the incoming-call QR panel.
const oneTapStart=$("oneTapStartButton");
const identityQrSection=oneTapStart?.closest("section");
moveNode("qr",identityQrSection);
// The permanent identity workflow is created inside the legacy launcher.
// Move its original live card before legacyHome is removed, preserving handlers.
const permanentQrCard=$("ezeroPermanentQrCard");
moveNode("qr",permanentQrCard);
put("qr",["secureAdvanced","ezeroQuickActions"]);
const quickActions=root.querySelector(".ezero-quick-actions");
if(quickActions&&!views.qr.contains(quickActions))moveNode("qr",quickActions);
const secondaryLinks=root.querySelector(".modern-secondary-links");
if(secondaryLinks)moveNode("settings",secondaryLinks);
// Secondary destinations stay available from Settings, not as eleven permanent tabs.
const toolsGrid=document.createElement("div");toolsGrid.className="ezero-tools-grid";toolsGrid.setAttribute("aria-label",(labels[lang()]||labels.ur).toolsLabel);
const toolText=labels[lang()]||labels.ur;
const toolDefs=[["call","☎",toolText.call],["voice","🎙",toolText.voice],["qr","▦",toolText.qr],["profile","◉",toolText.profile],["security","◇",toolText.security],["offline","⌁",toolText.offline]];
for(const [id,icon,label] of toolDefs){const b=document.createElement("button");b.type="button";b.dataset.ezeroTool=id;b.innerHTML='<span aria-hidden="true">'+icon+'</span><strong>'+label+'</strong>';toolsGrid.appendChild(b);}
views.settings.appendChild(toolsGrid);
toolsGrid.addEventListener("click",e=>{const b=e.target.closest("button[data-ezeroTool]");if(b)route(b.dataset.ezeroTool);});
const profileEditor=$("ezeroProfileEditor");
put("profile",["ezeroProfileEditor"]);
const optionsShell=root.querySelector(".ezero-unified-options");
if(optionsShell)optionsShell.remove();
put("security",["ezeroEvidencePanel"]);
put("offline",["modernOfflinePanel"]);
const safeWrap=document.querySelector(".ezero-safe-update-wrap");
if(safeWrap)moveNode("settings",safeWrap);
// Calls owns the actual call-invite scanner, incoming acceptance UI, signaling,
// call media and call setup. Each live node has exactly one destination.
const common=$("modernFeatureTitle")?.closest("section");
put("call",["ezeroOneJoinPanel","ezeroAutoPilot","modernCallPanel","ezeroCallSetupSlot"]);
if(common)moveNode("call",common);
function setPeopleTab(tab){
 const id=tab==="calls"?"ezeroTabCalls":tab==="missed"?"ezeroTabMissed":"ezeroTabFriends";
 $(id)?.click();
}
let current="home",previous="home";
function route(id){
 if(!views[id])return;
 shell.dataset.currentView=id;
 if(id==="history"){
  if(current!=="history")previous=current;
  current="history";
  const hub=$("ezeroPeopleHub");moveNode("history",hub);
  if(hub)hub.open=true;
  for(const [k,v] of Object.entries(views))v.hidden=(k!=="history");
  setPeopleTab("calls");
 }else{
  previous=current;current=id;
  if(id==="friends"){
   const hub=$("ezeroPeopleHub");moveNode("friends",hub);
   if(hub)hub.open=true;setPeopleTab("friends");
  }
  for(const [k,v] of Object.entries(views))v.hidden=(k!==id);
 }
 if(id==="chat"||id==="voice"){
  const panel=$(id==="chat"?"modernChatPanel":"modernVoicePanel");if(panel)panel.hidden=false;
 }
 if(id==="qr"){
  if(identityQrSection)identityQrSection.hidden=false;
  if($("secureAdvanced"))$("secureAdvanced").open=true;
 }
 if(id==="call"){
  for(const id of ["ezeroOneJoinPanel","ezeroAutoPilot","modernCallPanel","ezeroCallSetupSlot"])if($(id))$(id).hidden=false;
 }
 if(id==="profile"&&profileEditor){profileEditor.hidden=false;profileEditor.open=true;}
 if(id==="friends"&&$("ezeroPeopleHub"))$("ezeroPeopleHub").open=true;
 if(id==="security"&&$("ezeroEvidencePanel"))$("ezeroEvidencePanel").hidden=false;
 if(id==="offline"&&$("modernOfflinePanel"))$("modernOfflinePanel").hidden=false;
 syncHomeProfile();
 const t=labels[lang()]||labels.ur;
 $("ezeroViewTitle").textContent=t[id]||t.home;
 const fallback=$("ezeroStaticFallbackNav");
 fallback?.querySelectorAll("a[data-ezero-route]").forEach(link=>link.setAttribute("aria-current",link.dataset.ezeroRoute===id?"page":"false"));
 $("ezeroViewHint").textContent=id==="home"?t.hint:"";
 $("ezeroViewBack").textContent=t.back;
 $("ezeroViewBack").hidden=id==="home";
 for(const b of nav.querySelectorAll("button"))b.setAttribute("aria-current",b.dataset.ezeroRoute===(["call","voice","qr","profile","security","offline"].includes(id)?"settings":id)?"page":"false");
}
nav.addEventListener("click",e=>{const b=e.target.closest("button[data-ezero-route]");if(b)route(b.dataset.ezeroRoute);});
$("ezeroViewBack").addEventListener("click",()=>route(current==="history"?"friends":previous==="home"?"home":previous));
$("ezeroQuickProfile")?.addEventListener("click",()=>route("profile"));
$("ezeroHomeFriends").addEventListener("click",()=>route("friends"));
$("ezeroHomeAddFriend").addEventListener("click",()=>route("qr"));
const langSelect=$("language");
function applyNavigationLanguage(){
 const activeLang=lang(),t=labels[activeLang]||labels.ur;
 shell.dir=activeLang==="en"?"ltr":"rtl";
 nav.setAttribute("aria-label",t.navLabel);
 $("ezeroStaticFallbackNav")?.querySelectorAll("a[data-ezero-route]").forEach(link=>{
  const label=link.querySelector("[data-ezero-nav-label]");
  if(label)label.textContent=t[link.dataset.ezeroRoute]||link.dataset.ezeroRoute;
 });
 toolsGrid.setAttribute("aria-label",t.toolsLabel);
 for(const b of toolsGrid.querySelectorAll("button[data-ezeroTool]")){
  const label=b.dataset.ezeroTool;
  const strong=b.querySelector("strong");if(strong)strong.textContent=t[label]||label;
 }
 for(const b of nav.querySelectorAll("button")){const k=b.dataset.ezeroRoute;b.textContent=t[k]||k;}
 $("ezeroHomeFriends").textContent=t.myFriends;
 $("ezeroHomeAddFriend").textContent=activeLang==="en"?"＋ Add Friend":activeLang==="ar"?"＋ إضافة صديق":"＋ دوست شامل کریں";
 for(const [id,view] of Object.entries(views))view.setAttribute("aria-label",t[id]||id);
 syncHomeProfile();route(current);
}
langSelect?.addEventListener("change",applyNavigationLanguage);
applyNavigationLanguage();
// Existing call feature buttons retain their original click behavior; navigation
// only changes the visible screen after the legacy selector has run.
featureGrid?.addEventListener("click",e=>{
 const b=e.target.closest("[data-modern-select]");if(!b)return;
 const type=b.dataset.modernSelect;
 if(type==="audio"||type==="video")route("call");
 else if(type==="chat"||type==="voice")route(type);
});
// Home is no longer a place for hidden legacy shortcuts.
$("ezeroFriendSaveHelp")?.addEventListener("click",()=>route("qr"));
$("modernQrLink")?.addEventListener("click",e=>{e.preventDefault();route("qr");});
// Incoming-call surfaces are moved into Calls before they are displayed.
function watchIncoming(node){
 if(!node||node.dataset.ezeroIncomingWatched==="1")return;
 node.dataset.ezeroIncomingWatched="1";
 const reveal=()=>{
  if(node.id==="ezeroTrustedIncoming")moveNode("call",node);
  if(!node.hidden)route("call");
 };
 new MutationObserver(reveal).observe(node,{attributes:true,attributeFilter:["hidden"]});
 reveal();
}
watchIncoming($("ezeroOneIncomingShell"));
watchIncoming($("ezeroTrustedIncoming"));
new MutationObserver(records=>{
 for(const record of records)for(const added of record.addedNodes){
  if(added.nodeType!==1)continue;
  if(added.id==="ezeroTrustedIncoming")watchIncoming(added);
  const nested=added.querySelector?.("#ezeroTrustedIncoming");if(nested)watchIncoming(nested);
 }
}).observe(root,{childList:true,subtree:true});
route("home");
// Use the native HTML links as the one visible bottom navigation. Their hrefs
// remain a no-JS fallback; when this controller is live, taps switch real views.
const staticFallback=$("ezeroStaticFallbackNav");
if(staticFallback){
 staticFallback.addEventListener("click",event=>{
  const control=event.target.closest("a[data-ezero-route]");
  if(!control||!staticFallback.contains(control))return;
  const destination=control.dataset.ezeroRoute;
  if(!views[destination])return;
  event.preventDefault();
  route(destination);
 });
 nav.hidden=true;
}
// Remove the obsolete launcher only after the replacement navigation handlers
// are installed. If setup fails earlier, the legacy controls remain connected.
if(legacyHome)legacyHome.remove();
})();
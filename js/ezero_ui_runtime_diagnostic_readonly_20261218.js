/* E-ZERO read-only UI runtime diagnostic.
 * Enable with ?ezeroDiag=1. Captures script/runtime/CSP errors and probes
 * only the five visible navigation controls. Never reads identity/friend data,
 * storage, camera/microphone, network endpoints, signaling or call state.
 */
(()=>{"use strict";
const errors=[];
const failedAssets=[];
const add=(list,value)=>{if(list.length<20)list.push(String(value).slice(0,240));};
window.addEventListener("error",event=>{
 const target=event.target;
 if(target&&target!==window&&(target.tagName==="SCRIPT"||target.tagName==="LINK")){
  add(failedAssets,target.src||target.href||target.tagName);
 }else{
  add(errors,(event.message||"JavaScript error")+" @ "+(event.filename||"")+" :"+(event.lineno||0));
 }
},true);
window.addEventListener("unhandledrejection",event=>{
 const reason=event.reason;
 add(errors,"Unhandled rejection: "+(reason&&reason.message?reason.message:String(reason)));
});
document.addEventListener("securitypolicyviolation",event=>{
 add(errors,"CSP blocked "+event.blockedURI+" ("+event.violatedDirective+")");
});
const diagnosticMode=new URL(window.location.href).searchParams.get("ezeroDiag")==="1";
let touchStatus=null;
function probeNavigation(){
 const shell=document.getElementById("ezeroViewShell");
 const nav=document.getElementById("ezeroViewNav");
 if(!shell||!nav)return {status:"FAIL",detail:"Navigation shell or nav element missing."};
 const expected=["home","friends","chat","history","settings"];
 const buttons=[...nav.querySelectorAll("button[data-ezero-route]")];
 if(buttons.length!==expected.length)return {status:"FAIL",detail:"Expected 5 nav buttons; found "+buttons.length+"."};
 const missing=expected.filter(id=>!buttons.some(button=>button.dataset.ezeroRoute===id));
 if(missing.length)return {status:"FAIL",detail:"Missing nav routes: "+missing.join(", ")};
 let passed=0;
 for(const id of expected){
  try{
   const button=buttons.find(item=>item.dataset.ezeroRoute===id);
   button.click();
   const views=[...shell.querySelectorAll("[data-ezero-view]")];
   const visible=views.filter(view=>!view.hidden);
   if(shell.dataset.currentView===id&&visible.length===1&&visible[0].dataset.ezeroView===id)passed++;
  }catch(error){add(errors,"Navigation probe "+id+": "+(error.message||error));}
 }
 try{buttons.find(item=>item.dataset.ezeroRoute==="home").click();}catch(error){add(errors,"Could not restore Home: "+(error.message||error));}
 return {status:passed===expected.length?"PASS":"FAIL",detail:passed+"/"+expected.length+" navigation routes switched correctly; Home restored."};
}
function render(){
 if(!diagnosticMode)return;
 const panel=document.createElement("aside");
 panel.id="ezeroRuntimeDiagnostic";
 panel.setAttribute("role","status");
 panel.style.cssText="position:fixed;z-index:2147483647;top:8px;left:8px;right:8px;max-width:620px;max-height:48vh;overflow:auto;padding:12px;border:2px solid #0b4b91;border-radius:12px;background:#fff;color:#10243a;direction:rtl;text-align:right;font:14px/1.6 system-ui,sans-serif;box-shadow:0 4px 18px #0005";
 // The diagnostic must never sit above app controls. Let real taps pass through it.
 panel.style.pointerEvents="none";
 const nav=probeNavigation();
 const scripts=[...document.scripts].map(script=>script.getAttribute("src")).filter(Boolean);
 const errorsText=errors.length?errors.join("\n"):"کوئی JavaScript Runtime/CSP خرابی ریکارڈ نہیں ہوئی۔";
 const assetsText=failedAssets.length?failedAssets.join("\n"):"کوئی Script/Stylesheet load error ریکارڈ نہیں ہوئی۔";
 const overall=nav.status==="PASS"&&errors.length===0&&failedAssets.length===0?"PASS":"FAIL / PARTIAL";
 const heading=document.createElement("strong");heading.textContent="E-ZERO تشخیصی نتیجہ: "+overall;
 const navLine=document.createElement("p");navLine.textContent="نیویگیشن: "+nav.status+" — "+nav.detail;
 touchStatus=document.createElement("p");touchStatus.textContent="حقیقی ٹچ: ابھی کسی بٹن پر ٹچ موصول نہیں ہوا۔";
 const errTitle=document.createElement("strong");errTitle.textContent="JavaScript / CSP Errors";
 const errPre=document.createElement("pre");errPre.textContent=errorsText;
 const assetTitle=document.createElement("strong");assetTitle.textContent="Failed JS/CSS Assets";
 const assetPre=document.createElement("pre");assetPre.textContent=assetsText;
 const count=document.createElement("p");count.textContent="HTML میں script references: "+scripts.length+"۔ یہ ٹیسٹ صرف UI ہے؛ کال، آڈیو، ویڈیو یا شناخت کی تصدیق نہیں کرتا۔";
 const close=document.createElement("button");close.type="button";close.textContent="تشخیص بند کریں";close.style.cssText="padding:8px 12px;border:0;border-radius:8px;background:#0b4b91;color:white;pointer-events:auto";
 close.addEventListener("click",()=>panel.remove());
 panel.append(heading,navLine,touchStatus,errTitle,errPre,assetTitle,assetPre,count,close);
 document.body.appendChild(panel);
}
if(diagnosticMode){
 const noteInput=event=>{
  if(!touchStatus)return;
  const target=event.target;
  const name=target?(target.id?"#"+target.id:target.tagName.toLowerCase()):"unknown";
  touchStatus.textContent="حقیقی ٹچ/پوائنٹر موصول ہوا — ہدف: "+name;
 };
 document.addEventListener("pointerdown",noteInput,true);
 document.addEventListener("touchstart",noteInput,{capture:true,passive:true});
}
// All app scripts are deferred. Wait until every deferred script has executed so the
// navigation shell exists before probing it.
document.addEventListener("DOMContentLoaded",render,{once:true});
})();
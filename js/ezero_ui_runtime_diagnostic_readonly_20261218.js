/* E-ZERO passive UI freeze monitor.
 * Enable with ?ezeroDiag=1. Observes real user input, JS/CSP/resource errors,
 * and browser long tasks. It NEVER synthesizes clicks or changes app routes.
 * It does not read storage, identity/friend data, camera/microphone, network,
 * signaling, or call state. All observations remain in memory on this page.
 */
(()=>{"use strict";
const diagnosticMode=new URL(window.location.href).searchParams.get("ezeroDiag")==="1";
if(!diagnosticMode)return;
const errors=[];
const failedAssets=[];
const events=[];
const longTasks=[];
let panel=null;
let details=null;
let statusLine=null;
const add=(list,value)=>{if(list.length<20)list.push(String(value).slice(0,220));};
const targetName=target=>{
 if(!target)return "unknown";
 if(target.id)return "#"+target.id;
 const route=target.closest&&target.closest("[data-ezero-route]");
 if(route)return "route:"+route.getAttribute("data-ezero-route");
 return String(target.tagName||"element").toLowerCase();
};
const logEvent=(kind,event)=>{
 events.push(kind+" → "+targetName(event.target)+" ("+Math.round(performance.now())+"ms)");
 if(events.length>12)events.shift();
 renderDetails();
};
window.addEventListener("error",event=>{
 const target=event.target;
 if(target&&target!==window&&(target.tagName==="SCRIPT"||target.tagName==="LINK")){
  add(failedAssets,target.src||target.href||target.tagName);
 }else{
  add(errors,(event.message||"JavaScript error")+" @ "+(event.filename||"")+":"+(event.lineno||0));
 }
 renderDetails();
},true);
window.addEventListener("unhandledrejection",event=>{
 const reason=event.reason;
 add(errors,"Unhandled rejection: "+(reason&&reason.message?reason.message:String(reason)));
 renderDetails();
});
document.addEventListener("securitypolicyviolation",event=>{
 add(errors,"CSP blocked "+event.blockedURI+" ("+event.violatedDirective+")");
 renderDetails();
});
document.addEventListener("pointerdown",event=>logEvent("pointerdown",event),{capture:true,passive:true});
document.addEventListener("touchstart",event=>logEvent("touchstart",event),{capture:true,passive:true});
document.addEventListener("click",event=>logEvent("click",event),true);
document.addEventListener("pointercancel",event=>logEvent("pointercancel",event),true);
try{
 if("PerformanceObserver" in window){
  const observer=new PerformanceObserver(list=>{
   for(const entry of list.getEntries()){
    add(longTasks,"Long task "+Math.round(entry.duration)+"ms at "+Math.round(entry.startTime)+"ms");
   }
   renderDetails();
  });
  observer.observe({entryTypes:["longtask"]});
 }
}catch(error){add(errors,"Long-task observer unavailable: "+(error.message||error));}
function renderDetails(){
 if(!details||!statusLine)return;
 statusLine.textContent="نگرانی فعال ہے — کوئی خودکار بٹن نہیں چلایا گیا۔";
 const sections=[
  "حقیقی ٹچ/کلک (تازہ ترین):",
  events.length?events.join("\\n"):"ابھی کوئی حقیقی ٹچ ریکارڈ نہیں ہوا۔",
  "",
  "صفحے کے طویل کام (50ms سے زیادہ):",
  longTasks.length?longTasks.join("\\n"):"ابھی کوئی Long Task ریکارڈ نہیں ہوا۔",
  "",
  "JavaScript / CSP خرابیاں:",
  errors.length?errors.join("\\n"):"کوئی خرابی ریکارڈ نہیں ہوئی۔",
  "",
  "ناکام JS/CSS فائلیں:",
  failedAssets.length?failedAssets.join("\\n"):"کوئی ناکام فائل ریکارڈ نہیں ہوئی۔"
 ];
 details.textContent=sections.join("\\n");
}
function render(){
 panel=document.createElement("aside");
 panel.id="ezeroRuntimeDiagnostic";
 panel.setAttribute("role","status");
 panel.style.cssText="position:fixed;z-index:2147483647;top:8px;left:8px;right:8px;max-width:620px;max-height:46vh;overflow:auto;padding:12px;border:2px solid #0b4b91;border-radius:12px;background:#fff;color:#10243a;direction:rtl;text-align:right;font:13px/1.5 system-ui,sans-serif;box-shadow:0 4px 18px #0005;pointer-events:none";
 const heading=document.createElement("strong");
 heading.textContent="E-ZERO — Passive Freeze Monitor";
 statusLine=document.createElement("p");
 details=document.createElement("pre");
 details.style.cssText="white-space:pre-wrap;overflow-wrap:anywhere;margin:6px 0";
 const close=document.createElement("button");
 close.type="button";
 close.textContent="تشخیص بند کریں";
 close.style.cssText="padding:8px 12px;border:0;border-radius:8px;background:#0b4b91;color:white;pointer-events:auto";
 close.addEventListener("click",()=>panel.remove());
 panel.append(heading,statusLine,details,close);
 document.body.appendChild(panel);
 renderDetails();
}
document.addEventListener("DOMContentLoaded",render,{once:true});
})();
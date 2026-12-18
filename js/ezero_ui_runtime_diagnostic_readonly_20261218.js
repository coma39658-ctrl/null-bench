/* E-ZERO passive UI freeze monitor with restricted Staging reporting.
 * Enable with ?ezeroDiag=1. Observes real input, JS/CSP/resource errors and long tasks.
 * Never synthesizes clicks, changes routes, or reads storage, friend/identity, media,
 * signaling, or call state. Only bounded diagnostic metadata is sent to Staging.
 */
(()=>{"use strict";
const diagnosticMode=new URL(window.location.href).searchParams.get("ezeroDiag")==="1";
if(!diagnosticMode)return;
const reportEndpoint="https://ezero-ui-diagnostic-receiver-staging.onrender.com/report";
const errors=[],failedAssets=[],events=[],longTasks=[];
let panel=null,details=null,statusLine=null,sending=false;
const add=(list,value)=>{if(list.length<20)list.push(String(value).slice(0,180));};
const basename=value=>{try{return new URL(value,window.location.origin).pathname.split("/").pop().slice(0,100)||"asset";}catch{return "asset";}};
const targetName=target=>{
 if(!target)return "unknown";
 if(target.id)return "#"+String(target.id).slice(0,64);
 const route=target.closest&&target.closest("[data-ezero-route]");
 if(route)return "route:"+String(route.getAttribute("data-ezero-route")||"").slice(0,48);
 return String(target.tagName||"element").toLowerCase().slice(0,32);
};
const logEvent=(kind,event)=>{
 events.push(kind+" -> "+targetName(event.target)+" ("+Math.round(performance.now())+"ms)");
 if(events.length>12)events.shift();renderDetails();
};
window.addEventListener("error",event=>{
 const target=event.target;
 if(target&&target!==window&&(target.tagName==="SCRIPT"||target.tagName==="LINK"))add(failedAssets,basename(target.src||target.href||""));
 else add(errors,(event.message||"JavaScript error").slice(0,100)+" @ "+basename(event.filename||"")+":"+(event.lineno||0));
 renderDetails();
},true);
window.addEventListener("unhandledrejection",event=>{
 const reason=event.reason;add(errors,"Unhandled rejection: "+(reason&&reason.name?String(reason.name):"unknown"));renderDetails();
});
document.addEventListener("securitypolicyviolation",event=>{
 add(errors,"CSP blocked "+basename(event.blockedURI||"")+" ("+String(event.violatedDirective||"unknown").slice(0,48)+")");renderDetails();
});
document.addEventListener("pointerdown",event=>logEvent("pointerdown",event),{capture:true,passive:true});
document.addEventListener("touchstart",event=>logEvent("touchstart",event),{capture:true,passive:true});
document.addEventListener("click",event=>logEvent("click",event),true);
document.addEventListener("pointercancel",event=>logEvent("pointercancel",event),true);
try{if("PerformanceObserver" in window){const observer=new PerformanceObserver(list=>{
 for(const entry of list.getEntries())add(longTasks,"Long task "+Math.round(entry.duration)+"ms at "+Math.round(entry.startTime)+"ms");
 renderDetails();
});observer.observe({entryTypes:["longtask"]});}}catch(_error){add(errors,"Long-task observer unavailable");}
async function sendReport(){
 if(sending||(!events.length&&!errors.length&&!failedAssets.length&&!longTasks.length))return;
 sending=true;
 const counts=[events.length,errors.length,failedAssets.length,longTasks.length];
 const payload={schemaVersion:1,timestamp:Date.now(),
  build:(document.querySelector('meta[name="ezero-build-id"]')||{}).content||"unknown",
  events:events.slice(0,12),errors:errors.slice(0,12),failedAssets:failedAssets.slice(0,12),longTasks:longTasks.slice(0,12)};
 try{
  const response=await fetch(reportEndpoint,{method:"POST",mode:"cors",credentials:"omit",cache:"no-store",
   headers:{"content-type":"application/json"},body:JSON.stringify(payload),keepalive:true});
  if(response.ok){events.splice(0,counts[0]);errors.splice(0,counts[1]);failedAssets.splice(0,counts[2]);longTasks.splice(0,counts[3]);
   if(statusLine)statusLine.textContent="نگرانی فعال ہے — محدود رپورٹ خودکار طور پر بھیجی گئی۔";}
 }catch(_error){if(statusLine)statusLine.textContent="نگرانی فعال ہے — رپورٹ بھیجنے کا رابطہ ابھی دستیاب نہیں۔";}
 finally{sending=false;}
}
const reportTimer=setInterval(sendReport,4000);
window.addEventListener("pagehide",()=>{clearInterval(reportTimer);sendReport();},{capture:true});
function renderDetails(){
 if(!details||!statusLine)return;
 statusLine.textContent="نگرانی فعال ہے — کوئی خودکار بٹن نہیں چلایا گیا۔";
 const sections=["حقیقی ٹچ/کلک (تازہ ترین):",events.length?events.join("\n"):"ابھی کوئی نیا ٹچ ریکارڈ نہیں ہوا۔","",
 "صفحے کے طویل کام (50ms سے زیادہ):",longTasks.length?longTasks.join("\n"):"ابھی کوئی Long Task ریکارڈ نہیں ہوا۔","",
 "JavaScript / CSP خرابیاں:",errors.length?errors.join("\n"):"کوئی خرابی ریکارڈ نہیں ہوئی۔","",
 "ناکام JS/CSS فائلیں:",failedAssets.length?failedAssets.join("\n"):"کوئی ناکام فائل ریکارڈ نہیں ہوئی۔"];
 details.textContent=sections.join("\n");
}
function render(){
 panel=document.createElement("aside");panel.id="ezeroRuntimeDiagnostic";panel.setAttribute("role","status");
 panel.style.cssText="position:fixed;z-index:2147483647;top:8px;left:8px;right:8px;max-width:620px;max-height:46vh;overflow:auto;padding:12px;border:2px solid #0b4b91;border-radius:12px;background:#fff;color:#10243a;direction:rtl;text-align:right;font:13px/1.5 system-ui,sans-serif;box-shadow:0 4px 18px #0005;pointer-events:none";
 const heading=document.createElement("strong");heading.textContent="E-ZERO — Passive Freeze Monitor";
 statusLine=document.createElement("p");details=document.createElement("pre");details.style.cssText="white-space:pre-wrap;overflow-wrap:anywhere;margin:6px 0";
 const close=document.createElement("button");close.type="button";close.textContent="تشخیص بند کریں";
 close.style.cssText="padding:8px 12px;border:0;border-radius:8px;background:#0b4b91;color:white;pointer-events:auto";
 close.addEventListener("click",()=>panel.remove());panel.append(heading,statusLine,details,close);document.body.appendChild(panel);renderDetails();
}
document.addEventListener("DOMContentLoaded",render,{once:true});
})();
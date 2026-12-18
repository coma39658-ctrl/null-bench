const assert=require("node:assert/strict");
const fs=require("node:fs");
const root=process.cwd();
const html=fs.readFileSync(root+"/ezero_trusted_friends_staging_20261106.html","utf8");
const diagnostic=fs.readFileSync(root+"/js/ezero_ui_runtime_diagnostic_readonly_20261218.js","utf8");
const scripts=[...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)].map(match=>match[1]);
assert.ok(scripts.length>0,"HTML has external scripts");
assert.match(scripts[0],/ezero_ui_runtime_diagnostic_readonly_20261218\.js/,"diagnostic loads before app scripts");
assert.match(html,/script-src ['"]self['"]/,"CSP permits same-origin diagnostic script");
assert.ok(html.includes("ezero_separate_views_navigation_v1_20261218.js"));
assert.ok(html.includes("ezero_compact_icon_controls_v1_20261218.js"));
for(const token of ["addEventListener(\"error\"","addEventListener(\"unhandledrejection\"","securitypolicyviolation","ezeroDiag","pointerdown","touchstart","entryTypes:[\"longtask\"]","pointer-events:none","setInterval(sendReport,4000)","credentials:\"omit\"","schemaVersion:1"]){
 assert.ok(diagnostic.includes(token),"diagnostic covers "+token);
}
assert.ok(diagnostic.includes("https://ezero-ui-diagnostic-receiver-staging.onrender.com/report"));
for(const forbidden of ["localStorage","sessionStorage","indexedDB","WebSocket","RTCPeerConnection","getUserMedia","sendBeacon","XMLHttpRequest","document.cookie"]){
 assert.ok(!diagnostic.includes(forbidden),"diagnostic must not access "+forbidden);
}
assert.ok(!/\.click\s*\(/.test(diagnostic),"diagnostic never synthesizes clicks");
assert.ok(!diagnostic.includes("ezeroViewShell"),"diagnostic never changes routes");
assert.ok(!/innerText|textContent\s*=\s*event/.test(diagnostic),"diagnostic does not capture user-entered text");
console.log("PASS: E-ZERO passive diagnostic and restricted reporting contract");
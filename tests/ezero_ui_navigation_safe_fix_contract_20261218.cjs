// Regression contract for deferred UI initialization and Home view visibility.
"use strict";
const fs=require("node:fs");
const diagnostic=fs.readFileSync("js/ezero_ui_runtime_diagnostic_readonly_20261218.js","utf8");
const navigationCss=fs.readFileSync("css/ezero_separate_views_navigation_v1_20261218.css","utf8");
const html=fs.readFileSync("ezero_trusted_friends_staging_20261106.html","utf8");
function assert(condition,message){if(!condition)throw new Error(message);}
assert(diagnostic.includes('document.addEventListener("DOMContentLoaded",render,{once:true});'),
  "Diagnostic must wait for DOMContentLoaded after all deferred app scripts.");
assert(!diagnostic.includes('else render();'),
  "Diagnostic must not render immediately while deferred navigation is still initializing.");
assert(navigationCss.includes('#ezeroViewShell .ezero-view[data-ezero-view="home"][hidden]'),
  "Home hidden-state override is missing.");
assert(navigationCss.includes('display:none!important;'),
  "Hidden Home view must be removed from layout.");
assert(html.indexOf('ezero_ui_runtime_diagnostic_readonly_20261218.js') <
       html.indexOf('ezero_separate_views_navigation_v1_20261218.js'),
  "Expected diagnostic script to remain before navigation script; DOMContentLoaded synchronizes them.");
console.log("PASS: deferred-script diagnostic timing and Home hidden-state contract.");

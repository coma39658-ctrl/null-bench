"use strict";
const fs=require("node:fs");
const assert=require("node:assert/strict");
const dock=fs.readFileSync("js/ezero_contact_first_call_dock_v0_1.js","utf8");
const nav=fs.readFileSync("js/ezero_separate_views_navigation_v1_20261218.js","utf8");
const handler=dock.indexOf('if(!selected){',dock.indexOf('featureGrid.addEventListener("click"'));
assert.ok(handler>=0,"saved-friend no-selection branch must exist");
const end=dock.indexOf('\n  }',handler);
const branch=dock.slice(handler,end);
assert.ok(branch.indexOf('#ezeroStaticFallbackNav a[data-ezero-route="friends"]')>=0,
  "must use the existing native Friends route control first");
assert.ok(branch.indexOf('friendsRoute.click()')>=0,
  "must invoke the existing Friends navigation handler");
assert.ok(branch.indexOf('showSide(true)')>branch.indexOf('friendsRoute.click()'),
  "must open the existing friend list only after navigating to Friends");
assert.ok(nav.includes('staticFallback.addEventListener("click"')&&nav.includes('route(destination);'),
  "the native Friends link must route through the existing navigation controller");
assert.ok(!/localStorage\.(removeItem|clear|setItem)\(|getUserMedia|RTCPeerConnection|fetch\(/.test(branch),
  "the route fix must not touch storage, media, signaling, or network");
console.log("E-ZERO Friends route-before-list-open regression: PASS");

// CI entrypoint: focused Friends-route regression only; no device or network actions.

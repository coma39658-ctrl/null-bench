"use strict";
const fs=require("node:fs");
const assert=require("node:assert/strict");
const html=fs.readFileSync("ezero_trusted_friends_staging_20261106.html","utf8");
const js=fs.readFileSync("js/ezero_separate_views_navigation_v1_20261218.js","utf8");
const css=fs.readFileSync("css/ezero_separate_views_navigation_v1_20261218.css","utf8");
const routes=["home","call","friends","chat","voice","qr","profile","history","security","offline","settings"];
for(const route of routes)assert.ok(js.includes('["'+route+'"'),"missing route "+route);
for(const id of ["ezeroPeopleHub","ezeroFriendSavePanel","ezeroContactFirstDock","modernChatPanel","modernVoicePanel","ezeroProfileEditor","ezeroEvidencePanel","modernOfflinePanel","secureAdvanced","ezeroOneJoinPanel","modernCallPanel"])
 assert.ok(js.includes('"'+id+'"'),"existing feature node not routed: "+id);
assert.ok(js.includes("appendChild(node)"),"must move original DOM nodes rather than clone them");
assert.ok(js.includes("stopImmediatePropagation"),"home shortcuts must avoid duplicate legacy actions");
assert.ok(js.includes("MutationObserver"),"incoming call panels must route into visible call/friend screen");
assert.ok(!js.includes("scrollIntoView"),"navigation must not scroll-jump");
assert.ok(!/localStorage\.(removeItem|clear)\(/.test(js),"navigation must not clear saved identity/friends");
assert.ok(!/getUserMedia|RTCPeerConnection|openOwnerInbox|setFriendTrust/.test(js),"navigation must not start media/signaling/trust");
assert.ok(!/resetSavedFriends|ezero_secure_connect_staging_fingerprints/.test(js),"navigation must not trigger reset or alter friend storage");
assert.ok(html.includes('ezero_separate_views_navigation_v1_20261218.css'));
assert.ok(html.includes('ezero_separate_views_navigation_v1_20261218.js'));
assert.ok(html.indexOf('ezero_saved_friends_reset_staging_v0_1.js')<html.indexOf('ezero_separate_views_navigation_v1_20261218.js'));
assert.ok(css.includes(".ezero-view[hidden]{display:none!important}"));
console.log("E-ZERO separate-view navigation contract: PASS");

assert.ok(js.includes('if(id==="chat"||id==="voice")'),"Chat and Voice routes must reveal their existing hidden panels");
assert.ok(js.includes("if(panel)panel.hidden=false"),"dedicated Chat/Voice views must not remain blank");
assert.ok(js.includes('views.history.appendChild(hub)'),"Call History must use its own view, not the Friends view");
assert.ok(js.includes('v.hidden=(k!=="history")'),"Call History route must show a dedicated screen");
assert.ok(css.includes('.ezero-view[data-ezero-view="home"] .modern-feature-grid'),"Home must show a compact call-only action grid");

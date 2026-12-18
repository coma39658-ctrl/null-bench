"use strict";
const fs=require("node:fs");
const assert=require("node:assert/strict");
const html=fs.readFileSync("ezero_trusted_friends_staging_20261106.html","utf8");
const js=fs.readFileSync("js/ezero_separate_views_navigation_v1_20261218.js","utf8");
const css=fs.readFileSync("css/ezero_separate_views_navigation_v1_20261218.css","utf8");
const permanentQr=fs.readFileSync("js/ezero_permanent_identity_qr_staging_20261118.js","utf8");
const routes=["home","call","friends","chat","voice","qr","profile","history","security","offline","settings"];
for(const route of routes)assert.ok(js.includes('["'+route+'"'),"missing route "+route);
for(const id of ["ezeroPeopleHub","ezeroContactFirstDock","modernChatPanel","modernVoicePanel","ezeroProfileEditor","ezeroEvidencePanel","modernOfflinePanel","secureAdvanced","ezeroOneJoinPanel","modernCallPanel","ezeroAutoPilot","ezeroCallSetupSlot"])
 assert.ok(js.includes('"'+id+'"'),"existing feature node not routed: "+id);
assert.ok(js.includes("appendChild(node)"),"must move original DOM nodes rather than clone them");
const moveNodeStart=js.indexOf("const moveNode=");
const moveNodeEnd=js.indexOf("\n};",moveNodeStart);
const moveNodeSource=js.slice(moveNodeStart,moveNodeEnd);
assert.ok(moveNodeSource.includes('node.classList.remove("ezero-simple-collapsed")'),
  "every node moved by moveNode must be released from the legacy collapsed state");
assert.ok(moveNodeSource.includes("views[viewId].appendChild(node)"),
  "visibility-safe movement must preserve the original live DOM node");
assert.ok(js.includes('moveNode("home",featureGrid)')&&!js.includes("views.home.appendChild(featureGrid)"),
  "Home Audio/Video feature grid must use the visibility-safe mover");
assert.ok(js.includes('if(common)moveNode("call",common)'),
  "Calls workspace wrapper must use the visibility-safe mover");
assert.ok(js.includes('moveNode("qr",quickActions)'),
  "QR quick actions must use the visibility-safe mover");
assert.ok(js.includes("moveNode(\"qr\",identityQrSection)"),"QR view must host the active identity QR workflow");
assert.ok(permanentQr.includes('card.id="ezeroPermanentQrCard"')&&permanentQr.includes("home.append(card)"),"permanent identity workflow must create its live QR card inside the legacy Home launcher");
assert.ok(js.includes('const permanentQrCard=$("ezeroPermanentQrCard")')&&js.includes('moveNode("qr",permanentQrCard)'),"Add Friend QR view must move the original permanent QR card, not clone or recreate it");
assert.ok(js.indexOf('moveNode("qr",permanentQrCard)')<js.indexOf("if(legacyHome)legacyHome.remove()"),"permanent QR card must be moved before legacy Home is removed");
assert.ok(html.indexOf("ezero_permanent_identity_qr_staging_20261118.js")<html.indexOf("ezero_separate_views_navigation_v1_20261218.js"),"permanent QR card must be created before navigation attempts to move it");
assert.ok(js.includes('put("call",["ezeroOneJoinPanel"'),"call invite QR must remain in Calls, not Add Friend");
assert.ok(!/put\("qr",\["ezeroOneJoinPanel/.test(js),"do not place incoming-call QR in the Add Friend view");
assert.ok(js.includes('put("friends",["ezeroContactFirstDock","ezeroPeopleHub"'),"Friends view must own the saved-friends dock and people hub");
assert.ok(js.includes('put("profile",["ezeroProfileEditor"])'),"Profile must have its own screen");
assert.ok(js.includes('put("security",["ezeroEvidencePanel"])'),"Security must have its own screen");
assert.ok(js.includes('put("offline",["modernOfflinePanel"])'),"Offline must have its own screen");
assert.ok(js.includes('put("chat",["modernChatPanel"])')&&js.includes('put("voice",["modernVoicePanel"])'),"Chat and Voice must have dedicated panels");
assert.ok(js.includes('views.home.appendChild(homeProfile)'),"Home must display a compact profile identity card");
assert.ok(js.includes('friendsButton.id="ezeroHomeFriends"'),"Home must have a direct My Friends action");
assert.ok(js.includes('["home","friends","chat","history","settings"].includes(id)'),"Primary navigation must be limited to five bottom tabs");
assert.ok(js.includes('ezeroHomeAddFriend')&&js.includes('route("qr")'),"Home must expose a direct Add Friend action");
assert.ok(js.includes("ezero-tools-grid")&&js.includes('data-ezeroTool'),"Secondary features must remain reachable from Settings without crowding primary navigation");
assert.ok(js.includes('<div id="ezeroViewStage" class="ezero-view-stage"></div><nav id="ezeroViewNav"'),"Primary navigation must follow the screen content as a bottom dock");
assert.ok(css.includes("#075bd1")&&css.includes("#fff")&&css.includes("linear-gradient"),"Approved blue/white visual system must be present");
assert.ok(css.includes("position:sticky;bottom:0"),"Primary navigation must remain accessible at the bottom of the view");
assert.ok(js.includes("ezeroHomeIdentity")&&js.includes("fingerprint.slice(0,16)"),"Home must show a clearly labeled short local identity fingerprint");
assert.ok(js.includes("data-modern-select=")&&js.includes('type==="audio"||type==="video"'),"Home call actions must use the existing Audio/Video feature buttons");
assert.ok(js.includes('moveNode("call",node)'),"incoming trusted call UI must be moved into Calls");
assert.ok(js.includes('v.hidden=(k!==id)'),"navigation must show only the selected view");
assert.ok(js.includes('v.hidden=(k!=="history")'),"History must show its dedicated view");
assert.ok(js.includes('moveNode("history",hub)'),"Call History must move the live history hub into its own view");
assert.ok(js.includes('optionsShell.remove()'),"empty legacy profile/friends wrapper must be removed after moving live panels");
assert.ok(js.includes("MutationObserver"),"late incoming call UI must be watched");
assert.ok(js.includes('navLabel:"بنیادی نیویگیشن"')&&js.includes('navLabel:"Primary navigation"')&&js.includes('navLabel:"التنقل الرئيسي"'),"primary navigation accessibility label must be localized in Urdu, English and Arabic");
assert.ok(js.includes('shell.dir=activeLang==="en"?"ltr":"rtl"'),"navigation shell must switch LTR for English and RTL for Urdu/Arabic");
assert.ok(js.includes('nav.setAttribute("aria-label",t.navLabel)'),"navigation landmark label must update with selected language");
assert.ok(js.includes("toolsGrid.setAttribute(\"aria-label\",t.toolsLabel)")&&js.includes("strong.textContent=t[label]||label"),"secondary feature menu and accessible label must update in all three languages");
assert.ok(js.includes("toolText.call")&&js.includes("toolText.voice")&&js.includes("toolText.security"),"secondary feature labels must not remain English-only");
assert.ok(js.includes("identityPending:\"Preparing local SHA-256 identity…\"")&&js.includes("identityPending:\"جارٍ إعداد هوية SHA-256 المحلية…\""),"home identity placeholder must be localized in English and Arabic");
assert.ok(js.includes('view.setAttribute("aria-label",t[id]||id)'),"screen accessibility labels must update with selected language");
assert.ok(js.includes('back:"→ واپس"')&&js.includes('back:"→ رجوع"')&&js.includes('back:"← Back"'),"back control direction and label must match selected language");
assert.ok(!js.includes("scrollIntoView"),"navigation must not scroll-jump");
assert.ok(!/localStorage\.(removeItem|clear)\(/.test(js),"navigation must not clear saved identity/friends");
assert.ok(!/getUserMedia|RTCPeerConnection|openOwnerInbox|setFriendTrust/.test(js),"navigation must not start media/signaling/trust");
assert.ok(!/resetSavedFriends|ezero_secure_connect_staging_fingerprints/.test(js),"navigation must not trigger reset or alter friend storage");
assert.ok(html.includes("ezero_separate_views_navigation_v1_20261218.css"));
assert.ok(html.includes("ezero_separate_views_navigation_v1_20261218.js"));
assert.ok(html.indexOf("ezero_saved_friends_reset_staging_v0_1.js")<html.indexOf("ezero_separate_views_navigation_v1_20261218.js"));
assert.ok(css.includes(".ezero-view[hidden]{display:none!important}"));
assert.ok(css.includes(".ezero-home-profile"),"Home identity card must have dedicated responsive styling");
assert.ok(css.includes(".ezero-home-friends"),"Home My Friends action must have dedicated styling");
console.log("E-ZERO separate-view navigation contract v2: PASS");

assert.ok(js.includes('const legacyHome=root.querySelector(".ezero-simple-home")'),"legacy green one-page launcher must be detected");
assert.ok(js.includes("if(legacyHome)legacyHome.remove()"),"obsolete duplicate search/QR/more panel must be removed after moving live friend controls");
assert.ok(js.includes('shell.dataset.currentView=id'),"screen state must be explicit for compact header/back styling");
assert.ok(js.includes('const t=labels[lang()]||labels.ur;'),"home profile fallback label must not throw on an empty identity");
assert.ok(css.includes(".top .back{display:none!important}"),"legacy top-level back bar must not occupy the new branded header");
assert.ok(css.includes("position:fixed!important"),"bottom navigation must stay fixed and reachable");
console.log("E-ZERO reference UI cleanup contract: PASS");

assert.ok(css.includes("body.communication-page.ezero-one-lab .top{"),"reference blue header must override the legacy green header selector");
assert.ok(css.includes(".top .ezero-header-identity{")&&css.includes("background:transparent!important"),"legacy mint logo panel must be removed");
assert.ok(css.includes(".modern-feature-grid{")&&css.includes("background:transparent!important"),"legacy dark green call strip must be removed");
assert.ok(css.includes(".modern-feature-button::before{display:none!important;content:none!important}"),"legacy numbered call badges must be removed");
assert.ok(css.includes("grid-template-columns:repeat(2,minmax(0,1fr))!important;direction:ltr!important"),"Home order must match reference: Audio left, Video right");
assert.ok(css.includes(".ezero-home-actions{")&&css.includes("direction:ltr!important"),"Friend action order must match reference: Friends left, Add Friend right");
assert.ok(css.includes(".ezero-home-profile-button{")&&css.includes("direction:ltr!important"),"profile avatar must appear on the left as in the reference");
assert.ok(css.includes("E-ZERO Secure Connect  ·  Do not assume the system. Measure the system."),"compact secure-brand strip must replace large legacy green panel");
assert.ok(css.includes("#ezeroViewShell .ezero-view-nav{")&&css.includes("position:fixed!important"),"bottom navigation must remain fixed");
console.log("E-ZERO pixel-fidelity v2 contract: PASS");


assert.ok(css.includes("--ez-color-success-800:#126332"),"semantic success green token must be defined");
assert.ok(css.includes("--ez-color-brand-950:#09264b"),"deep blue brand token must be defined");
assert.ok(css.includes("--ez-color-social-700:#6d28d9"),"social purple token must be defined");
assert.ok(css.includes("--ez-color-create-700:#0f7180"),"add/create teal token must be defined");
assert.ok(css.includes("--ez-color-warning-700:#a16207"),"warning amber token must be defined");
assert.ok(css.includes("--ez-color-danger-700:#b42318"),"danger red token must be defined");
assert.ok(css.includes("--ez-color-neutral-950:#172b45"),"neutral text token must be defined");
assert.ok(css.includes("focus-visible"),"keyboard and assistive focus indicator must be defined");
assert.ok(css.includes("prefers-reduced-motion"),"reduced-motion preference must be respected");
assert.ok(css.includes("Brand statement is a quiet trust cue"),"large green brand strip must be replaced with a restrained blue trust cue");
console.log("E-ZERO semantic color system contract: PASS");

const compact=fs.readFileSync("js/ezero_compact_icon_controls_v1_20261218.js","utf8");
const compactCss=fs.readFileSync("css/ezero_compact_icon_controls_v1_20261218.css","utf8");
assert.ok(html.includes("ezero_compact_icon_controls_v1_20261218.js"),"compact icon controls script must load after navigation");
assert.ok(html.includes("ezero_compact_icon_controls_v1_20261218.css"),"compact icon controls stylesheet must load");
assert.ok(compact.includes('set($("ezeroSaveConnectedFriend"),"✓","save")'),"Save Friend button must be icon-first and concise");
assert.ok(compact.includes('details.id="ezeroFriendPrivacyDetails"')&&compact.includes('details.append(summary,help)'),"long Save Friend privacy explanation must move into a separate Privacy disclosure");
assert.ok(compact.includes('set(n,"☎","audio")')&&compact.includes('set(n,"▣","video")'),"audio/video controls must use consistent compact icons");
assert.ok(compact.includes('set(n,"🚫","block")')&&compact.includes('set(n,"🔓","unblock")')&&compact.includes('set(n,"🗑","delete")'),"per-friend block/unblock/delete controls must remain individually labeled");
assert.ok(compact.includes('new MutationObserver')&&compact.includes('addEventListener("change",apply)'),"dynamic friend controls and language changes must stay localized");
assert.ok(!/localStorage\.(removeItem|clear|setItem)\(|getUserMedia|RTCPeerConnection|openOwnerInbox|setFriendTrust|fetch\(/.test(compact),"compact presentation layer must not alter storage, permissions, signaling or calls");
assert.ok(compactCss.includes(".modern-feature-note{display:none!important}")&&compactCss.includes(".ezero-privacy-details"),"home feature descriptions must be hidden and Privacy copy must have its own section");
console.log("E-ZERO compact icon-first controls contract: PASS");

const fallbackStart=html.indexOf('<nav id="ezeroStaticFallbackNav"');
const fallbackEnd=html.indexOf("</nav>",fallbackStart);
const fallbackNav=html.slice(fallbackStart,fallbackEnd);
assert.ok(fallbackStart>=0&&fallbackEnd>fallbackStart,"native HTML fallback navigation must exist before JavaScript runs");
for(const target of ["ezeroUnifiedHeading","ezeroOneJoinPanel","ezeroPeopleHub","ezeroProfileEditor","secureAdvanced"])
 assert.ok(fallbackNav.includes('href="#'+target+'"'),"fallback link must target a real existing section: "+target);
assert.ok(fallbackNav.includes('data-ezero-route="home"')&&fallbackNav.includes('data-ezero-route="call"')&&fallbackNav.includes('data-ezero-route="friends"')&&fallbackNav.includes('data-ezero-route="profile"')&&fallbackNav.includes('data-ezero-route="settings"'),"each native navigation link must have a real route action");
assert.ok(js.includes('staticFallback.addEventListener("click"')&&js.includes("event.preventDefault();")&&js.includes("route(destination);"),"native links must invoke the real view router on touch/click");
assert.ok(js.includes("nav.hidden=true;"),"hide the duplicate generated navigation, not the native controls");
assert.ok(!js.includes("staticFallback.hidden=true"),"native navigation must never be hidden after initialization");
assert.ok(css.includes("#ezeroViewNav[hidden]{display:none!important}")&&css.includes("pointer-events:auto!important")&&css.includes("touch-action:manipulation"),"native navigation must remain visible and touch-enabled");
console.log("E-ZERO native touch navigation repair contract: PASS");

const legacyHomeScript=fs.readFileSync("js/ezero_simple_home_staging_20261113.js","utf8");
assert.ok(legacyHomeScript.includes('if(!panel.isConnected&&document.getElementById("ezeroViewShell"))return;'),
  "legacy Home feature handler must not move call panels into its detached feature slot after separate-view navigation takes ownership");
const fallbackHandlerIndex=js.indexOf('staticFallback.addEventListener("click"');
const legacyRemovalIndex=js.indexOf("if(legacyHome)legacyHome.remove()");
assert.ok(fallbackHandlerIndex>=0&&legacyRemovalIndex>fallbackHandlerIndex,
  "legacy Home must remain connected until replacement navigation handlers are installed");
assert.ok(js.indexOf("nav.hidden=true;")<legacyRemovalIndex,
  "legacy Home removal must happen only after the replacement bottom navigation is ready");
console.log("E-ZERO legacy Home / separate-view handler conflict regression: PASS");

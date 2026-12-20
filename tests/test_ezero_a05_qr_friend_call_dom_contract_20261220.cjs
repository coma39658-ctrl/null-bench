'use strict';
// Isolated DOM/runtime and source-contract checks for permanent QR, Add Friend,
// and saved-friend Audio/Video routing. No real camera, phone storage, network,
// WebRTC media, Render service, or Worker is accessed.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');

const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const PAGE = read('ezero_trusted_friends_staging_20261106.html');
const QR = read('js/ezero_permanent_identity_qr_staging_20261118.js');
const IDENTITY = read('js/ezero_secure_connect_device_identity_v0_1.js');
const DOCK = read('js/ezero_contact_first_call_dock_v0_1.js');
const ENGINE = read('js/ezero_saved_friend_stage_engine_v0_1.js');

const cases = [];
function test(name, fn) {
  try { fn(); cases.push({ name, status: 'PASS' }); }
  catch (error) { cases.push({ name, status: 'FAIL', detail: error.message }); }
}

function makeNode(tag = 'div') {
  const listeners = new Map();
  return {
    tag, id: '', className: '', type: '', hidden: false, disabled: false,
    value: '', textContent: '', placeholder: '', maxLength: 0, dataset: {},
    style: {}, children: [], attributes: {},
    append(...items) { this.children.push(...items); },
    replaceChildren(...items) { this.children = [...items]; },
    setAttribute(k, v) { this.attributes[k] = String(v); },
    addEventListener(k, fn) {
      if (!listeners.has(k)) listeners.set(k, []);
      listeners.get(k).push(fn);
    },
    listenerCount(k) { return (listeners.get(k) || []).length; },
    querySelector() { return null; },
    focus() {},
    click() { for (const fn of listeners.get('click') || []) fn({ target: this }); }
  };
}

test('page loads permanent identity control before QR and Blocklist before friend UI', () => {
  const identity = PAGE.indexOf('js/ezero_secure_connect_device_identity_v0_1.js');
  const blocklist = PAGE.indexOf('js/ezero_friend_blocklist_v0_1.js');
  const engine = PAGE.indexOf('js/ezero_saved_friend_stage_engine_v0_1.js');
  const qr = PAGE.indexOf('js/ezero_permanent_identity_qr_staging_20261118.js');
  const dock = PAGE.indexOf('js/ezero_contact_first_call_dock_v0_1.js');
  assert.ok(identity >= 0 && identity < qr, 'device identity store/control must load before permanent QR');
  assert.ok(blocklist >= 0 && blocklist < engine && blocklist < dock,
    'Blocklist must load before signed friend engine and friend dock');
  assert.ok(qr > engine, 'QR module must load after the saved-friend engine');
});

test('permanent QR module mounts its create, scan, gallery and named-friend controls', () => {
  const root = makeNode('section');
  const home = makeNode('section');
  root.querySelector = selector => selector === '.ezero-simple-home' ? home : null;
  const ids = new Map([['ezeroUnifiedCard', root]]);
  const document = {
    documentElement: { lang: 'en' },
    getElementById(id) { return ids.get(id) || null; },
    createElement(tag) {
      const node = makeNode(tag);
      Object.defineProperty(node, 'id', {
        get() { return this._id || ''; },
        set(value) { this._id = value; ids.set(value, this); }
      });
      return node;
    },
    addEventListener() {}
  };
  const window = {
    EZERO_DEVICE_IDENTITY_STORE: { async read() { return null; } },
    EZERO_DEVICE_IDENTITY_CONTROL: {},
    addEventListener() {}
  };
  assert.doesNotThrow(() => vm.runInNewContext(QR, {
    window, document, localStorage: { getItem() { return null; }, setItem() {} },
    console, TextEncoder, Uint8Array, Array, Object, String, Set, Error,
    btoa, atob
  }, { timeout: 1000 }), 'permanent QR module should mount without throwing');
  for (const id of [
    'ezeroCreatePermanentQr', 'ezeroScanPermanentFriendQr',
    'ezeroGalleryPermanentFriendQr', 'ezeroPermanentFriendName',
    'ezeroSavePermanentFriend', 'ezeroPermanentFriendSaveForm'
  ]) assert.ok(ids.has(id), 'missing mounted QR/Add Friend control: ' + id);
  assert.equal(ids.get('ezeroPermanentFriendSaveForm').hidden, true,
    'friend-name form must remain hidden until a permanent QR is verified');
  assert.equal(ids.get('ezeroScanPermanentFriendQr').listenerCount('click'), 1);
  assert.equal(ids.get('ezeroSavePermanentFriend').listenerCount('click'), 1);
});

test('permanent QR token carries public identity proof, not private key material', () => {
  assert.match(QR, /return \{token:\["EZERO2",spki,fp,proof\]\.join\("\."\),fingerprint:fp\}/);
  assert.match(QR, /async function verifyToken\(token\)/);
  assert.match(QR, /await verifyProof\(row,parts\[3\]\)/);
  assert.doesNotMatch(QR, /JSON\.stringify\([^)]*privateKey/);
  assert.match(IDENTITY, /privateKey\.extractable===false/,
    'device private key should be non-extractable');
});

test('Add Friend only opens the name form after verified permanent QR data', () => {
  assert.match(QR, /detail\.ok!==true\|\|detail\.permanent!==true/);
  assert.match(QR, /const verified=await verifyToken\(detail\.token\)/);
  assert.match(QR, /verified\.fingerprint!==detail\.fingerprint/);
  assert.match(QR, /pendingFriend=\{token:detail\.token,fingerprint:verified\.fingerprint\}/);
  assert.match(QR, /friendForm\.hidden=false/);
  assert.match(QR, /if\(!pendingFriend\)/);
});

test('Add Friend rejects self, blocked peers, missing Blocklist API, blank names and unreadable storage', () => {
  assert.match(QR, /local\.fingerprint===verified\.fingerprint\)throw Error\("SELF_ID"\)/);
  assert.match(QR, /const access=window\.EZERO_FRIEND_ACCESS/);
  assert.match(QR, /!access\|\|typeof access\.isBlocked!=="function"\|\|access\.isBlocked\(verified\.fingerprint\)!==false/);
  assert.match(QR, /throw Error\("FRIEND_ACCESS_UNAVAILABLE"\)/);
  assert.match(QR, /"FRIEND_ACCESS_UNAVAILABLE"/);
  assert.match(QR, /if\(!clean\)throw Error\("FRIEND_NAME_REQUIRED"\)/);
  assert.match(QR, /catch\(_\)\{throw Error\("FRIEND_STORE_UNAVAILABLE"\);\}/);
  assert.match(QR, /throw Error\("BAD_FRIEND_STORE"\)/);
});

test('Add Friend verifies saved data by reading it back before reporting success', () => {
  assert.match(QR, /localStorage\.setItem\(contactKey,JSON\.stringify\(next\)\)/);
  assert.match(QR, /const check=JSON\.parse\(localStorage\.getItem\(contactKey\)\|\|"\[\]"\)/);
  assert.match(QR, /FRIEND_SAVE_READBACK_FAILED/);
  assert.match(QR, /ezero:friend-local-saved/);
});

test('saved-friend Audio and Video controls are present in the main page', () => {
  assert.match(PAGE, /data-modern-select="audio"/);
  assert.match(PAGE, /data-modern-select="video"/);
  assert.match(DOCK, /audio\.addEventListener\("click",\(\)=>contactCall\("audio"\)\)/);
  assert.match(DOCK, /video\.addEventListener\("click",\(\)=>contactCall\("video"\)\)/);
});

test('saved-friend call routes selected fingerprint and explicit media mode only', () => {
  assert.match(DOCK, /if\(!api\.prepare\(selected,kind\)\)return message\("busy"\)/);
  assert.match(DOCK, /featureGrid\.querySelector\('\[data-modern-select="'\+kind\+'"\]'\)/);
  assert.match(DOCK, /audio\.disabled=video\.disabled=!person\|\|!peopleReady\|\|!accessReady;/);
  assert.match(ENGINE, /function assertFriendAccessAllowed\(fp\)/);
  assert.match(ENGINE, /assertFriendAccessAllowed\(verified\.from_fp\)/);
  assert.match(ENGINE, /assertFriendAccessAllowed\(s\.fp\)/);
});

test('top Audio/Video tiles do not choose an arbitrary saved friend', () => {
  assert.match(DOCK, /if\(!savedContacts\.length\)return; \/\/ first QR pairing still works/);
  assert.match(DOCK, /if\(!selected\)\{/);
  assert.match(DOCK, /e\.preventDefault\(\);e\.stopImmediatePropagation\(\);message\("pick"\)/);
  assert.match(DOCK, /api\?\.prepare\?\.\(selected,target\.dataset\.modernSelect\)/);
});

test('fresh call QR explicitly bypasses saved-friend routing without changing saved friend identity', () => {
  assert.match(DOCK, /cancelForQr\?\.\(\)/);
  assert.match(DOCK, /ezero:explicit-fresh-call-qr/);
  assert.match(DOCK, /if\(explicitQrIntent===target\.dataset\.modernSelect\)return/);
  assert.match(DOCK, /detail:\{kind\}/);
});

test('Audio and Video selection does not directly request camera, microphone or network', () => {
  assert.match(DOCK, /No camera\/mic access, persistence, polling or network on selection/);
  assert.doesNotMatch(DOCK, /getUserMedia|new WebSocket|fetch\(/);
});

const failed = cases.filter(item => item.status === 'FAIL');
for (const item of cases) {
  process.stdout.write(item.status + ' ' + item.name +
    (item.detail ? ' — ' + item.detail : '') + '\n');
}
process.stdout.write('RESULT ' + (cases.length - failed.length) + '/' + cases.length +
  ' PASS; ' + failed.length + ' FAIL\n');
if (failed.length) process.exitCode = 1;

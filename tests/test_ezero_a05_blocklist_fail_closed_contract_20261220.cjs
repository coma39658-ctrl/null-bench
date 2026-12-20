'use strict';
// Isolated contract tests for E-ZERO a05 Blocklist safety.
// Uses only in-memory fake browser storage. Never reads or writes a real phone.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const SOURCE = fs.readFileSync(
  require('node:path').join(__dirname, '../js/ezero_friend_blocklist_v0_1.js'),
  'utf8'
);
const FP_A = 'a'.repeat(64);
const FP_B = 'b'.repeat(64);
const BLOCK_KEY = 'ezero_secure_connect_blocked_peer_fingerprints_v0_1';
const FRIEND_KEY = 'ezero_secure_connect_staging_fingerprints_v0_1';
const PAGE_SOURCE = fs.readFileSync(
  require('node:path').join(__dirname, '../ezero_trusted_friends_staging_20261106.html'),
  'utf8'
);
const DOCK_SOURCE = fs.readFileSync(
  require('node:path').join(__dirname, '../js/ezero_contact_first_call_dock_v0_1.js'),
  'utf8'
);

function makeHarness(seed = {}, options = {}) {
  const data = new Map(Object.entries(seed));
  const events = [];
  const storage = {
    getItem(key) {
      if (options.failGet) throw new Error('storage read denied');
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      if (options.failSet || options.failSetKey === key)
        throw new Error('storage write denied');
      data.set(key, String(value));
    },
    removeItem(key) { data.delete(key); }
  };
  const document = {
    dispatchEvent(event) { events.push(event); return true; },
    getElementById() { return null; }
  };
  class CustomEvent {
    constructor(type, init = {}) { this.type = type; this.detail = init.detail; }
  }
  const window = {};
  vm.runInNewContext(SOURCE, {
    window, document, localStorage: storage, CustomEvent,
    Object, Array, JSON, String, Set, Error
  }, { timeout: 1000 });
  return { api: window.EZERO_FRIEND_ACCESS, data, events };
}

const cases = [];
function test(name, fn) {
  try { fn(); cases.push({ name, status: 'PASS' }); }
  catch (error) { cases.push({ name, status: 'FAIL', detail: error.message }); }
}

test('valid block affects only the selected fingerprint', () => {
  const h = makeHarness({ [BLOCK_KEY]: '[]' });
  assert.equal(h.api.block(FP_A), true);
  assert.equal(h.api.isBlocked(FP_A), true);
  assert.equal(h.api.isBlocked(FP_B), false);
});

test('unblock removes only the selected fingerprint', () => {
  const h = makeHarness({ [BLOCK_KEY]: JSON.stringify([FP_A, FP_B]) });
  assert.equal(h.api.unblock(FP_A), true);
  assert.equal(h.api.isBlocked(FP_A), false);
  assert.equal(h.api.isBlocked(FP_B), true);
});

test('corrupt Blocklist storage fails closed for call authorization', () => {
  const h = makeHarness({ [BLOCK_KEY]: '{broken-json' });
  assert.equal(h.api.isBlocked(FP_A), true,
    'Unreadable Blocklist must deny the call, not report an unblocked peer');
});

test('block refuses to overwrite corrupt Blocklist data', () => {
  const original = '{broken-json';
  const h = makeHarness({ [BLOCK_KEY]: original });
  assert.equal(h.api.block(FP_A), false,
    'A new block must not proceed when existing access state is unreadable');
  assert.equal(h.data.get(BLOCK_KEY), original,
    'Unreadable original bytes must remain untouched');
});

test('wrong-shaped Blocklist storage fails closed', () => {
  const h = makeHarness({ [BLOCK_KEY]: JSON.stringify({ blocked: [] }) });
  assert.equal(h.api.isBlocked(FP_A), true,
    'Unexpected storage shape must deny call authorization');
});

test('invalid entries fail closed without being silently discarded', () => {
  const raw = JSON.stringify([FP_A, 'not-a-fingerprint']);
  const h = makeHarness({ [BLOCK_KEY]: raw });
  assert.equal(h.api.isBlocked(FP_B), true);
  assert.equal(h.api.block(FP_B), false);
  assert.equal(h.data.get(BLOCK_KEY), raw);
});

test('storage read exception fails closed and prevents writes', () => {
  const h = makeHarness({}, { failGet: true });
  assert.equal(h.api.isBlocked(FP_A), true);
  assert.equal(h.api.block(FP_A), false);
  assert.equal(h.api.unblock(FP_A), false);
  assert.equal(h.data.has(BLOCK_KEY), false);
});

test('storage write exception prevents block and unblock success', () => {
  const h = makeHarness({ [BLOCK_KEY]: JSON.stringify([FP_A]) }, { failSet: true });
  assert.equal(h.api.block(FP_B), false);
  assert.equal(h.api.unblock(FP_A), false);
  assert.equal(h.api.isBlocked(FP_A), true);
});

test('missing access API is not treated as an unblocked friend', () => {
  const source = fs.readFileSync(
    require('node:path').join(__dirname, '../js/ezero_saved_friend_stage_engine_v0_1.js'),
    'utf8'
  );
  assert.equal(source.includes('EZERO_FRIEND_ACCESS?.isBlocked?.(verified.from_fp)===true'), false,
    'Incoming verification must not turn a missing access API into permission');
  assert.equal(source.includes('EZERO_FRIEND_ACCESS?.isBlocked?.(s.fp)===true'), false,
    'Outgoing verification must not turn a missing access API into permission');
  assert.equal(source.includes('function assertFriendAccessAllowed(fp)'), true,
    'Both signed signal versions must use a mandatory access-control check');
  assert.equal(source.split('assertFriendAccessAllowed(').length - 1, 3,
    'The helper must guard both v2 and v1 verified signal paths');
});


test('delete removes only the selected saved friend', () => {
  const friends = [{ fp: FP_A, name: 'A' }, { fp: FP_B, name: 'B' }];
  const h = makeHarness({
    [BLOCK_KEY]: '[]',
    [FRIEND_KEY]: JSON.stringify(friends)
  });
  assert.equal(h.api.remove(FP_A), true);
  assert.deepEqual(JSON.parse(h.data.get(FRIEND_KEY)), [{ fp: FP_B, name: 'B' }]);
  assert.equal(h.api.isBlocked(FP_B), false);
});

test('block preserves other friends and denies only the selected fingerprint', () => {
  const friends = [{ fp: FP_A, name: 'A' }, { fp: FP_B, name: 'B' }];
  const h = makeHarness({
    [BLOCK_KEY]: '[]',
    [FRIEND_KEY]: JSON.stringify(friends)
  });
  assert.equal(h.api.block(FP_A), true);
  assert.deepEqual(JSON.parse(h.data.get(FRIEND_KEY)), [{ fp: FP_B, name: 'B' }]);
  assert.equal(h.api.isBlocked(FP_A), true);
  assert.equal(h.api.isBlocked(FP_B), false);
});

test('block remains denied but reports incomplete cleanup when friend storage write fails', () => {
  const friends = [{ fp: FP_A, name: 'A' }, { fp: FP_B, name: 'B' }];
  const h = makeHarness({
    [BLOCK_KEY]: '[]',
    [FRIEND_KEY]: JSON.stringify(friends)
  }, { failSetKey: FRIEND_KEY });
  assert.equal(h.api.block(FP_A), false,
    'Block must not report full success when saved-friend cleanup fails');
  assert.equal(h.api.isBlocked(FP_A), true,
    'The already-written deny-list entry must remain active');
  assert.equal(h.api.isBlocked(FP_B), false,
    'The other friend must remain unaffected');
  assert.deepEqual(JSON.parse(h.data.get(FRIEND_KEY)), friends,
    'Failed cleanup must not corrupt the saved-friend list');
  assert.equal(h.events.some(event =>
    event.type === 'ezero:friend-access-updated' &&
    event.detail?.action === 'blocked-cleanup-failed'), true,
    'The UI must be notified to clear any now-blocked selection');
});

test('delete does not report success when saved-friend storage write fails', () => {
  const friends = [{ fp: FP_A, name: 'A' }, { fp: FP_B, name: 'B' }];
  const h = makeHarness({
    [BLOCK_KEY]: '[]',
    [FRIEND_KEY]: JSON.stringify(friends)
  }, { failSetKey: FRIEND_KEY });
  assert.equal(h.api.remove(FP_A), false,
    'Delete must report failure if the storage write cannot be verified');
  assert.deepEqual(JSON.parse(h.data.get(FRIEND_KEY)), friends,
    'The original friend list must remain intact after a failed write');
  assert.equal(h.events.length, 0,
    'A failed delete must not emit a success event');
});

test('a05 page loads Blocklist API before saved-friend engine and dock', () => {
  const blocklist = PAGE_SOURCE.indexOf('js/ezero_friend_blocklist_v0_1.js');
  const engine = PAGE_SOURCE.indexOf('js/ezero_saved_friend_stage_engine_v0_1.js');
  const dock = PAGE_SOURCE.indexOf('js/ezero_contact_first_call_dock_v0_1.js');
  assert.ok(blocklist >= 0, 'Blocklist module must be loaded by the actual a05 page');
  assert.ok(engine >= 0 && blocklist < engine,
    'Blocklist API must load before signed saved-friend signaling');
  assert.ok(dock >= 0 && blocklist < dock,
    'Blocklist API must load before the friend-management UI');
});

test('friend UI does not show unreadable Blocklist as an empty blocked list', () => {
  assert.equal(DOCK_SOURCE.includes('listBlocked?.()||[]'), false,
    'A null Blocklist state must be displayed as an error, not an empty list');
});

test('friend UI does not silently show unreadable saved-friend storage as empty', () => {
  assert.equal(DOCK_SOURCE.includes('catch(_){return[];}'), false,
    'Storage read failure must be distinguishable from a genuinely empty friend list');
});


test('friend UI treats malformed saved-friend data as unavailable, not empty', () => {
  assert.equal(DOCK_SOURCE.includes('if(!Array.isArray(saved)||saved.length>500)return null;'), true);
  assert.equal(DOCK_SOURCE.includes('catch(_){return null;}'), true);
  assert.equal(DOCK_SOURCE.includes('if(!peopleReady){'), true);
});

test('friend UI disables saved-friend calling when storage is unavailable', () => {
  assert.equal(DOCK_SOURCE.includes('audio.disabled=video.disabled=!person||!peopleReady||!accessReady;'), true);
  assert.equal(DOCK_SOURCE.includes('if(savedContacts===null){e.preventDefault();e.stopImmediatePropagation();message("actionError");return;}'), true);
});

test('friend UI displays Blocklist storage uncertainty as an error', () => {
  assert.equal(DOCK_SOURCE.includes('const blocked=access&&typeof access.listBlocked==="function"?access.listBlocked():null;'), true);
  assert.equal(DOCK_SOURCE.includes('if(!Array.isArray(blocked)){'), true);
  assert.equal(DOCK_SOURCE.includes('listBlocked?.()||[]'), false);
});

test('saved-friend UI hides blocked contacts and disables calls when Blocklist is unavailable', () => {
  assert.equal(DOCK_SOURCE.includes('const accessReady=Array.isArray(blocked);'), true,
    'The UI must distinguish a readable Blocklist from missing or corrupt storage');
  assert.equal(DOCK_SOURCE.includes('if(!accessReady||(selected&&blocked.includes(selected)))selected=null;'), true,
    'A selected friend must be cleared when access state is uncertain or blocked');
  assert.equal(DOCK_SOURCE.includes('audio.disabled=video.disabled=!person||!peopleReady||!accessReady;'), true,
    'Saved-friend calls must be disabled when Blocklist state cannot be read');
  assert.equal(DOCK_SOURCE.includes('(!accessReady||!blocked.includes(x.fp))'), true,
    'Blocked contacts must not remain selectable in the saved-friend list');
});


test('friend dock initializes Blocklist and selected person before first paint reads them', () => {
  function node() {
    return {
      hidden: false, dataset: {}, children: [], value: '',
      append(...items) { this.children.push(...items); },
      replaceChildren(...items) { this.children = [...items]; },
      setAttribute() {}, addEventListener() {}, focus() {},
      contains() { return false; },
      querySelector() { return null; }
    };
  }
  const root = node();
  const featureGrid = node();
  const document = {
    documentElement: { lang: 'en' },
    getElementById(id) { return id === 'ezeroContactFirstDock' ? root : null; },
    querySelector() { return featureGrid; },
    createElement() { return node(); },
    addEventListener() {}, dispatchEvent() { return true; }
  };
  const window = {
    EZERO_FRIEND_ACCESS: { listBlocked() { return []; } },
    addEventListener() {}
  };
  const localStorage = { getItem() { return null; }, setItem() {} };
  assert.doesNotThrow(() => vm.runInNewContext(DOCK_SOURCE, {
    window, document, localStorage, console
  }, { timeout: 1000 }),
  'Initial paint must not throw when there are no saved friends');
});

const failed = cases.filter(item => item.status === 'FAIL');
for (const item of cases) {
  process.stdout.write(item.status + ' ' + item.name +
    (item.detail ? ' — ' + item.detail : '') + '\\n');
}
process.stdout.write('RESULT ' + (cases.length - failed.length) + '/' + cases.length +
  ' PASS; ' + failed.length + ' FAIL\\n');
if (failed.length) process.exitCode = 1;

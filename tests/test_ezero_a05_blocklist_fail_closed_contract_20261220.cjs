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

function makeHarness(seed = {}, options = {}) {
  const data = new Map(Object.entries(seed));
  const events = [];
  const storage = {
    getItem(key) {
      if (options.failGet) throw new Error('storage read denied');
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      if (options.failSet) throw new Error('storage write denied');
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
  assert.equal((source.match(/assertFriendAccessAllowed\\(/g) || []).length, 3,
    'The helper must guard both v2 and v1 verified signal paths');
});

const failed = cases.filter(item => item.status === 'FAIL');
for (const item of cases) {
  process.stdout.write(item.status + ' ' + item.name +
    (item.detail ? ' — ' + item.detail : '') + '\\n');
}
process.stdout.write('RESULT ' + (cases.length - failed.length) + '/' + cases.length +
  ' PASS; ' + failed.length + ' FAIL\\n');
if (failed.length) process.exitCode = 1;

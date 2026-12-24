"use strict";

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");
const STORE_SCRIPT = fs.readFileSync(path.join(root, "js/ezero_saved_friend_storage_lock_v1.js"), "utf8");
const BLOCK_SCRIPT = fs.readFileSync(path.join(root, "js/ezero_friend_blocklist_v0_1.js"), "utf8");
const FRIEND_KEY = "ezero_secure_connect_staging_fingerprints_v0_1";
const LEGACY_KEY = "ezero_secure_connect_staging_identity_contacts_v0_1";
const BLOCK_KEY = "ezero_secure_connect_blocked_peer_fingerprints_v0_1";
const BLOCK_INIT_KEY = "ezero_secure_connect_blocklist_initialized_v1";
const fpA = "a".repeat(64);
const fpB = "b".repeat(64);
const record = (fp, name) => ({ fp, name });

function makeStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(String(key), String(value)); },
    removeItem(key) { map.delete(key); },
    dump() { return Object.fromEntries(map.entries()); }
  };
}

function makeLockManager() {
  let tail = Promise.resolve();
  let active = 0;
  let maxActive = 0;
  const names = [];
  return {
    names,
    get maxActive() { return maxActive; },
    async request(name, options, callback) {
      names.push({ name, mode: options.mode });
      const run = tail.then(async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        try {
          return await callback({ name, mode: options.mode });
        } finally {
          active -= 1;
        }
      });
      tail = run.catch(() => {});
      return run;
    }
  };
}

function makeTab(storage, locks, includeBlocklist = false) {
  const document = {
    dispatchEvent() {},
    getElementById() { return null; }
  };
  const win = {
    localStorage: storage,
    location: { reload() {} }
  };
  const context = {
    window: win,
    localStorage: storage,
    navigator: { locks },
    isSecureContext: true,
    document,
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) { this.type = type; this.detail = init.detail; }
    },
    console
  };
  vm.runInNewContext(STORE_SCRIPT, context, { filename: "ezero_saved_friend_storage_lock_v1.js" });
  if (includeBlocklist) {
    vm.runInNewContext(BLOCK_SCRIPT, context, { filename: "ezero_friend_blocklist_v0_1.js" });
  }
  return context.window;
}

test("runtime migration merges valid legacy friends and verifies before deleting legacy key", async () => {
  const storage = makeStorage({
    [FRIEND_KEY]: JSON.stringify([record(fpA, "Current")]),
    [LEGACY_KEY]: JSON.stringify([record(fpA, "Old duplicate"), record(fpB, "  Legacy   Friend  ")])
  });
  const locks = makeLockManager();
  const tab = makeTab(storage, locks);
  const result = await tab.EZERO_FRIEND_STORE.migrateLegacy();

  assert.equal(result.ok, true);
  assert.equal(result.migrated, 2);
  assert.deepEqual(
    JSON.parse(storage.getItem(FRIEND_KEY)).map(x => [x.fp, x.name]),
    [[fpA, "Current"], [fpB, "Legacy Friend"]]
  );
  assert.equal(storage.getItem(LEGACY_KEY), null);
  assert.equal(locks.maxActive, 1);
});

test("corrupt legacy data fails closed without deleting either source list", async () => {
  const canonical = JSON.stringify([record(fpA, "Current")]);
  const legacy = JSON.stringify([{ fp: "not-a-fingerprint", name: "Bad" }]);
  const storage = makeStorage({ [FRIEND_KEY]: canonical, [LEGACY_KEY]: legacy });
  const tab = makeTab(storage, makeLockManager());
  const result = await tab.EZERO_FRIEND_STORE.migrateLegacy();

  assert.equal(result.ok, false);
  assert.equal(result.error, "BAD_LEGACY_FRIEND_STORE");
  assert.equal(storage.getItem(FRIEND_KEY), canonical);
  assert.equal(storage.getItem(LEGACY_KEY), legacy);
});

test("two tabs serialize concurrent saves without losing either friend", async () => {
  const storage = makeStorage({ [FRIEND_KEY]: "[]" });
  const locks = makeLockManager();
  const tabA = makeTab(storage, locks);
  const tabB = makeTab(storage, locks);

  const [a, b] = await Promise.all([
    tabA.EZERO_FRIEND_STORE.update(async current => {
      await new Promise(resolve => setTimeout(resolve, 15));
      return [...current, record(fpA, "A")];
    }),
    tabB.EZERO_FRIEND_STORE.update(current => [...current, record(fpB, "B")])
  ]);

  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.deepEqual(
    JSON.parse(storage.getItem(FRIEND_KEY)).map(x => x.fp).sort(),
    [fpA, fpB].sort()
  );
  assert.equal(locks.maxActive, 1);
});

test("Save racing Reset is linearizable and leaves only a valid final state", async () => {
  const storage = makeStorage({
    [FRIEND_KEY]: JSON.stringify([record(fpA, "Existing")]),
    [LEGACY_KEY]: JSON.stringify([record(fpB, "Legacy")])
  });
  const locks = makeLockManager();
  const tabA = makeTab(storage, locks);
  const tabB = makeTab(storage, locks);

  const [save, reset] = await Promise.all([
    tabA.EZERO_FRIEND_STORE.update(current => [...current, record("c".repeat(64), "New")]),
    tabB.EZERO_FRIEND_STORE.reset()
  ]);

  assert.equal(save.ok, true);
  assert.equal(reset.ok, true);
  const raw = storage.getItem(FRIEND_KEY);
  if (raw !== null) {
    const finalRecords = JSON.parse(raw);
    assert.ok(Array.isArray(finalRecords));
    assert.ok(finalRecords.every(x => /^[a-f0-9]{64}$/.test(x.fp) && typeof x.name === "string"));
  }
  assert.equal(storage.getItem(LEGACY_KEY), null);
  assert.equal(locks.maxActive, 1);
});

test("Block removes the canonical friend; re-adding the same fingerprint stays blocked until Unblock", async () => {
  const storage = makeStorage({ [FRIEND_KEY]: JSON.stringify([record(fpA, "Friend A")]) });
  const locks = makeLockManager();
  const tab = makeTab(storage, locks, true);
  const access = tab.EZERO_FRIEND_ACCESS;
  assert.equal(await access.ready(), true);

  assert.equal(await access.block(fpA), true);
  assert.deepEqual(JSON.parse(storage.getItem(FRIEND_KEY)), []);
  assert.deepEqual(JSON.parse(storage.getItem(BLOCK_KEY)), [fpA]);
  assert.equal(access.access(fpA), "BLOCKED");

  const readd = await tab.EZERO_FRIEND_STORE.update(current => [...current, record(fpA, "Friend A again")]);
  assert.equal(readd.ok, true);
  assert.equal(access.access(fpA), "BLOCKED");

  assert.equal(await access.unblock(fpA), true);
  assert.equal(access.access(fpA), "ALLOWED");
  assert.deepEqual(JSON.parse(storage.getItem(FRIEND_KEY)).map(x => x.fp), [fpA]);
});

test("Block racing Reset preserves the independent block record", async () => {
  const storage = makeStorage({ [FRIEND_KEY]: JSON.stringify([record(fpA, "Friend A")]) });
  const locks = makeLockManager();
  const tabA = makeTab(storage, locks, true);
  const tabB = makeTab(storage, locks);
  assert.equal(await tabA.EZERO_FRIEND_ACCESS.ready(), true);

  const [blocked, reset] = await Promise.all([
    tabA.EZERO_FRIEND_ACCESS.block(fpA),
    tabB.EZERO_FRIEND_STORE.reset()
  ]);

  assert.equal(blocked, true);
  assert.equal(reset.ok, true);
  assert.deepEqual(JSON.parse(storage.getItem(BLOCK_KEY)), [fpA]);
  assert.equal(storage.getItem(BLOCK_INIT_KEY), "1");
  assert.equal(tabA.EZERO_FRIEND_ACCESS.access(fpA), "BLOCKED");
  assert.equal(locks.maxActive, 1);
});

test("missing Web Locks fails closed and does not write friend storage", async () => {
  const storage = makeStorage({ [FRIEND_KEY]: "[]" });
  const tab = makeTab(storage, null);
  const result = await tab.EZERO_FRIEND_STORE.update(current => [...current, record(fpA, "A")]);

  assert.equal(result.ok, false);
  assert.equal(result.error, "CROSS_TAB_LOCK_UNAVAILABLE");
  assert.equal(storage.getItem(FRIEND_KEY), "[]");
});

"use strict";

const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "..");
const fixture = "/tests/fixtures/ezero_friend_store_browser_harness_20261224.html";
const FRIEND_KEY = "ezero_secure_connect_staging_fingerprints_v0_1";
const LEGACY_KEY = "ezero_secure_connect_staging_identity_contacts_v0_1";
const BLOCK_KEY = "ezero_secure_connect_blocked_peer_fingerprints_v0_1";
const BLOCK_INIT_KEY = "ezero_secure_connect_blocklist_initialized_v1";
const PROFILE_KEY = "ezero_secure_connect_staging_local_profile_v0_1";
const IDENTITY_KEY = "ezero_secure_connect_staging_local_identity_v0_1";
const HISTORY_KEY = "ezero_secure_connect_call_history_v0_1";
const fpA = "a".repeat(64);
const fpB = "b".repeat(64);
const fpC = "c".repeat(64);
const rec = (fp, name) => ({ fp, name });

let server;
let browser;
let baseURL;

test.before(async () => {
  server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
    const file = path.resolve(root, "." + pathname);
    if (!file.startsWith(root + path.sep)) {
      res.writeHead(403).end("forbidden");
      return;
    }
    fs.readFile(file, (error, data) => {
      if (error) {
        res.writeHead(error.code === "ENOENT" ? 404 : 500).end("not found");
        return;
      }
      const ext = path.extname(file);
      const type = ext === ".html" ? "text/html; charset=utf-8" :
        ext === ".js" ? "text/javascript; charset=utf-8" : "application/octet-stream";
      res.writeHead(200, { "content-type": type, "cache-control": "no-store" }).end(data);
    });
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  baseURL = "http://127.0.0.1:" + server.address().port;
  browser = await chromium.launch({ headless: true });
});

test.after(async () => {
  if (browser) await browser.close();
  if (server) await new Promise(resolve => server.close(resolve));
});

async function openHarness() {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(baseURL + fixture);
  await page.evaluate(async () => {
    await window.EZERO_FRIEND_ACCESS.ready();
    await window.EZERO_FRIEND_STORE.migrateLegacy();
  });
  return { context, page };
}

async function stored(page, key) {
  return page.evaluate(key => localStorage.getItem(key), key);
}

test("real Chromium migrates legacy contacts, saves through the UI, and deletes only the selected friend", async () => {
  const { context, page } = await openHarness();
  try {
    await page.evaluate(({ key, rows }) => localStorage.setItem(key, JSON.stringify(rows)), {
      key: LEGACY_KEY, rows: [rec(fpA, "Legacy Friend")]
    });
    await page.reload();
    await page.waitForFunction(() =>
      document.querySelectorAll("#friendsList .friend-entry").length === 1 &&
      localStorage.getItem("ezero_secure_connect_staging_identity_contacts_v0_1") === null
    );

    await page.evaluate(fp => document.dispatchEvent(new CustomEvent("ezero:friend-verification", {
      detail: { ok: true, signed: true, fingerprint: fp }
    })), fpB);
    await page.locator("#friendDisplayName").fill("Browser Friend");
    await page.locator("#saveVerifiedFriend").click();
    await page.waitForFunction(() =>
      document.querySelectorAll("#friendsList .friend-entry").length === 2
    );

    const saved = JSON.parse(await stored(page, FRIEND_KEY));
    assert.deepEqual(saved.map(x => [x.fp, x.name]), [
      [fpB, "Browser Friend"], [fpA, "Legacy Friend"]
    ]);

    await page.locator("#friendsList .friend-entry").first().locator(".friend-remove").click();
    await page.waitForFunction(() =>
      document.querySelectorAll("#friendsList .friend-entry").length === 1
    );
    assert.deepEqual(JSON.parse(await stored(page, FRIEND_KEY)).map(x => x.fp), [fpA]);
  } finally {
    await context.close();
  }
});

test("two real Chromium tabs serialize concurrent saves using the browser Web Locks API", async () => {
  const { context, page: pageA } = await openHarness();
  try {
    const pageB = await context.newPage();
    await pageB.goto(baseURL + fixture);
    await pageB.evaluate(async () => {
      await window.EZERO_FRIEND_ACCESS.ready();
      await window.EZERO_FRIEND_STORE.migrateLegacy();
    });

    const [a, b] = await Promise.all([
      pageA.evaluate(async fp => window.EZERO_FRIEND_STORE.update(async current => {
        await new Promise(resolve => setTimeout(resolve, 35));
        return [...current, { fp, name: "Tab A" }];
      }), fpA),
      pageB.evaluate(async fp => window.EZERO_FRIEND_STORE.update(current =>
        [...current, { fp, name: "Tab B" }]), fpB)
    ]);
    assert.equal(a.ok, true);
    assert.equal(b.ok, true);
    const rows = JSON.parse(await stored(pageA, FRIEND_KEY));
    assert.deepEqual(rows.map(x => x.fp).sort(), [fpA, fpB].sort());
  } finally {
    await context.close();
  }
});

test("real Chromium Block removes the friend; re-add remains blocked until explicit Unblock", async () => {
  const { context, page } = await openHarness();
  try {
    await page.evaluate(async fp => {
      await window.EZERO_FRIEND_STORE.update(() => [{ fp, name: "Blocked Friend" }]);
    }, fpA);
    const blocked = await page.evaluate(async fp => {
      const ok = await window.EZERO_FRIEND_ACCESS.block(fp);
      const readd = await window.EZERO_FRIEND_STORE.update(current =>
        [...current, { fp, name: "Re-added Friend" }]);
      const accessWhileReadded = window.EZERO_FRIEND_ACCESS.access(fp);
      const unblocked = await window.EZERO_FRIEND_ACCESS.unblock(fp);
      return { ok, readd: readd.ok, accessWhileReadded, unblocked, accessAfter: window.EZERO_FRIEND_ACCESS.access(fp) };
    }, fpA);

    assert.deepEqual(blocked, {
      ok: true, readd: true, accessWhileReadded: "BLOCKED",
      unblocked: true, accessAfter: "ALLOWED"
    });
    assert.deepEqual(JSON.parse(await stored(page, BLOCK_KEY)), []);
    assert.deepEqual(JSON.parse(await stored(page, FRIEND_KEY)).map(x => x.fp), [fpA]);
  } finally {
    await context.close();
  }
});

test("real Chromium Save racing Reset leaves valid state and preserves unrelated identity, profile, history and blocklist", async () => {
  const { context, page: pageA } = await openHarness();
  try {
    const pageB = await context.newPage();
    await pageB.goto(baseURL + fixture);
    await pageB.evaluate(async () => {
      await window.EZERO_FRIEND_ACCESS.ready();
      await window.EZERO_FRIEND_STORE.migrateLegacy();
    });
    await pageA.evaluate(({ keys, rows }) => {
      localStorage.setItem(keys.friend, JSON.stringify(rows));
      localStorage.setItem(keys.block, JSON.stringify(["d".repeat(64)]));
      localStorage.setItem(keys.blockInit, "1");
      localStorage.setItem(keys.profile, "profile-preserved");
      localStorage.setItem(keys.identity, "identity-preserved");
      localStorage.setItem(keys.history, "history-preserved");
    }, {
      keys: { friend: FRIEND_KEY, block: BLOCK_KEY, blockInit: BLOCK_INIT_KEY, profile: PROFILE_KEY, identity: IDENTITY_KEY, history: HISTORY_KEY },
      rows: [rec(fpA, "Existing")]
    });

    const [save, reset] = await Promise.all([
      pageA.evaluate(fp => window.EZERO_FRIEND_STORE.update(current =>
        [...current, { fp, name: "Concurrent Save" }]), fpB),
      pageB.evaluate(() => window.EZERO_FRIEND_STORE.reset())
    ]);
    assert.equal(save.ok, true);
    assert.equal(reset.ok, true);

    // Reset is invoked in pageB; pageA receives the storage event and reloads
    // by design. Read the post-reset state from the initiating tab (pageB).
    const result = await pageB.evaluate(keys => Object.fromEntries(
      Object.entries(keys).map(([name, key]) => [name, localStorage.getItem(key)])
    ), {
      friend: FRIEND_KEY, legacy: LEGACY_KEY, block: BLOCK_KEY, blockInit: BLOCK_INIT_KEY,
      profile: PROFILE_KEY, identity: IDENTITY_KEY, history: HISTORY_KEY
    });
    if (result.friend !== null) {
      const finalRows = JSON.parse(result.friend);
      assert.ok(Array.isArray(finalRows));
      assert.ok(finalRows.every(x => /^[a-f0-9]{64}$/.test(x.fp) && typeof x.name === "string"));
    }
    assert.equal(result.legacy, null);
    assert.equal(result.block, JSON.stringify([ "d".repeat(64) ]));
    assert.equal(result.blockInit, "1");
    assert.equal(result.profile, "profile-preserved");
    assert.equal(result.identity, "identity-preserved");
    assert.equal(result.history, "history-preserved");
  } finally {
    await context.close();
  }
});

test("real Chromium Block racing Reset preserves the durable deny-list", async () => {
  const { context, page: pageA } = await openHarness();
  try {
    const pageB = await context.newPage();
    await pageB.goto(baseURL + fixture);
    await pageB.evaluate(async () => {
      await window.EZERO_FRIEND_ACCESS.ready();
      await window.EZERO_FRIEND_STORE.migrateLegacy();
    });
    await pageA.evaluate(fp => window.EZERO_FRIEND_STORE.update(() => [{ fp, name: "Friend" }]), fpA);

    const [blocked, reset] = await Promise.all([
      pageA.evaluate(fp => window.EZERO_FRIEND_ACCESS.block(fp), fpA),
      pageB.evaluate(() => window.EZERO_FRIEND_STORE.reset())
    ]);
    assert.equal(blocked, true);
    assert.equal(reset.ok, true);
    assert.deepEqual(JSON.parse(await stored(pageB, BLOCK_KEY)), [fpA]);
    assert.equal(await stored(pageB, BLOCK_INIT_KEY), "1");
    assert.equal(await pageB.evaluate(fp => window.EZERO_FRIEND_ACCESS.access(fp), fpA), "BLOCKED");
  } finally {
    await context.close();
  }
});

test("real Chromium corrupt legacy data fails closed without deleting the source", async () => {
  const { context, page } = await openHarness();
  try {
    await page.evaluate(key => localStorage.setItem(key, "{not-json"), LEGACY_KEY);
    await page.reload();
    await page.waitForFunction(() => document.getElementById("friendsStatus").textContent.includes("Browser blocked"));
    assert.equal(await stored(page, LEGACY_KEY), "{not-json");
    assert.equal(await stored(page, FRIEND_KEY), null);
  } finally {
    await context.close();
  }
});


const managementFixture = "/tests/fixtures/ezero_friend_management_ui_harness_20261224.html";

async function openManagementHarness() {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(baseURL + managementFixture);
  await page.evaluate(async () => {
    await window.EZERO_FRIEND_ACCESS.ready();
    await window.EZERO_FRIEND_STORE.migrateLegacy();
  });
  return { context, page };
}

test("production contact-first UI Block keeps re-added friend blocked until the Unblock button is used", async () => {
  const { context, page } = await openManagementHarness();
  try {
    await page.evaluate(async fp => {
      await window.EZERO_FRIEND_STORE.update(() => [{ fp, name: "UI Block Friend" }]);
      document.dispatchEvent(new CustomEvent("ezero:friend-local-saved"));
    }, fpA);

    await page.locator("#ezeroFriendListToggle").click();
    await page.locator("#ezeroFriendSidePanel [data-friend-fp]").click();
    await page.locator("#ezeroBlockSelectedFriend").click();
    await page.waitForFunction(fp => window.EZERO_FRIEND_ACCESS.access(fp) === "BLOCKED", fpA);

    await page.evaluate(async fp => {
      const result = await window.EZERO_FRIEND_STORE.update(current =>
        [...current, { fp, name: "Re-added while blocked" }]);
      if (!result.ok) throw new Error("re-add failed");
      document.dispatchEvent(new CustomEvent("ezero:friend-local-saved"));
    }, fpA);
    assert.equal(await page.evaluate(fp => window.EZERO_FRIEND_ACCESS.access(fp), fpA), "BLOCKED");
    // Selecting a friend intentionally closes the side panel; reopen it before using its Unblock control.
    await page.locator("#ezeroFriendListToggle").click();
    await page.locator("#ezeroFriendSidePanel .ezero-blocked-row button").click();
    await page.waitForFunction(fp => window.EZERO_FRIEND_ACCESS.access(fp) === "ALLOWED", fpA);
    assert.deepEqual(JSON.parse(await stored(page, FRIEND_KEY)).map(x => x.fp), [fpA]);
    assert.deepEqual(JSON.parse(await stored(page, BLOCK_KEY)), []);
  } finally {
    await context.close();
  }
});

test("production contact-first UI Delete removes only the selected friend", async () => {
  const { context, page } = await openManagementHarness();
  try {
    await page.evaluate(async fps => {
      await window.EZERO_FRIEND_STORE.update(() => [
        { fp: fps[0], name: "Delete Me" }, { fp: fps[1], name: "Keep Me" }
      ]);
      document.dispatchEvent(new CustomEvent("ezero:friend-local-saved"));
    }, [fpA, fpB]);

    await page.locator("#ezeroFriendListToggle").click();
    await page.locator('#ezeroFriendSidePanel [data-friend-fp="' + fpA + '"]').click();
    await page.locator("#ezeroDeleteSelectedFriend").click();
    await page.waitForFunction(fp => {
      const rows = JSON.parse(localStorage.getItem("ezero_secure_connect_staging_fingerprints_v0_1"));
      return Array.isArray(rows) && rows.length === 1 && rows[0].fp === fp;
    }, fpB);
    assert.equal(await page.evaluate(fp => window.EZERO_FRIEND_ACCESS.access(fp), fpB), "ALLOWED");
  } finally {
    await context.close();
  }
});

test("Reset UI dismissal cancels without changing either saved-friend store", async () => {
  const { context, page } = await openHarness();
  try {
    await page.evaluate(async fp => {
      await window.EZERO_FRIEND_STORE.update(() => [{ fp, name: "Keep on Cancel" }]);
    }, fpA);
    page.once("dialog", dialog => dialog.dismiss());
    await page.locator("#resetSavedFriends").click();
    await page.waitForFunction(() =>
      document.getElementById("resetSavedFriendsStatus").textContent.includes("cancelled")
    );
    assert.deepEqual(JSON.parse(await stored(page, FRIEND_KEY)).map(x => x.fp), [fpA]);
    assert.equal(await stored(page, LEGACY_KEY), null);
  } finally {
    await context.close();
  }
});

test("Reset UI confirmation clears only friend stores and preserves blocklist, profile, identity and history", async () => {
  const { context, page } = await openHarness();
  try {
    await page.evaluate(({ keys, fp }) => {
      localStorage.setItem(keys.friend, JSON.stringify([{ fp, name: "Reset Me" }]));
      localStorage.setItem(keys.block, JSON.stringify(["d".repeat(64)]));
      localStorage.setItem(keys.blockInit, "1");
      localStorage.setItem(keys.profile, "profile-preserved");
      localStorage.setItem(keys.identity, "identity-preserved");
      localStorage.setItem(keys.history, "history-preserved");
    }, {
      keys: { friend: FRIEND_KEY, block: BLOCK_KEY, blockInit: BLOCK_INIT_KEY, profile: PROFILE_KEY, identity: IDENTITY_KEY, history: HISTORY_KEY },
      fp: fpA
    });
    page.once("dialog", dialog => dialog.accept());
    await Promise.all([
      page.waitForNavigation({ waitUntil: "domcontentloaded" }),
      page.locator("#resetSavedFriends").click()
    ]);
    assert.equal(await stored(page, FRIEND_KEY), null);
    assert.equal(await stored(page, LEGACY_KEY), null);
    assert.equal(await stored(page, BLOCK_KEY), JSON.stringify(["d".repeat(64)]));
    assert.equal(await stored(page, BLOCK_INIT_KEY), "1");
    assert.equal(await stored(page, PROFILE_KEY), "profile-preserved");
    assert.equal(await stored(page, IDENTITY_KEY), "identity-preserved");
    assert.equal(await stored(page, HISTORY_KEY), "history-preserved");
  } finally {
    await context.close();
  }
});

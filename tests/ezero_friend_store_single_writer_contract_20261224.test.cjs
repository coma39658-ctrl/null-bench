"use strict";

const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");
const read = (name) => fs.readFileSync(path.join(root, name), "utf8");
const friendKey = "ezero_secure_connect_staging_fingerprints_v0_1";
const lockName = "ezero-secure-connect-saved-friends-v1";

const files = {
  html: read("ezero_trusted_friends_staging_20261106.html"),
  store: read("js/ezero_saved_friend_storage_lock_v1.js"),
  legacyContacts: read("js/ezero_secure_connect_contacts_staging_v0_1.js"),
  qr: read("js/ezero_permanent_identity_qr_staging_20261118.js"),
  profile: read("js/ezero_profile_first_verified_friends_v0_1.js"),
  people: read("js/ezero_saved_friend_stage_people_v0_1.js"),
  blocklist: read("js/ezero_friend_blocklist_v0_1.js"),
  reset: read("js/ezero_saved_friends_reset_staging_v0_1.js"),
  dock: read("js/ezero_contact_first_call_dock_v0_1.js")
};

test("shared Friend Store exposes one exclusive same-origin lock", () => {
  assert.match(files.store, /const LOCK\s*=\s*["']ezero-secure-connect-saved-friends-v1["']/);
  assert.match(files.store, /navigator\.locks\.request/);
  assert.match(files.store, /window\.EZERO_FRIEND_STORE\s*=\s*Object\.freeze/);
  assert.ok(files.store.includes(friendKey));
});

test("all active friend writers load after the shared coordinator", () => {
  const lockAt = files.html.indexOf("ezero_saved_friend_storage_lock_v1.js");
  assert.ok(lockAt >= 0, "shared coordinator script is absent");
  for (const script of [
    "ezero_secure_connect_contacts_staging_v0_1.js",
    "ezero_permanent_identity_qr_staging_20261118.js",
    "ezero_profile_first_verified_friends_v0_1.js",
    "ezero_saved_friend_stage_people_v0_1.js",
    "ezero_friend_blocklist_v0_1.js",
    "ezero_contact_first_call_dock_v0_1.js",
    "ezero_saved_friends_reset_staging_v0_1.js"
  ]) {
    const at = files.html.indexOf(script);
    assert.ok(at >= 0, script + " is not loaded");
    assert.ok(lockAt < at, script + " loads before the shared coordinator");
  }
});

test("QR, Profile, People and Contact Dock delegate friend mutations to Friend Store", () => {
  for (const [name, source] of [
    ["QR", files.qr],
    ["Profile", files.profile],
    ["People", files.people],
    ["Contact Dock", files.dock]
  ]) {
    assert.match(source, /friendStore\.update\s*\(/, name + " does not use Friend Store update()");
  }
  for (const [name, source] of [
    ["QR", files.qr],
    ["Profile", files.profile],
    ["People", files.people],
    ["Contact Dock", files.dock]
  ]) {
    assert.doesNotMatch(
      source,
      new RegExp("localStorage\\.(?:setItem|removeItem)\\([^\\n]*" + friendKey),
      name + " directly mutates the canonical friend key"
    );
  }
});

test("legacy Contacts writer no longer persists a second friend list", () => {
  assert.match(files.legacyContacts, /EZERO_FRIEND_STORE|friendStore/);
  assert.doesNotMatch(files.legacyContacts, /localStorage\.setItem\(STORAGE_KEY/);
  assert.doesNotMatch(files.legacyContacts, /ezero_secure_connect_staging_identity_contacts_v0_1/);
});

test("Block and Unblock mutations use the same shared lock", () => {
  assert.match(files.blocklist, /friendStore\.withLock\s*\(/);
  assert.match(files.blocklist, /friendStore\.update\s*\(/);
  assert.ok(files.blocklist.includes(lockName));
});

test("Reset serializes with Save and Block using the shared Friend Store lock", () => {
  assert.match(files.reset, /EZERO_FRIEND_STORE|friendStore/);
  assert.match(files.reset, /withLock\s*\(/);
  assert.doesNotMatch(files.reset, /storage\.removeItem\(key\)/);
  assert.doesNotMatch(files.reset, /localStorage\.removeItem/);
});

test("Reset remains scoped and does not clear identity, profile, blocklist or call history", () => {
  assert.match(files.reset, /ezero_secure_connect_staging_fingerprints_v0_1/);
  assert.doesNotMatch(files.reset, /ezero_secure_connect_blocked_peer_fingerprints_v0_1/);
  assert.doesNotMatch(files.reset, /ezero_secure_connect_staging_local_profile_v0_1/);
  assert.doesNotMatch(files.reset, /ezero_secure_connect_staging_local_identity_v0_1/);
});

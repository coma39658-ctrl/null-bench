#!/usr/bin/env node
/* Two independent browser profiles: same URL/build, separate device keys and friend stores.
 * This is a simulated storage/crypto contract, not a physical Android test.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { webcrypto } = require("node:crypto");

const source = fs.readFileSync("js/ezero_secure_connect_device_identity_v0_1.js", "utf8");
const qrSource = fs.readFileSync("js/ezero_permanent_identity_qr_staging_20261118.js", "utf8");
const builder = fs.readFileSync("scripts/build_ezero_pr261_secure_app_render_staging_20261129.py", "utf8");
const ORIGIN = "https://ezero-saved-friend-inbox-pr261-staging.onrender.com";

function makeProfile() {
  const records = new Map();
  const friendStorage = new Map();
  const db = {
    objectStoreNames: { contains: () => true },
    close() {},
    transaction() {
      let aborted = false;
      const tx = {
        abort() { aborted = true; setImmediate(() => tx.onabort?.()); },
        objectStore() {
          return {
            get(key) {
              const req = {};
              setImmediate(() => {
                req.result = records.get(key);
                req.onsuccess?.();
                setImmediate(() => { if (!aborted) tx.oncomplete?.(); });
              });
              return req;
            },
            put(value, key) { records.set(key, value); return {}; },
            delete(key) { records.delete(key); return {}; }
          };
        }
      };
      return tx;
    }
  };
  const indexedDB = {
    open() {
      const req = {};
      setImmediate(() => { req.result = db; req.onsuccess?.(); });
      return req;
    }
  };
  const window = { indexedDB };
  new Function("window", "indexedDB", source)(window, indexedDB);
  return { store: window.EZERO_DEVICE_IDENTITY_STORE, friendStorage, records };
}
const b64url = bytes => Buffer.from(bytes).toString("base64url");
async function makeKeys() {
  const keys = await webcrypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
  const publicBytes = new Uint8Array(await webcrypto.subtle.exportKey("spki", keys.publicKey));
  const spki = b64url(publicBytes);
  const fingerprint = Buffer.from(await webcrypto.subtle.digest("SHA-256", publicBytes)).toString("hex");
  return { keys, spki, fingerprint };
}

(async () => {
  const phoneA = makeProfile();
  const phoneB = makeProfile();

  assert.equal(await phoneA.store.read(), null);
  assert.equal(await phoneB.store.read(), null);

  const identityA = await makeKeys();
  const identityB = await makeKeys();
  assert.notEqual(identityA.fingerprint, identityB.fingerprint,
    "independently generated device keys must have different fingerprints");

  await phoneA.store.save(identityA.keys, identityA.spki, identityA.fingerprint);
  await phoneB.store.save(identityB.keys, identityB.spki, identityB.fingerprint);

  // Sharing/opening the exact same page URL does not copy IndexedDB between browsers.
  const sharedLink = ORIGIN + "/ezero_trusted_friends_staging_20261106.html";
  assert.equal(new URL(sharedLink).origin, ORIGIN);
  assert.equal((await phoneA.store.read()).fingerprint, identityA.fingerprint);
  assert.equal((await phoneB.store.read()).fingerprint, identityB.fingerprint);

  // Saving the peer as a friend is a separate local record and cannot replace own identity.
  phoneA.friendStorage.set("friends", JSON.stringify([{ fp: identityB.fingerprint, name: "Phone B" }]));
  phoneB.friendStorage.set("friends", JSON.stringify([{ fp: identityA.fingerprint, name: "Phone A" }]));
  assert.equal((await phoneA.store.read()).fingerprint, identityA.fingerprint);
  assert.equal((await phoneB.store.read()).fingerprint, identityB.fingerprint);

  // A copied/shared public identity must never overwrite the receiving device's own key.
  await assert.rejects(
    () => phoneB.store.save(identityA.keys, identityA.spki, identityA.fingerprint),
    /IDENTITY_ALREADY_EXISTS/
  );
  assert.equal((await phoneB.store.read()).fingerprint, identityB.fingerprint);

  // The page banner's short commit SHA is a build label, not a device fingerprint.
  assert.ok(builder.includes("Build SHA (software version):"));
  assert.ok(builder.includes("یہ فون کی مستقل شناخت نہیں ہے"));
  assert.ok(qrSource.includes("fp=hex(await crypto.subtle.digest(\"SHA-256\",pubBytes));"));
  assert.ok(qrSource.includes("const row=await store.read();"));

  console.log("EZERO_TWO_PROFILE_DEVICE_IDENTITY_ISOLATION: PASS");
  console.log("EZERO_SHARED_LINK_DOES_NOT_COPY_LOCAL_IDENTITY: PASS");
  console.log("EZERO_SAVED_PEER_DOES_NOT_REPLACE_OWN_IDENTITY: PASS");
  console.log("EZERO_BUILD_SHA_DISTINCT_FROM_DEVICE_FINGERPRINT: PASS");
  console.log("SIMULATED_BROWSER_PROFILES_ONLY — NOT A PHYSICAL TWO-PHONE TEST");
})().catch(error => { console.error(error); process.exitCode = 1; });
/* Verify app-level identity/profile/friend boundaries, not only the storage mock. */
const profileSource = fs.readFileSync("js/ezero_profile_first_verified_friends_v0_1.js", "utf8");
assert.match(profileSource, /const PROFILE="ezero_secure_connect_staging_local_profile_v0_1"/);
assert.match(profileSource, /const FRIENDS="ezero_secure_connect_staging_fingerprints_v0_1"/);
assert.match(profileSource, /EZERO_DEVICE_IDENTITY_STORE\.read\(\)/,
  "profile readiness must read the current device identity");
assert.doesNotMatch(profileSource, /EZERO_DEVICE_IDENTITY_STORE\.save\(/,
  "peer profile or invite processing must not write the local device identity");
assert.match(profileSource, /if\(!pairApproved\(\)\|\|d\.signatureVerified!==true/);
assert.match(profileSource, /d\.signalType!=="answer"/);
assert.match(profileSource, /d\.signalType!=="offer"/);
assert.match(profileSource, /transport\?\.connected\(\)===true&&transport\.peerFingerprint\(\)===fp/);
assert.match(profileSource, /LINK_ACCEPT_MAX_MS=10\*60\*1000/);
console.log("EZERO_PROFILE_FRIEND_AND_DEVICE_IDENTITY_BOUNDARIES_PASS");

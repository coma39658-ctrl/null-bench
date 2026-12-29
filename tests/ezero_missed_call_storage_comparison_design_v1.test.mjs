import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const workerSource = readFileSync(
  "android/app/src/main/java/com/ezero/connect/MissedCallSyncWorker.kt", "utf8"
);
const gradleSource = readFileSync("android/app/build.gradle.kts", "utf8");
const manifestSource = readFileSync("android/app/src/main/AndroidManifest.xml", "utf8");

const validId = id => typeof id === "string" && /^[A-Za-z0-9_-]{8,128}$/.test(id);

/*
 * Abstract design models only. These are NOT Android DataStore, Room,
 * SQLite, SharedPreferences, WorkManager, or NotificationManager executions.
 * They compare the guarantees each candidate must provide before implementation.
 */
function createSerializedDataStoreModel(initial = []) {
  let durable = new Set(initial);
  let tail = Promise.resolve();
  return {
    read: () => new Set(durable),
    updateData(transform) {
      const operation = tail.then(async () => {
        const next = await transform(new Set(durable));
        durable = new Set(next);
        return new Set(durable);
      });
      tail = operation.catch(() => {});
      return operation;
    }
  };
}

function createTransactionalSqliteModel(initial = []) {
  let durable = new Set(initial);
  let tail = Promise.resolve();
  return {
    read: () => new Set(durable),
    transaction(transform) {
      const operation = tail.then(async () => {
        const working = new Set(durable);
        const next = await transform(working);
        durable = new Set(next);
        return new Set(durable);
      });
      tail = operation.catch(() => {});
      return operation;
    }
  };
}

function validateLegacyIds(values) {
  if (!Array.isArray(values) || values.length > 100 ||
      values.some(id => !validId(id)) || new Set(values).size !== values.length) {
    return { ok: false, ids: new Set() };
  }
  return { ok: true, ids: new Set(values) };
}

test("source: current Android worker uses SharedPreferences apply after the batch", () => {
  assert.match(workerSource, /getSharedPreferences\(/);
  assert.match(workerSource, /getStringSet\("missed_call_notifications_v1"/);
  assert.match(workerSource, /putStringSet\("missed_call_notifications_v1", notified\)\.apply\(\)/);
  const add = workerSource.indexOf("notified.add(callId)");
  const persist = workerSource.indexOf('putStringSet("missed_call_notifications_v1", notified)');
  assert.ok(add >= 0 && persist > add);
});

test("source: WorkManager has three different unique names, so KEEP is not a global mutex", () => {
  const names = [...workerSource.matchAll(/UNIQUE_(?:PERIODIC|IMMEDIATE|AFTER_EXPIRY) = "([^"]+)"/g)]
    .map(match => match[1]);
  assert.equal(names.length, 3);
  assert.equal(new Set(names).size, 3);
  assert.match(workerSource, /enqueueUniquePeriodicWork\(/);
  assert.match(workerSource, /enqueueUniqueWork\(/);
});

test("source: app currently depends on WorkManager but not DataStore or Room", () => {
  assert.match(gradleSource, /androidx\.work:work-runtime-ktx:2\.10\.1/);
  assert.doesNotMatch(gradleSource, /androidx\.datastore:datastore/);
  assert.doesNotMatch(gradleSource, /androidx\.room:room-/);
});

test("source: manifest does not declare a separate Android process for app components", () => {
  assert.doesNotMatch(manifestSource, /android:process=/);
  // This is a source observation, not proof that future components cannot use another process.
});

test("DataStore-style serialized updateData model preserves two concurrent item checkpoints", async () => {
  const store = createSerializedDataStoreModel();
  await Promise.all([
    store.updateData(async ids => { ids.add("call_A0000000"); return ids; }),
    store.updateData(async ids => { ids.add("call_B0000000"); return ids; })
  ]);
  assert.deepEqual([...store.read()].sort(), ["call_A0000000", "call_B0000000"]);
});

test("SQLite-style transaction model preserves concurrent inserts and enforces unique call IDs", async () => {
  const db = createTransactionalSqliteModel();
  await Promise.all([
    db.transaction(async tx => { tx.add("call_A0000000"); return tx; }),
    db.transaction(async tx => { tx.add("call_B0000000"); tx.add("call_A0000000"); return tx; })
  ]);
  assert.deepEqual([...db.read()].sort(), ["call_A0000000", "call_B0000000"]);
  assert.equal(db.read().size, 2);
});

test("legacy SharedPreferences migration is bounded, validated, and idempotent in the model", async () => {
  const legacy = Array.from({ length: 100 }, (_, i) =>
    `call_${String(i).padStart(8, "0")}`);
  const parsed = validateLegacyIds(legacy);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.ids.size, 100);

  const db = createTransactionalSqliteModel();
  await db.transaction(async tx => { for (const id of parsed.ids) tx.add(id); return tx; });
  await db.transaction(async tx => { for (const id of parsed.ids) tx.add(id); return tx; });
  assert.equal(db.read().size, 100);
});

test("legacy migration fails closed for malformed, duplicate, or over-cap input", () => {
  assert.equal(validateLegacyIds(["bad id"]).ok, false);
  assert.equal(validateLegacyIds(["call_DUP00000", "call_DUP00000"]).ok, false);
  assert.equal(validateLegacyIds(Array.from({ length: 101 }, (_, i) =>
    `call_${String(i).padStart(8, "0")}`)).ok, false);
});

test("transaction rollback model leaves the old durable set intact after an interrupted migration", async () => {
  const db = createTransactionalSqliteModel(["call_EXIST000"]);
  await assert.rejects(db.transaction(async tx => {
    tx.add("call_NEW00000");
    throw new Error("SIMULATED_PROCESS_INTERRUPTION_BEFORE_COMMIT");
  }));
  assert.deepEqual([...db.read()], ["call_EXIST000"]);
});

test("notification then checkpoint has an unavoidable repost window after process death", async () => {
  const db = createTransactionalSqliteModel();
  let notificationPosts = 0;
  // External side effect succeeds; process dies before DB commit.
  notificationPosts++;
  // No durable checkpoint was committed.
  assert.equal(db.read().has("call_A0000000"), false);
  // Retry must post again to avoid silently losing the missed-call alert.
  notificationPosts++;
  await db.transaction(async tx => { tx.add("call_A0000000"); return tx; });
  assert.equal(notificationPosts, 2);
  assert.equal(db.read().has("call_A0000000"), true);
  // Deterministic notification IDs may update one slot, but alert repetition is device-dependent.
});

test("checkpoint before notification risks permanently suppressing an alert after process death", async () => {
  const db = createTransactionalSqliteModel();
  await db.transaction(async tx => { tx.add("call_A0000000"); return tx; });
  let notificationPosts = 0; // process dies before NotificationManager call
  const retryShouldSkip = db.read().has("call_A0000000");
  if (!retryShouldSkip) notificationPosts++;
  assert.equal(notificationPosts, 0);
  // Therefore database + NotificationManager cannot provide true exactly-once side effects.
});

test("design gate: single-process DataStore model requires one singleton and updateData; multi-process needs explicit support", async () => {
  const store = createSerializedDataStoreModel();
  await Promise.all([
    store.updateData(async ids => { ids.add("call_A0000000"); return ids; }),
    store.updateData(async ids => { ids.add("call_B0000000"); return ids; })
  ]);
  assert.equal(store.read().size, 2);
  // This model does not prove Android MultiProcessDataStore configuration or process behavior.
});

test("design gate: Room/SQLite transaction model provides a place for unique key + atomic migration", async () => {
  const db = createTransactionalSqliteModel(["call_OLD00000"]);
  await db.transaction(async tx => {
    tx.add("call_NEW00000");
    return tx;
  });
  assert.deepEqual([...db.read()].sort(), ["call_NEW00000", "call_OLD00000"]);
  // This is an abstract transaction contract, not a real SQLite instrumentation test.
});

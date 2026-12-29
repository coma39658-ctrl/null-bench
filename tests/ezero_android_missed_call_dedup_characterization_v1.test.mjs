import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const workerPath = new URL("../android/app/src/main/java/com/ezero/connect/MissedCallSyncWorker.kt", import.meta.url);
const notificationPath = new URL("../android/app/src/main/java/com/ezero/connect/IncomingCallNotifications.kt", import.meta.url);
const worker = readFileSync(workerPath, "utf8");
const notifications = readFileSync(notificationPath, "utf8");

test("characterizes batch-local dedup state being committed only after the full batch", () => {
  const loadIndex = worker.indexOf('val notified = LinkedHashSet(');
  const loopIndex = worker.indexOf("for (index in 0 until calls.length()) {");
  const addIndex = worker.indexOf("notified.add(callId)", loopIndex);
  const retryIndex = worker.indexOf("return Result.retry()", addIndex);
  const persistIndex = worker.indexOf('prefs.edit().putStringSet("missed_call_notifications_v1", notified).apply()');

  assert.notEqual(loadIndex, -1, "worker must load the persisted notification IDs");
  assert.notEqual(loopIndex, -1, "worker must process the fetched missed-call batch");
  assert.notEqual(addIndex, -1, "successful notification must be added to the local set");
  assert.notEqual(retryIndex, -1, "failed notification must request retry");
  assert.notEqual(persistIndex, -1, "worker must persist notification IDs");
  assert.ok(loadIndex < loopIndex && loopIndex < addIndex && addIndex < retryIndex && retryIndex < persistIndex,
    "current source order is: load set, process batch, add successes, possible retry, then persist set");

  // Characterize the observable state transition without pretending to execute Android APIs.
  const persisted = new Set();
  const working = new Set(persisted);
  const attempts = [];
  attempts.push("call_A");
  working.add("call_A"); // showMissedCall returned true
  attempts.push("call_B");
  const callBPosted = false; // showMissedCall returned false
  assert.equal(callBPosted, false);
  // The worker returns Result.retry() before putStringSet(...), so persisted remains unchanged.
  assert.deepEqual([...persisted], []);
  // On the next run, call_A is not in the persisted set and is attempted again.
  const nextRunNotified = new Set(persisted);
  assert.equal(nextRunNotified.has("call_A"), false);
  attempts.push("call_A");
  assert.deepEqual(attempts, ["call_A", "call_B", "call_A"]);
});

test("characterizes stable per-call notification identity", () => {
  assert.match(notifications, /notifications\.notify\(notificationId\(callId\), notification\)/);
  assert.match(notifications, /private fun notificationId\(callId: String\): Int = callId\.hashCode\(\)/);
});

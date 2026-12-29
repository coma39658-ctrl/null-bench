import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const worker = readFileSync(new URL("../android/app/src/main/java/com/ezero/connect/MissedCallSyncWorker.kt", import.meta.url), "utf8");
const notifications = readFileSync(new URL("../android/app/src/main/java/com/ezero/connect/IncomingCallNotifications.kt", import.meta.url), "utf8");

function runCheckpointModel({ persistedIds, calls, show, save }) {
  const known = new Set(persistedIds);
  for (const callId of calls) {
    if (known.has(callId)) continue;
    if (!show(callId)) return { result: "RETRY", persistedIds: [...persistedIds] };
    known.add(callId);
    // Candidate design: durably checkpoint each success before moving to the next call.
    if (!save([...known])) return { result: "RETRY", persistedIds: [...persistedIds] };
    persistedIds = [...known];
  }
  return { result: "SUCCESS", persistedIds: [...persistedIds] };
}

test("characterizes current worker's batch-level persistence gap", () => {
  const loop = worker.indexOf("for (index in 0 until calls.length())");
  const add = worker.indexOf("notified.add(callId)", loop);
  const retry = worker.indexOf("return Result.retry()", add);
  const persist = worker.indexOf('prefs.edit().putStringSet("missed_call_notifications_v1", notified).apply()');
  assert.ok(loop >= 0 && add > loop && retry > add && persist > retry);
  assert.match(worker, /putStringSet\("missed_call_notifications_v1", notified\)\.apply\(\)/);
  assert.equal(worker.slice(loop, persist).includes("putStringSet("), false,
    "current source does not checkpoint a successful call inside the processing loop");
});

test("candidate per-call checkpoint preserves earlier success when a later notification fails", () => {
  let durable = [];
  const shown = [];
  const result = runCheckpointModel({
    persistedIds: durable,
    calls: ["call_A_0001", "call_B_0002"],
    show: (id) => { shown.push(id); return id !== "call_B_0002"; },
    save: (ids) => { durable = [...ids]; return true; }
  });
  assert.equal(result.result, "RETRY");
  assert.deepEqual(durable, ["call_A_0001"]);
  assert.deepEqual(shown, ["call_A_0001", "call_B_0002"]);

  const retryShown = [];
  const retry = runCheckpointModel({
    persistedIds: durable,
    calls: ["call_A_0001", "call_B_0002"],
    show: (id) => { retryShown.push(id); return true; },
    save: (ids) => { durable = [...ids]; return true; }
  });
  assert.equal(retry.result, "SUCCESS");
  assert.deepEqual(retryShown, ["call_B_0002"],
    "the already-checkpointed first call is skipped on retry");
});

test("candidate model retries safely if checkpoint write fails after notification posting", () => {
  const posted = [];
  let durable = [];
  const first = runCheckpointModel({
    persistedIds: durable,
    calls: ["call_C_0003"],
    show: (id) => { posted.push(id); return true; },
    save: () => false
  });
  assert.equal(first.result, "RETRY");
  assert.deepEqual(durable, []);

  const second = runCheckpointModel({
    persistedIds: durable,
    calls: ["call_C_0003"],
    show: (id) => { posted.push(id); return true; },
    save: (ids) => { durable = [...ids]; return true; }
  });
  assert.equal(second.result, "SUCCESS");
  assert.deepEqual(posted, ["call_C_0003", "call_C_0003"]);
  assert.deepEqual(durable, ["call_C_0003"]);
  assert.match(notifications, /callId\.hashCode\(\) xor 0x4D495353/,
    "the current notification path uses a deterministic per-call notification ID expression");
});

test("the model explicitly separates notification posting from durable checkpoint success", () => {
  // This is a design model, not an execution of Android SharedPreferences or NotificationManager.
  assert.match(worker, /IncomingCallNotifications\.showMissedCall\(/);
  assert.match(worker, /Result\.retry\(\)/);
});

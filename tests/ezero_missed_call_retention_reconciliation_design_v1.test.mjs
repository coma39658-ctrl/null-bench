import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const workerSource = readFileSync(
  "android/app/src/main/java/com/ezero/connect/MissedCallSyncWorker.kt", "utf8"
);
const queueSource = readFileSync(
  "signaling/cloudflare/src/offline_call_queue_do_v1.mjs", "utf8"
);

const CALL_ID = /^[A-Za-z0-9_-]{8,128}$/;
const MAX_IDS = 100;

/**
 * Design model only. The server response is treated as a complete,
 * authenticated snapshot of currently retained MISSED calls.
 * Invalid/oversized snapshots fail closed and must not prune local IDs.
 */
function reconcileSnapshot(persistedIds, serverCalls) {
  if (!Array.isArray(serverCalls) || serverCalls.length > MAX_IDS) {
    return { ok: false, ids: new Set(persistedIds) };
  }
  const serverIds = new Set();
  for (const item of serverCalls) {
    if (!item || typeof item.callId !== "string" || !CALL_ID.test(item.callId) ||
        serverIds.has(item.callId)) {
      return { ok: false, ids: new Set(persistedIds) };
    }
    serverIds.add(item.callId);
  }
  return { ok: true, ids: new Set([...persistedIds].filter(id => serverIds.has(id))) };
}

/**
 * Models per-item checkpointing. persist() must be durable before the next
 * call is processed. A failed post is never added to the dedup set.
 */
async function processSnapshot(persistedIds, serverCalls, notify, persist) {
  const reconciled = reconcileSnapshot(persistedIds, serverCalls);
  if (!reconciled.ok) return { status: "RETRY", ids: reconciled.ids, reason: "INVALID_SNAPSHOT" };
  const ids = reconciled.ids;
  for (const item of serverCalls) {
    if (ids.has(item.callId)) continue;
    const shown = await notify(item);
    if (!shown) return { status: "RETRY", ids: new Set(ids), reason: "NOTIFICATION_FAILED" };
    ids.add(item.callId);
    const saved = await persist(new Set(ids));
    if (!saved) return { status: "RETRY", ids: new Set(ids), reason: "CHECKPOINT_FAILED" };
  }
  return { status: "SUCCESS", ids };
}

test("source: Queue missed-call response is a filtered current snapshot", () => {
  assert.match(queueSource, /const MAX_MISSED_CALLS = 100/);
  assert.match(queueSource, /const MISSED_CALL_RETENTION_MS = 7 \* 24 \* 60 \* 60 \* 1000/);
  assert.match(queueSource, /\.filter\(x => x\.retentionExpiresAt > now && x\.status === "MISSED"\)/);
  assert.match(queueSource, /missedCalls: history\.map\(x => \(\{/);
});

test("source: current Android worker persists dedup IDs after the whole loop, not per item", () => {
  assert.match(workerSource, /LinkedHashSet\([\s\S]*getStringSet\("missed_call_notifications_v1"/);
  assert.match(workerSource, /notified\.add\(callId\)/);
  assert.match(workerSource, /while \(notified\.size > 100\) notified\.remove\(notified\.first\(\)\)/);
  const loopEnd = workerSource.indexOf("while (notified.size > 100)");
  const persist = workerSource.indexOf('putStringSet("missed_call_notifications_v1", notified)');
  assert.ok(loopEnd >= 0 && persist > loopEnd, "current persistence remains after processing loop");
  assert.doesNotMatch(workerSource, /putStringSet\("missed_call_notifications_v1", notified\)[\s\S]{0,250}notified\.add\(callId\)/);
});

test("reconciliation prunes only IDs absent from the authoritative server snapshot", () => {
  const prior = new Set(["call_A0000000", "call_B0000000", "call_OLD00000"]);
  const result = reconcileSnapshot(prior, [
    { callId: "call_A0000000" }, { callId: "call_B0000000" }, { callId: "call_NEW0000" }
  ]);
  assert.equal(result.ok, true);
  assert.deepEqual([...result.ids].sort(), ["call_A0000000", "call_B0000000"]);
});

test("a valid 100-call snapshot bounds the reconciled ID set to at most 100", () => {
  const calls = Array.from({ length: 100 }, (_, i) => ({
    callId: `call_${String(i).padStart(8, "0")}`
  }));
  const prior = new Set(Array.from({ length: 140 }, (_, i) =>
    `call_${String(i).padStart(8, "0")}`));
  const result = reconcileSnapshot(prior, calls);
  assert.equal(result.ok, true);
  assert.equal(result.ids.size, 100);
  assert.ok([...result.ids].every(id => calls.some(item => item.callId === id)));
});

test("invalid, duplicate, or oversized snapshots fail closed without pruning", () => {
  const prior = new Set(["call_KEEP0000", "call_KEEP0001"]);
  for (const bad of [
    [{ callId: "bad id" }],
    [{ callId: "call_DUP00000" }, { callId: "call_DUP00000" }],
    Array.from({ length: 101 }, (_, i) => ({ callId: `call_${String(i).padStart(8, "0")}` }))
  ]) {
    const result = reconcileSnapshot(prior, bad);
    assert.equal(result.ok, false);
    assert.deepEqual([...result.ids].sort(), [...prior].sort());
  }
});

test("per-item checkpoint preserves earlier success when a later notification fails", async () => {
  let durable = new Set(["call_OLD00000"]);
  const attempts = [];
  const result = await processSnapshot(durable, [
    { callId: "call_A0000000" }, { callId: "call_B0000000" }
  ], async item => {
    attempts.push(item.callId);
    return item.callId !== "call_B0000000";
  }, async ids => { durable = new Set(ids); return true; });

  assert.equal(result.status, "RETRY");
  assert.deepEqual([...durable].sort(), ["call_A0000000"]);
  assert.deepEqual(attempts, ["call_A0000000", "call_B0000000"]);
});

test("a failed checkpoint does not claim durable success; repost may update same notification slot", async () => {
  let durable = new Set();
  let postCount = 0;
  const snapshot = [{ callId: "call_A0000000" }];
  const first = await processSnapshot(durable, snapshot, async () => {
    postCount++; return true;
  }, async () => false);
  assert.equal(first.status, "RETRY");
  assert.equal(durable.size, 0);

  const second = await processSnapshot(durable, snapshot, async () => {
    postCount++; return true;
  }, async ids => { durable = new Set(ids); return true; });
  assert.equal(second.status, "SUCCESS");
  assert.equal(postCount, 2);
  assert.deepEqual([...durable], ["call_A0000000"]);
  // This model does not prove Android NotificationManager behavior or alert sound.
});

test("concurrent non-transactional workers can lose a checkpoint; serialization is a required open gate", () => {
  const shared = new Set();
  // Both workers read the same initial state, then each succeeds on a different
  // item and persists its own stale read-modify-write snapshot.
  const workerA = new Set(["call_A0000000"]);
  const workerB = new Set(["call_B0000000"]);
  shared.clear();
  for (const id of workerA) shared.add(id);
  shared.clear();
  for (const id of workerB) shared.add(id);
  assert.deepEqual([...shared], ["call_B0000000"]);
  assert.equal(shared.has("call_A0000000"), false);
  // Therefore per-item writes alone are insufficient without single-flight
  // execution or an atomic/transactional backing store.
});

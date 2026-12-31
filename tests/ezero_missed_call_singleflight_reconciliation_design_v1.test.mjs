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
const MAX_MISSED_CALLS = 100;

/*
 * TEST-ONLY design model.
 * This does not execute Android WorkManager, SharedPreferences, SQLite,
 * NotificationManager, or the Cloudflare Durable Object.
 */
function createSingleFlightSync(run) {
  let active = null;
  let rerunRequested = false;

  return function trigger() {
    if (active) {
      // A trigger arriving during a network snapshot requests one follow-up
      // pass, so a call created after the first snapshot is not silently lost.
      rerunRequested = true;
      return active;
    }

    active = (async () => {
      let result;
      do {
        rerunRequested = false;
        result = await run();
      } while (rerunRequested);
      return result;
    })().finally(() => {
      active = null;
    });

    return active;
  };
}

function reconcileSnapshot(persistedIds, serverCalls) {
  if (!Array.isArray(serverCalls) || serverCalls.length > MAX_MISSED_CALLS) {
    return { ok: false, ids: new Set(persistedIds), reason: "INVALID_OR_OVERSIZED_SNAPSHOT" };
  }

  const serverIds = new Set();
  for (const item of serverCalls) {
    if (!item || typeof item.callId !== "string" || !CALL_ID.test(item.callId) ||
        serverIds.has(item.callId)) {
      return { ok: false, ids: new Set(persistedIds), reason: "INVALID_OR_OVERSIZED_SNAPSHOT" };
    }
    serverIds.add(item.callId);
  }

  return {
    ok: true,
    ids: new Set([...persistedIds].filter(id => serverIds.has(id)))
  };
}

async function processSnapshot(persistedIds, serverCalls, notify, checkpoint) {
  const reconciled = reconcileSnapshot(persistedIds, serverCalls);
  if (!reconciled.ok) return { status: "RETRY", ids: reconciled.ids, reason: reconciled.reason };

  const durable = reconciled.ids;
  for (const item of serverCalls) {
    if (durable.has(item.callId)) continue;

    const shown = await notify(item);
    if (!shown) return { status: "RETRY", ids: new Set(durable), reason: "NOTIFICATION_FAILED" };

    const next = new Set(durable);
    next.add(item.callId);
    const saved = await checkpoint(next);
    if (!saved) return { status: "RETRY", ids: new Set(durable), reason: "CHECKPOINT_FAILED" };
    durable.add(item.callId);
  }
  return { status: "SUCCESS", ids: durable };
}

function appendBoundedHistory(history, record) {
  return [...history, record].slice(-MAX_MISSED_CALLS);
}

test("source: Android currently has separate Periodic, Immediate, and After-expiry work names", () => {
  const names = [...workerSource.matchAll(/UNIQUE_(?:PERIODIC|IMMEDIATE|AFTER_EXPIRY) = "([^"]+)"/g)]
    .map(match => match[1]);
  assert.equal(names.length, 3);
  assert.equal(new Set(names).size, 3);
  assert.match(workerSource, /enqueueUniquePeriodicWork\(/);
  assert.match(workerSource, /enqueueUniqueWork\(/);
  assert.match(workerSource, /\.setInitialDelay\(35, TimeUnit\.SECONDS\)/);
});

test("source: current base Queue is 30 seconds; PR #353's 120-second change is not in this base", () => {
  assert.match(queueSource, /const MAX_PENDING_MS = 30_000/);
  assert.doesNotMatch(queueSource, /const MAX_PENDING_MS = 120_000/);
});

test("source: Queue retention is seven days and stored missed-call history is capped at 100", () => {
  assert.match(queueSource, /const MISSED_CALL_RETENTION_MS = 7 \* 24 \* 60 \* 60 \* 1000/);
  assert.match(queueSource, /const MAX_MISSED_CALLS = 100/);
  assert.match(queueSource, /history\.slice\(-MAX_MISSED_CALLS\)/);
  assert.match(queueSource, /status === "MISSED"/);
  assert.match(queueSource, /missedCalls: history\.map/);
});

test("source: current Android worker writes its dedup set after the whole notification loop", () => {
  const loopEnd = workerSource.indexOf("while (notified.size > 100)");
  const persist = workerSource.indexOf('putStringSet("missed_call_notifications_v1", notified)');
  assert.ok(loopEnd >= 0 && persist > loopEnd);
});

test("single-flight coalesces overlapping triggers and schedules one follow-up pass", async () => {
  let releaseFirst;
  const firstPassGate = new Promise(resolve => { releaseFirst = resolve; });
  let runs = 0;
  const sync = createSingleFlightSync(async () => {
    runs++;
    if (runs === 1) await firstPassGate;
    return runs;
  });

  const periodic = sync();
  await Promise.resolve();
  const immediate = sync();
  const afterExpiry = sync();
  releaseFirst();

  const results = await Promise.all([periodic, immediate, afterExpiry]);
  assert.equal(runs, 2);
  assert.deepEqual(results, [2, 2, 2]);
});

test("single-flight releases after failure so a later trigger can retry", async () => {
  let runs = 0;
  const sync = createSingleFlightSync(async () => {
    runs++;
    if (runs === 1) throw new Error("TEMPORARY_SYNC_FAILURE");
    return "OK";
  });

  await assert.rejects(sync(), /TEMPORARY_SYNC_FAILURE/);
  assert.equal(await sync(), "OK");
  assert.equal(runs, 2);
});

test("per-call checkpoints preserve earlier success if a later notification fails", async () => {
  let durable = new Set();
  const calls = [
    { callId: "call_A0000000" },
    { callId: "call_B0000000" }
  ];

  const result = await processSnapshot(durable, calls,
    async item => item.callId !== "call_B0000000",
    async ids => { durable = new Set(ids); return true; });

  assert.equal(result.status, "RETRY");
  assert.deepEqual([...durable], ["call_A0000000"]);
});

test("checkpoint failure leaves no durable claim; retry may post again (at-least-once)", async () => {
  let durable = new Set();
  let posts = 0;
  const calls = [{ callId: "call_A0000000" }];

  const first = await processSnapshot(durable, calls, async () => {
    posts++;
    return true;
  }, async () => false);

  assert.equal(first.status, "RETRY");
  assert.equal(durable.size, 0);

  const second = await processSnapshot(durable, calls, async () => {
    posts++;
    return true;
  }, async ids => { durable = new Set(ids); return true; });

  assert.equal(second.status, "SUCCESS");
  assert.equal(posts, 2);
  assert.deepEqual([...durable], ["call_A0000000"]);
  // This is at-least-once delivery, not exactly-once NotificationManager proof.
});

test("101st queued call evicts the oldest record from the server's 100-record window", () => {
  let history = [];
  for (let i = 0; i < 101; i++) {
    history = appendBoundedHistory(history, {
      callId: `call_${String(i).padStart(8, "0")}`
    });
  }

  assert.equal(history.length, 100);
  assert.equal(history[0].callId, "call_00000001");
  assert.equal(history.at(-1).callId, "call_00000100");
});

test("reconciliation only retains local dedup IDs still present in the bounded server snapshot", () => {
  const prior = new Set(["call_OLD00000", "call_00000001", "call_00000002"]);
  const result = reconcileSnapshot(prior, [
    { callId: "call_00000001" },
    { callId: "call_00000002" }
  ]);

  assert.equal(result.ok, true);
  assert.deepEqual([...result.ids].sort(), ["call_00000001", "call_00000002"]);
});

test("malformed, duplicate, or over-100 snapshots fail closed without pruning local IDs", () => {
  const prior = new Set(["call_KEEP0000"]);
  const invalid = [
    [{ callId: "bad id" }],
    [{ callId: "call_DUP00000" }, { callId: "call_DUP00000" }],
    Array.from({ length: 101 }, (_, i) => ({
      callId: `call_${String(i).padStart(8, "0")}`
    }))
  ];

  for (const snapshot of invalid) {
    const result = reconcileSnapshot(prior, snapshot);
    assert.equal(result.ok, false);
    assert.deepEqual([...result.ids], ["call_KEEP0000"]);
  }
});

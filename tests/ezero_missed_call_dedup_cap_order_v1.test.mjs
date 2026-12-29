import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const worker = readFileSync(new URL("../android/app/src/main/java/com/ezero/connect/MissedCallSyncWorker.kt", import.meta.url), "utf8");
const queue = readFileSync(new URL("../signaling/cloudflare/src/offline_call_queue_do_v1.mjs", import.meta.url), "utf8");

function trimClientIds(iterationOrder, limit = 100) {
  const ids = [...iterationOrder];
  while (ids.length > limit) ids.shift();
  return ids;
}

test("source uses a 100-ID Android cap and removes the first LinkedHashSet iteration item", () => {
  assert.match(worker, /LinkedHashSet\s*\(\s*prefs\.getStringSet\("missed_call_notifications_v1", emptySet\(\)\)/);
  assert.match(worker, /while\s*\(notified\.size > 100\)\s*notified\.remove\(notified\.first\(\)\)/);
});

test("source Queue history retains the last 100 entries in append order", () => {
  assert.match(queue, /const MAX_MISSED_CALLS = 100/);
  assert.match(queue, /history\.slice\(-MAX_MISSED_CALLS\)/);
});

test("non-chronological Set iteration can evict an ID that remains in server history", () => {
  const chronological = Array.from({ length: 100 }, (_, i) => `call_${String(i + 1).padStart(3, "0")}`);
  // Set iteration order is deliberately not assumed to be chronological.
  const iterationOrder = [...chronological.slice(1), chronological[0]];
  const newCall = "call_101";
  const serverHistory = [...chronological, newCall].slice(-100);
  const clientAfterTrim = trimClientIds([...iterationOrder, newCall], 100);

  assert.equal(serverHistory.includes("call_002"), true);
  assert.equal(clientAfterTrim.includes("call_002"), false);
  assert.equal(serverHistory.includes("call_001"), false);
  assert.equal(clientAfterTrim.includes("call_001"), true);
  assert.ok(serverHistory.some(id => !clientAfterTrim.includes(id)),
    "a still-retained server item can be absent from the client's dedup set");
});

test("this is only a source/model characterization, not Android Set-order or notification runtime proof", () => {
  assert.match(worker, /getStringSet\("missed_call_notifications_v1", emptySet\(\)\)/);
  assert.match(worker, /IncomingCallNotifications\.showMissedCall\(/);
  assert.match(queue, /history\.slice\(-MAX_MISSED_CALLS\)/);
});

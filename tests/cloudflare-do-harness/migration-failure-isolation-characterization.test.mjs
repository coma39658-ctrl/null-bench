import { describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";

const QUEUE_SECRET = "TEST_ONLY_NOT_A_REAL_SECRET_0123456789";
const CALL_ID = "C".repeat(32);
const NONCE = "N".repeat(32);
const CALLER = "AA:".repeat(31) + "AA";
const RELATIONSHIP = "a".repeat(64);

async function queueWithCorruptLegacy(key, value) {
  const stub = env.CALL_QUEUE.get(env.CALL_QUEUE.idFromName(
    "migration-isolation-" + crypto.randomUUID()
  ));
  await runInDurableObject(stub, async (_instance, state) => {
    await state.storage.put(key, value);
  });
  return stub;
}

async function cancel(stub) {
  return stub.fetch("https://queue.internal/internal/v1/cancel", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-EZERO-Queue-Internal": QUEUE_SECRET
    },
    body: JSON.stringify({
      callId: CALL_ID,
      nonce: NONCE,
      callerFingerprint: CALLER,
      relationshipId: RELATIONSHIP
    })
  });
}

describe("Queue migration failure isolation — current behavior characterization", () => {
  it("shows corrupt create-history migration currently blocks the cancel route before route handling", async () => {
    const stub = await queueWithCorruptLegacy("createdCalls", { malformed: true });
    const response = await cancel(stub);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "QUEUE_CREATE_REPLAY_LEGACY_CORRUPT" });
  });

  it("shows corrupt device-proof migration currently blocks the cancel route before route handling", async () => {
    const stub = await queueWithCorruptLegacy("deviceProofNonces", { malformed: true });
    const response = await cancel(stub);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "QUEUE_DEVICE_REPLAY_LEGACY_CORRUPT" });
  });
});

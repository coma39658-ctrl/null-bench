import { describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";

const QUEUE_SECRET = "TEST_ONLY_NOT_A_REAL_SECRET_0123456789";
const CALL_ID = "C".repeat(32);
const NONCE = "N".repeat(32);
const CALLER = "AA:".repeat(31) + "AA";
const RELATIONSHIP = "a".repeat(64);
const INSTALLATION_ID = "I".repeat(32);

function newQueue(label) {
  return env.CALL_QUEUE.get(env.CALL_QUEUE.idFromName(label + "-" + crypto.randomUUID()));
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

describe("Queue cancellation and expiry isolation — test-only characterization", () => {
  it("confines malformed legacy migration to its own Queue Durable Object", async () => {
    const corruptQueue = newQueue("corrupt");
    const healthyQueue = newQueue("healthy");

    await runInDurableObject(corruptQueue, async (_instance, state) => {
      await state.storage.put("createdCalls", { malformed: true });
    });

    const [corruptResponse, healthyResponse] = await Promise.all([
      cancel(corruptQueue),
      cancel(healthyQueue)
    ]);

    expect(corruptResponse.status).toBe(503);
    expect(await corruptResponse.json()).toEqual({
      error: "QUEUE_CREATE_REPLAY_LEGACY_CORRUPT"
    });
    expect(healthyResponse.status).toBe(404);
    expect(await healthyResponse.json()).toEqual({ error: "CALL_NOT_FOUND" });
  });

  it("allows the expiry alarm to mark a pending call MISSED after migration failure blocks cancellation", async () => {
    const stub = newQueue("expiry-after-cancel-failure");
    const now = Date.now();
    const pending = {
      callId: CALL_ID,
      callerFingerprint: CALLER,
      recipientIdentityFingerprint: "BB:".repeat(31) + "BB",
      recipientInstallationFingerprint: "CC:".repeat(31) + "CC",
      relationshipId: RELATIONSHIP,
      installationId: INSTALLATION_ID,
      devicePublicKeySpki: "test-only",
      invite: "test-only-placeholder",
      mode: "AUDIO",
      nonce: NONCE,
      createdAt: now,
      expiresAt: now + 30_000,
      status: "PENDING"
    };

    await runInDurableObject(stub, async (_instance, state) => {
      await state.storage.put("pending", pending);
      await state.storage.put("missedCalls", [{
        callId: CALL_ID,
        mode: "AUDIO",
        createdAt: now,
        expiresAt: pending.expiresAt,
        missedAt: null,
        status: "RINGING",
        retentionExpiresAt: now + 7 * 24 * 60 * 60 * 1000
      }]);
      await state.storage.put("createdCalls", { malformed: true });
      await state.storage.setAlarm(pending.expiresAt);
    });

    const cancelResponse = await cancel(stub);
    expect(cancelResponse.status).toBe(503);
    expect(await cancelResponse.json()).toEqual({
      error: "QUEUE_CREATE_REPLAY_LEGACY_CORRUPT"
    });

    const beforeExpiry = await runInDurableObject(stub, async (_instance, state) =>
      state.storage.get("pending")
    );
    expect(beforeExpiry.status).toBe("PENDING");

    await runInDurableObject(stub, async (_instance, state) => {
      const current = await state.storage.get("pending");
      current.expiresAt = Date.now() - 1;
      await state.storage.put("pending", current);
      await state.storage.setAlarm(Date.now() + 60_000);
    });

    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const afterExpiry = await runInDurableObject(stub, async (_instance, state) => ({
      pending: await state.storage.get("pending"),
      history: await state.storage.get("missedCalls")
    }));
    expect(afterExpiry.pending.status).toBe("MISSED");
    expect(afterExpiry.history.find(item => item.callId === CALL_ID).status).toBe("MISSED");
  });
});

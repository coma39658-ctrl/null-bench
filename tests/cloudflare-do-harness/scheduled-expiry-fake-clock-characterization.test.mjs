import { afterEach, describe, expect, it, vi } from "vitest";
import { env } from "cloudflare:workers";
import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";

const CALL_ID = "F".repeat(32);
const NONCE = "T".repeat(32);
const CALLER = "AA:".repeat(31) + "AA";
const RELATIONSHIP = "b".repeat(64);
const INSTALLATION_ID = "J".repeat(32);

describe("Queue scheduled expiry with fake clock — test-only", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("marks the pending call MISSED when the scheduled expiry alarm is run after clock advancement", async () => {
    const startMs = Date.UTC(2035, 0, 2, 3, 4, 5, 678);
    const expiresAt = startMs + 30_000;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(startMs);

    const stub = env.CALL_QUEUE.get(
      env.CALL_QUEUE.idFromName("scheduled-expiry-fake-clock-" + crypto.randomUUID())
    );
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
      createdAt: startMs,
      expiresAt,
      status: "PENDING"
    };

    await runInDurableObject(stub, async (_instance, state) => {
      await state.storage.put("pending", pending);
      await state.storage.put("missedCalls", [{
        callId: CALL_ID,
        mode: "AUDIO",
        createdAt: startMs,
        expiresAt,
        missedAt: null,
        status: "RINGING",
        retentionExpiresAt: startMs + 7 * 24 * 60 * 60 * 1000
      }]);
      await state.storage.setAlarm(expiresAt);
      expect(await state.storage.getAlarm()).toBe(expiresAt);
    });

    vi.setSystemTime(expiresAt + 1);
    expect(Date.now()).toBe(expiresAt + 1);

    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const afterAlarm = await runInDurableObject(stub, async (_instance, state) => ({
      pending: await state.storage.get("pending"),
      history: await state.storage.get("missedCalls"),
      scheduledAlarm: await state.storage.getAlarm()
    }));

    expect(afterAlarm.pending.status).toBe("MISSED");
    expect(afterAlarm.pending.missedAt).toBe(expiresAt + 1);
    expect(afterAlarm.history.find(item => item.callId === CALL_ID).status).toBe("MISSED");
    expect(afterAlarm.scheduledAlarm).toBeNull();
  });
});

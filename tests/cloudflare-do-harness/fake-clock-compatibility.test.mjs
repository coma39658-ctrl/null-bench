import { afterEach, describe, expect, it, vi } from "vitest";
import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";

describe("Cloudflare DO fake-clock compatibility — test-only", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("makes vi.setSystemTime visible to Date.now inside the Queue Durable Object isolate", async () => {
    const fixedEpochMs = Date.UTC(2035, 0, 2, 3, 4, 5, 678);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(fixedEpochMs);

    expect(Date.now()).toBe(fixedEpochMs);

    const stub = env.CALL_QUEUE.get(
      env.CALL_QUEUE.idFromName("fake-clock-compatibility-" + crypto.randomUUID())
    );
    const durableObjectEpochMs = await runInDurableObject(
      stub,
      async () => Date.now()
    );

    expect(durableObjectEpochMs).toBe(fixedEpochMs);
  });

  it("makes vi.setSystemTime visible to Date.now inside the Registry Durable Object isolate", async () => {
    const fixedEpochMs = Date.UTC(2035, 0, 2, 3, 4, 5, 678);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(fixedEpochMs);

    expect(Date.now()).toBe(fixedEpochMs);

    const stub = env.RELATIONSHIPS.get(
      env.RELATIONSHIPS.idFromName("fake-clock-registry-" + crypto.randomUUID())
    );
    const durableObjectEpochMs = await runInDurableObject(
      stub,
      async () => Date.now()
    );

    expect(durableObjectEpochMs).toBe(fixedEpochMs);
  });
});

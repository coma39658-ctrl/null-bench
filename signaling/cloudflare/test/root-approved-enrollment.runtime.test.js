import { describe, it, expect } from "vitest";
import { env, exports } from "cloudflare:workers";
import { runInDurableObject, runDurableObjectAlarm } from "cloudflare:test";

const ORIGIN = "https://coma39658-ctrl.github.io";
const endpoint = path => "https://enrollment.test" + path;
const post = (path, body, origin = ORIGIN) => new Request(endpoint(path), {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    ...(origin ? { Origin: origin } : {})
  },
  body: JSON.stringify(body)
});

describe("Root-approved Android enrollment Worker — workerd runtime", () => {
  it("runs the deployed-entry Worker router in workerd and rejects unknown paths", async () => {
    const response = await exports.default.fetch(new Request(endpoint("/not-a-route")));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "NOT_FOUND" });
  });

  it("rejects oversized streamed JSON before parsing or forwarding it", async () => {
    const response = await exports.default.fetch(new Request(endpoint("/v1/android/enrollment/start"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: ORIGIN },
      body: "x".repeat(4097)
    }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "BAD_BODY" });
  });

  it("rejects foreign browser origin on Root approval", async () => {
    const response = await exports.default.fetch(post(
      "/v1/android/enrollment/root-approve",
      { challenge_id: "A".repeat(32), root_approval: "A".repeat(88) },
      "https://attacker.example"
    ));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "ORIGIN_DENIED" });
  });

  it("reaches the Durable Object and fails closed when no Root registry is provisioned", async () => {
    const response = await exports.default.fetch(post("/v1/android/enrollment/start", {
      purpose: "ANDROID_DEVICE_ENROLLMENT",
      root_fp: "a".repeat(64),
      device_spki: "A".repeat(120),
      package_name: "com.ezero.connect",
      cert_sha256: "b".repeat(64),
      capabilities: ["INCOMING_CALL_WAKE"],
      client_nonce: "C".repeat(32)
    }));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "ROOT_NOT_AUTHORIZED" });
  });

  it("removes expired challenge records and reschedules the earliest live expiry", async () => {
    const id = env.ENROLLMENT.idFromName("alarm-runtime-" + crypto.randomUUID());
    const stub = env.ENROLLMENT.get(id);
    const liveExpiry = Date.now() + 120000;

    await runInDurableObject(stub, async (_instance, state) => {
      await state.storage.put("challenge:expired", {
        challenge: { expires_at: String(Date.now() - 1000) }
      });
      await state.storage.put("challenge:live", {
        challenge: { expires_at: String(liveExpiry) }
      });
      await state.storage.setAlarm(Date.now() + 60000);
    });

    await expect(runDurableObjectAlarm(stub)).resolves.toBe(true);
    const state = await runInDurableObject(stub, async (_instance, storageState) => ({
      expired: await storageState.storage.get("challenge:expired"),
      live: await storageState.storage.get("challenge:live"),
      alarm: await storageState.storage.getAlarm()
    }));

    expect(state.expired).toBeUndefined();
    expect(state.live).toBeDefined();
    expect(state.alarm).toBe(liveExpiry);
  });
});

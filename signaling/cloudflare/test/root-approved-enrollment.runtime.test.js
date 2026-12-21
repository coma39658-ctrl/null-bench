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

const CHALLENGE_ORDER = [
  "challenge_id","nonce","root_fp","owner_id","device_fp","package_name",
  "cert_sha256","capabilities","client_nonce","audience","issued_at","expires_at"
];
const enc = new TextEncoder();
const canonicalDeviceChallenge = challenge => enc.encode(
  "EZERO_ANDROID_DEVICE_ENROLL_CHALLENGE_V1\n" +
  CHALLENGE_ORDER.map(k => k + "=" +
    (Array.isArray(challenge[k]) ? challenge[k].join(",") : challenge[k]) + "\n"
  ).join("")
);
const base64url = bytes => {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
};
async function invokeDeviceProof({ expiresInMs = 30000, signatureOverride = null } = {}) {
  const id = env.ENROLLMENT.idFromName("proof-runtime-" + crypto.randomUUID());
  const stub = env.ENROLLMENT.get(id);
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]
  );
  const spki = await crypto.subtle.exportKey("spki", pair.publicKey);
  const now = Date.now();
  const challenge = {
    challenge_id: "C".repeat(32),
    nonce: "N".repeat(32),
    root_fp: "a".repeat(64),
    owner_id: "owner-runtime-test",
    device_fp: "b".repeat(64),
    package_name: "com.ezero.connect",
    cert_sha256: "c".repeat(64),
    capabilities: ["INCOMING_CALL_WAKE"],
    client_nonce: "D".repeat(32),
    audience: ORIGIN,
    issued_at: String(now),
    expires_at: String(now + expiresInMs)
  };
  const signed = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" }, pair.privateKey, canonicalDeviceChallenge(challenge)
  );
  const proof = signatureOverride ?? base64url(signed);
  return runInDurableObject(stub, async (instance, state) => {
    const key = "challenge:" + challenge.challenge_id;
    await state.storage.put(key, {
      challenge,
      device_spki: base64url(spki),
      status: "AWAITING_DEVICE_PROOF"
    });
    const response = await instance.submitProof({
      challenge_id: challenge.challenge_id,
      device_proof: proof
    });
    const body = await response.json();
    const saved = await state.storage.get(key);
    return { status: response.status, body, saved };
  });
}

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


  it("atomically allows twenty requests and rejects the twenty-first for one client IP", async () => {
    const id = env.ENROLLMENT.idFromName("rate-limit-runtime-" + crypto.randomUUID());
    const stub = env.ENROLLMENT.get(id);
    const outcomes = await runInDurableObject(stub, async (instance) => {
      const request = new Request(endpoint("/rate-limit-test"), {
        headers: { "X-Client-IP": "198.51.100.44" }
      });
      const results = [];
      for (let i = 0; i < 21; i++) results.push(await instance.rateLimit(request));
      return results;
    });
    expect(outcomes.filter(Boolean)).toHaveLength(20);
    expect(outcomes[20]).toBe(false);
  });

  it("accepts a valid P-256 device proof and atomically advances the challenge", async () => {
    const result = await invokeDeviceProof();
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ ok: true, status: "AWAITING_ROOT_APPROVAL" });
    expect(result.saved.status).toBe("AWAITING_ROOT_APPROVAL");
    expect(typeof result.saved.device_proof).toBe("string");
  });

  it("rejects an invalid device signature without consuming the challenge", async () => {
    const result = await invokeDeviceProof({ signatureOverride: base64url(new Uint8Array(64)) });
    expect(result.status).toBe(403);
    expect(result.body).toEqual({ error: "DEVICE_PROOF_INVALID" });
    expect(result.saved.status).toBe("AWAITING_DEVICE_PROOF");
  });

  it("rejects an expired device challenge without advancing its state", async () => {
    const result = await invokeDeviceProof({ expiresInMs: -1000 });
    expect(result.status).toBe(410);
    expect(result.body).toEqual({ error: "CHALLENGE_EXPIRED" });
    expect(result.saved.status).toBe("AWAITING_DEVICE_PROOF");
  });

  it("rejects replay of an already accepted device proof", async () => {
    const id = env.ENROLLMENT.idFromName("proof-replay-" + crypto.randomUUID());
    const stub = env.ENROLLMENT.get(id);
    const pair = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]
    );
    const spki = await crypto.subtle.exportKey("spki", pair.publicKey);
    const now = Date.now();
    const challenge = {
      challenge_id: "R".repeat(32), nonce: "N".repeat(32), root_fp: "a".repeat(64),
      owner_id: "owner-runtime-test", device_fp: "b".repeat(64),
      package_name: "com.ezero.connect", cert_sha256: "c".repeat(64),
      capabilities: ["INCOMING_CALL_WAKE"], client_nonce: "D".repeat(32),
      audience: ORIGIN, issued_at: String(now), expires_at: String(now + 30000)
    };
    const proof = base64url(await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" }, pair.privateKey, canonicalDeviceChallenge(challenge)
    ));
    const replay = await runInDurableObject(stub, async (instance, state) => {
      await state.storage.put("challenge:" + challenge.challenge_id, {
        challenge, device_spki: base64url(spki), status: "AWAITING_DEVICE_PROOF"
      });
      const first = await instance.submitProof({ challenge_id: challenge.challenge_id, device_proof: proof });
      const second = await instance.submitProof({ challenge_id: challenge.challenge_id, device_proof: proof });
      return { first: first.status, second: second.status };
    });
    expect(replay).toEqual({ first: 200, second: 409 });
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

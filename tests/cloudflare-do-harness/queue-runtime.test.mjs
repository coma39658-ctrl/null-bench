import { afterEach, describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import {
  evictDurableObject,
  runDurableObjectAlarm,
  runInDurableObject
} from "cloudflare:test";

const INTERNAL_SECRET = "TEST_ONLY_NOT_A_REAL_SECRET_0123456789";
const b64url = bytes => btoa(Array.from(bytes, b => String.fromCharCode(b)).join(""))
  .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
const canonical = value => {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
};
const freshId = () => "ezero-test-" + crypto.randomUUID();

async function fixture({ ttl = 25_000 } = {}) {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", pair.publicKey));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", spki));
  const fp = Array.from(digest, b => b.toString(16).padStart(2, "0").toUpperCase()).join(":");
  const installationId = "I".repeat(32);
  const callId = "C".repeat(32);
  const now = Date.now();
  const expiresAt = now + ttl;
  const stub = env.CALL_QUEUE.get(env.CALL_QUEUE.idFromName(freshId()));
  const record = {
    callId,
    callerFingerprint: "AA:".repeat(31) + "AA",
    recipientIdentityFingerprint: "BB:".repeat(31) + "BB",
    recipientInstallationFingerprint: fp,
    relationshipId: "c".repeat(64),
    installationId,
    devicePublicKeySpki: b64url(spki),
    invite: JSON.stringify({ payload: { protocol: "E-ZERO-SAVED-FRIEND-CALL-1" } }),
    mode: "AUDIO",
    nonce: "N".repeat(32),
    expiresAt
  };
  const created = await stub.fetch("https://queue.internal/internal/v1/create", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-EZERO-Queue-Internal": INTERNAL_SECRET },
    body: JSON.stringify(record)
  });
  expect(created.status).toBe(201);
  await created.text();
  return { stub, pair, installationId, callId, fp, record, expiresAt };
}

async function sign(pair, payload) {
  return b64url(new Uint8Array(await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    pair.privateKey,
    new TextEncoder().encode(canonical(payload))
  )));
}

async function getChallenge(f) {
  const response = await f.stub.fetch("https://queue.internal/v1/challenge", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ callId: f.callId, installationId: f.installationId })
  });
  expect(response.status).toBe(200);
  return response.json();
}

async function claimRequest(f, challenge) {
  const proof = {
    protocol: "E-ZERO-OFFLINE-CALL-CLAIM-1",
    method: "POST",
    path: "/v1/claim",
    callId: f.callId,
    installationId: f.installationId,
    recipientIdentityFingerprint: f.record.recipientIdentityFingerprint,
    recipientInstallationFingerprint: f.fp,
    issuedAt: challenge.issuedAt,
    nonce: challenge.nonce
  };
  const signature = await sign(f.pair, proof);
  return f.stub.fetch("https://queue.internal/v1/claim", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      callId: f.callId,
      installationId: f.installationId,
      issuedAt: challenge.issuedAt,
      nonce: challenge.nonce,
      signature
    })
  });
}

describe("E-ZERO Queue Durable Object — isolated local runtime", () => {
  it("serializes concurrent one-use claims: exactly one request can claim", async () => {
    const f = await fixture();
    const challenge = await getChallenge(f);
    const responses = await Promise.all([
      claimRequest(f, challenge),
      claimRequest(f, challenge)
    ]);
    const statuses = responses.map(r => r.status).sort((a, b) => a - b);
    for (const response of responses) await response.text();
    expect(statuses).toEqual([200, 404]);
    const state = await runInDurableObject(f.stub, async (_instance, state) => ({
      pending: await state.storage.get("pending"),
      history: await state.storage.get("missedCalls")
    }));
    expect(state.pending.status).toBe("CLAIMED");
    expect(state.history[0].status).toBe("ANSWERED");
  });

  it("retains pending call state after Durable Object eviction and reconstruction", async () => {
    const f = await fixture();
    await evictDurableObject(f.stub);
    const challenge = await getChallenge(f);
    expect(challenge.callId).toBe(f.callId);
    const state = await runInDurableObject(f.stub, async (_instance, state) =>
      state.storage.get("pending")
    );
    expect(state.status).toBe("PENDING");
  });

  it("runs the real DO alarm handler and persists a missed-call record", async () => {
    const f = await fixture();
    await runInDurableObject(f.stub, async (_instance, state) => {
      const pending = await state.storage.get("pending");
      pending.expiresAt = Date.now() - 1;
      await state.storage.put("pending", pending);
      const history = await state.storage.get("missedCalls") || [];
      const item = history.find(x => x.callId === f.callId);
      if (item) item.expiresAt = pending.expiresAt;
      await state.storage.put("missedCalls", history);
      await state.storage.setAlarm(Date.now() - 1);
    });
    expect(await runDurableObjectAlarm(f.stub)).toBe(true);
    const state = await runInDurableObject(f.stub, async (_instance, state) => ({
      pending: await state.storage.get("pending"),
      history: await state.storage.get("missedCalls")
    }));
    expect(state.pending.status).toBe("MISSED");
    expect(state.history.find(x => x.callId === f.callId).status).toBe("MISSED");
  });

  it("rejects unauthenticated internal queue creation", async () => {
    const stub = env.CALL_QUEUE.get(env.CALL_QUEUE.idFromName(freshId()));
    const response = await stub.fetch("https://queue.internal/internal/v1/create", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-EZERO-Queue-Internal": "wrong" },
      body: "{}"
    });
    expect(response.status).toBe(403);
    await response.text();
  });
});

afterEach(async () => {
  // Each test uses a unique Durable Object name; no global namespace reset.
});

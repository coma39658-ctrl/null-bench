import { env } from "cloudflare:workers";
import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";

const b64url = bytes => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
};
const canonical = value => {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
};
const fingerprint = async spki => {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", spki));
  return Array.from(digest, b => b.toString(16).padStart(2, "0").toUpperCase()).join(":");
};
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function createCall(ttlMs) {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", pair.publicKey));
  const installationFingerprint = await fingerprint(spki);
  const id = env.QUEUE.idFromName("queue-race-" + crypto.randomUUID());
  const stub = env.QUEUE.get(id);
  const expiresAt = Date.now() + ttlMs;
  const record = {
    callId: crypto.randomUUID().replaceAll("-", ""),
    callerFingerprint: "AA:".repeat(31) + "AA",
    recipientIdentityFingerprint: "BB:".repeat(31) + "BB",
    recipientInstallationFingerprint: installationFingerprint,
    relationshipId: "c".repeat(64),
    installationId: "I".repeat(32),
    devicePublicKeySpki: b64url(spki),
    invite: JSON.stringify({ protocol: "test-only-original-invite" }),
    mode: "AUDIO",
    nonce: "N".repeat(32),
    expiresAt
  };
  const created = await stub.fetch("https://queue.test/internal/v1/create", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-EZERO-Queue-Internal": env.INTERNAL_QUEUE_SECRET
    },
    body: JSON.stringify(record)
  });
  expect(created.status).toBe(201);
  const challengeResponse = await stub.fetch("https://queue.test/v1/challenge", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ callId: record.callId, installationId: record.installationId })
  });
  expect(challengeResponse.status).toBe(200);
  const challenge = await challengeResponse.json();
  const proof = {
    protocol: "E-ZERO-OFFLINE-CALL-CLAIM-1",
    method: "POST",
    path: "/v1/claim",
    callId: record.callId,
    installationId: record.installationId,
    recipientIdentityFingerprint: record.recipientIdentityFingerprint,
    recipientInstallationFingerprint: installationFingerprint,
    issuedAt: challenge.issuedAt,
    nonce: challenge.nonce
  };
  const signature = b64url(new Uint8Array(await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    pair.privateKey,
    new TextEncoder().encode(canonical(proof))
  )));
  const claim = () => stub.fetch("https://queue.test/v1/claim", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      callId: record.callId,
      installationId: record.installationId,
      issuedAt: challenge.issuedAt,
      nonce: challenge.nonce,
      signature
    })
  });
  const inspect = () => runInDurableObject(stub, async (_instance, state) => ({
    pending: await state.storage.get("pending"),
    history: await state.storage.get("missedCalls"),
    alarm: await state.storage.getAlarm()
  }));
  return { stub, expiresAt, claim, inspect };
}

describe("E-ZERO queue on Cloudflare's local workerd runtime", () => {
  it("keeps Answer terminal when Answer and the scheduled alarm are submitted together before expiry", async () => {
    const call = await createCall(5000);
    // The alarm helper returns false when Answer wins and removes the alarm.
    // Either helper result is valid; the durable terminal state is the assertion.
    const [answerResponse] = await Promise.all([
      call.claim(),
      runDurableObjectAlarm(call.stub)
    ]);
    const state = await call.inspect();
    expect(answerResponse.status).toBe(200);
    expect(state.pending.status).toBe("CLAIMED");
    expect(state.history.find(x => x.callId === state.pending.callId).status).toBe("ANSWERED");
    expect(state.alarm).toBeNull();
  });

  it("never returns an expired invite when Answer and the expiry alarm are submitted together", async () => {
    const call = await createCall(1200);
    await sleep(Math.max(0, call.expiresAt - Date.now() + 25));

    // The runtime may already have delivered the scheduled alarm after expiry.
    // A false helper result is therefore not a queue failure; verify persisted state.
    const [answerResponse] = await Promise.all([
      call.claim(),
      runDurableObjectAlarm(call.stub)
    ]);
    const state = await call.inspect();
    expect(answerResponse.status).toBe(404);
    expect(await answerResponse.json()).toMatchObject({ error: "CALL_NOT_AVAILABLE" });
    expect(state.pending.status).toBe("MISSED");
    expect(state.history.filter(x => x.callId === state.pending.callId)).toHaveLength(1);
    expect(state.history.find(x => x.callId === state.pending.callId).status).toBe("MISSED");
  });
});

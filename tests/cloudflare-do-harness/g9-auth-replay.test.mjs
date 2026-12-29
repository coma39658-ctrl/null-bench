import { afterEach, describe, expect, it, vi } from "vitest";
import { env } from "cloudflare:workers";
import { evictDurableObject, runInDurableObject } from "cloudflare:test";

afterEach(() => { vi.useRealTimers(); });

const ORIGIN = "https://g9-harness.example";
const QUEUE_SECRET = "TEST_ONLY_NOT_A_REAL_SECRET_0123456789";
const b64url = bytes => btoa(Array.from(new Uint8Array(bytes), b => String.fromCharCode(b)).join(""))
  .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
const canonical = value => {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
};
const freshName = prefix => prefix + "-" + crypto.randomUUID();
const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
const colonFingerprint = bytes => hex(bytes).toUpperCase().match(/../g).join(":");

async function makeKey() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", pair.publicKey));
  const digest = await crypto.subtle.digest("SHA-256", spki);
  return { pair, spki: b64url(spki), fingerprint: colonFingerprint(digest) };
}

async function sign(pair, value) {
  return b64url(await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" }, pair.privateKey,
    new TextEncoder().encode(canonical(value))
  ));
}

async function registryFixture() {
  const caller = await makeKey();
  const recipient = await makeKey();
  const participants = [caller, recipient]
    .map(x => ({ fingerprint: x.fingerprint, publicKeySpki: x.spki }))
    .sort((a, b) => a.fingerprint.localeCompare(b.fingerprint));
  const relationshipId = crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
  const stub = env.RELATIONSHIPS.get(env.RELATIONSHIPS.idFromName(relationshipId));
  await runInDurableObject(stub, async (_instance, state) => {
    await state.storage.put("relationship", {
      relationshipId,
      transcript: { origin: ORIGIN, participants },
      status: "ACTIVE"
    });
  });
  return { caller, recipient, relationshipId, stub };
}

async function signedAuthorization(f, {
  callId = "C".repeat(32),
  nonce = "N".repeat(32),
  mode = "audio",
  issuedAt = Date.now(),
  ttl = 25_000
} = {}) {
  const expiresAt = issuedAt + ttl;
  const payload = {
    v: 1,
    protocol: "E-ZERO-SAVED-FRIEND-CALL-1",
    origin: ORIGIN,
    relationshipId: f.relationshipId,
    callerFingerprint: f.caller.fingerprint,
    callerPublicKeySpki: f.caller.spki,
    recipientFingerprint: f.recipient.fingerprint,
    callId,
    nonce,
    mode,
    issuedAt,
    expiresAt
  };
  const signedInvite = { payload, signature: await sign(f.caller.pair, payload) };
  const body = {
    protocol: "E-ZERO-SAVED-FRIEND-AUTH-1",
    relationshipId: f.relationshipId,
    callerFingerprint: f.caller.fingerprint,
    recipientFingerprint: f.recipient.fingerprint,
    callId,
    nonce,
    mode,
    expiresAt,
    signedInvite,
    expectedOrigin: ORIGIN
  };
  return { body, signedInvite, payload, issuedAt, expiresAt };
}

async function authorize(stub, body) {
  return stub.fetch("https://relationship.internal/authorize", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

async function queueFixture() {
  const installation = await makeKey();
  const installationId = "I".repeat(32);
  const stub = env.CALL_QUEUE.get(env.CALL_QUEUE.idFromName(freshName("queue-install")));
  return { installation, installationId, stub };
}

async function queueRecord(f, {
  callId = "Q".repeat(32),
  nonce = "M".repeat(32),
  expiresAt = Date.now() + 25_000
} = {}) {
  return {
    callId,
    callerFingerprint: "AA:".repeat(31) + "AA",
    recipientIdentityFingerprint: "BB:".repeat(31) + "BB",
    recipientInstallationFingerprint: f.installation.fingerprint,
    relationshipId: "e".repeat(64),
    installationId: f.installationId,
    devicePublicKeySpki: f.installation.spki,
    invite: JSON.stringify({ payload: { protocol: "E-ZERO-SAVED-FRIEND-CALL-1" } }),
    mode: "AUDIO",
    nonce,
    expiresAt
  };
}

async function createQueue(stub, body) {
  return stub.fetch("https://queue.internal/internal/v1/create", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-EZERO-Queue-Internal": QUEUE_SECRET
    },
    body: JSON.stringify(body)
  });
}

describe("G9 — actual Registry Relationship DO authorization", () => {
  it("allows one valid invite and only an exact byte-identical logical retry", async () => {
    const f = await registryFixture();
    const invite = await signedAuthorization(f);
    const first = await authorize(f.stub, invite.body);
    expect(first.status).toBe(200);
    expect((await first.json()).idempotent).toBe(false);

    const retry = await authorize(f.stub, invite.body);
    expect(retry.status).toBe(200);
    expect((await retry.json()).idempotent).toBe(true);

    const changed = await signedAuthorization(f, {
      callId: invite.body.callId,
      nonce: invite.body.nonce,
      mode: "video",
      issuedAt: invite.issuedAt,
      ttl: invite.expiresAt - invite.issuedAt
    });
    const conflict = await authorize(f.stub, changed.body);
    expect(conflict.status).toBe(409);
    expect((await conflict.json()).error).toBe("CALL_REPLAY_REJECTED");
  });

  it("serializes concurrent exact Registry retries into one replay fence pair", async () => {
    const f = await registryFixture();
    const invite = await signedAuthorization(f);
    const responses = await Promise.all(
      Array.from({ length: 12 }, () => authorize(f.stub, invite.body))
    );
    const results = await Promise.all(responses.map(async response => ({
      status: response.status,
      body: await response.json()
    })));
    expect(results.every(x => x.status === 200)).toBe(true);
    expect(results.filter(x => x.body.idempotent === false)).toHaveLength(1);
    expect(results.filter(x => x.body.idempotent === true)).toHaveLength(11);
    const stored = await runInDurableObject(f.stub, async (_instance, state) => ({
      calls: await state.storage.list({ prefix: "replay:call:v1:" }),
      nonces: await state.storage.list({ prefix: "replay:nonce:v1:" })
    }));
    expect(stored.calls.size).toBe(1);
    expect(stored.nonces.size).toBe(1);
  });

  it("alarm cleanup removes only expired paired Registry fences", async () => {
    const f = await registryFixture();
    const expired = {
      callId: "X".repeat(32),
      nonce: "Y".repeat(32),
      expiresAt: Date.now() - 1,
      inviteDigest: "a".repeat(64)
    };
    const live = {
      callId: "Z".repeat(32),
      nonce: "W".repeat(32),
      expiresAt: Date.now() + 20_000,
      inviteDigest: "b".repeat(64)
    };
    await runInDurableObject(f.stub, async (_instance, state) => {
      await state.storage.put("replay:call:v1:" + expired.callId, expired);
      await state.storage.put("replay:nonce:v1:" + expired.nonce, expired);
      await state.storage.put("replay:call:v1:" + live.callId, live);
      await state.storage.put("replay:nonce:v1:" + live.nonce, live);
    });
    await runInDurableObject(f.stub, async instance => instance.alarm());
    const after = await runInDurableObject(f.stub, async (_instance, state) => ({
      expiredCall: await state.storage.get("replay:call:v1:" + expired.callId),
      expiredNonce: await state.storage.get("replay:nonce:v1:" + expired.nonce),
      liveCall: await state.storage.get("replay:call:v1:" + live.callId),
      liveNonce: await state.storage.get("replay:nonce:v1:" + live.nonce)
    }));
    expect(after.expiredCall).toBeUndefined();
    expect(after.expiredNonce).toBeUndefined();
    expect(after.liveCall.callId).toBe(live.callId);
    expect(after.liveNonce.callId).toBe(live.callId);
  });

  it("characterizes the current Registry 30-second limit: a 120-second invite is rejected", async () => {
    const f = await registryFixture();
    const invite = await signedAuthorization(f, { ttl: 120_000 });
    const response = await authorize(f.stub, invite.body);
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe("CALL_AUTH_REQUEST_INVALID");
  });

  it("migrates valid live legacy fences atomically and keeps the old array untouched", async () => {
    const f = await registryFixture();
    const invite = await signedAuthorization(f);
    const digest = hex(await crypto.subtle.digest(
      "SHA-256", new TextEncoder().encode(canonical(invite.signedInvite))
    ));
    await runInDurableObject(f.stub, async (_instance, state) => {
      await state.storage.put("usedCalls", [{
        callId: invite.body.callId,
        nonce: invite.body.nonce,
        expiresAt: invite.expiresAt,
        inviteDigest: digest
      }]);
    });

    const response = await authorize(f.stub, invite.body);
    expect(response.status).toBe(200);
    expect((await response.json()).idempotent).toBe(true);
    const migrated = await runInDurableObject(f.stub, async (_instance, state) => ({
      marker: await state.storage.get("usedCallsReplayMigrationV1"),
      old: await state.storage.get("usedCalls"),
      call: await state.storage.get("replay:call:v1:" + invite.body.callId),
      nonce: await state.storage.get("replay:nonce:v1:" + invite.body.nonce)
    }));
    expect(migrated.marker.version).toBe(1);
    expect(migrated.old).toHaveLength(1);
    expect(migrated.call.inviteDigest).toBe(digest);
    expect(migrated.nonce.callId).toBe(invite.body.callId);
  });

  it("fails closed on a malformed legacy replay ledger without partial migration", async () => {
    const f = await registryFixture();
    await runInDurableObject(f.stub, async (_instance, state) => {
      await state.storage.put("usedCalls", [{ callId: "bad" }]);
    });
    const invite = await signedAuthorization(f);
    const response = await authorize(f.stub, invite.body);
    expect(response.status).toBe(503);
    expect((await response.json()).error).toBe("CALL_REPLAY_LEGACY_CORRUPT");
    const stateAfter = await runInDurableObject(f.stub, async (_instance, state) => ({
      marker: await state.storage.get("usedCallsReplayMigrationV1"),
      call: await state.storage.get("replay:call:v1:" + invite.body.callId),
      nonce: await state.storage.get("replay:nonce:v1:" + invite.body.nonce)
    }));
    expect(stateAfter.marker).toBeUndefined();
    expect(stateAfter.call).toBeUndefined();
    expect(stateAfter.nonce).toBeUndefined();
  });

  it("retains Registry replay fences after Durable Object eviction and reconstruction", async () => {
    const f = await registryFixture();
    const invite = await signedAuthorization(f);
    const first = await authorize(f.stub, invite.body);
    expect(first.status).toBe(200);
    await first.text();

    await evictDurableObject(f.stub);
    const retry = await authorize(f.stub, invite.body);
    expect(retry.status).toBe(200);
    expect((await retry.json()).idempotent).toBe(true);
    const stored = await runInDurableObject(f.stub, async (_instance, state) => ({
      calls: await state.storage.list({ prefix: "replay:call:v1:" }),
      nonces: await state.storage.list({ prefix: "replay:nonce:v1:" })
    }));
    expect(stored.calls.size).toBe(1);
    expect(stored.nonces.size).toBe(1);
  });

  it("retains every unexpired Registry replay fence at 257 and 512 calls", async () => {
    const f = await registryFixture();
    const issuedAt = Date.now();
    const ttl = 29_000;
    let first;
    for (let i = 0; i < 512; i++) {
      const suffix = String(i).padStart(31, "0");
      const item = await signedAuthorization(f, {
        callId: "R" + suffix,
        nonce: "S" + suffix,
        issuedAt,
        ttl
      });
      if (i === 0) first = item;
      const response = await authorize(f.stub, item.body);
      expect(response.status).toBe(200);
      await response.text();
    }
    const ledger = await runInDurableObject(f.stub, async (_instance, state) => ({
      calls: await state.storage.list({ prefix: "replay:call:v1:" }),
      nonces: await state.storage.list({ prefix: "replay:nonce:v1:" })
    }));
    expect(ledger.calls.size).toBe(512);
    expect(ledger.nonces.size).toBe(512);
    expect(ledger.calls.has("replay:call:v1:" + first.body.callId)).toBe(true);

    const replay = await authorize(f.stub, first.body);
    expect(replay.status).toBe(200);
    expect((await replay.json()).idempotent).toBe(true);
  });
});

describe("G9 — actual Queue Durable Object creation and replay", () => {
  it("characterizes the current Queue 30-second limit: a 120-second pending call is rejected", async () => {
    const f = await queueFixture();
    const body = await queueRecord(f, { expiresAt: Date.now() + 120_000 });
    const response = await createQueue(f.stub, body);
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe("QUEUE_CREATE_INVALID");
  });

  it("returns an exact Queue create retry idempotently before the recipient-busy check", async () => {
    const f = await queueFixture();
    const body = await queueRecord(f);
    const first = await createQueue(f.stub, body);
    expect(first.status).toBe(201);
    expect((await first.json()).dispatchRequired).toBe(true);

    const retry = await createQueue(f.stub, body);
    expect(retry.status).toBe(200);
    const result = await retry.json();
    expect(result.idempotent).toBe(true);
    expect(result.dispatchRequired).toBe(false);
    expect(result.callId).toBe(body.callId);

    const changed = { ...body, invite: body.invite + " " };
    const conflict = await createQueue(f.stub, changed);
    expect(conflict.status).toBe(409);
    expect((await conflict.json()).error).toBe("CALL_REPLAY_REJECTED");
  });

  it("retains Queue create fences after Durable Object eviction and reconstruction", async () => {
    const f = await queueFixture();
    const body = await queueRecord(f);
    const first = await createQueue(f.stub, body);
    expect(first.status).toBe(201);
    await first.text();

    await evictDurableObject(f.stub);
    const retry = await createQueue(f.stub, body);
    expect(retry.status).toBe(200);
    const result = await retry.json();
    expect(result.idempotent).toBe(true);
    expect(result.dispatchRequired).toBe(false);
    const stored = await runInDurableObject(f.stub, async (_instance, state) => ({
      pending: await state.storage.get("pending"),
      calls: await state.storage.list({ prefix: "create:call:v1:" }),
      nonces: await state.storage.list({ prefix: "create:nonce:v1:" })
    }));
    expect(stored.pending.callId).toBe(body.callId);
    expect(stored.calls.size).toBe(1);
    expect(stored.nonces.size).toBe(1);
  });

  it("retains all 512 unexpired Queue create replay fences and rejects the first replay", async () => {
    const f = await queueFixture();
    const expiresAt = Date.now() + 29_000;
    let first;
    for (let i = 0; i < 512; i++) {
      const suffix = String(i).padStart(28, "0");
      const body = await queueRecord(f, {
        callId: "Q" + suffix,
        nonce: "T" + suffix,
        expiresAt
      });
      if (i === 0) first = body;
      const response = await createQueue(f.stub, body);
      expect(response.status).toBe(201);
      await response.text();
      await runInDurableObject(f.stub, async (_instance, state) => {
        const pending = await state.storage.get("pending");
        pending.status = "CANCELLED";
        await state.storage.put("pending", pending);
      });
    }
    const ledger = await runInDurableObject(f.stub, async (_instance, state) => ({
      calls: await state.storage.list({ prefix: "create:call:v1:" }),
      nonces: await state.storage.list({ prefix: "create:nonce:v1:" }),
      legacy: await state.storage.get("createdCalls")
    }));
    expect(ledger.calls.size).toBe(512);
    expect(ledger.nonces.size).toBe(512);
    expect(ledger.legacy).toBeUndefined();
    expect(ledger.calls.has("create:call:v1:" + first.callId)).toBe(true);

    const replay = await createQueue(f.stub, first);
    expect(replay.status).toBe(200);
    const result = await replay.json();
    expect(result.idempotent).toBe(true);
    expect(result.dispatchRequired).toBe(false);
  });

  it("serializes concurrent identical Queue creates into one pending call", async () => {
    const f = await queueFixture();
    const body = await queueRecord(f);
    const responses = await Promise.all(Array.from({ length: 10 }, () => createQueue(f.stub, body)));
    const results = await Promise.all(responses.map(async response => ({
      status: response.status, body: await response.json()
    })));
    expect(results.filter(x => x.status === 201)).toHaveLength(1);
    expect(results.filter(x => x.status === 200 && x.body.idempotent)).toHaveLength(9);
    const state = await runInDurableObject(f.stub, async (_instance, storage) => ({
      pending: await storage.storage.get("pending"),
      calls: await storage.storage.list({ prefix: "create:call:v1:" }),
      nonces: await storage.storage.list({ prefix: "create:nonce:v1:" })
    }));
    expect(state.pending.callId).toBe(body.callId);
    expect(state.calls.size).toBe(1);
    expect(state.nonces.size).toBe(1);
  });

  it("migrates live legacy Queue create fences and rejects them conservatively", async () => {
    const f = await queueFixture();
    const body = await queueRecord(f);
    await runInDurableObject(f.stub, async (_instance, state) => {
      await state.storage.put("createdCalls", [{
        callId: body.callId, nonce: body.nonce, expiresAt: body.expiresAt
      }]);
    });
    const response = await createQueue(f.stub, body);
    expect(response.status).toBe(409);
    expect((await response.json()).error).toBe("CALL_REPLAY_REJECTED");
    const state = await runInDurableObject(f.stub, async (_instance, storage) => ({
      marker: await storage.storage.get("createdCallsReplayMigrationV1"),
      legacy: await storage.storage.get("createdCalls"),
      call: await storage.storage.get("create:call:v1:" + body.callId),
      nonce: await storage.storage.get("create:nonce:v1:" + body.nonce)
    }));
    expect(state.marker.version).toBe(1);
    expect(state.legacy).toHaveLength(1);
    expect(state.call.legacy).toBe(true);
    expect(state.nonce.callId).toBe(body.callId);
  });

  it("fails closed on corrupt legacy Queue create fences without partial migration", async () => {
    const f = await queueFixture();
    await runInDurableObject(f.stub, async (_instance, state) => {
      await state.storage.put("createdCalls", [{ callId: "bad" }]);
    });
    const body = await queueRecord(f);
    const response = await createQueue(f.stub, body);
    expect(response.status).toBe(503);
    expect((await response.json()).error).toBe("QUEUE_CREATE_REPLAY_LEGACY_CORRUPT");
    const state = await runInDurableObject(f.stub, async (_instance, storage) => ({
      marker: await storage.storage.get("createdCallsReplayMigrationV1"),
      call: await storage.storage.get("create:call:v1:" + body.callId)
    }));
    expect(state.marker).toBeUndefined();
    expect(state.call).toBeUndefined();
  });

  it("migrates live legacy device-proof nonce fences without deleting the old array", async () => {
    const f = await queueFixture();
    const nonce = "a".repeat(48);
    await runInDurableObject(f.stub, async (_instance, state) => {
      await state.storage.put("deviceProofNonces", [{ nonce, expiresAt: Date.now() + 60_000 }]);
    });
    const body = await queueRecord(f);
    const created = await createQueue(f.stub, body);
    expect(created.status).toBe(201);
    const state = await runInDurableObject(f.stub, async (_instance, storage) => ({
      marker: await storage.storage.get("deviceProofReplayMigrationV1"),
      legacy: await storage.storage.get("deviceProofNonces"),
      migrated: await storage.storage.get("device-proof:nonce:v1:" + nonce)
    }));
    expect(state.marker.version).toBe(1);
    expect(state.legacy).toHaveLength(1);
    expect(state.migrated.nonce).toBe(nonce);
  });

  it("fails closed on corrupt legacy device-proof nonce state", async () => {
    const f = await queueFixture();
    await runInDurableObject(f.stub, async (_instance, state) => {
      await state.storage.put("deviceProofNonces", [{ nonce: "bad" }]);
    });
    const body = await queueRecord(f);
    const response = await createQueue(f.stub, body);
    expect(response.status).toBe(503);
    expect((await response.json()).error).toBe("QUEUE_DEVICE_REPLAY_LEGACY_CORRUPT");
    const state = await runInDurableObject(f.stub, async (_instance, storage) => ({
      marker: await storage.storage.get("deviceProofReplayMigrationV1"),
      fence: await storage.storage.get("create:call:v1:" + body.callId)
    }));
    expect(state.marker).toBeUndefined();
    expect(state.fence).toBeUndefined();
  });

  it("fails closed at the explicit live Queue replay capacity", async () => {
    const f = await queueFixture();
    await runInDurableObject(f.stub, async (_instance, state) => {
      await state.storage.put("createdCallsReplayMigrationV1", { version: 1, migratedAt: Date.now() });
      await state.storage.put("deviceProofReplayMigrationV1", { version: 1, migratedAt: Date.now() });
      for (let i = 0; i < 4096; i++) {
        const suffix = String(i).padStart(8, "0");
        const callId = "C" + suffix, nonce = "N" + suffix + "X".repeat(23);
        const fence = { callId, nonce, expiresAt: Date.now() + 20_000, payloadDigest: "a".repeat(64),
          installationId: f.installationId, relationshipId: "e".repeat(64), status: "PENDING" };
        await state.storage.put("create:call:v1:" + callId, fence);
        await state.storage.put("create:nonce:v1:" + nonce, fence);
      }
    });
    const body = await queueRecord(f);
    const response = await createQueue(f.stub, body);
    expect(response.status).toBe(503);
    expect((await response.json()).error).toBe("QUEUE_REPLAY_CAPACITY_REACHED");
  });

  it("retains 512 unexpired device proof nonce fences and rejects a replay", async () => {
    const f = await queueFixture();
    const result = await runInDurableObject(f.stub, async instance => {
      const outcomes = [];
      for (let i = 0; i < 512; i++) {
        const nonce = i.toString(16).padStart(48, "0");
        outcomes.push(await instance.consumeDeviceProofNonce(nonce, Date.now()));
      }
      const replay = await instance.consumeDeviceProofNonce("0".repeat(48), Date.now());
      const stored = await instance.ctx.storage.list({ prefix: "device-proof:nonce:v1:" });
      return { outcomes, replay, size: stored.size };
    });
    expect(result.outcomes.every(x => x === "NEW")).toBe(true);
    expect(result.replay).toBe("REPLAY");
    expect(result.size).toBe(512);
  });
});


describe("G9 — exact 30-second TTL boundaries under Cloudflare DO fake clock", () => {
  const fixedEpochMs = Date.UTC(2035, 0, 2, 3, 4, 5, 678);

  it("Registry accepts a 29,999ms signed invite", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(fixedEpochMs);
    const f = await registryFixture();
    const invite = await signedAuthorization(f, { issuedAt: fixedEpochMs, ttl: 29_999 });
    const response = await authorize(f.stub, invite.body);
    expect(response.status).toBe(200);
    expect((await response.json()).authorized).toBe(true);
  });

  it("Registry accepts a 30,000ms signed invite at the inclusive maximum", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(fixedEpochMs);
    const f = await registryFixture();
    const invite = await signedAuthorization(f, { issuedAt: fixedEpochMs, ttl: 30_000 });
    const response = await authorize(f.stub, invite.body);
    expect(response.status).toBe(200);
    expect((await response.json()).authorized).toBe(true);
  });

  it("Registry rejects a 30,001ms signed invite", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(fixedEpochMs);
    const f = await registryFixture();
    const invite = await signedAuthorization(f, { issuedAt: fixedEpochMs, ttl: 30_001 });
    const response = await authorize(f.stub, invite.body);
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe("CALL_AUTH_REQUEST_INVALID");
  });

  it("Queue accepts a 29,999ms pending-call expiry", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(fixedEpochMs);
    const f = await queueFixture();
    const body = await queueRecord(f, { expiresAt: fixedEpochMs + 29_999 });
    const response = await createQueue(f.stub, body);
    expect(response.status).toBe(201);
  });

  it("Queue accepts a 30,000ms pending-call expiry at the inclusive maximum", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(fixedEpochMs);
    const f = await queueFixture();
    const body = await queueRecord(f, { expiresAt: fixedEpochMs + 30_000 });
    const response = await createQueue(f.stub, body);
    expect(response.status).toBe(201);
  });

  it("Queue rejects a 30,001ms pending-call expiry", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(fixedEpochMs);
    const f = await queueFixture();
    const body = await queueRecord(f, { expiresAt: fixedEpochMs + 30_001 });
    const response = await createQueue(f.stub, body);
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe("QUEUE_CREATE_INVALID");
  });
  
  it.each([119_999, 120_000, 120_001])(
    "Registry currently rejects a %ims invite at the proposed 120-second boundary",
    async ttl => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(fixedEpochMs);
      const f = await registryFixture();
      const invite = await signedAuthorization(f, { issuedAt: fixedEpochMs, ttl });
      const response = await authorize(f.stub, invite.body);
      expect(response.status).toBe(400);
      expect((await response.json()).error).toBe("CALL_AUTH_REQUEST_INVALID");
    }
  );

  it.each([119_999, 120_000, 120_001])(
    "Queue currently rejects a %ims pending-call expiry at the proposed 120-second boundary",
    async ttl => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(fixedEpochMs);
      const f = await queueFixture();
      const body = await queueRecord(f, { expiresAt: fixedEpochMs + ttl });
      const response = await createQueue(f.stub, body);
      expect(response.status).toBe(400);
      expect((await response.json()).error).toBe("QUEUE_CREATE_INVALID");
    }
  );
});

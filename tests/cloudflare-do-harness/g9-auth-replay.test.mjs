import { describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";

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
  const relationshipId = "d".repeat(64);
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

  it("characterizes the current Registry 30-second limit: a 120-second invite is rejected", async () => {
    const f = await registryFixture();
    const invite = await signedAuthorization(f, { ttl: 120_000 });
    const response = await authorize(f.stub, invite.body);
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe("CALL_AUTH_REQUEST_INVALID");
  });

  it("characterizes the current Registry 256-entry defect: an unexpired first replay fence is evicted", async () => {
    const f = await registryFixture();
    const issuedAt = Date.now();
    const ttl = 29_000;
    let first;
    for (let i = 0; i < 257; i++) {
      const suffix = String(i).padStart(28, "0");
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
    const ledger = await runInDurableObject(f.stub, async (_instance, state) =>
      state.storage.get("usedCalls")
    );
    expect(ledger).toHaveLength(256);
    expect(ledger.some(x => x.callId === first.body.callId)).toBe(false);

    const replay = await authorize(f.stub, first.body);
    expect(replay.status).toBe(200);
    expect((await replay.json()).idempotent).toBe(false);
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

  it("characterizes exact Queue create retry: duplicate create is rejected, not idempotent", async () => {
    const f = await queueFixture();
    const body = await queueRecord(f);
    const first = await createQueue(f.stub, body);
    expect(first.status).toBe(201);
    await first.text();

    const retry = await createQueue(f.stub, body);
    expect(retry.status).toBe(409);
    expect((await retry.json()).error).toBe("CALL_REPLAY_REJECTED");
  });

  it("characterizes the current Queue 256-entry defect: an unexpired first replay fence is evicted", async () => {
    const f = await queueFixture();
    const expiresAt = Date.now() + 29_000;
    let first;
    for (let i = 0; i < 257; i++) {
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
    const ledger = await runInDurableObject(f.stub, async (_instance, state) =>
      state.storage.get("createdCalls")
    );
    expect(ledger).toHaveLength(256);
    expect(ledger.some(x => x.callId === first.callId)).toBe(false);

    const replay = await createQueue(f.stub, first);
    expect(replay.status).toBe(201);
    expect((await replay.json()).status).toBe("PENDING");
  });
});

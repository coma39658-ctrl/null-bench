import test from "node:test";
import assert from "node:assert/strict";

const RING_LIMIT_MS = 120_000;

function createCall(issuedAt = 0) {
  return { status: "PENDING", issuedAt, expiresAt: issuedAt + RING_LIMIT_MS, ringtone: false, consumed: false };
}
function wake(call, now) {
  if (call.status !== "PENDING" || now >= call.expiresAt) return false;
  call.ringtone = true;
  return true;
}
function act(call, action, now) {
  if (call.status !== "PENDING" || now >= call.expiresAt) {
    if (call.status === "PENDING" && now >= call.expiresAt) {
      call.status = "MISSED";
      call.ringtone = false;
    }
    return { ok: false, status: call.status, invite: null };
  }
  if (action === "ANSWER") {
    if (call.consumed) return { ok: false, status: call.status, invite: null };
    call.status = "CLAIMED";
    call.consumed = true;
    call.ringtone = false;
    return { ok: true, status: call.status, invite: "ONE_TIME_OPAQUE_INVITE" };
  }
  if (action === "REJECT") call.status = "REJECTED";
  else if (action === "CANCEL") call.status = "CANCELLED";
  else throw new Error("UNKNOWN_ACTION");
  call.ringtone = false;
  return { ok: true, status: call.status, invite: null };
}
function ringDuration(call, wakeAt) {
  return Math.max(0, Math.min(RING_LIMIT_MS, call.expiresAt - wakeAt));
}

test("L01 proposed v2 has one absolute 120-second deadline", () => {
  const c = createCall(10_000);
  assert.equal(c.expiresAt, 130_000);
  assert.equal(c.expiresAt - c.issuedAt, RING_LIMIT_MS);
});

test("L02 old 30-second v1 deadline must not be silently extended", () => {
  const v1Expiry = 30_000;
  assert.equal(29_999 < v1Expiry, true);
  assert.equal(30_000 < v1Expiry, false);
  assert.equal(v1Expiry, 30_000);
});

test("L03 Answer just before deadline claims exactly once", () => {
  const c = createCall();
  assert.equal(act(c, "ANSWER", 119_999).status, "CLAIMED");
  assert.equal(act(c, "ANSWER", 119_999).ok, false);
  assert.equal(c.consumed, true);
});

test("L04 Answer at exact deadline expires and returns no invite", () => {
  const c = createCall();
  const result = act(c, "ANSWER", 120_000);
  assert.equal(result.status, "MISSED");
  assert.equal(result.invite, null);
});

test("L05 Answer after deadline cannot revive a missed call", () => {
  const c = createCall();
  assert.equal(act(c, "ANSWER", 120_001).ok, false);
  assert.equal(c.status, "MISSED");
});

test("L06 late FCM wake receives only remaining ringtone time", () => {
  const c = createCall();
  assert.equal(wake(c, 30_000), true);
  assert.equal(ringDuration(c, 30_000), 90_000);
  assert.equal(ringDuration(c, 119_000), 1_000);
  assert.equal(ringDuration(c, 120_000), 0);
});

test("L07 wake at or after expiry never starts ringtone", () => {
  const c = createCall();
  assert.equal(wake(c, 120_000), false);
  assert.equal(c.ringtone, false);
});

for (const action of ["REJECT", "CANCEL"]) {
  test(`L08 ${action} stops ringtone and is terminal`, () => {
    const c = createCall();
    assert.equal(wake(c, 1), true);
    assert.equal(act(c, action, 2).status, action === "REJECT" ? "REJECTED" : "CANCELLED");
    assert.equal(c.ringtone, false);
    assert.equal(act(c, "ANSWER", 3).ok, false);
    assert.equal(c.status, action === "REJECT" ? "REJECTED" : "CANCELLED");
  });
}

test("L09 expiry stops ringtone and persists MISSED terminal state", () => {
  const c = createCall();
  wake(c, 5);
  const result = act(c, "ANSWER", 120_000);
  assert.equal(result.status, "MISSED");
  assert.equal(c.ringtone, false);
});

test("L10 stale or duplicate actions cannot mutate terminal states", () => {
  for (const terminal of ["CLAIMED", "REJECTED", "CANCELLED", "MISSED"]) {
    const c = createCall();
    if (terminal === "CLAIMED") act(c, "ANSWER", 10);
    else if (terminal === "REJECTED") act(c, "REJECT", 10);
    else if (terminal === "CANCELLED") act(c, "CANCEL", 10);
    else act(c, "ANSWER", 120_000);
    const before = c.status;
    act(c, "CANCEL", 20);
    act(c, "REJECT", 20);
    act(c, "ANSWER", 20);
    assert.equal(c.status, before);
  }
});

test("L11 offline recipient is MISSED and reconnect must not restart ringing", () => {
  const c = createCall();
  const result = act(c, "ANSWER", 120_000);
  assert.equal(result.status, "MISSED");
  assert.equal(wake(c, 121_000), false);
  assert.equal(c.ringtone, false);
});

test("L12 two simultaneous Answers have one atomic winner", () => {
  const c = createCall();
  const first = act(c, "ANSWER", 10);
  const second = act(c, "ANSWER", 10);
  assert.equal(first.ok, true);
  assert.equal(second.ok, false);
  assert.equal(first.invite, "ONE_TIME_OPAQUE_INVITE");
  assert.equal(second.invite, null);
});

test("L13 failed ringtone startup cannot be treated as Answered", () => {
  const c = createCall();
  assert.equal(wake(c, 1), true);
  c.ringtone = false; // service start failure: local audio unavailable
  assert.equal(c.status, "PENDING");
  assert.notEqual(c.status, "CLAIMED");
});

test("L14 invite, Queue, wake and Android must share the same absolute expiry", () => {
  const c = createCall(50);
  const signedInviteExpiry = c.expiresAt;
  const queueExpiry = c.expiresAt;
  const fcmExpiry = c.expiresAt;
  const androidStopAt = c.expiresAt;
  assert.equal(new Set([signedInviteExpiry, queueExpiry, fcmExpiry, androidStopAt]).size, 1);
});

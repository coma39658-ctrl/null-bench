import test from "node:test";
import assert from "node:assert/strict";
import { freshState, ids } from "./fixtures.mjs";
import { FriendRegistryMock } from "./friend-registry.mock.mjs";
import { BlockRegistryMock } from "./block-registry.mock.mjs";
import { DeviceRegistryMock } from "./device-registry.mock.mjs";
import { CallAuthorizationMock } from "./call-authorization.mock.mjs";

test("fail closed when block registry is unavailable", () => {
  const state = freshState();
  const calls = new CallAuthorizationMock({
    state,
    friends: new FriendRegistryMock(state),
    blocks: new BlockRegistryMock(state, { available: false }),
    devices: new DeviceRegistryMock(state),
  });
  const result = calls.authorize({ owner: ids.alice, peer: ids.bob, deviceId: ids.deviceB, nonce: "n-down" });
  assert.equal(result.ok, false);
  assert.equal(result.code, "DENY_CALL");
});

test("reject invalid identity", () => {
  const state = freshState();
  const calls = new CallAuthorizationMock({
    state,
    friends: new FriendRegistryMock(state),
    blocks: new BlockRegistryMock(state),
    devices: new DeviceRegistryMock(state),
  });
  assert.deepEqual(calls.authorize({ owner: "", peer: ids.bob, deviceId: ids.deviceB, nonce: "n-invalid" }), {
    ok: false, code: "IDENTITY_INVALID"
  });
});

test("reject nonce replay", () => {
  const state = freshState();
  const calls = new CallAuthorizationMock({
    state,
    friends: new FriendRegistryMock(state),
    blocks: new BlockRegistryMock(state),
    devices: new DeviceRegistryMock(state),
  });
  const first = calls.authorize({ owner: ids.alice, peer: ids.carol, deviceId: ids.deviceB, nonce: "n-once" });
  const second = calls.authorize({ owner: ids.alice, peer: ids.carol, deviceId: ids.deviceB, nonce: "n-once" });
  assert.equal(first.ok, true);
  assert.deepEqual(second, { ok: false, code: "REPLAY_REJECTED" });
});

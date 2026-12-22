import test from "node:test";
import assert from "node:assert/strict";
import { freshState, ids } from "./fixtures.mjs";
import { FriendRegistryMock } from "./friend-registry.mock.mjs";
import { BlockRegistryMock } from "./block-registry.mock.mjs";
import { DeviceRegistryMock } from "./device-registry.mock.mjs";
import { CallAuthorizationMock } from "./call-authorization.mock.mjs";
import { SerialQueueMock } from "./concurrency.mock.mjs";

function setup(options = {}) {
  const state = freshState();
  const friends = new FriendRegistryMock(state);
  const blocks = new BlockRegistryMock(state, options);
  const devices = new DeviceRegistryMock(state, options);
  const calls = new CallAuthorizationMock({ friends, blocks, devices, state });
  return { state, friends, blocks, devices, calls };
}

test("SB-09A: blocked friend call is denied", () => {
  const x = setup();
  assert.equal(x.blocks.block(ids.alice, ids.bob).ok, true);
  assert.deepEqual(x.calls.authorize({ owner: ids.bob, peer: ids.alice, deviceId: ids.deviceB, nonce: "n-a" }), {
    ok: false, code: "CALL_BLOCKED"
  });
});

test("SB-09B: delete and re-add does not clear a block", () => {
  const x = setup();
  x.blocks.block(ids.alice, ids.bob);
  x.friends.remove(ids.alice, ids.bob);
  x.friends.add(ids.alice, ids.bob);
  assert.equal(x.blocks.isBlocked(ids.bob).blocked, true);
});

test("SB-09C: blocking Bob does not affect Carol", () => {
  const x = setup();
  x.blocks.block(ids.alice, ids.bob);
  assert.equal(x.blocks.isBlocked(ids.bob).blocked, true);
  assert.equal(x.blocks.isBlocked(ids.carol).blocked, false);
  assert.equal(x.friends.has(ids.alice, ids.carol), true);
});

test("SB-09D: only the block owner can unblock", () => {
  const x = setup();
  x.blocks.block(ids.alice, ids.bob);
  assert.deepEqual(x.blocks.unblock(ids.bob, ids.bob), { ok: false, code: "BLOCK_OWNER_REQUIRED" });
  assert.equal(x.blocks.isBlocked(ids.bob).blocked, true);
  assert.equal(x.blocks.unblock(ids.alice, ids.bob).ok, true);
});

test("SB-09E: two simulated clients read the same shared block registry", () => {
  const x = setup();
  x.blocks.block(ids.alice, ids.bob);
  const clientOne = x.blocks.isBlocked(ids.bob);
  const clientTwo = x.blocks.isBlocked(ids.bob);
  assert.equal(clientOne.blocked, true);
  assert.equal(clientTwo.blocked, true);
});

test("SB-09F: revoked device is denied (device revocation, not friend block)", () => {
  const x = setup();
  x.devices.revoke(ids.deviceB);
  assert.deepEqual(x.devices.isActive(ids.deviceB), { ok: true, active: false });
});

test("SB-09G: serialized block wins over a subsequent call", async () => {
  const x = setup();
  const queue = new SerialQueueMock();
  const blockResult = await queue.run(async () => x.blocks.block(ids.alice, ids.bob));
  const callResult = await queue.run(async () => x.calls.authorize({
    owner: ids.bob, peer: ids.alice, deviceId: ids.deviceB, nonce: "n-race"
  }));
  assert.equal(blockResult.ok, true);
  assert.equal(callResult.code, "CALL_BLOCKED");
});

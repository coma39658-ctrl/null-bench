export class CallAuthorizationMock {
  constructor({ friends, blocks, devices, state }) {
    this.friends = friends;
    this.blocks = blocks;
    this.devices = devices;
    this.state = state;
  }
  authorize({ owner, peer, deviceId, nonce }) {
    if (!owner || !peer || owner === peer) return { ok: false, code: "IDENTITY_INVALID" };
    const blocked = this.blocks.isBlockedPair(owner, peer);
    if (!blocked.ok) return { ok: false, code: "DENY_CALL", reason: blocked.code };
    if (blocked.blocked) return { ok: false, code: "CALL_BLOCKED" };
    const device = this.devices.isActive(deviceId);
    if (!device.ok) return { ok: false, code: "DENY_CALL", reason: device.code };
    if (!device.active) return { ok: false, code: "DEVICE_REVOKED" };
    if (!this.friends.has(owner, peer)) return { ok: false, code: "FRIENDSHIP_REQUIRED" };
    if (!nonce || this.state.usedNonces.has(nonce)) return { ok: false, code: "REPLAY_REJECTED" };
    this.state.usedNonces.add(nonce);
    return { ok: true, code: "CALL_AUTHORIZED" };
  }
}

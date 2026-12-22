export class FriendRegistryMock {
  constructor(state) { this.state = state; }
  add(owner, peer) {
    if (!owner || !peer || owner === peer) return { ok: false, code: "IDENTITY_INVALID" };
    this.state.friends.set(peer, { owner, peer });
    return { ok: true };
  }
  remove(owner, peer) {
    const record = this.state.friends.get(peer);
    if (record?.owner === owner) this.state.friends.delete(peer);
    return { ok: true };
  }
  has(owner, peer) {
    return this.state.friends.get(peer)?.owner === owner ||
      this.state.friends.get(owner)?.owner === peer;
  }
}

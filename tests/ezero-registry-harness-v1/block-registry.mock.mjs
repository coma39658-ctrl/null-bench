export class BlockRegistryMock {
  constructor(state, { available = true } = {}) {
    this.state = state;
    this.available = available;
  }
  #ready() {
    if (!this.available) return { ok: false, code: "REGISTRY_UNAVAILABLE" };
    return null;
  }
  block(owner, peer) {
    const unavailable = this.#ready();
    if (unavailable) return unavailable;
    if (!owner || !peer || owner === peer) return { ok: false, code: "IDENTITY_INVALID" };
    this.state.blocks.set(peer, owner);
    return { ok: true };
  }
  unblock(requester, peer) {
    const unavailable = this.#ready();
    if (unavailable) return unavailable;
    const owner = this.state.blocks.get(peer);
    if (!owner) return { ok: true, unchanged: true };
    if (owner !== requester) return { ok: false, code: "BLOCK_OWNER_REQUIRED" };
    this.state.blocks.delete(peer);
    return { ok: true };
  }
  isBlocked(peer) {
    if (!this.available) return { ok: false, code: "REGISTRY_UNAVAILABLE" };
    return { ok: true, blocked: this.state.blocks.has(peer) };
  }
  isBlockedPair(first, second) {
    if (!this.available) return { ok: false, code: "REGISTRY_UNAVAILABLE" };
    return { ok: true, blocked: this.state.blocks.get(first) === second || this.state.blocks.get(second) === first };
  }
}

export const ids = Object.freeze({
  alice: "fp_" + "a".repeat(64),
  bob: "fp_" + "b".repeat(64),
  carol: "fp_" + "c".repeat(64),
  deviceB: "device-b-synthetic-001",
});

export function freshState() {
  return {
    friends: new Map([
      [ids.bob, { owner: ids.alice, peer: ids.bob }],
      [ids.carol, { owner: ids.alice, peer: ids.carol }],
    ]),
    blocks: new Map(),
    devices: new Map([[ids.deviceB, { fingerprint: ids.bob, active: true }]]),
    pendingCalls: [],
    usedNonces: new Set(),
  };
}

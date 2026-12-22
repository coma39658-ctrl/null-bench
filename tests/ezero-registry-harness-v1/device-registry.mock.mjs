export class DeviceRegistryMock {
  constructor(state, { available = true } = {}) {
    this.state = state;
    this.available = available;
  }
  revoke(deviceId) {
    if (!this.available) return { ok: false, code: "REGISTRY_UNAVAILABLE" };
    const device = this.state.devices.get(deviceId);
    if (!device) return { ok: false, code: "DEVICE_UNKNOWN" };
    device.active = false;
    return { ok: true };
  }
  isActive(deviceId) {
    if (!this.available) return { ok: false, code: "REGISTRY_UNAVAILABLE" };
    const device = this.state.devices.get(deviceId);
    return { ok: true, active: Boolean(device?.active) };
  }
}

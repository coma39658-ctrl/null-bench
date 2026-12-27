const INSTALLATION_ID = /^[A-Za-z0-9_-]{32}$/;
const FP = /^[a-f0-9]{64}$/;
const exactKeys = (value, keys) => !!value && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).sort().join(",") === [...keys].sort().join(",");
const decode64 = value => {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value) || value.length > 512) return null;
  try {
    const raw = atob(value.replace(/-/g,"+").replace(/_/g,"/") + "=".repeat((4-value.length%4)%4));
    return Uint8Array.from(raw,c=>c.charCodeAt(0));
  } catch (_) { return null; }
};
async function fingerprint(spki) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",spki)),b=>b.toString(16).padStart(2,"0")).join("");
}

/** Resolve from the authoritative enrollment DO storage; never trusts client fingerprints alone. */
export async function resolveAndroidInstallationV1({storage,body}) {
  if (!storage || typeof storage.get !== "function" ||
      !exactKeys(body,["protocol","installationId","installationFingerprint"]) ||
      body.protocol !== "EZERO-BINDING-REGISTRY-1" ||
      !INSTALLATION_ID.test(body.installationId || "") || !FP.test(body.installationFingerprint || "")) {
    throw new Error("INTERNAL_RESOLVE_REQUEST_INVALID");
  }
  const index = await storage.get("installation-id:"+body.installationId);
  if (!index || !FP.test(index.device_fp || "")) throw new Error("INSTALLATION_NOT_ACTIVE");
  const devices = (await storage.get("devices")) || {};
  const device = devices[index.device_fp];
  if (!device || device.active !== true || device.revoked === true ||
      device.installation_id !== body.installationId || !FP.test(device.root_fp || "") ||
      typeof device.device_spki !== "string") throw new Error("INSTALLATION_NOT_ACTIVE");
  const deviceSpkiBytes = decode64(device.device_spki);
  if (!deviceSpkiBytes || await fingerprint(deviceSpkiBytes) !== body.installationFingerprint ||
      await fingerprint(deviceSpkiBytes) !== index.device_fp) throw new Error("INSTALLATION_KEY_MISMATCH");
  const roots = (await storage.get("roots")) || {};
  const root = roots[device.root_fp];
  if (!root || root.active !== true) throw new Error("ROOT_NOT_ACTIVE");
  const rootSpkiBytes = decode64(root.spki);
  if (!rootSpkiBytes || await fingerprint(rootSpkiBytes) !== device.root_fp)
    throw new Error("ROOT_REGISTRY_CORRUPT");
  return Object.freeze({
    active:true,rootActive:true,rootFingerprint:device.root_fp,
    installationId:body.installationId,
    installationFingerprint:body.installationFingerprint,
    installationSpki:device.device_spki
  });
}

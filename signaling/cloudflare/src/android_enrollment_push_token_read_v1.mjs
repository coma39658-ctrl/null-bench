const INSTALLATION_ID = /^[A-Za-z0-9_-]{32}$/;
const FP = /^[a-f0-9]{64}$/;
const exactKeys = (value, keys) => !!value && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).sort().join(",") === [...keys].sort().join(",");
function decode64(value, max = 512) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value) || value.length > max) return null;
  try {
    const raw = atob(value.replace(/-/g,"+").replace(/_/g,"/") + "=".repeat((4-value.length%4)%4));
    return Uint8Array.from(raw,c=>c.charCodeAt(0));
  } catch (_) { return null; }
}
async function fingerprint(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
}

/**
 * Resolve an FCM token only inside the private Enrollment Durable Object.
 * The snapshot is read atomically; no token is returned by public enrollment routes.
 */
export async function resolveAndroidPushTokenV1({storage,body,encryptionKeyBase64url,now=Date.now()}) {
  if (!storage || typeof storage.transactionSync !== "function" ||
      !exactKeys(body,["protocol","installationId","installationFingerprint"]) ||
      body.protocol !== "EZERO-ANDROID-PUSH-TOKEN-RESOLVE-1" ||
      !INSTALLATION_ID.test(body.installationId || "") || !FP.test(body.installationFingerprint || "")) {
    throw new Error("PUSH_TOKEN_RESOLVE_REQUEST_INVALID");
  }
  const snapshot = storage.transactionSync(tx => {
    const index = tx.get("installation-id:"+body.installationId);
    if (!index || !FP.test(index.device_fp || "")) return null;
    const devices = tx.get("devices") || {};
    const device = devices[index.device_fp];
    const roots = tx.get("roots") || {};
    const root = device?.root_fp ? roots[device.root_fp] : null;
    const token = tx.get("push-token:"+index.device_fp);
    return {device,root,token,deviceFp:index.device_fp};
  });
  if (!snapshot?.device || snapshot.device.active !== true || snapshot.device.revoked === true ||
      snapshot.device.installation_id !== body.installationId || !FP.test(snapshot.device.root_fp || "")) {
    throw new Error("INSTALLATION_NOT_ACTIVE");
  }
  if (!snapshot.root || snapshot.root.active !== true) throw new Error("ROOT_NOT_ACTIVE");
  const deviceSpki = decode64(snapshot.device.device_spki);
  const rootSpki = decode64(snapshot.root.spki);
  if (!deviceSpki || await fingerprint(deviceSpki) !== snapshot.deviceFp ||
      snapshot.deviceFp !== body.installationFingerprint) throw new Error("INSTALLATION_KEY_MISMATCH");
  if (!rootSpki || await fingerprint(rootSpki) !== snapshot.device.root_fp) throw new Error("ROOT_REGISTRY_CORRUPT");
  const record = snapshot.token;
  if (!record || record.active !== true || !Number.isSafeInteger(record.expires_at) ||
      record.expires_at <= now || !FP.test(record.token_sha256 || "") ||
      typeof record.encrypted_token !== "string") throw new Error("PUSH_TOKEN_NOT_ACTIVE");
  const keyBytes = decode64(encryptionKeyBase64url,64);
  if (!keyBytes || keyBytes.length !== 32) throw new Error("TOKEN_STORAGE_UNAVAILABLE");
  const combined = decode64(record.encrypted_token,8192);
  if (!combined || combined.length <= 12 + 16) throw new Error("PUSH_TOKEN_CIPHERTEXT_INVALID");
  const key = await crypto.subtle.importKey("raw",keyBytes,"AES-GCM",false,["decrypt"]);
  let plaintext;
  try {
    plaintext = new Uint8Array(await crypto.subtle.decrypt({
      name:"AES-GCM",iv:combined.slice(0,12),
      additionalData:new TextEncoder().encode("EZERO_FCM_TOKEN_V1:"+snapshot.deviceFp),tagLength:128
    },key,combined.slice(12)));
  } catch (_) { throw new Error("PUSH_TOKEN_DECRYPT_FAILED"); }
  const token = new TextDecoder("utf-8",{fatal:true}).decode(plaintext);
  if (token.length < 20 || token.length > 4096 ||
      await fingerprint(plaintext) !== record.token_sha256) throw new Error("PUSH_TOKEN_INTEGRITY_FAILED");
  return Object.freeze({
    active:true,installationId:body.installationId,
    installationFingerprint:snapshot.deviceFp,installationSpki:snapshot.device.device_spki,
    fcmToken:token,tokenExpiresAt:record.expires_at
  });
}

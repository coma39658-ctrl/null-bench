/* E-ZERO permanent personal QR — fail-closed, read-only identity use.
 * Uses only an already-consented durable IndexedDB identity. Never creates,
 * saves, replaces, exports privately, or transmits a device key.
 */
(() => {
  "use strict";
  const ORIGIN = "https://coma39658-ctrl.github.io";
  const $ = (id) => document.getElementById(id);
  const button = $("ezeroPermanentQrGenerate");
  const qrBox = $("ezeroPermanentQrCode");
  const tokenBox = $("ezeroPermanentQrToken");
  const copyButton = $("ezeroPermanentQrCopy");
  const status = $("ezeroPermanentQrStatus");
  if (![button, qrBox, tokenBox, copyButton, status].every(Boolean)) return;

  const say = (message) => { status.textContent = message; };
  const toHex = (bytes) => Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  const toBase64Url = (bytes) => {
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  };
  const fail = (code) => { throw new Error(code); };

  async function buildPermanentToken() {
    if (!window.isSecureContext || !window.crypto?.subtle) fail("HTTPS_REQUIRED");
    if (window.location.origin !== ORIGIN) fail("WRONG_ORIGIN");
    const store = window.EZERO_DEVICE_IDENTITY_STORE;
    if (!store || typeof store.read !== "function") fail("IDENTITY_STORE_UNAVAILABLE");

    // Strictly read-only: never call save(), forget(), or generateKey().
    const saved = await store.read();
    if (!saved) fail("DURABLE_IDENTITY_NOT_FOUND");
    const keys = saved.keys;
    if (!keys?.privateKey || !keys?.publicKey ||
        keys.privateKey.type !== "private" || keys.privateKey.extractable !== false ||
        keys.privateKey.algorithm?.name !== "ECDSA" ||
        keys.privateKey.algorithm?.namedCurve !== "P-256" ||
        !keys.privateKey.usages?.includes("sign") ||
        keys.publicKey.type !== "public" ||
        keys.publicKey.algorithm?.name !== "ECDSA" ||
        keys.publicKey.algorithm?.namedCurve !== "P-256" ||
        !keys.publicKey.usages?.includes("verify")) fail("DURABLE_KEY_INVALID");

    const spkiBytes = new Uint8Array(await crypto.subtle.exportKey("spki", keys.publicKey));
    const spki = toBase64Url(spkiBytes);
    const fingerprint = toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", spkiBytes)));
    if (saved.spki !== spki || saved.fingerprint !== fingerprint ||
        !/^[a-f0-9]{64}$/.test(fingerprint)) fail("DURABLE_IDENTITY_MISMATCH");

    const importedPublic = await crypto.subtle.importKey(
      "spki", spkiBytes, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]
    );
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const pairProof = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keys.privateKey, challenge);
    const pairMatches = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" }, importedPublic, pairProof, challenge
    );
    if (!pairMatches) fail("DURABLE_KEYPAIR_MISMATCH");

    const canonical = ["EZERO-PERMANENT-IDENTITY-1", ORIGIN, spki, fingerprint].join("\n");
    const signature = await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" }, keys.privateKey, new TextEncoder().encode(canonical)
    );
    const signatureBytes = new Uint8Array(signature);
    const signatureValid = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" }, importedPublic, signatureBytes, new TextEncoder().encode(canonical)
    );
    if (!signatureValid) fail("PERMANENT_SIGNATURE_SELF_CHECK_FAILED");
    return "EZERO2." + spki + "." + fingerprint + "." + toBase64Url(signatureBytes);
  }

  button.addEventListener("click", async () => {
    button.disabled = true;
    copyButton.disabled = true;
    tokenBox.value = "";
    qrBox.replaceChildren();
    say("مستقل محفوظ شناخت کی جانچ جاری ہے…");
    try {
      const token = await buildPermanentToken();
      if (typeof window.qrcode !== "function") fail("QR_LIBRARY_UNAVAILABLE");
      const qr = window.qrcode(0, "M");
      qr.addData(token);
      qr.make();
      qrBox.innerHTML = qr.createSvgTag(4, 4);
      const svg = qrBox.querySelector("svg");
      if (!svg) fail("QR_RENDER_FAILED");
      svg.setAttribute("role", "img");
      svg.setAttribute("aria-label", "E-ZERO permanent personal identity QR");
      tokenBox.value = token;
      copyButton.disabled = false;
      say("PASS — مستقل QR پہلے سے محفوظ فون شناخت سے بنا ہے۔ نجی چابی QR میں شامل نہیں۔");
    } catch (error) {
      qrBox.replaceChildren();
      tokenBox.value = "";
      const messages = {
        HTTPS_REQUIRED: "محفوظ HTTPS یا Web Crypto دستیاب نہیں۔ QR نہیں بنایا گیا۔",
        WRONG_ORIGIN: "یہ اصل E-ZERO Pages صفحہ نہیں؛ مستقل QR نہیں بنایا گیا۔",
        IDENTITY_STORE_UNAVAILABLE: "محفوظ شناختی اسٹور دستیاب نہیں۔ QR نہیں بنایا گیا۔",
        DURABLE_IDENTITY_NOT_FOUND: "اس فون میں پہلے سے محفوظ مستقل شناخت نہیں ملی۔ نئی شناخت خودکار نہیں بنائی گئی۔",
        DURABLE_KEY_INVALID: "محفوظ نجی/عوامی چابی درست نہیں۔ QR نہیں بنایا گیا۔",
        DURABLE_IDENTITY_MISMATCH: "محفوظ فنگرپرنٹ اور عوامی چابی نہیں ملتے۔ QR نہیں بنایا گیا۔",
        DURABLE_KEYPAIR_MISMATCH: "نجی اور عوامی چابی کا جوڑا درست ثابت نہیں ہوا۔ QR نہیں بنایا گیا۔",
        PERMANENT_SIGNATURE_SELF_CHECK_FAILED: "دستخط کی اپنی جانچ ناکام ہوئی۔ QR نہیں بنایا گیا۔",
        QR_LIBRARY_UNAVAILABLE: "QR لائبریری دستیاب نہیں۔",
        QR_RENDER_FAILED: "QR تصویر تیار نہیں ہوسکی۔"
      };
      say(messages[error?.message] || "شناخت کی جانچ ناکام ہوئی؛ کوئی ڈیٹا تبدیل نہیں کیا گیا۔");
    } finally {
      button.disabled = false;
    }
  });

  copyButton.addEventListener("click", async () => {
    if (!tokenBox.value) return;
    try {
      await navigator.clipboard.writeText(tokenBox.value);
      say("PASS — مستقل شناختی کوڈ کاپی ہوگیا۔");
    } catch (_) {
      tokenBox.focus();
      tokenBox.select();
      say("کوڈ منتخب کردیا گیا ہے؛ فون کے Copy اختیار سے کاپی کریں۔");
    }
  });
})();

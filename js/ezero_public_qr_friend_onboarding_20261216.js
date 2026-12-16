/* E-ZERO Public QR onboarding — explicit, local-only friend save.
 * Verifies permanent EZERO2 signatures against the canonical Pages origin.
 * Camera starts only after a deliberate Scan button press. No calls, identity
 * key storage, signaling, network, friend deletion, or Preview-origin access.
 */
(() => {
  "use strict";
  const KEY = "ezero_secure_connect_staging_fingerprints_v0_1";
  const ORIGIN = "https://coma39658-ctrl.github.io";
  const LIMIT = 50;
  const $ = (id) => document.getElementById(id);
  const panel = $("ezero-public-add-friend-panel");
  const open = $("ezero-public-add-friend");
  const scan = $("ezero-public-scan-qr");
  const stop = $("ezero-public-stop-scan");
  const video = $("ezero-public-scan-video");
  const tokenInput = $("ezero-public-friend-token");
  const verify = $("ezero-public-verify-friend");
  const nameInput = $("ezero-public-friend-name");
  const save = $("ezero-public-save-friend");
  const status = $("ezero-public-onboarding-status");
  if (![panel, open, scan, stop, video, tokenInput, verify, nameInput, save, status].every(Boolean)) return;

  const say = (message) => { status.textContent = message; };
  const cleanName = (value) => typeof value === "string"
    ? value.trim().replace(/\s+/g, " ").slice(0, 40) : "";
  let candidate = null;
  let stream = null;
  let scanTimer = null;
  let generation = 0;
  let verificationGeneration = 0;

  function stopCamera() {
    generation++;
    if (scanTimer !== null) { clearTimeout(scanTimer); scanTimer = null; }
    if (stream) { stream.getTracks().forEach((track) => track.stop()); stream = null; }
    video.pause();
    video.srcObject = null;
    video.hidden = true;
    stop.hidden = true;
    scan.disabled = false;
  }

  function resetCandidate() {
    candidate = null;
    save.disabled = true;
  }

  function fromBase64Url(value) {
    if (typeof value !== "string" || !/^[A-Za-z0-9_-]{50,240}$/.test(value)) {
      throw new Error("BAD_PUBLIC_KEY");
    }
    const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/") +
      "=".repeat((4 - value.length % 4) % 4));
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
  }

  function toHex(bytes) {
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  async function verifyToken(value) {
    const match = /^EZERO2\.([A-Za-z0-9_-]{50,240})\.([a-f0-9]{64})\.([A-Za-z0-9_-]{80,120})$/.exec(value.trim());
    if (!match) throw new Error("BAD_QR_FORMAT");
    const [, spki, fingerprint, proof] = match;
    const publicBytes = fromBase64Url(spki);
    const actualFingerprint = toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", publicBytes)));
    if (actualFingerprint !== fingerprint) throw new Error("FINGERPRINT_MISMATCH");
    const publicKey = await crypto.subtle.importKey(
      "spki", publicBytes, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]
    );
    const signatureBinary = atob(proof.replace(/-/g, "+").replace(/_/g, "/") +
      "=".repeat((4 - proof.length % 4) % 4));
    const signature = Uint8Array.from(signatureBinary, (character) => character.charCodeAt(0));
    const canonical = ["EZERO-PERMANENT-IDENTITY-1", ORIGIN, spki, fingerprint].join("\n");
    const valid = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" }, publicKey, signature, new TextEncoder().encode(canonical)
    );
    if (!valid) throw new Error("BAD_SIGNATURE");
    return { fp: fingerprint, spki };
  }

  function friendStoreError(code, index) {
    const error = new Error(code);
    if (Number.isInteger(index)) error.recordIndex = index;
    return error;
  }

  async function readExisting() {
    let raw;
    try { raw = window.localStorage.getItem(KEY); }
    catch (_) { throw new Error("STORAGE_UNAVAILABLE"); }
    if (raw === null) return [];
    let rows;
    try { rows = JSON.parse(raw); }
    catch (_) { throw friendStoreError("BAD_FRIEND_STORE_JSON"); }
    if (!Array.isArray(rows) || rows.length > LIMIT) {
      throw friendStoreError("BAD_FRIEND_STORE_SHAPE");
    }
    const seen = new Set();
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const record = i + 1;
      if (!row || typeof row !== "object" || Array.isArray(row)) {
        throw friendStoreError("BAD_FRIEND_STORE_ENTRY", record);
      }
      if (typeof row.fp !== "string" || !/^[a-f0-9]{64}$/.test(row.fp)) {
        throw friendStoreError("BAD_FRIEND_STORE_FP_FORMAT", record);
      }
      if (typeof row.name !== "string" || !cleanName(row.name) || row.name.length > 40) {
        throw friendStoreError("BAD_FRIEND_STORE_NAME", record);
      }
      if (typeof row.spki !== "string" || !/^[A-Za-z0-9_-]{50,240}$/.test(row.spki)) {
        throw friendStoreError("BAD_FRIEND_STORE_SPKI_FORMAT", record);
      }
      if (seen.has(row.fp)) throw friendStoreError("BAD_FRIEND_STORE_DUPLICATE", record);
      let publicBytes;
      try { publicBytes = fromBase64Url(row.spki); }
      catch (_) { throw friendStoreError("BAD_FRIEND_STORE_SPKI_FORMAT", record); }
      let actualFingerprint;
      try { actualFingerprint = toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", publicBytes))); }
      catch (_) { throw friendStoreError("BAD_FRIEND_STORE_SPKI_INVALID", record); }
      if (actualFingerprint !== row.fp) {
        throw friendStoreError("BAD_FRIEND_STORE_FP_MISMATCH", record);
      }
      try {
        await crypto.subtle.importKey(
          "spki", publicBytes, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]
        );
      } catch (_) {
        throw friendStoreError("BAD_FRIEND_STORE_SPKI_INVALID", record);
      }
      seen.add(row.fp);
    }
    return rows;
  }

  open.addEventListener("click", () => {
    panel.hidden = !panel.hidden;
    open.setAttribute("aria-expanded", String(!panel.hidden));
    if (!panel.hidden) tokenInput.focus();
    else {
      stopCamera();
      say("دوست شامل کرنے کا پینل بند ہوگیا؛ QR کیمرہ بھی بند کردیا گیا۔");
    }
  });

  tokenInput.addEventListener("input", () => {
    verificationGeneration++;
    verify.disabled = false;
    resetCandidate();
    say("کوڈ درج ہوا ہے؛ پہلے دستخطی تصدیق کریں۔");
  });

  verify.addEventListener("click", async () => {
    const requestGeneration = ++verificationGeneration;
    const requestedToken = tokenInput.value.trim();
    resetCandidate();
    verify.disabled = true;
    try {
      const verifiedCandidate = await verifyToken(requestedToken);
      if (requestGeneration !== verificationGeneration || tokenInput.value.trim() !== requestedToken) return;
      const rows = await readExisting();
      if (requestGeneration !== verificationGeneration || tokenInput.value.trim() !== requestedToken) return;
      if (rows.some((row) => row.fp === verifiedCandidate.fp)) throw new Error("ALREADY_SAVED");
      if (rows.length >= LIMIT) throw new Error("FRIEND_LIMIT");
      candidate = verifiedCandidate;
      say("✓ مستقل QR کا دستخط درست ہے۔ اب دوست کا نام درج کرکے محفوظ کریں۔ حقیقی شخص کی شناخت الگ سے یقینی بنائیں۔");
      save.disabled = !cleanName(nameInput.value);
    } catch (error) {
      if (requestGeneration !== verificationGeneration || tokenInput.value.trim() !== requestedToken) return;
      candidate = null;
      const messages = {
        BAD_QR_FORMAT: "یہ مکمل مستقل E-ZERO QR نہیں؛ EZERO2 کوڈ دوبارہ اسکین یا پیسٹ کریں۔",
        FINGERPRINT_MISMATCH: "QR کا فنگرپرنٹ عوامی چابی سے نہیں ملتا؛ شناخت مسترد ہے۔",
        BAD_SIGNATURE: "QR کا ڈیجیٹل دستخط درست نہیں؛ شناخت مسترد ہے۔",
        BAD_PUBLIC_KEY: "QR کی عوامی چابی درست شکل میں نہیں۔",
        ALREADY_SAVED: "یہ دوست اس Public براؤزر میں پہلے سے محفوظ ہے۔",
        FRIEND_LIMIT: "زیادہ سے زیادہ 50 دوست محفوظ کیے جاسکتے ہیں۔",
        STORAGE_UNAVAILABLE: "اس براؤزر کا مقامی ذخیرہ دستیاب نہیں؛ کچھ محفوظ نہیں کیا۔",
        BAD_FRIEND_STORE_JSON: "محفوظ دوستوں کی فہرست کا JSON خراب ہے؛ کوئی ڈیٹا تبدیل نہیں کیا۔",
        BAD_FRIEND_STORE_SHAPE: "محفوظ دوستوں کی فہرست کی ساخت یا تعداد درست نہیں؛ کوئی ڈیٹا تبدیل نہیں کیا۔",
        BAD_FRIEND_STORE_ENTRY: "دوستوں کی فہرست میں ایک ریکارڈ کی ساخت درست نہیں؛ کوئی ڈیٹا تبدیل نہیں کیا۔",
        BAD_FRIEND_STORE_FP_FORMAT: "دوستوں کی فہرست میں فنگرپرنٹ کی شکل درست نہیں؛ کوئی ڈیٹا تبدیل نہیں کیا۔",
        BAD_FRIEND_STORE_NAME: "دوستوں کی فہرست میں نام خالی یا حد سے بڑا ہے؛ کوئی ڈیٹا تبدیل نہیں کیا۔",
        BAD_FRIEND_STORE_SPKI_FORMAT: "دوستوں کی فہرست میں عوامی چابی کی شکل درست نہیں؛ کوئی ڈیٹا تبدیل نہیں کیا۔",
        BAD_FRIEND_STORE_SPKI_INVALID: "دوستوں کی فہرست میں عوامی چابی پڑھی نہیں جاسکی؛ کوئی ڈیٹا تبدیل نہیں کیا۔",
        BAD_FRIEND_STORE_DUPLICATE: "دوستوں کی فہرست میں ایک ہی فنگرپرنٹ دوبارہ موجود ہے؛ کوئی ڈیٹا تبدیل نہیں کیا۔",
        BAD_FRIEND_STORE_FP_MISMATCH: "محفوظ دوست کے فنگرپرنٹ اور عوامی چابی میں فرق ہے؛ کوئی ڈیٹا تبدیل نہیں کیا۔"
      };
      const recordHint = Number.isInteger(error.recordIndex)
        ? " (ریکارڈ نمبر " + error.recordIndex + ")" : "";
      say((messages[error.message] || "QR کی تصدیق نہیں ہوسکی؛ کوئی دوست محفوظ نہیں ہوا۔") + recordHint);
    } finally {
      if (requestGeneration === verificationGeneration) verify.disabled = false;
    }
  });

  nameInput.addEventListener("input", () => {
    save.disabled = !(candidate && cleanName(nameInput.value));
  });

  save.addEventListener("click", async () => {
    if (!candidate) { say("پہلے QR کی دستخطی تصدیق کریں۔"); return; }
    const selected = candidate;
    const tokenAtSave = tokenInput.value.trim();
    const name = cleanName(nameInput.value);
    if (!name) { say("دوست کا نام درج کریں۔"); return; }
    save.disabled = true;
    verify.disabled = true;
    tokenInput.disabled = true;
    nameInput.disabled = true;
    try {
      const rows = await readExisting();
      if (candidate !== selected || tokenInput.value.trim() !== tokenAtSave || cleanName(nameInput.value) !== name) {
        throw new Error("SAVE_SELECTION_CHANGED");
      }
      if (rows.some((row) => row.fp === selected.fp)) throw new Error("ALREADY_SAVED");
      if (rows.length >= LIMIT) throw new Error("FRIEND_LIMIT");
      const next = [{ fp: selected.fp, spki: selected.spki, name }, ...rows];
      window.localStorage.setItem(KEY, JSON.stringify(next));
      const check = await readExisting();
      if (!check.some((row) => row.fp === selected.fp && row.name === name &&
          row.spki === selected.spki)) throw new Error("SAVE_READBACK_FAILED");
      candidate = null;
      tokenInput.value = "";
      nameInput.value = "";
      say("✓ دوست اسی Public براؤزر میں محفوظ ہوگیا۔ Preview کے دوست اور فون کی شناخت تبدیل نہیں ہوئے۔");
      document.dispatchEvent(new CustomEvent("ezero:public-friends-updated"));
    } catch (error) {
      const messages = {
        ALREADY_SAVED: "یہ دوست پہلے سے محفوظ ہے؛ موجودہ نام تبدیل نہیں کیا۔",
        FRIEND_LIMIT: "دوستوں کی حد پوری ہے؛ کوئی ریکارڈ تبدیل نہیں کیا۔",
        STORAGE_UNAVAILABLE: "مقامی ذخیرہ دستیاب نہیں؛ دوست محفوظ نہیں ہوا۔",
        BAD_FRIEND_STORE_JSON: "محفوظ دوستوں کی فہرست کا JSON خراب ہے؛ کوئی ڈیٹا تبدیل نہیں کیا۔",
        BAD_FRIEND_STORE_SHAPE: "محفوظ دوستوں کی فہرست کی ساخت یا تعداد درست نہیں؛ کوئی ڈیٹا تبدیل نہیں کیا۔",
        BAD_FRIEND_STORE_ENTRY: "دوستوں کی فہرست میں ایک ریکارڈ کی ساخت درست نہیں؛ کوئی ڈیٹا تبدیل نہیں کیا۔",
        BAD_FRIEND_STORE_FP_FORMAT: "دوستوں کی فہرست میں فنگرپرنٹ کی شکل درست نہیں؛ کوئی ڈیٹا تبدیل نہیں کیا۔",
        BAD_FRIEND_STORE_NAME: "دوستوں کی فہرست میں نام خالی یا حد سے بڑا ہے؛ کوئی ڈیٹا تبدیل نہیں کیا۔",
        BAD_FRIEND_STORE_SPKI_FORMAT: "دوستوں کی فہرست میں عوامی چابی کی شکل درست نہیں؛ کوئی ڈیٹا تبدیل نہیں کیا۔",
        BAD_FRIEND_STORE_SPKI_INVALID: "دوستوں کی فہرست میں عوامی چابی پڑھی نہیں جاسکی؛ کوئی ڈیٹا تبدیل نہیں کیا۔",
        BAD_FRIEND_STORE_DUPLICATE: "دوستوں کی فہرست میں ایک ہی فنگرپرنٹ دوبارہ موجود ہے؛ کوئی ڈیٹا تبدیل نہیں کیا۔",
        BAD_FRIEND_STORE_FP_MISMATCH: "محفوظ دوست کے فنگرپرنٹ اور عوامی چابی میں فرق ہے؛ کوئی ڈیٹا تبدیل نہیں کیا۔",
        SAVE_SELECTION_CHANGED: "QR یا نام بدل گیا؛ حفاظت کے لیے کچھ محفوظ نہیں کیا۔ دوبارہ تصدیق کریں۔"
      };
      say(messages[error.message] || "محفوظ کرنے کی تصدیق نہیں ہوئی؛ براہِ کرم فہرست دوبارہ دیکھیں۔");
    } finally {
      tokenInput.disabled = false;
      nameInput.disabled = false;
      verify.disabled = false;
      save.disabled = !candidate || !cleanName(nameInput.value);
    }
  });

  scan.addEventListener("click", async () => {
    resetCandidate();
    if (typeof window.BarcodeDetector !== "function" || !navigator.mediaDevices?.getUserMedia) {
      say("اس براؤزر میں QR کیمرہ اسکین دستیاب نہیں؛ مکمل EZERO2 کوڈ پیسٹ کریں۔");
      return;
    }
    stopCamera();
    const current = generation;
    scan.disabled = true;
    try {
      const detector = new BarcodeDetector({ formats: ["qr_code"] });
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: { ideal: "environment" } }
      });
      if (current !== generation || document.hidden) { stopCamera(); return; }
      video.srcObject = stream;
      video.hidden = false;
      stop.hidden = false;
      await video.play();
      say("کیمرہ فعال ہے؛ دوست کا مستقل E-ZERO QR سامنے رکھیں۔");
      const frame = async () => {
        if (current !== generation || !stream) return;
        try {
          const found = await detector.detect(video);
          const value = String(found?.[0]?.rawValue || "");
          if (value) {
            stopCamera();
            tokenInput.value = value;
            say("QR پڑھ لیا گیا؛ اب دستخطی تصدیق کریں۔");
            verify.click();
            return;
          }
        } catch (_) {
          stopCamera();
          say("QR پڑھنے میں مسئلہ آیا؛ مکمل کوڈ پیسٹ کرکے تصدیق کریں۔");
          return;
        }
        scanTimer = setTimeout(frame, 300);
      };
      scanTimer = setTimeout(frame, 300);
    } catch (error) {
      stopCamera();
      const key = error?.name === "NotAllowedError" || error?.name === "SecurityError"
        ? "کیمرے کی اجازت نہیں ملی؛ کوڈ پیسٹ کرنے کا طریقہ استعمال کریں۔"
        : error?.name === "NotFoundError"
          ? "کیمرہ دستیاب نہیں؛ مکمل کوڈ پیسٹ کریں۔"
          : "کیمرہ شروع نہیں ہوسکا؛ مکمل کوڈ پیسٹ کریں۔";
      say(key);
    }
  });

  stop.addEventListener("click", () => {
    stopCamera();
    say("QR اسکین بند کردیا گیا۔");
  });
  window.addEventListener("pagehide", stopCamera);
  window.addEventListener("beforeunload", stopCamera);
})();

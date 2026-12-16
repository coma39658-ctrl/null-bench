/* E-ZERO Public saved friends — read-only renderer.
 * Reads this Public Origin's localStorage only; re-checks SPKI fingerprints.
 * No storage writes/deletes, device-key access, calls, media, or network.
 */
(() => {
  "use strict";
  const KEY = "ezero_secure_connect_staging_fingerprints_v0_1";
  const LIMIT = 50;
  const root = document.getElementById("ezero-public-friends-list");
  const status = document.getElementById("ezero-public-status");
  if (!root || !status) return;

  const message = (value) => {
    const p = document.createElement("p");
    p.className = "friend-empty";
    p.textContent = value;
    root.replaceChildren(p);
  };
  const fromBase64Url = (value) => {
    if (typeof value !== "string" || !/^[A-Za-z0-9_-]{50,240}$/.test(value)) {
      throw new Error("INVALID_FRIEND_DATA");
    }
    const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/") +
      "=".repeat((4 - value.length % 4) % 4));
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
  };
  const toHex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

  async function readFriends() {
    let raw;
    try { raw = window.localStorage.getItem(KEY); }
    catch (_) { throw new Error("STORAGE_UNAVAILABLE"); }
    if (raw === null) return [];
    let data;
    try { data = JSON.parse(raw); }
    catch (_) { throw new Error("INVALID_FRIEND_DATA"); }
    if (!Array.isArray(data) || data.length > LIMIT) throw new Error("INVALID_FRIEND_DATA");
    const seen = new Set();
    const friends = [];
    for (const entry of data) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry) ||
          typeof entry.fp !== "string" || !/^[a-f0-9]{64}$/.test(entry.fp) ||
          typeof entry.name !== "string" || !entry.name.trim() ||
          entry.name.length > 40 || seen.has(entry.fp)) throw new Error("INVALID_FRIEND_DATA");
      const publicBytes = fromBase64Url(entry.spki);
      const actual = toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", publicBytes)));
      if (actual !== entry.fp) throw new Error("INVALID_FRIEND_DATA");
      await crypto.subtle.importKey(
        "spki", publicBytes, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]
      );
      seen.add(entry.fp);
      friends.push({ name: entry.name.trim().replace(/\s+/g, " "), fp: entry.fp });
    }
    return friends;
  }

  async function render() {
    message("دوستوں کی فہرست پڑھی جا رہی ہے…");
    try {
      const friends = await readFriends();
      if (!friends.length) {
        message("اس Public صفحے پر ابھی کوئی دوست محفوظ نہیں۔ نیا دوست شامل کرنے کے لیے QR استعمال کریں۔");
        status.textContent = "Public براؤزر کی مقامی فہرست خالی ہے۔";
        return;
      }
      const cards = friends.map((friend) => {
        const card = document.createElement("article");
        card.className = "friend";
        const avatar = document.createElement("div");
        avatar.className = "avatar";
        avatar.setAttribute("aria-hidden", "true");
        avatar.textContent = Array.from(friend.name)[0] || "E";
        const info = document.createElement("div");
        const name = document.createElement("strong");
        name.textContent = friend.name;
        const fingerprint = document.createElement("small");
        fingerprint.textContent = "SHA-256: " + friend.fp.slice(0, 10) + "…";
        info.append(name, fingerprint);
        card.append(avatar, info);
        return card;
      });
      root.replaceChildren(...cards);
      status.textContent = friends.length + " دوست اس Public براؤزر میں محفوظ ہیں۔";
    } catch (error) {
      message(error.message === "STORAGE_UNAVAILABLE"
        ? "اس براؤزر میں دوستوں کی مقامی فہرست دستیاب نہیں۔"
        : "دوستوں کا محفوظ ڈیٹا یا فنگرپرنٹ درست نہیں؛ اسے تبدیل نہیں کیا گیا۔");
      status.textContent = "فہرست کی تصدیق نہیں ہوسکی؛ کوئی ڈیٹا تبدیل نہیں کیا گیا۔";
    }
  }
  document.addEventListener("ezero:public-friends-updated", () => { void render(); });
  void render();
})();

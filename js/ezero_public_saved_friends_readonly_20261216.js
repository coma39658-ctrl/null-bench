/* E-ZERO Public saved friends — strictly read-only renderer.
 * Reads only this Public Origin's localStorage friend list.
 * No writes, identity access, network, call controls, or deletion.
 */
(() => {
  "use strict";
  const KEY = "ezero_secure_connect_staging_fingerprints_v0_1";
  const LIMIT = 50;
  const root = document.getElementById("ezero-public-friends-list");
  const status = document.getElementById("ezero-public-status");
  if (!root || !status) return;

  const message = (text) => {
    const p = document.createElement("p");
    p.className = "friend-empty";
    p.textContent = text;
    root.replaceChildren(p);
  };

  function readFriends() {
    let raw;
    try {
      raw = window.localStorage.getItem(KEY);
    } catch (_) {
      throw new Error("STORAGE_UNAVAILABLE");
    }
    if (raw === null) return [];
    let data;
    try {
      data = JSON.parse(raw);
    } catch (_) {
      throw new Error("INVALID_FRIEND_DATA");
    }
    if (!Array.isArray(data) || data.length > LIMIT) {
      throw new Error("INVALID_FRIEND_DATA");
    }
    const seen = new Set();
    return data.map((entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry) ||
          typeof entry.fp !== "string" || !/^[a-f0-9]{64}$/.test(entry.fp) ||
          typeof entry.name !== "string" || !entry.name.trim() ||
          entry.name.length > 40 || seen.has(entry.fp) ||
          (entry.spki !== undefined &&
            (typeof entry.spki !== "string" ||
             !/^[A-Za-z0-9_-]{50,240}$/.test(entry.spki)))) {
        throw new Error("INVALID_FRIEND_DATA");
      }
      seen.add(entry.fp);
      return { name: entry.name.trim().replace(/\\s+/g, " "), fp: entry.fp };
    });
  }

  try {
    const friends = readFriends();
    if (!friends.length) {
      message("اس Public صفحے پر ابھی کوئی دوست محفوظ نہیں۔ نیا دوست شامل کرنے کا عمل ابھی فعال نہیں۔");
      status.textContent = "دوستوں کی مقامی فہرست پڑھی گئی؛ کوئی اندراج موجود نہیں۔";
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
      fingerprint.textContent = "تصدیق شدہ فنگرپرنٹ: " + friend.fp.slice(0, 10) + "…";
      info.append(name, fingerprint);
      card.append(avatar, info);
      return card;
    });
    root.replaceChildren(...cards);
    status.textContent = friends.length + " محفوظ دوست اسی Public براؤزر سے پڑھے گئے۔";
  } catch (error) {
    message(error.message === "STORAGE_UNAVAILABLE"
      ? "اس براؤزر میں دوستوں کی مقامی فہرست دستیاب نہیں۔"
      : "دوستوں کا محفوظ ڈیٹا درست شکل میں نہیں؛ اسے تبدیل نہیں کیا گیا۔");
    status.textContent = "فہرست پڑھنے میں مسئلہ؛ کوئی ڈیٹا تبدیل نہیں کیا گیا۔";
  }
})();

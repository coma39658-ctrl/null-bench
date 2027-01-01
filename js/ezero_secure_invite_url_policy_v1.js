(function (root) {
  "use strict";

  const EXPECTED_PATH = "/null-bench/ezero_trusted_friends_staging_20261106.html";
  const ROOM_HASH = /^#room=[A-Za-z0-9_-]{32}\\.[A-Za-z0-9_-]{43}$/;
  const ALLOWED_MODES = new Set(["audio", "video"]);
  const ALLOWED_LANGUAGES = new Set(["ur", "en", "ar"]);

  function isSafeInviteUrl(value, currentOrigin) {
    if (typeof value !== "string" || typeof currentOrigin !== "string") return false;
    let url;
    try { url = new URL(value); } catch (_) { return false; }
    if (url.protocol !== "https:" || url.origin !== currentOrigin ||
        url.pathname !== EXPECTED_PATH || url.username !== "" ||
        url.password !== "" || url.port !== "" || !ROOM_HASH.test(url.hash)) return false;

    const seen = new Set();
    for (const [key, val] of url.searchParams.entries()) {
      if (seen.has(key)) return false;
      seen.add(key);
      if (key === "mode") {
        if (!ALLOWED_MODES.has(val)) return false;
      } else if (key === "lang") {
        if (!ALLOWED_LANGUAGES.has(val)) return false;
      } else {
        return false;
      }
    }
    return true;
  }

  const api = Object.freeze({ isSafeInviteUrl });
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.EZERO_INVITE_URL_POLICY = api;
})(typeof globalThis !== "undefined" ? globalThis : this);

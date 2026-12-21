/* E-ZERO Web Push candidate service worker.
 * Registered only as a separate sub-scope by the candidate client adapter.
 * It does not replace or modify the existing root offline/cache service worker.
 */
"use strict";

const APP_RELATIVE_PATH = "../../../ezero_trusted_friends_staging_20261106.html";
const REF = /^[a-f0-9]{32}$/;

self.addEventListener("push", event => {
  event.waitUntil((async () => {
    let message;
    try { message = event.data ? event.data.json() : null; } catch (_) { return; }
    if (!message || message.v !== 1 || message.type !== "incoming-call" ||
        !REF.test(message.ref || "")) return;
    const appUrl = new URL(APP_RELATIVE_PATH, self.registration.scope).href;
    await self.registration.showNotification("E-ZERO", {
      body: "آپ کو کال موصول ہوئی ہے۔ E-ZERO کھول کر جواب دیں۔",
      icon: new URL("../../../icon-192.png", self.registration.scope).href,
      badge: new URL("../../../icon-192.png", self.registration.scope).href,
      tag: "ezero-call-" + message.ref,
      renotify: true,
      requireInteraction: true,
      data: { type: "incoming-call", ref: message.ref, appUrl }
    });
  })());
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const data = event.notification.data || {};
  if (data.type !== "incoming-call" || !REF.test(data.ref || "")) return;
  event.waitUntil((async () => {
    const appUrl = new URL(APP_RELATIVE_PATH, self.registration.scope).href;
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin !== self.location.origin) continue;
      await client.focus();
      client.postMessage({ type: "EZERO_WEBPUSH_OPEN_CALL", ref: data.ref });
      return;
    }
    const opened = await self.clients.openWindow(appUrl);
    opened?.postMessage({ type: "EZERO_WEBPUSH_OPEN_CALL", ref: data.ref });
  })());
});

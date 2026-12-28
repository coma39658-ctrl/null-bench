import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

test("signed saved-friend invite and browser cancellation client share a 120-second cap", () => {
  assert.match(read("../js/ezero_connect_saved_calls_v1.js"), /CALL_TTL_MS = 120_000/);
  const cancelClient = read("../js/ezero_call_cancellation_client_v1.js");
  assert.match(cancelClient, /invite\.expiresAt > Date\.now\(\) \+ 120_000/);
  assert.match(cancelClient, /invite\.expiresAt - invite\.issuedAt > 120_000/);
});

test("public gateway, cancellation gateway and private coordinator enforce the same maximum", () => {
  assert.match(read("../signaling/cloudflare/src/call_pending_caller_gateway_v1.js"),
    /p\.expiresAt - p\.issuedAt <= 120_000/);
  const cancelGateway = read("../signaling/cloudflare/src/call_cancellation_caller_gateway_v1.js");
  assert.match(cancelGateway, /body\.expiresAt <= now \+ 120_000/);
  assert.match(cancelGateway, /invite\.expiresAt - invite\.issuedAt <= 120_000/);
  assert.match(read("../signaling/cloudflare/src/call_delivery_private_worker_v1.js"),
    /body\.expiresAt>now\+120_000/);
  assert.match(read("../signaling/cloudflare/src/call_delivery_private_worker_v1.js"),
    /invite\.expiresAt-invite\.issuedAt<=120_000/);
  assert.match(read("../signaling/cloudflare/src/offline_call_queue_do_v1.mjs"),
    /MAX_PENDING_MS = 120_000/);
});

test("FCM and Android accept no more than the same 120-second absolute expiry", () => {
  assert.match(read("../signaling/cloudflare/src/fcm_call_wake_sender_v1.js"),
    /expiresAt - now > 120_000/);
  assert.match(read("../signaling/cloudflare/src/fcm_call_wake_sender_v1.js"),
    /Math\.min\(120,/);
  assert.match(read("../android/app/src/main/java/com/ezero/connect/IncomingCallPayload.kt"),
    /MAX_FUTURE_MS = 120_000L/);
  assert.match(read("../android/app/src/main/java/com/ezero/connect/IncomingCallRingtonePolicy.kt"),
    /MAX_RING_WINDOW_MS = 120_000L/);
  assert.match(read("../android/app/src/main/java/com/ezero/connect/IncomingCallNotifications.kt"),
    /coerceAtMost\(120_000L\)/);
});

test("cancellation proof freshness remains 30 seconds and is not widened with call lifetime", () => {
  const cancelGateway = read("../signaling/cloudflare/src/call_cancellation_caller_gateway_v1.js");
  assert.match(cancelGateway, /payload\.issuedAt < now - 30_000/);
  assert.match(cancelGateway, /payload\.issuedAt > now \+ 5_000/);
});

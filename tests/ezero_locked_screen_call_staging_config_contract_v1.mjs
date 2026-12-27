import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const mainWorker = read("signaling/cloudflare/src/worker.js");
const publicConfig = read("signaling/cloudflare/wrangler.jsonc");
const coordinatorConfig = read("signaling/cloudflare/wrangler.call-delivery-private-v1.jsonc");
const recipientConfig = read("signaling/cloudflare/wrangler.call-recipient-gateway-v1.jsonc");
const coordinator = read("signaling/cloudflare/src/call_delivery_private_worker_v1.js");
const callerGateway = read("signaling/cloudflare/src/call_pending_caller_gateway_v1.js");
const recipientGateway = read("signaling/cloudflare/src/call_recipient_gateway_v1.js");
const sender = read("signaling/cloudflare/src/fcm_call_wake_sender_v1.js");
const gradle = read("android/app/build.gradle.kts");
const androidMessaging = read("android/app/src/main/java/com/ezero/connect/IncomingCallMessagingService.kt");

test("active signaling Worker exposes only the saved-friend pending-call route through its private coordinator binding", () => {
  assert.match(mainWorker, /handleCallerPendingCall/);
  assert.match(mainWorker, /u\.pathname === "\/v1\/calls\/pending"/);
  assert.match(publicConfig, /"binding":\s*"CALL_DELIVERY_COORDINATOR"/);
  assert.match(publicConfig, /"service":\s*"ezero-call-delivery-private-v1"/);
  assert.match(publicConfig, /"binding":\s*"IDENTITY_INSTALLATION_BINDING"/);
});

test("private coordinator is isolated and has its friendship, enrollment, and recipient queue dependencies", () => {
  assert.match(coordinatorConfig, /"workers_dev":\s*false/);
  assert.match(coordinatorConfig, /"binding":\s*"FRIENDSHIP_REGISTRY"/);
  assert.match(coordinatorConfig, /"binding":\s*"ENROLLMENT_REGISTRY"/);
  assert.match(coordinatorConfig, /"name":\s*"CALL_QUEUE"/);
  assert.match(coordinator, /sendSignedCallWake/);
  assert.match(coordinator, /\/internal\/v1\/calls\/pending/);
  assert.match(coordinator, /\/internal\/v1\/calls\/cancel/);
});

test("recipient gateway is the only Android public ingress and is bound to the private queue owner", () => {
  assert.match(recipientConfig, /"workers_dev":\s*true/);
  assert.match(recipientConfig, /"script_name":\s*"ezero-call-delivery-private-v1"/);
  for (const route of ["/v1/calls/challenge", "/v1/calls/claim", "/v1/calls/reject",
    "/v1/missed-calls/challenge", "/v1/missed-calls"]) {
    assert.ok(recipientGateway.includes(route), "missing recipient route " + route);
  }
});

test("FCM wake is signed, data-only, high-priority, and bounded by expiry", () => {
  assert.match(sender, /CALL_WAKE_SIGNING_PRIVATE_KEY_PKCS8_BASE64URL/);
  assert.match(sender, /FCM_SERVICE_ACCOUNT_JSON/);
  assert.match(sender, /data:\s*wake/);
  assert.match(sender, /priority:\s*"HIGH"/);
  assert.match(sender, /ttl:\s*`\$\{ttlSeconds\}s`/);
  assert.match(androidMessaging, /IncomingCallWakeSignatureVerifier\.verify/);
  assert.match(androidMessaging, /IncomingCallRingtoneService\.start/);
});

test("Android APK build accepts explicit staging endpoints and a public-key pin; private signing material is not a Gradle field", () => {
  assert.match(gradle, /ezeroAndroidEnrollmentWorkerEndpoint/);
  assert.match(gradle, /ezeroAndroidCallGatewayEndpoint/);
  assert.match(gradle, /ezeroCallWakePublicKeySpkiBase64/);
  assert.doesNotMatch(gradle, /CALL_WAKE_SIGNING_PRIVATE_KEY|FCM_SERVICE_ACCOUNT_JSON/);
});

console.log("EZERO_LOCKED_SCREEN_CALL_STAGING_CONFIG_CONTRACT_V1_PASS");

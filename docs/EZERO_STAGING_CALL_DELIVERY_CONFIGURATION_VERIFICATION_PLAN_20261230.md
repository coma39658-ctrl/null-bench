# E-ZERO Staging Call-Delivery Configuration Verification Plan

Status: **DRAFT / READ-ONLY VERIFICATION PLAN ONLY**  
Date: 2026-12-30  
Branch: `ezero-staging-call-delivery-config-verification-plan-20261230`

## 1. Purpose

Establish evidence for the staging Android incoming-call delivery chain before any Android runtime implementation, secret update, Worker deployment, or physical-device test.

This plan does not configure, deploy, or modify any live service. It does not contain secret values, private keys, access tokens, or credentials.

The priority remains the existing a05 locked-screen incoming-call path. Preserve the a05 baseline and foreground calling behavior.

## 2. Verified source evidence

The following source files were read from `ezero-fcm-config-ci-gate-staging-20261227`:

| Source | Observed value | Evidence status |
|---|---|---|
| `signaling/cloudflare/wrangler.call-recipient-gateway-v1.jsonc` | Worker name `ezero-call-recipient-gateway-v1`; `workers_dev: true`; `CALL_WAKE_PUBLIC_KEY_SPKI_BASE64URL` is an empty source default; binds `CALL_QUEUE` to `ezero-call-delivery-private-v1` | SOURCE: PASS for declared config; LIVE value UNKNOWN |
| `signaling/cloudflare/wrangler.call-delivery-private-v1.jsonc` | Worker name `ezero-call-delivery-private-v1`; `workers_dev: false`; `PUBLIC_ORIGIN` is GitHub Pages origin; service bindings name Friendship Registry and Android Enrollment Registry; declares queue object | SOURCE: PASS for declared config; LIVE deployment/bindings UNKNOWN |
| `android/ANDROID_A05_ANSWER_HANDOFF_CONTRACT_V1.md` on PR #352 head | Requires signed wake verification, one-use claim, transient invite handling, exact a05 destination, separate user media consent, and physical two-phone validation | DOCUMENT: PASS as requirements; IMPLEMENTATION: NOT PROVEN |

Important: an empty Wrangler `vars` default does not prove that a live Dashboard override is absent. Conversely, source configuration does not prove a live override exists. Live runtime values must be verified through an authorized read-only Cloudflare account/API view; do not infer them from source.

The previously inspected Android QA workflow run reported these staging repository variables/secrets missing at that run:
- `STAGING_ANDROID_ENROLLMENT_WORKER_ENDPOINT`
- `STAGING_ANDROID_CALL_GATEWAY_ENDPOINT`
- `STAGING_CALL_WAKE_PUBLIC_KEY_SPKI_BASE64URL`

That CI observation is tied to that run only. Re-check current CI configuration and run metadata before treating it as current state. Never ask the user to paste secret values into chat.

## 3. Required verification gates

### Gate A — Exact Worker identity and endpoint

For each endpoint, record:
- exact Worker name;
- exact HTTPS hostname and whether it is a `.workers.dev` endpoint or a private service;
- owning Cloudflare account/environment and staging designation;
- deployment/version identifier and deployed source commit;
- whether the endpoint is intentionally public, private, or service-binding-only;
- a harmless health/contract response that does not disclose secrets.

Required components:
1. Android Enrollment Registry endpoint.
2. Android Call Recipient Gateway endpoint.
3. Private Call Delivery Coordinator service binding.
4. Friendship Registry service binding.
5. Offline Call Queue Durable Object binding.

Do not guess URLs from Worker names. A private Worker with `workers_dev: false` must not be treated as a public Android endpoint.

### Gate B — Signing-key correspondence without exposing secrets

Verify the relationship between:
- the FCM sender's P-256 private signing key;
- the Recipient Gateway's configured public SPKI pin;
- Android's compiled staging public-key pin.

Use a controlled verifier that compares public-key fingerprints or verifies a non-production signed test vector. Report only:
- public-key fingerprint/hash;
- algorithm and curve;
- match / mismatch / unknown;
- source and environment of each observed public key.

Never display, export, log, or transmit the private key. Never copy secret material into GitHub source, issue comments, ChatGPT, CI logs, or Android artifacts. A matching Base64URL shape is not proof of key correspondence.

### Gate C — Coordinator dependencies and fail-closed behavior

Verify the live presence and correct binding of required dependencies without disclosing values:
- `CALL_DELIVERY_INTERNAL_ACCESS_SECRET`;
- `FCM_SERVICE_ACCOUNT_JSON`;
- `CALL_WAKE_SIGNING_PRIVATE_KEY_PKCS8_BASE64URL`;
- `INTERNAL_QUEUE_SECRET`;
- identity-binding internal secret(s);
- Friendship Registry service binding;
- Enrollment Registry service binding;
- Queue Durable Object binding and migration state;
- `PUBLIC_ORIGIN` consistency across the caller gateway, Coordinator, and relevant Registry checks.

A presence check is not a validity check. Where safe, validate service-to-service authentication and a controlled non-user test request. Missing or mismatched dependencies must fail closed; do not weaken Origin checks or CORS.

### Gate D — FCM delivery and offline lifecycle

Using a dedicated staging test identity and non-production test call only, establish separately:
1. Coordinator accepts an authenticated queued call.
2. FCM sender obtains the required Google OAuth authorization.
3. FCM HTTP v1 accepts the data-only wake.
4. Recipient Gateway validates the signed wake.
5. Android validates signature, call ID, mode, nonce, and expiry.
6. Offline recipient receives the authenticated missed-call state after reconnect.
7. Duplicate, expired, rejected, revoked, and replayed requests fail closed.

A successful FCM API response is not proof that Android displayed a notification or played a ringtone.

### Gate E — Physical-device acceptance

Only after Gates A–D pass and a separately approved staging APK is built:
- use two authorized Android devices;
- lock/turn off recipient screen while keeping network connected;
- verify the phone's selected native ringtone plays through its speaker;
- verify visible lock-screen Answer and Reject controls;
- verify sound stops on Answer, Reject, caller cancel, and expiry;
- verify the 120-second maximum;
- verify Answer uses the one-use claim and opens the original exact a05 invite URL;
- verify the user separately taps the existing a05 Accept control and grants OS microphone/camera permission;
- verify clear two-way WebRTC audio;
- verify offline missed-call delivery after reconnect.

Record device model/Android version, app build SHA, test case, timestamp, and outcome. CI, Worker health, and APK assembly must never be labelled as physical ringing or WebRTC PASS.

## 4. Evidence labels

Use these labels with a layer on every result:

- **PASS** — directly observed and reproducible at the stated layer.
- **FAIL** — directly observed violation or failed test.
- **PARTIAL** — some required evidence exists, but the full gate is incomplete.
- **UNKNOWN** — evidence is unavailable or cannot be safely observed.
- **NOT PROVEN** — a claim has not passed its required acceptance test.

Required layers: SOURCE, CI, LIVE CONFIG, LIVE SERVICE, ANDROID DEVICE, PHYSICAL TWO-PHONE / WEBRTC.

## 5. Safety boundaries

Until a separate explicit approval:
- no Worker deployment, environment-variable or secret changes;
- no key generation, rotation, replacement, or pin changes;
- no production changes;
- no CORS broadening or shared `PUBLIC_ORIGIN` changes;
- no modification of Registry records, friend identities, QR records, block state, or saved contacts;
- no STUN/TURN changes and no new WebRTC engine;
- no a05 baseline changes;
- no Android runtime code, APK installation, or phone-side action;
- no merge of PR #352 or this plan;
- no destructive reset or migration.

Do not request the user to paste credentials or secret values. Prefer authorized read-only metadata and fingerprint-only verification.

## 6. Current conclusion and next gate

The checked Wrangler files establish intended source configuration, not live Cloudflare deployment state. The Recipient Gateway source default for the public key is empty, but the live value is UNKNOWN. The Coordinator source declares private service bindings, but live binding/secret health is UNKNOWN. Signing-key correspondence, live FCM delivery, and physical locked-screen behavior remain NOT PROVEN.

Next step: perform an authorized read-only inventory of the actual Cloudflare Workers, deployed versions, endpoint visibility, bindings, and secret-presence metadata. If the current session has no authorized Cloudflare read-only connector, record those fields as UNKNOWN rather than asking the user to repeat dashboard searches or guessing endpoints. Only after those observations should a separate, narrowly scoped implementation proposal be prepared.

This document is a plan only. It makes no runtime or live-service changes.

# E-ZERO Web Push client protocol — candidate only

This document describes the future browser adapter. No current HTML page or service worker imports it.

## Registration

1. The user deliberately starts notification setup from a visible page interaction. The browser permission prompt is explicit and may be declined.
2. The page fetches `GET /v1/config` and obtains only the VAPID public key.
3. The page creates a Push API subscription with `userVisibleOnly: true` and that VAPID public key.
4. The page asks `POST /v1/challenge` for a one-use nonce using its existing E-ZERO device fingerprint.
5. The existing non-exportable P-256 device identity signs the canonical registration string below. The public SPKI is sent as base64url; its SHA-256 fingerprint must match the stored E-ZERO fingerprint.
6. The page posts the signed proof and serialized PushSubscription to `POST /v1/register`.

Canonical signing string (UTF-8, newline-separated):

```text
EZERO-WEBPUSH-REGISTER-1
register
https://ezero-connect-clean-preview-20261120.onrender.com
<fingerprint>
<one-use-challenge-nonce>
<issuedAt-unix-ms>
<sha256-hex-of-canonical-subscription-json>
```

The canonical subscription JSON property order is:
`{"endpoint":"...","expirationTime":null,"keys":{"p256dh":"...","auth":"..."}}`
Use the actual integer expirationTime when present; otherwise null. Hash its UTF-8 JSON bytes with SHA-256.

Revoke uses the same challenge and signature flow with action `revoke` and subscription digest `-`; no subscription field is needed.

## Dispatch boundary

Only a server-side caller with the dedicated `PUSH_DISPATCH_TOKEN` can call `POST /v1/dispatch`. The future Trusted Inbox integration must call it only after its existing authenticated signed-hello, saved-friend trust, replay and cooldown checks pass. It sends only:
`{"fingerprint":"<recipient-fingerprint>","callRef":"<random-32-hex-reference>"}`

The push message contains only `{"v":1,"type":"incoming-call","ref":"<opaque-reference>"}`. It does not contain SDP, media, invite URLs, names, photos, fingerprints or bearer tokens. The recipient must fetch/validate the pending call from the trusted server and explicitly accept it before media starts.

## Important

The server-side dispatch token must be configured only as a Worker secret and later shared with the isolated Trusted Inbox Worker as a secret. Never embed it in HTML, browser JavaScript, repository files, query strings or logs. This branch does not configure or distribute any secrets.

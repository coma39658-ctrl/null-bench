# E-ZERO Android Call Recipient Gateway V1

Status: **ISOLATED STAGING CANDIDATE — NOT DEPLOYED**.

## Public endpoints

The gateway is the narrowly scoped HTTPS ingress required by an Android installation. It has no shared client secret. Call-specific operations require a server-signed wake verified against `CALL_WAKE_PUBLIC_KEY_SPKI_BASE64URL`, then the Queue Durable Object verifies a fresh P-256 signature from the exact enrolled Android installation key.

- `POST /v1/calls/challenge`: verifies the signed FCM wake and obtains a one-use challenge for the call and installation.
- `POST /v1/calls/claim`: verifies the wake, then forwards the installation-signed proof to the Queue.
- `POST /v1/calls/reject`: same authentication, but atomically rejects the pending call.
- `POST /v1/missed-calls/challenge`: obtains a device-bound sync challenge.
- `POST /v1/missed-calls`: forwards a device-signed request and returns missed-call metadata only.

All endpoints require POST + JSON and reject browser Origin headers. The gateway accepts no caller-provided FCM token, invite, identity, or Queue key. The Queue is selected only by the server-generated 32-character installation ID; its stored SPKI verifies the device proof.

## Security and privacy

- A call challenge is available only when a valid, unexpired server-signed wake is supplied.
- The actual invite is never returned by the challenge endpoint; it is returned only after the Queue verifies the installation-key signature.
- Missed-call sync returns only call ID, mode, and timestamps; it does not return the invite, caller fingerprint, SDP, ICE, or FCM token.
- Queue records expire as active calls after 30 seconds. Unanswered calls are retained as missed-call metadata for up to seven days (maximum 100 records per installation); this retention is a staging default and must be reviewed before production.
- Android must locally verify the server wake signature too. An unset public-key pin fails closed.

## Limitations

This gateway does not establish a WebRTC media session. The Android app still needs to validate the returned saved-friend invite against its trusted identity state and hand it to the existing media engine through the separately reviewed origin-bound handoff contract. No FCM, ringtone, deployment, or physical-device success is claimed.

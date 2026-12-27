# E-ZERO Android Call Recipient Gateway V1

Status: **ISOLATED STAGING CANDIDATE — NOT DEPLOYED**.

## Android build configuration

- `ezeroAndroidCallGatewayEndpoint`: HTTPS `.workers.dev` URL for the isolated recipient gateway.
- `ezeroCallWakePublicKeySpkiBase64`: independently verified public SPKI pin matching the staging sender. Leave unset until its fingerprint is verified out-of-band; blank fails closed and no incoming-call notification is displayed.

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
- Queue records expire as active calls after 30 seconds. The Durable Object alarm marks unanswered calls MISSED. Metadata is retained for up to seven days (maximum 100 records per installation). Android WorkManager performs a network-constrained sync at app start, 35 seconds after app start or a verified incoming wake, and periodically (15-minute minimum interval), so an offline phone can retrieve the missed-call notice after reconnecting. This is a staging default and the retention/notification cadence must be reviewed before production.
- Android must locally verify the server wake signature too. An unset public-key pin fails closed.

## Limitations

This gateway does not establish a WebRTC media session. The Android host currently retrieves the signed invite and displays that the media handoff is not enabled; it does not start a call. Caller cancellation/revocation is not yet wired, so a caller-cancelled pending call could be recorded as MISSED until cancellation is integrated. The Android wake pin and gateway endpoint remain unset by default. No FCM, ringtone, deployment, or physical-device success is claimed.

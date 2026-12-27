# E-ZERO Native Incoming Ringtone Service V1 — Staging

Status: IMPLEMENTED AS AN ISOLATED ANDROID STAGING SLICE — NOT DEPLOYED TO A PHONE.

## Purpose

After the existing FCM wake passes the pinned server-signature verifier and bounded call payload parser, Android starts a dedicated shortService foreground service. The service plays the device-selected system ringtone continuously and stops at the signed invite expiry or after the authenticated local Accept/Reject action succeeds.

## Safety boundaries

- The service is started only after IncomingCallWakeSignatureVerifier.verify() and IncomingCallPayload.parse() succeed.
- The service receives only call ID and expiry; it does not trust a caller name, call mode, invite, or identity from its start Intent.
- Accept/Reject remain authenticated by AndroidCallQueueClientV1; the ringtone is stopped only after that server action succeeds.
- A stale action for another call cannot stop the currently active ringtone.
- Expiry is rechecked inside the service and capped at 120 seconds.
- The device-selected ringtone URI is used with USAGE_NOTIFICATION_RINGTONE; playback loops and uses MediaPlayer's managed partial wake mode while active.
- If Android rejects the foreground-service start, the existing CallStyle notification remains as fallback.
- No browser-visible shared secret, STUN change, saved-friend reset, QR change, or WebRTC change.

## Android platform requirements

The manifest declares FOREGROUND_SERVICE and the service shortService type. This is a bounded pre-answer alert (maximum 120 seconds), not an ongoing call service. Android 14+ shortService has a system timeout of about three minutes; the service also implements onTimeout and its own earlier signed-expiry stop. The sender must use a genuinely high-priority FCM data message; Android may downgrade messages that do not qualify, in which case a background service start can be denied. The phoneCall type is intentionally not used before an actual call is established; Core-Telecom addCall and its call lifecycle remain a separate integration gate.

## Explicit limitations

- This slice does not call CallsManager.addCall() and does not yet provide Android Telecom's system call UI or remote Answer/Reject surfaces.
- The existing Answer action retrieves the signed invite but WebRTC handoff is still disabled. It must not mark the call active or claim connected audio.
- Caller cancellation is not yet pushed to the recipient device; the ring ends at invite expiry unless a local authenticated action succeeds.
- The wake public key and endpoint remain unset by default and verification remains fail-closed.
- No live FCM, physical locked-screen ringtone, OEM battery-policy, DND, volume, Bluetooth, or two-phone test is claimed by CI.

## QA

Pure policy tests cover expired wakes, bounded ring duration, short expiry preservation, and call-ID matching for stop actions. Android staging APK build is required. Physical-device validation must separately verify selected ringtone, lock-screen operation, notification permission, DND/volume behavior, expiry, Accept/Reject, and caller cancellation.

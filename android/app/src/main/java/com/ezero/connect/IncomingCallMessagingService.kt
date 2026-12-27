package com.ezero.connect

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

class IncomingCallMessagingService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        AndroidPushTokenRegistrationV1.onNewToken(applicationContext, token)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        // Only data-only, server-signed wake-ups may create an actionable alert.
        // Until a reviewed staging public key is pinned, verification fails closed.
        if (message.notification != null) return
        if (IncomingCallCancelSignatureVerifier.verify(message.data)) {
            val callId = message.data["call_id"] ?: return
            val callNonce = message.data["call_nonce"] ?: return
            IncomingCallRingtoneService.stop(this, callId, callNonce)
            IncomingCallNotifications.cancel(this, callId)
            return
        }
        if (!IncomingCallWakeSignatureVerifier.verify(message.data)) return

        val payload = IncomingCallPayload.parse(message.data) ?: return
        val callNonce = message.data["nonce"] ?: return
        if (IncomingCallRingtoneService.isTerminalCall(this, payload.callId, callNonce)) return

        // Never play an audio-only alert when the user cannot see Answer/Reject.
        // Keep the server-side call outcome sync scheduled so expiry becomes a missed call.
        val notificationPosted = IncomingCallNotifications.show(
            context = this,
            callId = payload.callId,
            mode = payload.mode,
            callerAlias = payload.callerAlias,
            expiresAt = payload.expiresAt,
            wakeData = message.data
        )
        if (!notificationPosted) {
            MissedCallSyncScheduler.scheduleAfterCallExpiry(this)
            return
        }

        val ringtoneServiceAccepted = IncomingCallRingtoneService.start(
            this, payload.callId, payload.expiresAt, callNonce
        )
        if (ringtoneServiceAccepted) {
            IncomingCallRingtoneEvidence.record(
                this, payload.callId, "RINGTONE_SERVICE_ACCEPTED", "ANDROID_SERVICE_START_ACCEPTED"
            )
        } else {
            IncomingCallRingtoneEvidence.record(
                this, payload.callId, "RINGTONE_FAILED", "ANDROID_SERVICE_START_REJECTED"
            )
            MissedCallSyncScheduler.scheduleAfterCallExpiry(this)
            return
        }
        MissedCallSyncScheduler.scheduleImmediate(this)
        MissedCallSyncScheduler.scheduleAfterCallExpiry(this)
    }
}

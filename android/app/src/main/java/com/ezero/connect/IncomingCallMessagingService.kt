package com.ezero.connect

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

class IncomingCallMessagingService : FirebaseMessagingService() {
    override fun onRegistered(installationId: String) {
        // FID-based registration is enabled. Do not upload this identifier yet:
        // the root-approved Android enrollment and authenticated device registry
        // are not implemented. An FID is a routing identifier, not authorization.
        // Never log or expose it.
    }

    override fun onUnregistered(installationId: String) {
        // The authenticated server-side revocation endpoint is not implemented.
        // Do not log or expose the identifier.
    }

    override fun onMessageReceived(message: RemoteMessage) {
        // Only data-only, server-signed wake-ups may create an actionable alert.
        // Until a reviewed staging public key is pinned, verification fails closed.
        if (message.notification != null) return
        if (!IncomingCallWakeSignatureVerifier.verify(message.data)) return

        val payload = IncomingCallPayload.parse(message.data) ?: return
        IncomingCallNotifications.show(
            context = this,
            callId = payload.callId,
            mode = payload.mode,
            callerAlias = payload.callerAlias,
            expiresAt = payload.expiresAt
        )
    }
}

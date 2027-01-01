package com.ezero.connect

internal object IncomingCallRingtonePolicy {
    const val MAX_RING_WINDOW_MS = 120_000L

    fun remainingDurationMs(expiresAt: Long, now: Long): Long? {
        val remaining = expiresAt - now
        if (remaining <= 0L) return null
        return remaining.coerceAtMost(MAX_RING_WINDOW_MS)
    }

    fun shouldScheduleMissedCallSync(ringtoneStartAccepted: Boolean): Boolean =
        !ringtoneStartAccepted

    fun matchesActiveCall(activeCallId: String?, requestedCallId: String): Boolean =
        !activeCallId.isNullOrBlank() && activeCallId == requestedCallId
}

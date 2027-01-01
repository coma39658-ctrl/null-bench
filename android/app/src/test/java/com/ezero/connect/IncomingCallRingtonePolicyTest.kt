package com.ezero.connect

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class IncomingCallRingtonePolicyTest {
    @Test
    fun expiredCallDoesNotStartRinging() {
        assertNull(IncomingCallRingtonePolicy.remainingDurationMs(9_999L, 10_000L))
    }

    @Test
    fun remainingRingWindowIsBoundedToTwoMinutes() {
        assertEquals(120_000L, IncomingCallRingtonePolicy.remainingDurationMs(500_000L, 100_000L))
    }

    @Test
    fun shortRemainingWindowIsPreserved() {
        assertEquals(4_000L, IncomingCallRingtonePolicy.remainingDurationMs(14_000L, 10_000L))
    }

    @Test
    fun rejectedRingtoneServiceStartKeepsMissedCallSyncScheduled() {
        assertTrue(IncomingCallRingtonePolicy.shouldScheduleMissedCallSync(false))
        assertFalse(IncomingCallRingtonePolicy.shouldScheduleMissedCallSync(true))
    }

    @Test
    fun stopActionMustMatchTheCurrentlyRingingCall() {
        assertTrue(IncomingCallRingtonePolicy.matchesActiveCall("call-A", "call-A"))
        assertFalse(IncomingCallRingtonePolicy.matchesActiveCall("call-A", "call-B"))
        assertFalse(IncomingCallRingtonePolicy.matchesActiveCall(null, "call-A"))
    }
}

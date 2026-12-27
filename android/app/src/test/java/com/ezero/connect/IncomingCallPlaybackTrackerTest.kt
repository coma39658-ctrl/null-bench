package com.ezero.connect

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class IncomingCallPlaybackTrackerTest {
    @Test
    fun onlyConfirmedMediaPlayerStartMovesToPlaying() {
        val tracker = IncomingCallPlaybackTracker()
        assertTrue(tracker.markStartRequested())
        assertTrue(tracker.markStarted())
        assertEquals(IncomingCallPlaybackTracker.State.PLAYING, tracker.state)
    }

    @Test
    fun failedPreparationIsTerminalAndCannotBeReportedAsStarted() {
        val tracker = IncomingCallPlaybackTracker()
        assertTrue(tracker.markStartRequested())
        assertTrue(tracker.markFailed())
        assertFalse(tracker.markStarted())
        assertFalse(tracker.markFailed())
        assertEquals(IncomingCallPlaybackTracker.State.FAILED, tracker.state)
    }

    @Test
    fun mediaPlayerErrorAfterPlaybackStartedCanTransitionToFailed() {
        val tracker = IncomingCallPlaybackTracker()
        tracker.markStartRequested()
        tracker.markStarted()
        assertTrue(tracker.markFailed())
        assertFalse(tracker.markStopped())
        assertEquals(IncomingCallPlaybackTracker.State.FAILED, tracker.state)
    }

    @Test
    fun stoppedIsReportedOnlyAfterPlaybackStarted() {
        val beforeStart = IncomingCallPlaybackTracker()
        assertFalse(beforeStart.markStopped())

        val playing = IncomingCallPlaybackTracker()
        playing.markStartRequested()
        playing.markStarted()
        assertTrue(playing.markStopped())
        assertFalse(playing.markStopped())
        assertEquals(IncomingCallPlaybackTracker.State.STOPPED, playing.state)
    }

    @Test
    fun duplicateStartAndOutOfOrderEventsAreRejected() {
        val tracker = IncomingCallPlaybackTracker()
        assertTrue(tracker.markStartRequested())
        assertFalse(tracker.markStartRequested())
        assertFalse(tracker.markStopped())
        assertTrue(tracker.markStarted())
        assertTrue(tracker.markFailed())
        assertFalse(tracker.markStarted())
        assertEquals(IncomingCallPlaybackTracker.State.FAILED, tracker.state)
    }
}

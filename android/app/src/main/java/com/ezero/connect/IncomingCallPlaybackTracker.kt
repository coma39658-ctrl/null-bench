package com.ezero.connect

/** Pure lifecycle guard so playback success/failure/stop cannot be reported out of order. */
internal class IncomingCallPlaybackTracker {
    internal enum class State { IDLE, START_REQUESTED, PLAYING, FAILED, STOPPED }

    var state: State = State.IDLE
        private set

    fun markStartRequested(): Boolean {
        if (state != State.IDLE) return false
        state = State.START_REQUESTED
        return true
    }

    fun markStarted(): Boolean {
        if (state != State.START_REQUESTED) return false
        state = State.PLAYING
        return true
    }

    fun markFailed(): Boolean {
        if (state != State.START_REQUESTED && state != State.PLAYING) return false
        state = State.FAILED
        return true
    }

    fun markStopped(): Boolean {
        if (state != State.PLAYING) return false
        state = State.STOPPED
        return true
    }
}

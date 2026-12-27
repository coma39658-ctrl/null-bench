package com.ezero.connect

import android.content.Context
import android.util.Log

/**
 * Stores only the latest opaque call's ringtone lifecycle evidence.
 * RINGTONE_STARTED means MediaPlayer.start() returned without throwing;
 * it is not proof that the speaker physically emitted audible sound.
 */
internal object IncomingCallRingtoneEvidence {
    private const val PREFS = "ezero_ringtone_playback_evidence_v1"
    private const val TAG = "EZeroRingtone"

    fun record(context: Context, callId: String?, status: String, detail: String) {
        if (callId.isNullOrBlank()) return
        Log.i(TAG, "call_id=$callId status=$status detail=$detail")
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString("last_call_id", callId)
            .putString("last_status", status)
            .putString("last_detail", detail.take(96))
            .putLong("updated_at_ms", System.currentTimeMillis())
            .apply()
    }
}

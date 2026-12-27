package com.ezero.connect

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.widget.Toast

class CallActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val callId = intent.getStringExtra(EXTRA_CALL_ID) ?: return
        val action = intent.getStringExtra(EXTRA_ACTION) ?: intent.action ?: return
        if (action != ACTION_ACCEPT && action != ACTION_REJECT) return
        val wakeData = intent.extras?.keySet()
            ?.filter { it.startsWith(IncomingCallNotifications.EXTRA_WAKE_PREFIX) }
            ?.associate { key ->
                key.removePrefix(IncomingCallNotifications.EXTRA_WAKE_PREFIX) to
                    (intent.getStringExtra(key) ?: "")
            } ?: emptyMap()
        val pendingResult = goAsync()
        Thread {
            try {
                require(wakeData.keys == setOf("wake_v","call_id","mode","expires_at","nonce","server_sig")) {
                    "CALL_WAKE_DATA_MISSING"
                }
                require(wakeData["call_id"] == callId) { "CALL_WAKE_CALL_ID_MISMATCH" }
                val accepted = action == ACTION_ACCEPT
                val result = AndroidCallQueueClientV1.actOnIncomingCall(context.applicationContext,wakeData,accepted)
                IncomingCallRingtoneService.stop(context, callId, wakeData["nonce"] ?: return@Thread)
                IncomingCallNotifications.cancel(context,callId)
                if (accepted) {
                    val invite = result.getString("invite")
                    require(invite.isNotBlank()) { "CLAIMED_INVITE_MISSING" }
                    context.getSharedPreferences(PREFS,Context.MODE_PRIVATE).edit()
                        .putString("claimed_invite_$callId",invite)
                        .apply()
                    val open = Intent(context,MainActivity::class.java).apply {
                        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
                        putExtra(EXTRA_ACTION,ACTION_ACCEPT)
                        putExtra(EXTRA_CALL_ID,callId)
                        putExtra(EXTRA_CLAIMED_INVITE,invite)
                    }
                    context.startActivity(open)
                }
            } catch (_: Exception) {
                Handler(Looper.getMainLooper()).post {
                    Toast.makeText(context,
                        "E-ZERO could not confirm this call action. The call remains subject to its expiry.",
                        Toast.LENGTH_LONG).show()
                }
            } finally {
                pendingResult.finish()
            }
        }.start()
    }

    companion object {
        const val ACTION_ACCEPT = "com.ezero.connect.ACCEPT_CALL"
        const val ACTION_REJECT = "com.ezero.connect.REJECT_CALL"
        const val EXTRA_ACTION = "ezero_call_action"
        const val EXTRA_CALL_ID = "ezero_call_id"
        const val EXTRA_CLAIMED_INVITE = "ezero_claimed_invite"
        private const val PREFS = "ezero_android_enrollment_state_v1"
    }
}

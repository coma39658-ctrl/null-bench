package com.ezero.connect

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

/** Lock-screen call controls; actual claim and media remain in existing call pipeline. */
class IncomingCallActivity : Activity() {
    private var callId: String? = null
    private var wakeData: Map<String, String> = emptyMap()
    private var actionSent = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
        }
        val id = intent.getStringExtra(CallActionReceiver.EXTRA_CALL_ID)
        val data = readWakeData(intent)
        val expiresAt = data["expires_at"]?.toLongOrNull() ?: 0L
        if (id.isNullOrBlank() ||
            data.keys != setOf("wake_v", "call_id", "mode", "expires_at", "nonce", "server_sig") ||
            data["call_id"] != id || expiresAt <= System.currentTimeMillis()) {
            finish()
            return
        }
        callId = id
        wakeData = data
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(32, 48, 32, 48)
            setBackgroundColor(Color.rgb(18, 24, 32))
        }
        root.addView(TextView(this).apply {
            text = if (data["mode"] == "VIDEO") "Incoming video call" else "Incoming audio call"
            textSize = 28f
            setTextColor(Color.WHITE)
            gravity = Gravity.CENTER
        })
        root.addView(TextView(this).apply {
            text = "E-ZERO contact"
            textSize = 22f
            setTextColor(Color.WHITE)
            gravity = Gravity.CENTER
            setPadding(0, 24, 0, 48)
        })
        root.addView(Button(this).apply {
            text = "Answer"
            setOnClickListener { sendCallAction(CallActionReceiver.ACTION_ACCEPT) }
        })
        root.addView(Button(this).apply {
            text = "Reject"
            setOnClickListener { sendCallAction(CallActionReceiver.ACTION_REJECT) }
        })
        setContentView(root)
    }

    private fun sendCallAction(action: String) {
        if (actionSent) return
        val id = callId ?: return
        actionSent = true
        val actionIntent = Intent(this, CallActionReceiver::class.java).apply {
            this.action = action
            putExtra(CallActionReceiver.EXTRA_ACTION, action)
            putExtra(CallActionReceiver.EXTRA_CALL_ID, id)
            wakeData.forEach { (key, value) ->
                putExtra(IncomingCallNotifications.EXTRA_WAKE_PREFIX + key, value)
            }
        }
        sendBroadcast(actionIntent)
        finish()
    }

    private fun readWakeData(source: Intent): Map<String, String> =
        source.extras?.keySet()
            ?.filter { it.startsWith(IncomingCallNotifications.EXTRA_WAKE_PREFIX) }
            ?.associate { key ->
                key.removePrefix(IncomingCallNotifications.EXTRA_WAKE_PREFIX) to
                    (source.getStringExtra(key) ?: "")
            } ?: emptyMap()
}

package com.ezero.connect

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat

/**
 * Plays the device-selected ringtone continuously for one verified, short-lived call wake.
 * This service does not answer, reject, authenticate, or establish a call.
 */
class IncomingCallRingtoneService : Service() {
    private val handler = Handler(Looper.getMainLooper())
    private var player: MediaPlayer? = null
    private var stopRunnable: Runnable? = null
    private var currentCallId: String? = null
    private var terminalOnDestroy = false

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val callId = intent?.getStringExtra(EXTRA_CALL_ID)
        val expiresAt = intent?.getLongExtra(EXTRA_EXPIRES_AT, 0L) ?: 0L
        val remaining = IncomingCallRingtonePolicy.remainingDurationMs(
            expiresAt, System.currentTimeMillis()
        )
        if (callId.isNullOrBlank() || remaining == null || isTerminalCall(this, callId)) {
            stopSelf(startId)
            return START_NOT_STICKY
        }

        val existing = activeCallId
        if (!existing.isNullOrBlank() && existing != callId) {
            stopSelf(startId)
            return START_NOT_STICKY
        }
        activeCallId = callId
        currentCallId = callId

        try {
            ensureServiceChannel()
            val notification = buildServiceNotification()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    FOREGROUND_NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE
                )
            } else {
                startForeground(FOREGROUND_NOTIFICATION_ID, notification)
            }
        } catch (_: Exception) {
            stopSelf(startId)
            return START_NOT_STICKY
        }

        startNativeRingtone()
        stopRunnable?.let(handler::removeCallbacks)
        val expiryStop = Runnable {
            if (activeCallId == callId) {
                terminalOnDestroy = true
                stopSelf()
            }
        }
        stopRunnable = expiryStop
        handler.postDelayed(expiryStop, remaining)
        return START_NOT_STICKY
    }

    private fun startNativeRingtone() {
        stopPlayer()
        val ringtoneUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
            ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            ?: return
        val next = MediaPlayer()
        try {
            next.setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build()
            )
            next.setWakeMode(this, PowerManager.PARTIAL_WAKE_LOCK)
            next.isLooping = true
            next.setOnPreparedListener { prepared ->
                if (activeCallId == currentCallId) {
                    try {
                        prepared.start()
                    } catch (_: IllegalStateException) {
                        stopSelf()
                    }
                } else {
                    prepared.release()
                }
            }
            next.setOnErrorListener { _, _, _ ->
                stopSelf()
                true
            }
            next.setDataSource(this, ringtoneUri)
            player = next
            next.prepareAsync()
        } catch (_: Exception) {
            try { next.release() } catch (_: Exception) { }
            player = null
        }
    }

    private fun buildServiceNotification(): Notification =
        NotificationCompat.Builder(this, SERVICE_CHANNEL_ID)
            .setSmallIcon(android.R.drawable.sym_action_call)
            .setContentTitle("E-ZERO incoming call")
            .setContentText("Waiting for your response")
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .build()

    private fun ensureServiceChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (manager.getNotificationChannel(SERVICE_CHANNEL_ID) == null) {
            manager.createNotificationChannel(
                NotificationChannel(
                    SERVICE_CHANNEL_ID,
                    "E-ZERO call lifecycle",
                    NotificationManager.IMPORTANCE_LOW
                ).apply {
                    description = "Keeps a verified incoming-call alert active until its outcome or expiry"
                    setSound(null, null)
                    enableVibration(false)
                    lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                }
            )
        }
    }

    private fun stopPlayer() {
        val current = player
        player = null
        if (current != null) {
            try { if (current.isPlaying) current.stop() } catch (_: Exception) { }
            try { current.reset() } catch (_: Exception) { }
            try { current.release() } catch (_: Exception) { }
        }
    }

    override fun onDestroy() {
        stopRunnable?.let(handler::removeCallbacks)
        stopRunnable = null
        stopPlayer()
        if (activeCallId == currentCallId) activeCallId = null
        if (terminalOnDestroy) currentCallId?.let { markTerminalCall(this, it) }
        currentCallId = null
        stopForeground(STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }

    override fun onTimeout(startId: Int) {
        terminalOnDestroy = true
        stopSelf(startId)
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        private const val SERVICE_CHANNEL_ID = "ezero_call_lifecycle_v1"
        private const val FOREGROUND_NOTIFICATION_ID = 0x455A4552
        private const val EXTRA_CALL_ID = "ezero_ringtone_call_id"
        private const val EXTRA_EXPIRES_AT = "ezero_ringtone_expires_at"

        @Volatile
        private var activeCallId: String? = null
        private const val TERMINAL_CALLS_PREFS = "ezero_call_ringtone_terminal_v1"
        private const val TERMINAL_CALLS_KEY = "terminal_call_ids"
        private const val MAX_TERMINAL_CALL_IDS = 100

        private fun isTerminalCall(context: Context, callId: String): Boolean =
            context.getSharedPreferences(TERMINAL_CALLS_PREFS, Context.MODE_PRIVATE)
                .getStringSet(TERMINAL_CALLS_KEY, emptySet())
                ?.contains(callId) == true

        private fun markTerminalCall(context: Context, callId: String) {
            val prefs = context.getSharedPreferences(TERMINAL_CALLS_PREFS, Context.MODE_PRIVATE)
            val ids = (prefs.getStringSet(TERMINAL_CALLS_KEY, emptySet()) ?: emptySet()).toMutableSet()
            ids.add(callId)
            while (ids.size > MAX_TERMINAL_CALL_IDS) ids.remove(ids.first())
            prefs.edit().putStringSet(TERMINAL_CALLS_KEY, ids).apply()
        }

        fun start(context: Context, callId: String, expiresAt: Long): Boolean {
            val intent = Intent(context, IncomingCallRingtoneService::class.java).apply {
                putExtra(EXTRA_CALL_ID, callId)
                putExtra(EXTRA_EXPIRES_AT, expiresAt)
            }
            if (isTerminalCall(context, callId)) return false
            activeCallId = callId
            return try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    ContextCompat.startForegroundService(context, intent)
                } else {
                    context.startService(intent)
                }
                true
            } catch (_: Exception) {
                if (activeCallId == callId) activeCallId = null
                false
            }
        }

        fun stop(context: Context, callId: String) {
            if (!IncomingCallRingtonePolicy.matchesActiveCall(activeCallId, callId)) return
            markTerminalCall(context, callId)
            context.stopService(Intent(context, IncomingCallRingtoneService::class.java))
        }
    }
}

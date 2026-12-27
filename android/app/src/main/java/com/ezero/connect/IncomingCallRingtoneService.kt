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
    private var currentCallNonce: String? = null
    private var terminalOnDestroy = false
    private val playbackTracker = IncomingCallPlaybackTracker()

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val callId = intent?.getStringExtra(EXTRA_CALL_ID)
        val expiresAt = intent?.getLongExtra(EXTRA_EXPIRES_AT, 0L) ?: 0L
        val callNonce = intent?.getStringExtra(EXTRA_CALL_NONCE)
        val remaining = IncomingCallRingtonePolicy.remainingDurationMs(
            expiresAt, System.currentTimeMillis()
        )
        if (callId.isNullOrBlank() || callNonce.isNullOrBlank() ||
            !Regex("^[A-Za-z0-9_-]{16,128}$").matches(callNonce) ||
            remaining == null || isTerminalCall(this, callId, callNonce)) {
            if (callId != null && activeCallId == callId && activeCallNonce == callNonce) {
                activeCallId = null
                activeCallNonce = null
            }
            stopSelf(startId)
            return START_NOT_STICKY
        }

        val existing = activeCallId
        if (!existing.isNullOrBlank() && existing != callId) {
            stopSelf(startId)
            return START_NOT_STICKY
        }
        activeCallId = callId
        activeCallNonce = callNonce
        currentCallId = callId
        currentCallNonce = callNonce
        if (!playbackTracker.markStartRequested()) {
            stopSelf(startId)
            return START_NOT_STICKY
        }
        IncomingCallRingtoneEvidence.record(
            this, callId, "RINGTONE_START_REQUESTED", "SERVICE_ON_START"
        )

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
            failPlayback("FOREGROUND_SERVICE_START_FAILED")
            return START_NOT_STICKY
        }

        startNativeRingtone()
        stopRunnable?.let(handler::removeCallbacks)
        val expiryStop = Runnable {
            if (activeCallId == callId && activeCallNonce == callNonce) {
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
        if (ringtoneUri == null) {
            failPlayback("RINGTONE_URI_UNAVAILABLE")
            return
        }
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
                if (activeCallId == currentCallId && activeCallNonce == currentCallNonce &&
                    currentCallId != null && currentCallNonce != null &&
                    !isTerminalCall(this, currentCallId!!, currentCallNonce!!)
                ) {
                    try {
                        prepared.start()
                        if (playbackTracker.markStarted()) {
                            IncomingCallRingtoneEvidence.record(
                                this, currentCallId, "RINGTONE_STARTED", "MEDIAPLAYER_START_ACCEPTED"
                            )
                        }
                    } catch (_: IllegalStateException) {
                        failPlayback("MEDIAPLAYER_START_FAILED")
                    } catch (_: RuntimeException) {
                        failPlayback("MEDIAPLAYER_START_RUNTIME_EXCEPTION")
                    }
                } else {
                    prepared.release()
                }
            }
            next.setOnErrorListener { _, what, extra ->
                failPlayback("MEDIAPLAYER_ERROR_$what${if (extra != 0) "_$extra" else ""}")
                true
            }
            next.setDataSource(this, ringtoneUri)
            player = next
            next.prepareAsync()
        } catch (_: Exception) {
            try { next.release() } catch (_: Exception) { }
            player = null
            failPlayback("MEDIAPLAYER_PREPARE_FAILED")
        }
    }

    private fun failPlayback(reason: String) {
        val callId = currentCallId
        val callNonce = currentCallNonce
        if (callId != null && playbackTracker.markFailed()) {
            IncomingCallRingtoneEvidence.record(this, callId, "RINGTONE_FAILED", reason)
            if (callNonce != null) {
                markTerminalCall(this, callId, callNonce)
                terminalOnDestroy = true
            }
            stopPlayer()
            stopSelf()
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
        if (playbackTracker.markStopped()) {
            currentCallId?.let {
                IncomingCallRingtoneEvidence.record(this, it, "RINGTONE_STOPPED", "SERVICE_DESTROYED")
            }
        }
        if (activeCallId == currentCallId && activeCallNonce == currentCallNonce) {
            activeCallId = null
            activeCallNonce = null
        }
        if (terminalOnDestroy && currentCallId != null && currentCallNonce != null) {
            markTerminalCall(this, currentCallId!!, currentCallNonce!!)
        }
        currentCallId = null
        currentCallNonce = null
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
        private const val EXTRA_CALL_NONCE = "ezero_ringtone_call_nonce"

        @Volatile
        private var activeCallId: String? = null
        @Volatile
        private var activeCallNonce: String? = null
        private const val TERMINAL_CALLS_PREFS = "ezero_call_ringtone_terminal_v1"
        private const val TERMINAL_CALLS_KEY = "terminal_call_bindings"
        private const val MAX_TERMINAL_CALL_IDS = 100

        fun isTerminalCall(context: Context, callId: String, callNonce: String): Boolean =
            context.getSharedPreferences(TERMINAL_CALLS_PREFS, Context.MODE_PRIVATE)
                .getStringSet(TERMINAL_CALLS_KEY, emptySet())
                ?.contains("$callId:$callNonce") == true

        private fun markTerminalCall(context: Context, callId: String, callNonce: String) {
            val prefs = context.getSharedPreferences(TERMINAL_CALLS_PREFS, Context.MODE_PRIVATE)
            val ids = (prefs.getStringSet(TERMINAL_CALLS_KEY, emptySet()) ?: emptySet()).toMutableSet()
            ids.add("$callId:$callNonce")
            while (ids.size > MAX_TERMINAL_CALL_IDS) ids.remove(ids.first())
            prefs.edit().putStringSet(TERMINAL_CALLS_KEY, ids).commit()
        }

        fun start(context: Context, callId: String, expiresAt: Long, callNonce: String): Boolean {
            val intent = Intent(context, IncomingCallRingtoneService::class.java).apply {
                putExtra(EXTRA_CALL_ID, callId)
                putExtra(EXTRA_EXPIRES_AT, expiresAt)
                putExtra(EXTRA_CALL_NONCE, callNonce)
            }
            if (isTerminalCall(context, callId, callNonce)) return false
            val existing = activeCallId
            if (!existing.isNullOrBlank() &&
                (existing != callId || activeCallNonce != callNonce)) return false
            activeCallId = callId
            activeCallNonce = callNonce
            return try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    ContextCompat.startForegroundService(context, intent)
                } else {
                    context.startService(intent)
                }
                true
            } catch (_: Exception) {
                if (activeCallId == callId && activeCallNonce == callNonce) {
                    activeCallId = null
                    activeCallNonce = null
                }
                false
            }
        }

        fun stop(context: Context, callId: String, callNonce: String) {
            if (callId.isBlank() || callNonce.isBlank()) return
            markTerminalCall(context, callId, callNonce)
            if (activeCallId == callId && activeCallNonce == callNonce) {
                context.stopService(Intent(context, IncomingCallRingtoneService::class.java))
            }
        }
    }
}

package com.ezero.connect

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person

object IncomingCallNotifications {
    // v2 is intentionally silent: the native ringtone service is the sole
    // audible source. Android notification channels cannot be made silent
    // programmatically after v1 has been created on an existing device.
    private const val CHANNEL_ID = "ezero_incoming_calls_v2"
    private const val MISSED_CHANNEL_ID = "ezero_missed_calls_v1"
    const val EXTRA_WAKE_PREFIX = "ezero_wake_"
    private val CALL_VIBRATION_PATTERN = longArrayOf(0, 500, 300, 500)

    fun show(
        context: Context,
        callId: String,
        mode: String,
        callerAlias: String,
        expiresAt: Long,
        wakeData: Map<String, String>
    ): Boolean {
        if (expiresAt <= System.currentTimeMillis()) return false
        val notifications = NotificationManagerCompat.from(context)
        if (!notifications.areNotificationsEnabled()) return false

        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        ensureChannel(manager)
        if (!canPostToChannel(notifications, manager, CHANNEL_ID)) return false

        val person = Person.Builder().setName(callerAlias).setImportant(true).build()
        val accept = actionPendingIntent(context, CallActionReceiver.ACTION_ACCEPT, callId, 1, wakeData)
        val reject = actionPendingIntent(context, CallActionReceiver.ACTION_REJECT, callId, 2, wakeData)
        val incomingScreenIntent = Intent(context, IncomingCallActivity::class.java).apply {
            data = Uri.parse("ezero://incoming/$callId")
            putExtra(CallActionReceiver.EXTRA_CALL_ID, callId)
            wakeData.forEach { (key, value) ->
                putExtra(EXTRA_WAKE_PREFIX + key, value)
            }
        }
        val content = PendingIntent.getActivity(
            context, 5, incomingScreenIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val builder = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.sym_action_call)
            .setContentTitle(if (mode == "VIDEO") "Incoming video call" else "Incoming audio call")
            .setContentText(callerAlias)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(false)
            .setTimeoutAfter((expiresAt - System.currentTimeMillis()).coerceAtMost(120_000L))
            .setContentIntent(content)
            .setSound(null)
            .setVibrate(CALL_VIBRATION_PATTERN)
            .setStyle(
                NotificationCompat.CallStyle.forIncomingCall(person, reject, accept)
                    .setIsVideo(mode == "VIDEO")
            )

        // Android 14+ may deny full-screen intents. Use one only when system policy allows it.
        if (Build.VERSION.SDK_INT < 34 || manager.canUseFullScreenIntent()) {
            builder.setFullScreenIntent(content, true)
        }

        return try {
            notifications.notify(notificationId(callId), builder.build())
            true
        } catch (_: SecurityException) {
            false
        } catch (_: RuntimeException) {
            false
        }
    }

    fun showMissedCall(context: Context, callId: String, mode: String, missedAt: Long): Boolean {
        val notifications = NotificationManagerCompat.from(context)
        if (!notifications.areNotificationsEnabled()) return false
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            manager.getNotificationChannel(MISSED_CHANNEL_ID) == null
        ) {
            val channel = NotificationChannel(
                MISSED_CHANNEL_ID, "Missed calls", NotificationManager.IMPORTANCE_DEFAULT
            ).apply {
                description = "Notifications for calls missed while this device was offline"
                setSound(null, null)
                enableVibration(false)
                lockscreenVisibility = android.app.Notification.VISIBILITY_PRIVATE
            }
            manager.createNotificationChannel(channel)
        }
        if (!canPostToChannel(notifications, manager, MISSED_CHANNEL_ID)) return false
        val content = PendingIntent.getActivity(
            context, 4,
            Intent(context, MainActivity::class.java).apply {
                data = Uri.parse("ezero://missed/$callId")
                putExtra(CallActionReceiver.EXTRA_CALL_ID, callId)
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val title = if (mode == "VIDEO") "Missed video call" else "Missed audio call"
        val notification = NotificationCompat.Builder(context, MISSED_CHANNEL_ID)
            .setSmallIcon(android.R.drawable.sym_action_call)
            .setContentTitle(title)
            .setContentText("You missed an E-ZERO call")
            .setCategory(NotificationCompat.CATEGORY_MISSED_CALL)
            .setWhen(missedAt)
            .setShowWhen(true)
            .setAutoCancel(true)
            .setContentIntent(content)
            .build()
        return try {
            notifications.notify(callId.hashCode() xor 0x4D495353, notification)
            true
        } catch (_: SecurityException) {
            false
        } catch (_: RuntimeException) {
            false
        }
    }

    fun cancel(context: Context, callId: String) {
        NotificationManagerCompat.from(context).cancel(notificationId(callId))
    }

    private fun canPostToChannel(
        notifications: NotificationManagerCompat,
        manager: NotificationManager,
        channelId: String
    ): Boolean {
        if (!notifications.areNotificationsEnabled()) return false
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = manager.getNotificationChannel(channelId) ?: return false
            if (channel.importance == NotificationManager.IMPORTANCE_NONE) return false
        }
        return true
    }

    private fun ensureChannel(manager: NotificationManager) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            manager.getNotificationChannel(CHANNEL_ID) == null
        ) {
            val channel = NotificationChannel(
                CHANNEL_ID, "Incoming calls", NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Silent call controls; the native call service plays the ringtone"
                setSound(null, null)
                enableVibration(true)
                vibrationPattern = CALL_VIBRATION_PATTERN
                lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
            }
            manager.createNotificationChannel(channel)
        }
    }

    private fun actionPendingIntent(
        context: Context, action: String, callId: String, requestCode: Int,
        wakeData: Map<String, String>
    ): PendingIntent {
        val intent = Intent(context, CallActionReceiver::class.java).apply {
            this.action = action
            // PendingIntent identity includes the data URI, not extras. Make each
            // call/action pair unique so one call cannot overwrite another's buttons.
            data = Uri.parse("ezero://call/$callId/$action")
            putExtra(CallActionReceiver.EXTRA_ACTION, action)
            putExtra(CallActionReceiver.EXTRA_CALL_ID, callId)
            wakeData.forEach { (key, value) -> putExtra(EXTRA_WAKE_PREFIX + key, value) }
        }
        return PendingIntent.getBroadcast(
            context, requestCode, intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    private fun notificationId(callId: String): Int = callId.hashCode()
}

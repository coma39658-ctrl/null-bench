package com.ezero.connect

import android.content.Context
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

internal object MissedCallSyncScheduler {
    private const val UNIQUE_PERIODIC = "ezero_missed_call_sync_periodic_v1"
    private const val UNIQUE_IMMEDIATE = "ezero_missed_call_sync_immediate_v1"
    private const val UNIQUE_AFTER_EXPIRY = "ezero_missed_call_sync_after_expiry_v1"

    fun schedule(context: Context) {
        val app = context.applicationContext
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()
        val periodic = PeriodicWorkRequestBuilder<MissedCallSyncWorker>(15, TimeUnit.MINUTES)
            .setConstraints(constraints)
            .build()
        WorkManager.getInstance(app).enqueueUniquePeriodicWork(
            UNIQUE_PERIODIC, ExistingPeriodicWorkPolicy.KEEP, periodic
        )
        scheduleImmediate(app)
        scheduleAfterCallExpiry(app)
    }

    fun scheduleImmediate(context: Context) {
        val request = OneTimeWorkRequestBuilder<MissedCallSyncWorker>()
            .setConstraints(
                Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
            )
            .setBackoffCriteria(androidx.work.BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .build()
        WorkManager.getInstance(context.applicationContext).enqueueUniqueWork(
            UNIQUE_IMMEDIATE, ExistingWorkPolicy.KEEP, request
        )
    }

    fun scheduleAfterCallExpiry(context: Context) {
        val request = OneTimeWorkRequestBuilder<MissedCallSyncWorker>()
            .setInitialDelay(35, TimeUnit.SECONDS)
            .setConstraints(
                Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
            )
            .setBackoffCriteria(androidx.work.BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .build()
        WorkManager.getInstance(context.applicationContext).enqueueUniqueWork(
            UNIQUE_AFTER_EXPIRY, ExistingWorkPolicy.KEEP, request
        )
    }
}

internal class MissedCallSyncWorker(
    context: Context,
    parameters: WorkerParameters
) : Worker(context, parameters) {
    override fun doWork(): Result {
        val prefs = applicationContext.getSharedPreferences(
            "ezero_android_enrollment_state_v1", Context.MODE_PRIVATE
        )
        if (!prefs.getBoolean("server_enrolled", false) ||
            BuildConfig.ANDROID_CALL_GATEWAY_ENDPOINT.isBlank()) return Result.success()
        if (!androidx.core.app.NotificationManagerCompat.from(applicationContext).areNotificationsEnabled()) {
            return Result.retry()
        }
        return try {
            val calls = AndroidCallQueueClientV1.syncMissedCalls(applicationContext)
            val notified = LinkedHashSet(
                prefs.getStringSet("missed_call_notifications_v1", emptySet()) ?: emptySet()
            )
            for (index in 0 until calls.length()) {
                val item = calls.optJSONObject(index) ?: continue
                val callId = item.optString("callId")
                val mode = item.optString("mode")
                val missedAt = item.optLong("missedAt", 0L)
                if (!callId.matches(Regex("^[A-Za-z0-9_-]{8,128}$")) ||
                    (mode != "AUDIO" && mode != "VIDEO") || missedAt <= 0L ||
                    callId in notified) continue
                // Do not permanently mark a call as notified if Android rejects
                // the notification between the permission check and notify().
                if (IncomingCallNotifications.showMissedCall(
                        applicationContext, callId, mode, missedAt
                    )
                ) {
                    notified.add(callId)
                } else {
                    return Result.retry()
                }
            }
            while (notified.size > 100) notified.remove(notified.first())
            prefs.edit().putStringSet("missed_call_notifications_v1", notified).apply()
            Result.success()
        } catch (_: Exception) {
            Result.retry()
        }
    }
}

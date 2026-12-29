package com.ezero.connect

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * Instrumentation-only contract tests against Android's real SQLite engine.
 *
 * This class is a test fixture, not production storage code. It does not
 * replace SharedPreferences in MissedCallSyncWorker or claim notification
 * exactly-once semantics.
 */
@RunWith(AndroidJUnit4::class)
class MissedCallSqliteCheckpointInstrumentedTest {
    private lateinit var context: Context
    private lateinit var helper: TestDatabase
    private lateinit var legacyPreferences: android.content.SharedPreferences

    @Before
    fun setUp() {
        context = ApplicationProvider.getApplicationContext()
        context.deleteDatabase(DATABASE_NAME)
        legacyPreferences = context.getSharedPreferences(LEGACY_PREFS_NAME, Context.MODE_PRIVATE)
        legacyPreferences.edit().clear().commit()
        helper = TestDatabase(context)
    }

    @After
    fun tearDown() {
        helper.close()
        legacyPreferences.edit().clear().commit()
        context.deleteDatabase(DATABASE_NAME)
    }

    @Test
    fun concurrentWorkersPersistBothDifferentCallIds() {
        runConcurrentInserts("call_A0000000", "call_B0000000")
        assertEquals(2, checkpointCount())
    }

    @Test
    fun concurrentDuplicateCallIdCreatesOnlyOneCheckpoint() {
        runConcurrentInserts("call_SAME0000", "call_SAME0000")
        assertEquals(1, checkpointCount())
    }

    @Test
    fun uncommittedTransactionRollsBackAfterInterruptedOperation() {
        val database = helper.writableDatabase
        database.beginTransaction()
        var abortObserved = false
        try {
            insertInto(database, "call_ROLLBACK0")
            // Simulates an operation abort before setTransactionSuccessful().
            throw IllegalStateException("SIMULATED_ABORT_BEFORE_COMMIT")
        } catch (error: IllegalStateException) {
            assertEquals("SIMULATED_ABORT_BEFORE_COMMIT", error.message)
            abortObserved = true
        } finally {
            database.endTransaction()
        }
        assertTrue(abortObserved)
        assertEquals(0, checkpointCount())
    }

    @Test
    fun legacyPreferenceMigrationAcceptsOneHundredIdsAndIsIdempotent() {
        val ids = (0 until MAX_LEGACY_IDS).map { "call_" + it.toString().padStart(8, '0') }.toSet()
        assertTrue(legacyPreferences.edit().putStringSet(LEGACY_KEY, ids).commit())

        val snapshot = legacyPreferences.getStringSet(LEGACY_KEY, null)
        assertTrue(migrateLegacySnapshot(snapshot))
        assertTrue(migrateLegacySnapshot(snapshot))
        assertEquals(MAX_LEGACY_IDS, checkpointCount())
    }

    @Test
    fun legacyMigrationRejectsOversizedOrMalformedSnapshotWithoutPartialWrites() {
        val oversized = (0..MAX_LEGACY_IDS).map { "call_" + it.toString().padStart(8, '0') }.toSet()
        assertFalse(migrateLegacySnapshot(oversized))
        assertFalse(migrateLegacySnapshot(setOf("not a valid call id")))
        assertEquals(0, checkpointCount())
    }

    private fun runConcurrentInserts(vararg callIds: String) {
        val ready = CountDownLatch(callIds.size)
        val start = CountDownLatch(1)
        val executor = Executors.newFixedThreadPool(callIds.size)
        try {
            val futures = callIds.map { callId ->
                executor.submit {
                    ready.countDown()
                    check(start.await(5, TimeUnit.SECONDS)) { "START_BARRIER_TIMEOUT" }
                    insertCheckpoint(callId)
                }
            }
            assertTrue("Workers did not reach the start barrier", ready.await(5, TimeUnit.SECONDS))
            start.countDown()
            futures.forEach { it.get(10, TimeUnit.SECONDS) }
        } finally {
            start.countDown()
            executor.shutdownNow()
            executor.awaitTermination(5, TimeUnit.SECONDS)
        }
    }

    private fun insertCheckpoint(callId: String) {
        val database = helper.writableDatabase
        database.beginTransaction()
        try {
            insertInto(database, callId)
            database.setTransactionSuccessful()
        } finally {
            database.endTransaction()
        }
    }

    private fun insertInto(database: SQLiteDatabase, callId: String) {
        val values = ContentValues().apply {
            put(COLUMN_CALL_ID, callId)
            put(COLUMN_RECORDED_AT, System.currentTimeMillis())
        }
        database.insertWithOnConflict(TABLE_NAME, null, values, SQLiteDatabase.CONFLICT_IGNORE)
    }

    /**
     * Test-only migration contract: validate the entire legacy snapshot before
     * opening a transaction, then insert all IDs atomically. Production code
     * remains unchanged and does not call this helper.
     */
    private fun migrateLegacySnapshot(values: Set<String>?): Boolean {
        if (values == null) return true
        if (values.size > MAX_LEGACY_IDS || values.any { !CALL_ID_PATTERN.matches(it) }) {
            return false
        }

        val database = helper.writableDatabase
        database.beginTransaction()
        try {
            values.forEach { insertInto(database, it) }
            database.setTransactionSuccessful()
        } finally {
            database.endTransaction()
        }
        return true
    }

    private fun checkpointCount(): Int {
        helper.readableDatabase.rawQuery("SELECT COUNT(*) FROM $TABLE_NAME", null).use { cursor ->
            check(cursor.moveToFirst())
            return cursor.getInt(0)
        }
    }

    private class TestDatabase(context: Context) :
        SQLiteOpenHelper(context, DATABASE_NAME, null, DATABASE_VERSION) {
        override fun onCreate(database: SQLiteDatabase) {
            database.execSQL(
                "CREATE TABLE $TABLE_NAME (" +
                    "$COLUMN_CALL_ID TEXT NOT NULL PRIMARY KEY, " +
                    "$COLUMN_RECORDED_AT INTEGER NOT NULL)"
            )
        }

        override fun onUpgrade(database: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
            error("NO_SCHEMA_UPGRADE_EXPECTED_IN_TEST_FIXTURE")
        }
    }

    private companion object {
        const val DATABASE_NAME = "ezero_missed_call_sqlite_instrumented_test.db"
        const val DATABASE_VERSION = 1
        const val TABLE_NAME = "missed_call_checkpoint"
        const val COLUMN_CALL_ID = "call_id"
        const val COLUMN_RECORDED_AT = "recorded_at"
        const val LEGACY_PREFS_NAME = "ezero_missed_call_legacy_migration_test"
        const val LEGACY_KEY = "missed_call_notifications_v1"
        const val MAX_LEGACY_IDS = 100
        val CALL_ID_PATTERN = Regex("^[A-Za-z0-9_-]{8,128}$")
    }
}

package com.ezero.attestation

import java.io.ByteArrayInputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class GoogleRevocationStatusSourceTest {
    private val body = """{"entries":{"deadbeef":{"status":"REVOKED"}}}""".toByteArray()

    @Test
    fun cachesOnlyForRemainingAdvertisedMaxAge() {
        var now = 1_000L
        var calls = 0
        val source = GoogleRevocationStatusSource(
            connectionProvider = {
                calls++
                FakeConnection(it, body, mapOf("Cache-Control" to "public, max-age=60", "Age" to "10"))
            },
            monotonicMillis = { now },
        )

        assertEquals(setOf("deadbeef"), source())
        now += 49_000L
        assertEquals(setOf("deadbeef"), source())
        assertEquals(1, calls)

        now += 2_000L
        assertEquals(setOf("deadbeef"), source())
        assertEquals(2, calls)
    }

    @Test
    fun noCacheDirectiveForcesFreshFetchEveryTime() {
        var calls = 0
        val source = GoogleRevocationStatusSource(
            connectionProvider = {
                calls++
                FakeConnection(it, body, mapOf("Cache-Control" to "no-cache, max-age=300"))
            },
            monotonicMillis = { 10_000L },
        )

        source()
        source()
        assertEquals(2, calls)
    }

    @Test
    fun doesNotUseExpiredCacheWhenRefreshFails() {
        var now = 0L
        var calls = 0
        val source = GoogleRevocationStatusSource(
            connectionProvider = {
                calls++
                if (calls > 1) throw IOException("network unavailable")
                FakeConnection(it, body, mapOf("Cache-Control" to "max-age=1"))
            },
            monotonicMillis = { now },
        )

        assertEquals(setOf("deadbeef"), source())
        now += 1_001L
        assertFailsWith<IOException> { source() }
        assertEquals(2, calls)
    }

    @Test
    fun appliesBoundedConnectAndReadTimeouts() {
        lateinit var connection: FakeConnection
        val source = GoogleRevocationStatusSource(
            connectionProvider = {
                FakeConnection(it, body, mapOf("Cache-Control" to "no-store")).also { connection = it }
            },
        )

        source()
        assertEquals(3_000, connection.observedConnectTimeout)
        assertEquals(3_000, connection.observedReadTimeout)
        assertEquals(true, connection.disconnected)
    }

    @Test
    fun negativeAgeHeaderDisablesCaching() {
        var calls = 0
        val source = GoogleRevocationStatusSource(
            connectionProvider = {
                calls++
                FakeConnection(it, body, mapOf("Cache-Control" to "max-age=300", "Age" to "-1"))
            },
            monotonicMillis = { 10_000L },
        )

        source()
        source()
        assertEquals(2, calls)
    }

    @Test
    fun rejectsOversizedStreamingBodyWhenContentLengthIsUnknown() {
        val oversizedBody = ByteArray(1_048_577) { 'x'.code.toByte() }
        val source = GoogleRevocationStatusSource(
            connectionProvider = {
                FakeConnection(
                    it,
                    oversizedBody,
                    mapOf("Cache-Control" to "no-store"),
                    declaredLength = -1L,
                )
            },
        )

        assertFailsWith<IOException> { source() }
    }

    @Test
    fun rejectsOversizedDeclaredResponseBeforeReadingBody() {
        val source = GoogleRevocationStatusSource(
            connectionProvider = {
                FakeConnection(it, body, mapOf("Cache-Control" to "no-store"), declaredLength = 1_048_577L)
            },
        )

        assertFailsWith<IOException> { source() }
    }

    private class FakeConnection(
        url: URL,
        private val body: ByteArray,
        private val headers: Map<String, String>,
        private val status: Int = HttpURLConnection.HTTP_OK,
        private val declaredLength: Long = body.size.toLong(),
    ) : HttpURLConnection(url) {
        var observedConnectTimeout: Int = -1
        var observedReadTimeout: Int = -1
        var disconnected = false

        override fun connect() {
            observedConnectTimeout = connectTimeout
            observedReadTimeout = readTimeout
            connected = true
        }

        override fun disconnect() {
            disconnected = true
            connected = false
        }

        override fun usingProxy(): Boolean = false
        override fun getResponseCode(): Int = status
        override fun getContentLengthLong(): Long = declaredLength
        override fun getInputStream() = ByteArrayInputStream(body)
        override fun getHeaderField(name: String): String? =
            headers.entries.firstOrNull { it.key.equals(name, ignoreCase = true) }?.value
    }
}

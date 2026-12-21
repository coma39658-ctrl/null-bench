package com.ezero.attestation

import com.android.keyattestation.verifier.parseAttestationStatus
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/**
 * Bounded, HTTPS-only Google attestation revocation fetcher.
 *
 * Caches only for the remaining server-advertised max-age (capped at six hours).
 * Expired cache entries are never used after a fetch failure: callers fail closed.
 */
class GoogleRevocationStatusSource(
    private val connectionProvider: (URL) -> HttpURLConnection = {
        it.openConnection() as? HttpURLConnection
            ?: throw IOException("Expected an HTTP connection")
    },
    private val monotonicMillis: () -> Long = { System.nanoTime() / 1_000_000L },
    private val connectTimeoutMillis: Int = 3_000,
    private val readTimeoutMillis: Int = 3_000,
    private val maxResponseBytes: Int = 1_048_576,
    private val maxCacheMillis: Long = 6 * 60 * 60 * 1_000L,
) : () -> Set<String> {
    private data class CacheEntry(val serials: Set<String>, val expiresAt: Long)

    @Volatile
    private var cache: CacheEntry? = null

    @Synchronized
    override fun invoke(): Set<String> {
        val now = monotonicMillis()
        cache?.takeIf { now < it.expiresAt }?.let { return it.serials }

        val url = URL(REVOCATION_URL)
        val connection = connectionProvider(url)
        try {
            require(
                connection.url.protocol.equals("https", ignoreCase = true) &&
                    connection.url.host.equals("android.googleapis.com", ignoreCase = true) &&
                    connection.url.path == "/attestation/status",
            ) {
                "Revocation endpoint must be the pinned Google HTTPS status URL"
            }
            connection.instanceFollowRedirects = false
            connection.connectTimeout = connectTimeoutMillis
            connection.readTimeout = readTimeoutMillis
            connection.requestMethod = "GET"
            connection.useCaches = false
            connection.connect()

            if (connection.responseCode != HttpURLConnection.HTTP_OK) {
                throw IOException("Google revocation endpoint returned HTTP ${connection.responseCode}")
            }

            val declaredLength = connection.contentLengthLong
            if (declaredLength > maxResponseBytes) {
                throw IOException("Google revocation response exceeds size limit")
            }

            val body = connection.inputStream.use { readBounded(it) }
            val serials = parseAttestationStatus(ByteArrayInputStream(body)).toSet()
            val ttl = cacheTtlMillis(
                connection.getHeaderField("Cache-Control"),
                connection.getHeaderField("Age"),
            )
            if (ttl > 0) {
                cache = CacheEntry(serials, now + ttl)
            } else {
                cache = null
            }
            return serials
        } finally {
            connection.disconnect()
        }
    }

    private fun readBounded(input: java.io.InputStream): ByteArray {
        val output = ByteArrayOutputStream()
        val buffer = ByteArray(8_192)
        var total = 0
        while (true) {
            val count = input.read(buffer)
            if (count < 0) break
            total += count
            if (total > maxResponseBytes) {
                throw IOException("Google revocation response exceeds size limit")
            }
            output.write(buffer, 0, count)
        }
        return output.toByteArray()
    }

    private fun cacheTtlMillis(cacheControl: String?, ageHeader: String?): Long {
        val directives = cacheControl.orEmpty()
        if (directives.split(',').any {
                val directive = it.trim().substringBefore('=').trim()
                directive.equals("no-store", ignoreCase = true) ||
                    directive.equals("no-cache", ignoreCase = true)
            }) return 0L

        val maxAgeSeconds = Regex("""(?:^|,)\s*max-age\s*=\s*"?([0-9]+)"?""", RegexOption.IGNORE_CASE)
            .find(directives)?.groupValues?.get(1)?.toLongOrNull() ?: return 0L
        val ageSeconds = if (ageHeader == null) 0L else {
            val value = ageHeader.trim()
            if (!value.matches(Regex("[0-9]+"))) return 0L
            value.toLongOrNull() ?: return 0L
        }
        val remainingSeconds = (maxAgeSeconds - ageSeconds).coerceAtLeast(0L)
        return minOf(remainingSeconds, maxCacheMillis / 1_000L) * 1_000L
    }

    companion object {
        private const val REVOCATION_URL = "https://android.googleapis.com/attestation/status"
    }
}

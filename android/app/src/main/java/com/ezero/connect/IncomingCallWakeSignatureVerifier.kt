package com.ezero.connect

import android.util.Base64
import java.nio.charset.StandardCharsets
import java.math.BigInteger
import java.security.KeyFactory
import java.security.PublicKey
import java.security.Signature
import java.security.spec.X509EncodedKeySpec

/**
 * Verifies server-authenticated call wake-ups before any notification is shown.
 *
 * The staging key is intentionally empty until an independently generated,
 * reviewed backend public key is pinned. Empty means fail closed, not trust all.
 */
internal object IncomingCallWakeSignatureVerifier {
    // Set only to the public SPKI key published by the isolated staging sender.
    // Never put a private signing key or FCM credential in the Android app.
    private val PINNED_STAGING_PUBLIC_KEY_SPKI_BASE64 = BuildConfig.EZERO_WAKE_PUBLIC_KEY_SPKI_BASE64

    private val NONCE = Regex("^[A-Za-z0-9_-]{16,128}$")
    private const val MAX_WAKE_LIFETIME_MS = 120_000L
    private val P256_ORDER = BigInteger("FFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551", 16)
    private val P256_HALF_ORDER = P256_ORDER.shiftRight(1)

    fun verify(data: Map<String, String>): Boolean {
        val pinned = PINNED_STAGING_PUBLIC_KEY_SPKI_BASE64
        if (pinned.isBlank()) return false

        val publicKey = try {
            val encoded = Base64.decode(pinned, Base64.DEFAULT)
            KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(encoded))
        } catch (_: Exception) {
            return false
        }

        val signature = try {
            val encoded = data["server_sig"] ?: return false
            Base64.decode(encoded, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
        } catch (_: Exception) {
            return false
        }
        return verify(data, publicKey, signature)
    }

    internal fun verify(
        data: Map<String, String>,
        publicKey: PublicKey,
        signatureBytes: ByteArray,
        nowMillis: Long = System.currentTimeMillis()
    ): Boolean {
        val wakeVersion = data["wake_v"] ?: return false
        val callId = data["call_id"] ?: return false
        val mode = data["mode"] ?: return false
        val expiresAt = data["expires_at"] ?: return false
        val nonce = data["nonce"] ?: return false

        if (wakeVersion != "1") return false
        if (!Regex("^[A-Za-z0-9_-]{8,128}$").matches(callId)) return false
        if (mode != "AUDIO" && mode != "VIDEO") return false
        val expiryMillis = expiresAt.toLongOrNull() ?: return false
        if (expiryMillis <= nowMillis) return false
        if (expiryMillis - nowMillis > MAX_WAKE_LIFETIME_MS) return false
        if (!NONCE.matches(nonce)) return false
        if (!isCanonicalLowSP256DerSignature(signatureBytes)) return false

        val canonical = canonicalMessage(wakeVersion, callId, mode, expiresAt, nonce)
        return try {
            Signature.getInstance("SHA256withECDSA").run {
                initVerify(publicKey)
                update(canonical)
                verify(signatureBytes)
            }
        } catch (_: Exception) {
            false
        }
    }

    /**
     * Accept only strict, minimal DER ECDSA signatures with 1 <= r < n and
     * 1 <= s <= n/2. This prevents high-S signature malleability and parser
     * ambiguity before delegating cryptographic verification to the provider.
     */
    internal fun isCanonicalLowSP256DerSignature(signature: ByteArray): Boolean {
        if (signature.size !in 8..72) return false
        if (signature[0] != 0x30.toByte()) return false
        if ((signature[1].toInt() and 0xff) != signature.size - 2) return false
        var offset = 2

        fun readInteger(): BigInteger? {
            if (offset + 2 > signature.size || signature[offset] != 0x02.toByte()) return null
            val length = signature[offset + 1].toInt() and 0xff
            offset += 2
            if (length !in 1..33 || offset + length > signature.size) return null
            val first = signature[offset].toInt() and 0xff
            if ((first and 0x80) != 0) return null // DER INTEGER must be non-negative.
            if (length > 1 && first == 0) {
                val second = signature[offset + 1].toInt() and 0xff
                if ((second and 0x80) == 0) return null // No redundant sign octet.
            }
            val value = BigInteger(1, signature.copyOfRange(offset, offset + length))
            offset += length
            return value
        }

        val r = readInteger() ?: return false
        val s = readInteger() ?: return false
        if (offset != signature.size) return false
        return r >= BigInteger.ONE && r < P256_ORDER &&
            s >= BigInteger.ONE && s <= P256_HALF_ORDER
    }

    internal fun canonicalMessage(
        wakeVersion: String,
        callId: String,
        mode: String,
        expiresAt: String,
        nonce: String
    ): ByteArray = (
        "EZERO_CALL_WAKE_V1\n" +
            "wake_v=$wakeVersion\n" +
            "call_id=$callId\n" +
            "mode=$mode\n" +
            "expires_at=$expiresAt\n" +
            "nonce=$nonce\n"
        ).toByteArray(StandardCharsets.UTF_8)
}

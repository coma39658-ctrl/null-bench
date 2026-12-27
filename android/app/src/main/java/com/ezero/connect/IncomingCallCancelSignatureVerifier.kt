package com.ezero.connect

import android.util.Base64
import java.nio.charset.StandardCharsets
import java.security.PublicKey
import java.security.Signature
import java.security.KeyFactory
import java.security.spec.X509EncodedKeySpec

/** Verifies an opaque server-signed stop-wake bound to the original call nonce. */
internal object IncomingCallCancelSignatureVerifier {
    private val PINNED_PUBLIC_KEY: String
        get() = BuildConfig.CALL_WAKE_PUBLIC_KEY_SPKI_BASE64
    private val noncePattern = Regex("^[A-Za-z0-9_-]{16,128}$")
    private val callIdPattern = Regex("^[A-Za-z0-9_-]{8,128}$")
    private const val MAX_CANCEL_AGE_MS = 120_000L
    private const val MAX_FUTURE_SKEW_MS = 5_000L
    private val requiredFields = setOf(
        "cancel_v", "call_id", "call_nonce", "cancelled_at", "cancel_nonce", "server_sig"
    )

    fun verify(data: Map<String, String>): Boolean {
        if (PINNED_PUBLIC_KEY.isBlank() || data.keys != requiredFields) return false
        val publicKey = try {
            val encoded = Base64.decode(
                PINNED_PUBLIC_KEY, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING
            )
            KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(encoded))
        } catch (_: Exception) { return false }
        val signature = try {
            Base64.decode(
                data["server_sig"] ?: return false,
                Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING
            )
        } catch (_: Exception) { return false }
        return verify(data, publicKey, signature)
    }

    internal fun verify(
        data: Map<String, String>,
        publicKey: PublicKey,
        signatureBytes: ByteArray,
        nowMillis: Long = System.currentTimeMillis()
    ): Boolean {
        if (data.keys != requiredFields || data["cancel_v"] != "1") return false
        val callId = data["call_id"] ?: return false
        val callNonce = data["call_nonce"] ?: return false
        val cancelledAtText = data["cancelled_at"] ?: return false
        val cancelNonce = data["cancel_nonce"] ?: return false
        if (!callIdPattern.matches(callId) ||
            !noncePattern.matches(callNonce) ||
            !noncePattern.matches(cancelNonce) ||
            !Regex("^[0-9]{13}$").matches(cancelledAtText) ||
            signatureBytes.isEmpty() || signatureBytes.size > 256) return false
        val cancelledAt = cancelledAtText.toLongOrNull() ?: return false
        if (cancelledAt > nowMillis + MAX_FUTURE_SKEW_MS ||
            nowMillis - cancelledAt > MAX_CANCEL_AGE_MS) return false
        return try {
            Signature.getInstance("SHA256withECDSA").run {
                initVerify(publicKey)
                update(canonicalMessage(callId, callNonce, cancelledAtText, cancelNonce))
                verify(signatureBytes)
            }
        } catch (_: Exception) { false }
    }

    internal fun canonicalMessage(
        callId: String,
        callNonce: String,
        cancelledAt: String,
        cancelNonce: String
    ): ByteArray = (
        "EZERO_CALL_CANCEL_V1\n" +
            "cancel_v=1\n" +
            "call_id=$callId\n" +
            "call_nonce=$callNonce\n" +
            "cancelled_at=$cancelledAt\n" +
            "cancel_nonce=$cancelNonce\n"
        ).toByteArray(StandardCharsets.UTF_8)
}

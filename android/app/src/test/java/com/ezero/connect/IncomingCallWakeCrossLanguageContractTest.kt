package com.ezero.connect

import java.security.KeyFactory
import java.security.spec.X509EncodedKeySpec
import java.util.Base64
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class IncomingCallWakeCrossLanguageContractTest {
    private fun fixture(): Map<String, String> {
        val stream = javaClass.classLoader!!.getResourceAsStream(
            "ezero-call-wake-cross-language.properties"
        ) ?: error("CROSS_LANGUAGE_FIXTURE_MISSING")
        return stream.bufferedReader().useLines { lines ->
            lines.filter { it.isNotBlank() }.associate { line ->
                val split = line.split("=", limit = 2)
                require(split.size == 2) { "CROSS_LANGUAGE_FIXTURE_INVALID" }
                split[0] to split[1]
            }
        }
    }

    @Test fun verifiesSignatureProducedByCloudflareWebCryptoSender() {
        val values = fixture()
        val data = values.filterKeys {
            it in setOf("wake_v", "call_id", "mode", "expires_at", "nonce", "server_sig")
        }.filterKeys { it != "server_sig" }
        // Use the JDK Base64 implementation: android.util.Base64 is mocked in
        // local JVM unit tests and throws "Method decode ... not mocked".
        val publicKeyBytes = Base64.getDecoder()
            .decode(values.getValue("public_key_spki_base64"))
        val publicKey = KeyFactory.getInstance("EC")
            .generatePublic(X509EncodedKeySpec(publicKeyBytes))
        val signature = Base64.getUrlDecoder()
            .decode(values.getValue("server_sig"))
        val now = values.getValue("now_millis").toLong()

        assertTrue(
            IncomingCallWakeSignatureVerifier.verify(data, publicKey, signature, now)
        )
        assertFalse(
            IncomingCallWakeSignatureVerifier.verify(
                data + ("mode" to "VIDEO"), publicKey, signature, now
            )
        )
    }
}

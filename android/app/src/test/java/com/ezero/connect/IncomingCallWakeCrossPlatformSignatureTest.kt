package com.ezero.connect

import java.nio.charset.StandardCharsets
import java.nio.file.Files
import java.nio.file.Paths
import java.security.KeyFactory
import java.security.Signature
import java.security.spec.PKCS8EncodedKeySpec
import java.security.spec.X509EncodedKeySpec
import java.util.Base64
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class IncomingCallWakeCrossPlatformSignatureTest {
    @Test fun verifiesJavascriptSignatureAndExportsAndroidSignatureForJavascript() {
        val vectorPath = System.getenv("EZERO_CROSS_PLATFORM_VECTOR")
            ?: throw AssertionError("EZERO_CROSS_PLATFORM_VECTOR is required")
        val path = Paths.get(vectorPath)
        val values = Files.readAllLines(path, StandardCharsets.UTF_8).associate { line ->
            val separator = line.indexOf('=')
            line.substring(0, separator) to line.substring(separator + 1)
        }
        val data = mapOf(
            "wake_v" to values.getValue("wake_v"),
            "call_id" to values.getValue("call_id"),
            "mode" to values.getValue("mode"),
            "expires_at" to values.getValue("expires_at"),
            "nonce" to values.getValue("nonce")
        )
        val now = values.getValue("now_millis").toLong()
        val publicKey = KeyFactory.getInstance("EC").generatePublic(
            X509EncodedKeySpec(Base64.getDecoder().decode(values.getValue("public_key_spki_base64")))
        )
        val privateKey = KeyFactory.getInstance("EC").generatePrivate(
            PKCS8EncodedKeySpec(Base64.getDecoder().decode(values.getValue("private_key_pkcs8_base64")))
        )
        val javascriptSignature = Base64.getUrlDecoder().decode(
            values.getValue("javascript_signature_base64url")
        )

        assertTrue(
            "Android must verify the exact JavaScript/WebCrypto ECDSA DER signature",
            IncomingCallWakeSignatureVerifier.verify(data, publicKey, javascriptSignature, now)
        )

        val modifiedCall = data + ("call_id" to "tamperedCall_20261221")
        assertFalse(
            "changing call_id must invalidate the JavaScript signature",
            IncomingCallWakeSignatureVerifier.verify(modifiedCall, publicKey, javascriptSignature, now)
        )
        val modifiedMode = data + ("mode" to "AUDIO")
        assertFalse(
            "changing mode must invalidate the JavaScript signature",
            IncomingCallWakeSignatureVerifier.verify(modifiedMode, publicKey, javascriptSignature, now)
        )
        val modifiedExpiry = data + ("expires_at" to (now + 80_000).toString())
        assertFalse(
            "changing expiry must invalidate the JavaScript signature",
            IncomingCallWakeSignatureVerifier.verify(modifiedExpiry, publicKey, javascriptSignature, now)
        )
        val modifiedNonce = data + ("nonce" to "tamperedNonce_20261221")
        assertFalse(
            "changing nonce must invalidate the JavaScript signature",
            IncomingCallWakeSignatureVerifier.verify(modifiedNonce, publicKey, javascriptSignature, now)
        )
        assertFalse(
            "expired wake must be rejected",
            IncomingCallWakeSignatureVerifier.verify(data, publicKey, javascriptSignature, now + 90_001)
        )
        assertFalse(
            "malformed signature must be rejected",
            IncomingCallWakeSignatureVerifier.verify(data, publicKey, byteArrayOf(1, 2, 3), now)
        )

        val canonical = IncomingCallWakeSignatureVerifier.canonicalMessage(
            data.getValue("wake_v"),
            data.getValue("call_id"),
            data.getValue("mode"),
            data.getValue("expires_at"),
            data.getValue("nonce")
        )
        val androidSignature = Signature.getInstance("SHA256withECDSA").run {
            initSign(privateKey)
            update(canonical)
            sign()
        }
        val encodedAndroidSignature = Base64.getUrlEncoder().withoutPadding().encodeToString(androidSignature)
        val updated = Files.readAllLines(path, StandardCharsets.UTF_8)
            .filterNot { it.startsWith("android_signature_base64url=") }
            .toMutableList()
        updated.add("android_signature_base64url=$encodedAndroidSignature")
        Files.write(path, updated, StandardCharsets.UTF_8)
    }
}

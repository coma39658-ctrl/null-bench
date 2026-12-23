package com.ezero.connect

import java.security.KeyPair
import java.math.BigInteger
import java.security.KeyPairGenerator
import android.util.Base64
import java.security.KeyFactory
import java.security.spec.X509EncodedKeySpec
import java.util.Properties
import java.io.File
import java.security.Signature
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class IncomingCallWakeSignatureVerifierTest {
    private val p256Order = BigInteger("FFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551", 16)
    private val p256HalfOrder = p256Order.shiftRight(1)
    private val nowMillis = 1_800_000_000_000L
    private val pair: KeyPair by lazy {
        KeyPairGenerator.getInstance("EC").apply { initialize(256) }.generateKeyPair()
    }

    private fun data() = mapOf(
        "wake_v" to "1",
        "call_id" to "call_12345678",
        "mode" to "AUDIO",
        "expires_at" to "1800000090000",
        "nonce" to "nonce_1234567890"
    )

    private fun derInteger(value: BigInteger): ByteArray {
        val bytes = value.toByteArray()
        return byteArrayOf(0x02, bytes.size.toByte()) + bytes
    }

    private fun derSignature(r: BigInteger, s: BigInteger): ByteArray {
        val body = derInteger(r) + derInteger(s)
        return byteArrayOf(0x30, body.size.toByte()) + body
    }

    private fun signatureScalars(signature: ByteArray): Pair<BigInteger, BigInteger> {
        var offset = 2
        fun readInteger(): BigInteger {
            check(signature[offset] == 0x02.toByte())
            val length = signature[offset + 1].toInt() and 0xff
            offset += 2
            val value = BigInteger(1, signature.copyOfRange(offset, offset + length))
            offset += length
            return value
        }
        return readInteger() to readInteger()
    }

    private fun signed(fields: Map<String, String> = data()): ByteArray {
        val canonical = IncomingCallWakeSignatureVerifier.canonicalMessage(
            fields["wake_v"]!!,
            fields["call_id"]!!,
            fields["mode"]!!,
            fields["expires_at"]!!,
            fields["nonce"]!!
        )
        val raw = Signature.getInstance("SHA256withECDSA").run {
            initSign(pair.private)
            update(canonical)
            sign()
        }
        val (r, originalS) = signatureScalars(raw)
        val lowS = if (originalS > p256HalfOrder) p256Order - originalS else originalS
        return derSignature(r, lowS)
    }

    @Test fun canonicalBytesMatchSenderContractExactlyIncludingFinalLf() {
        val expected = (
            "EZERO_CALL_WAKE_V1\n" +
                "wake_v=1\n" +
                "call_id=call_12345678\n" +
                "mode=AUDIO\n" +
                "expires_at=1800000090000\n" +
                "nonce=nonce_1234567890\n"
            ).toByteArray(Charsets.UTF_8)
        assertArrayEquals(
            expected,
            IncomingCallWakeSignatureVerifier.canonicalMessage(
                "1", "call_12345678", "AUDIO", "1800000090000", "nonce_1234567890"
            )
        )
    }

    @Test fun acceptsValidServerSignature() {
        assertTrue(
            IncomingCallWakeSignatureVerifier.verify(data(), pair.public, signed(), nowMillis)
        )
    }

    @Test fun rejectsModifiedCallFields() {
        val signature = signed()
        val modified = data().toMutableMap().apply { put("mode", "VIDEO") }
        assertFalse(
            IncomingCallWakeSignatureVerifier.verify(modified, pair.public, signature, nowMillis)
        )
    }

    @Test fun rejectsModifiedSignature() {
        val signature = signed().also { it[it.lastIndex] = (it.last().toInt() xor 1).toByte() }
        assertFalse(
            IncomingCallWakeSignatureVerifier.verify(data(), pair.public, signature, nowMillis)
        )
    }

    @Test fun rejectsUnknownVersionMissingNonceAndInvalidMode() {
        assertFalse(
            IncomingCallWakeSignatureVerifier.verify(
                data() + ("wake_v" to "2"), pair.public, signed(), nowMillis
            )
        )
        assertFalse(
            IncomingCallWakeSignatureVerifier.verify(
                data() - "nonce", pair.public, signed(), nowMillis
            )
        )
        assertFalse(
            IncomingCallWakeSignatureVerifier.verify(
                data() + ("mode" to "TEXT"), pair.public, signed(), nowMillis
            )
        )
    }

    @Test fun rejectsExpiredWakeup() {
        val expired = data() + ("expires_at" to (nowMillis - 1).toString())
        assertFalse(IncomingCallWakeSignatureVerifier.verify(expired, pair.public, signed(expired), nowMillis))
    }

    @Test fun rejectsWakeupBeyond120Seconds() {
        val tooFar = data() + ("expires_at" to (nowMillis + 120_001).toString())
        assertFalse(IncomingCallWakeSignatureVerifier.verify(tooFar, pair.public, signed(tooFar), nowMillis))
    }

    @Test fun acceptsWakeupAt120SecondBoundary() {
        val boundary = data() + ("expires_at" to (nowMillis + 120_000).toString())
        assertTrue(IncomingCallWakeSignatureVerifier.verify(boundary, pair.public, signed(boundary), nowMillis))
    }

    @Test fun rejectsUnsignedOrUnpinnedProductionWakeup() {
        assertFalse(IncomingCallWakeSignatureVerifier.verify(data()))
    }

    @Test fun rejectsHighSEquivalentSignatureMalleability() {
        val (r, s) = signatureScalars(signed())
        assertTrue(s <= p256HalfOrder)
        val highS = derSignature(r, p256Order - s)
        assertFalse(
            IncomingCallWakeSignatureVerifier.verify(data(), pair.public, highS, nowMillis)
        )
    }

    @Test fun rejectsOutOfRangeScalarsAndNonCanonicalDer() {
        val (_, s) = signatureScalars(signed())
        assertFalse(
            IncomingCallWakeSignatureVerifier.verify(
                data(), pair.public, derSignature(BigInteger.ZERO, s), nowMillis
            )
        )
        assertFalse(
            IncomingCallWakeSignatureVerifier.verify(
                data(), pair.public, byteArrayOf(0x30, 0x00), nowMillis
            )
        )
        val valid = signed()
        assertFalse(
            IncomingCallWakeSignatureVerifier.verify(
                data(), pair.public, valid + byteArrayOf(0x00), nowMillis
            )
        )
    }

    @Test fun verifiesSharedWorkerGoldenVectorWithAndroidJca() {
        val fixture = Properties().apply {
            val resourceStream = javaClass.getResourceAsStream("/ezero_call_wake_golden_v1.properties")
            val fixtureFile = sequenceOf(
                File("src/test/resources/ezero_call_wake_golden_v1.properties"),
                File("android/app/src/test/resources/ezero_call_wake_golden_v1.properties")
            ).firstOrNull { it.isFile }
            val stream = resourceStream ?: fixtureFile?.inputStream()
                ?: error("Missing shared Worker/Android golden vector on test classpath and known source paths")
            stream.use { load(it) }
        }
        val publicKeyBytes = Base64.decode(fixture.getProperty("public_key_spki_base64"), Base64.DEFAULT)
        val publicKey = KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(publicKeyBytes))
        val signature = Base64.decode(
            fixture.getProperty("signature_der_base64url"),
            Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING
        )
        val fields = mapOf(
            "wake_v" to fixture.getProperty("wake_v"),
            "call_id" to fixture.getProperty("call_id"),
            "mode" to fixture.getProperty("mode"),
            "expires_at" to fixture.getProperty("expires_at"),
            "nonce" to fixture.getProperty("nonce")
        )
        assertTrue(
            "Android must verify the exact shared DER signature produced for the Worker protocol",
            IncomingCallWakeSignatureVerifier.verify(fields, publicKey, signature, nowMillis)
        )
        assertFalse(
            "the shared signature must not verify after a signed field is changed",
            IncomingCallWakeSignatureVerifier.verify(fields + ("mode" to "VIDEO"), publicKey, signature, nowMillis)
        )
    }

}

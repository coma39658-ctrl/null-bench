package com.ezero.connect

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.Signature

class IncomingCallCancelSignatureVerifierTest {
    private fun keyPair(): KeyPair =
        KeyPairGenerator.getInstance("EC").apply { initialize(256) }.generateKeyPair()

    private fun signedData(pair: KeyPair, now: Long): Map<String, String> {
        val fields = mapOf(
            "cancel_v" to "1",
            "call_id" to "CALL_123456789012345678901234",
            "call_nonce" to "ORIGINAL_CALL_NONCE_123456",
            "cancelled_at" to now.toString(),
            "cancel_nonce" to "SERVER_CANCEL_NONCE_123456"
        )
        val canonical = IncomingCallCancelSignatureVerifier.canonicalMessage(
            fields.getValue("call_id"), fields.getValue("call_nonce"),
            fields.getValue("cancelled_at"), fields.getValue("cancel_nonce")
        )
        val signer = Signature.getInstance("SHA256withECDSA")
        signer.initSign(pair.private)
        signer.update(canonical)
        return fields + ("server_sig" to "present")
    }

    private fun signature(pair: KeyPair, data: Map<String, String>): ByteArray {
        val signer = Signature.getInstance("SHA256withECDSA")
        signer.initSign(pair.private)
        signer.update(IncomingCallCancelSignatureVerifier.canonicalMessage(
            data.getValue("call_id"), data.getValue("call_nonce"),
            data.getValue("cancelled_at"), data.getValue("cancel_nonce")
        ))
        return signer.sign()
    }

    @Test
    fun acceptsValidServerSignedCancellation() {
        val now = 1_800_000_000_000L
        val pair = keyPair()
        val data = signedData(pair, now)
        assertTrue(IncomingCallCancelSignatureVerifier.verify(data, pair.public, signature(pair, data), now))
    }

    @Test
    fun rejectsTamperedCallNonce() {
        val now = 1_800_000_000_000L
        val pair = keyPair()
        val data = signedData(pair, now).toMutableMap().apply {
            this["call_nonce"] = "DIFFERENT_CALL_NONCE_123456"
        }
        assertFalse(IncomingCallCancelSignatureVerifier.verify(data, pair.public, signature(pair, data), now))
    }

    @Test
    fun rejectsExpiredCancellation() {
        val now = 1_800_000_000_000L
        val pair = keyPair()
        val data = signedData(pair, now - 120_001L)
        assertFalse(IncomingCallCancelSignatureVerifier.verify(data, pair.public, signature(pair, data), now))
    }

    @Test
    fun rejectsUnexpectedFields() {
        val now = 1_800_000_000_000L
        val pair = keyPair()
        val data = signedData(pair, now) + ("invite" to "must-not-be-forwarded")
        assertFalse(IncomingCallCancelSignatureVerifier.verify(data, pair.public, signature(pair, data), now))
    }
}

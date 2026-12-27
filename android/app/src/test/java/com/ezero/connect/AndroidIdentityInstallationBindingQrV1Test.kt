package com.ezero.connect

import android.util.Base64
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class AndroidIdentityInstallationBindingQrV1Test {
    private val relationshipId = "a".repeat(64)
    private val identityFingerprint = "AA:".repeat(31) + "AA"
    private val installationId = "B".repeat(32)
    private val installationFingerprint = "b".repeat(64)
    private val now = 1_795_800_000_000L

    private fun statement(expiresAt: Long = now + 30_000L) = JSONObject()
        .put("protocol", "EZERO_IDENTITY_INSTALLATION_BINDING_V1")
        .put("origin", "https://coma39658-ctrl.github.io")
        .put("challengeId", "C".repeat(32))
        .put("nonce", "N".repeat(32))
        .put("expiresAt", expiresAt.toString())
        .put("relationshipId", relationshipId)
        .put("identityFingerprint", identityFingerprint)
        .put("installationFingerprint", installationFingerprint)
        .put("installationId", installationId)

    private fun approvalQr(statement: JSONObject = statement()): String {
        val envelope = JSONObject()
            .put("v", 1)
            .put("type", "identity-approval")
            .put("statement", statement)
            .put("identitySignature", Base64.encodeToString(
                ByteArray(64) { 7 }, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING
            ))
        return "EZERO-BIND-IDENTITY1." + Base64.encodeToString(
            envelope.toString().toByteArray(Charsets.UTF_8),
            Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING
        )
    }

    @Test fun deviceQrContainsOnlyCanonicalInstallationIdentity() {
        val raw = AndroidIdentityInstallationBindingQrV1.encodeDeviceQr(
            installationId, installationFingerprint
        )
        assertEquals(true, raw.startsWith("EZERO-BIND-DEVICE1."))
        val json = JSONObject(String(
            Base64.decode(raw.removePrefix("EZERO-BIND-DEVICE1."),
                Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING), Charsets.UTF_8
        ))
        assertEquals(4, json.length())
        assertEquals(installationId, json.getString("installationId"))
        assertEquals(installationFingerprint, json.getString("installationFingerprint"))
    }

    @Test fun approvalQrRequiresExactThisPhoneInstallationAndValidExpiry() {
        val parsed = AndroidIdentityInstallationBindingQrV1.decodeApprovalQr(
            approvalQr(), installationId, installationFingerprint, now
        )
        assertEquals(relationshipId, parsed.statement.getString("relationshipId"))
        assertEquals(86, parsed.identitySignature.length)
        assertThrows(IllegalArgumentException::class.java) {
            AndroidIdentityInstallationBindingQrV1.decodeApprovalQr(
                approvalQr(), "Z".repeat(32), installationFingerprint, now
            )
        }
        assertThrows(IllegalArgumentException::class.java) {
            AndroidIdentityInstallationBindingQrV1.decodeApprovalQr(
                approvalQr(statement(now)), installationId, installationFingerprint, now
            )
        }
    }

    @Test fun canonicalBytesMatchBrowserFieldOrderExactly() {
        val value = statement()
        val expected = buildString {
            append("EZERO_IDENTITY_INSTALLATION_BINDING_V1\n")
            listOf("protocol","origin","challengeId","nonce","expiresAt",
                "relationshipId","identityFingerprint","installationFingerprint","installationId")
                .forEach { append(it).append('=').append(value.getString(it)).append('\n') }
        }.toByteArray(Charsets.UTF_8)
        assertArrayEquals(expected, AndroidIdentityInstallationBindingQrV1.canonicalStatement(value))
    }
}

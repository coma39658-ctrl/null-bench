package com.ezero.connect

import android.util.Base64
import org.json.JSONObject
import java.nio.charset.StandardCharsets

/** Strict QR codec for the user-mediated browser-identity ↔ enrolled-Android binding. */
internal object AndroidIdentityInstallationBindingQrV1 {
    private const val DEVICE_PREFIX = "EZERO-BIND-DEVICE1."
    private const val APPROVAL_PREFIX = "EZERO-BIND-IDENTITY1."
    private const val ORIGIN = "https://coma39658-ctrl.github.io"
    private val installationIdPattern = Regex("^[A-Za-z0-9_-]{32}$")
    private val fingerprintPattern = Regex("^[a-f0-9]{64}$")
    private val identityPattern = Regex("^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$")
    private val opaquePattern = Regex("^[A-Za-z0-9_-]{22,128}$")
    private val signaturePattern = Regex("^[A-Za-z0-9_-]{86}$")
    private val fields = listOf(
        "protocol", "origin", "challengeId", "nonce", "expiresAt",
        "relationshipId", "identityFingerprint", "installationFingerprint", "installationId"
    )

    data class Approval(val statement: JSONObject, val identitySignature: String)

    fun encodeDeviceQr(installationId: String, installationFingerprint: String): String {
        require(installationIdPattern.matches(installationId) &&
            fingerprintPattern.matches(installationFingerprint)) { "BINDING_DEVICE_IDENTITY_INVALID" }
        val payload = JSONObject()
            .put("v", 1)
            .put("type", "device")
            .put("installationId", installationId)
            .put("installationFingerprint", installationFingerprint)
        return DEVICE_PREFIX + Base64.encodeToString(
            payload.toString().toByteArray(StandardCharsets.UTF_8),
            Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING
        )
    }

    fun decodeApprovalQr(
        raw: String,
        expectedInstallationId: String,
        expectedInstallationFingerprint: String,
        now: Long = System.currentTimeMillis()
    ): Approval {
        require(installationIdPattern.matches(expectedInstallationId) &&
            fingerprintPattern.matches(expectedInstallationFingerprint)) { "BINDING_EXPECTED_INSTALLATION_INVALID" }
        require(raw.startsWith(APPROVAL_PREFIX) && raw.length <= 4096) { "BINDING_APPROVAL_PREFIX_OR_SIZE_INVALID" }
        val encoded = raw.removePrefix(APPROVAL_PREFIX)
        require(encoded.matches(Regex("^[A-Za-z0-9_-]+$"))) { "BINDING_APPROVAL_ENCODING_INVALID" }
        val bytes = Base64.decode(encoded, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
        val envelope = JSONObject(String(bytes, StandardCharsets.UTF_8))
        require(envelope.length() == 4 && envelope.getInt("v") == 1 &&
            envelope.getString("type") == "identity-approval") { "BINDING_APPROVAL_ENVELOPE_INVALID" }
        val statement = envelope.getJSONObject("statement")
        require(statement.keys().asSequence().toSet() == fields.toSet()) { "BINDING_STATEMENT_FIELDS_INVALID" }
        require(statement.getString("protocol") == "EZERO_IDENTITY_INSTALLATION_BINDING_V1" &&
            statement.getString("origin") == ORIGIN) { "BINDING_STATEMENT_ORIGIN_INVALID" }
        require(opaquePattern.matches(statement.getString("challengeId")) &&
            opaquePattern.matches(statement.getString("nonce"))) { "BINDING_STATEMENT_CHALLENGE_INVALID" }
        val expiresAt = statement.getString("expiresAt")
        require(expiresAt.matches(Regex("^\\d{13}$")) &&
            expiresAt.toLong() > now && expiresAt.toLong() <= now + 60_000L) {
            "BINDING_STATEMENT_EXPIRED_OR_OVERLONG"
        }
        require(statement.getString("relationshipId").matches(Regex("^[a-f0-9]{64}$")) &&
            identityPattern.matches(statement.getString("identityFingerprint")) &&
            fingerprintPattern.matches(statement.getString("installationFingerprint")) &&
            installationIdPattern.matches(statement.getString("installationId"))) {
            "BINDING_STATEMENT_FIELDS_INVALID"
        }
        require(statement.getString("installationId") == expectedInstallationId &&
            statement.getString("installationFingerprint") == expectedInstallationFingerprint) {
            "BINDING_APPROVAL_WRONG_INSTALLATION"
        }
        val signature = envelope.getString("identitySignature")
        require(signaturePattern.matches(signature) &&
            Base64.decode(signature, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING).size == 64) {
            "BINDING_IDENTITY_SIGNATURE_ENCODING_INVALID"
        }
        return Approval(statement, signature)
    }

    /** Exact canonical bytes shared with EZERO_CONNECT_IDENTITY.signInstallationBinding(). */
    fun canonicalStatement(statement: JSONObject): ByteArray {
        require(statement.keys().asSequence().toSet() == fields.toSet()) { "BINDING_STATEMENT_FIELDS_INVALID" }
        val text = buildString {
            append("EZERO_IDENTITY_INSTALLATION_BINDING_V1\n")
            fields.forEach { key -> append(key).append('=').append(statement.getString(key)).append('\n') }
        }
        return text.toByteArray(StandardCharsets.UTF_8)
    }
}

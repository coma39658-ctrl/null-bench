package com.ezero.connect

import android.content.Context
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * Android client for the isolated call recipient gateway.
 * Device proof signatures are produced by the non-exportable Android Keystore key.
 */
internal object AndroidCallQueueClientV1 {
    private const val PREFS = "ezero_android_enrollment_state_v1"
    private const val KEY_INSTALLATION_ID = "server_installation_id"
    private const val MAX_RESPONSE_BYTES = 64 * 1024

    private fun installationId(context: Context): String {
        val value = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY_INSTALLATION_ID, null) ?: throw IllegalStateException("ANDROID_INSTALLATION_NOT_ENROLLED")
        require(value.matches(Regex("^[A-Za-z0-9_-]{32}$"))) { "ANDROID_INSTALLATION_ID_INVALID" }
        return value
    }

    private fun endpoint(path: String): URL {
        val base = BuildConfig.ANDROID_CALL_GATEWAY_ENDPOINT.trimEnd('/')
        require(base.matches(Regex("^https://[a-z0-9-]+\\.[a-z0-9-]+\\.workers\\.dev$"))) { "CALL_GATEWAY_NOT_CONFIGURED" }
        return URL(base + path)
    }

    private fun post(path: String, body: JSONObject): JSONObject {
        val bytes = body.toString().toByteArray(Charsets.UTF_8)
        require(bytes.size <= 16 * 1024) { "CALL_GATEWAY_REQUEST_TOO_LARGE" }
        val connection = (endpoint(path).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 5000
            readTimeout = 10000
            instanceFollowRedirects = false
            doOutput = true
            setRequestProperty("Content-Type", "application/json; charset=utf-8")
            setRequestProperty("Accept", "application/json")
            setRequestProperty("Cache-Control", "no-store")
            setFixedLengthStreamingMode(bytes.size)
        }
        try {
            connection.outputStream.use { it.write(bytes) }
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val response = stream?.use { input ->
                val output = java.io.ByteArrayOutputStream()
                val buffer = ByteArray(4096)
                while (true) {
                    val count = input.read(buffer)
                    if (count < 0) break
                    if (output.size() + count > MAX_RESPONSE_BYTES) throw IllegalStateException("CALL_GATEWAY_RESPONSE_TOO_LARGE")
                    output.write(buffer, 0, count)
                }
                output.toString(Charsets.UTF_8.name())
            } ?: ""
            require(status in 200..299) { "CALL_GATEWAY_HTTP_$status" }
            return JSONObject(response)
        } finally {
            connection.disconnect()
        }
    }

    private fun canonical(values: Map<String, Any>): ByteArray {
        val parts = values.keys.sorted().map { key ->
            val value = values.getValue(key)
            val encoded = when (value) {
                is String -> JSONObject.quote(value)
                is Number -> value.toString()
                is Boolean -> value.toString()
                else -> throw IllegalArgumentException("CALL_PROOF_VALUE_TYPE_INVALID")
            }
            JSONObject.quote(key) + ":" + encoded
        }
        return ("{" + parts.joinToString(",") + "}").toByteArray(Charsets.UTF_8)
    }

    private fun signature(bytes: ByteArray): String {
        val raw = AndroidEnrollmentKeyStore.signCanonicalBytesP1363(bytes)
        return Base64.encodeToString(raw, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
    }

    private fun wakeJson(wake: Map<String, String>): JSONObject {
        val required = setOf("wake_v", "call_id", "mode", "expires_at", "nonce", "server_sig")
        require(wake.keys == required) { "CALL_WAKE_FIELDS_INVALID" }
        return JSONObject().apply { required.forEach { put(it, wake.getValue(it)) } }
    }

    private fun approvedInstallationFingerprint(): String {
        val hex = AndroidEnrollmentKeyStore.getOrCreatePublicIdentity().fingerprint
        require(hex.matches(Regex("^[a-f0-9]{64}$"))) { "INSTALLATION_FINGERPRINT_INVALID" }
        return hex.uppercase().chunked(2).joinToString(":")
    }

    private fun callProof(
        path: String,
        callId: String,
        installationId: String,
        identityFingerprint: String,
        installationFingerprint: String,
        issuedAt: Long,
        nonce: String
    ): ByteArray = canonical(mapOf(
        "protocol" to "E-ZERO-OFFLINE-CALL-CLAIM-1",
        "method" to "POST",
        "path" to path,
        "callId" to callId,
        "installationId" to installationId,
        "recipientIdentityFingerprint" to identityFingerprint,
        "recipientInstallationFingerprint" to installationFingerprint,
        "issuedAt" to issuedAt,
        "nonce" to nonce
    ))

    fun actOnIncomingCall(context: Context, wake: Map<String, String>, accept: Boolean): JSONObject {
        val id = installationId(context)
        val wakeObject = wakeJson(wake)
        val callId = wake["call_id"] ?: throw IllegalArgumentException("CALL_ID_MISSING")
        val challenge = post("/v1/calls/challenge", JSONObject()
            .put("installationId", id).put("wake", wakeObject))
        require(challenge.optString("status") == "CHALLENGE" &&
            challenge.optString("callId") == callId &&
            challenge.optString("installationId") == id) { "CALL_CHALLENGE_INVALID" }
        val identityFp = challenge.getString("recipientIdentityFingerprint")
        val installationFp = challenge.getString("recipientInstallationFingerprint")
        require(installationFp == approvedInstallationFingerprint()) { "CALL_INSTALLATION_FINGERPRINT_MISMATCH" }
        val issuedAt = challenge.getLong("issuedAt")
        val nonce = challenge.getString("nonce")
        val path = if (accept) "/v1/claim" else "/v1/reject"
        val proof = signature(callProof(path, callId, id, identityFp, installationFp, issuedAt, nonce))
        val responsePath = if (accept) "/v1/calls/claim" else "/v1/calls/reject"
        val result = post(responsePath, JSONObject()
            .put("installationId", id)
            .put("wake", wakeObject)
            .put("issuedAt", issuedAt)
            .put("nonce", nonce)
            .put("signature", proof))
        val expected = if (accept) "CLAIMED" else "REJECTED"
        require(result.optString("status") == expected && result.optString("callId") == callId) {
            "CALL_ACTION_NOT_CONFIRMED"
        }
        return result
    }

    fun syncMissedCalls(context: Context): JSONArray {
        val id = installationId(context)
        val challenge = post("/v1/missed-calls/challenge", JSONObject().put("installationId", id))
        require(challenge.optString("status") == "CHALLENGE" &&
            challenge.optString("installationId") == id) { "MISSED_CALL_SYNC_CHALLENGE_INVALID" }
        val issuedAt = challenge.getLong("issuedAt")
        val nonce = challenge.getString("nonce")
        val proof = signature(canonical(mapOf(
            "protocol" to "E-ZERO-OFFLINE-CALL-SYNC-1",
            "method" to "POST",
            "path" to "/v1/missed-calls",
            "installationId" to id,
            "issuedAt" to issuedAt,
            "nonce" to nonce
        )))
        val result = post("/v1/missed-calls", JSONObject()
            .put("installationId", id).put("issuedAt", issuedAt)
            .put("nonce", nonce).put("signature", proof))
        require(result.optString("status") == "OK") { "MISSED_CALL_SYNC_NOT_CONFIRMED" }
        return result.optJSONArray("missedCalls") ?: JSONArray()
    }
}

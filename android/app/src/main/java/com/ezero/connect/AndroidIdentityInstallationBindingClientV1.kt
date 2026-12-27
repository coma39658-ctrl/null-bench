package com.ezero.connect

import android.util.Base64
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL

/** Native completion client. It sends only the statement and two P1363 signatures. */
internal class AndroidIdentityInstallationBindingClientV1(baseUrl: String) {
    private val endpoint: String

    init {
        val parsed = URL(baseUrl.trimEnd('/'))
        require(parsed.protocol == "https" && parsed.host.endsWith(".workers.dev") &&
            parsed.path.isEmpty() && parsed.query == null && parsed.ref == null &&
            parsed.userInfo == null) { "BINDING_ENDPOINT_NOT_ALLOWED" }
        endpoint = parsed.toString()
    }

    fun complete(approval: AndroidIdentityInstallationBindingQrV1.Approval): JSONObject {
        val installationSignature = Base64.encodeToString(
            AndroidEnrollmentKeyStore.signCanonicalBytesP1363(
                AndroidIdentityInstallationBindingQrV1.canonicalStatement(approval.statement)
            ),
            Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING
        )
        val body = JSONObject()
            .put("protocol", "EZERO-IDENTITY-INSTALLATION-BINDING-COMPLETE-1")
            .put("statement", approval.statement)
            .put("identitySignature", approval.identitySignature)
            .put("installationSignature", installationSignature)
        val bytes = body.toString().toByteArray(Charsets.UTF_8)
        require(bytes.size <= 16_384) { "BINDING_REQUEST_TOO_LARGE" }
        val connection = (URL(endpoint + "/v1/identity-installation-binding/complete")
            .openConnection() as HttpURLConnection).apply {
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
            val output = ByteArrayOutputStream()
            stream?.use { input ->
                val buffer = ByteArray(1024)
                while (true) {
                    val count = input.read(buffer)
                    if (count < 0) break
                    require(output.size() + count <= 4096) { "BINDING_RESPONSE_TOO_LARGE" }
                    output.write(buffer, 0, count)
                }
            }
            val parsed = try { JSONObject(output.toString("UTF-8")) }
                catch (_: Exception) { throw IllegalStateException("BINDING_RESPONSE_INVALID_JSON") }
            require(status in 200..299) {
                "BINDING_HTTP_$status:" + parsed.optString("error", "COMPLETION_FAILED")
            }
            require(parsed.optBoolean("ok", false) && parsed.optString("status") == "ACTIVE" &&
                parsed.optString("bindingId").matches(Regex("^[a-f0-9]{64}$"))) {
                "BINDING_COMPLETION_RECEIPT_INVALID"
            }
            return parsed
        } finally {
            connection.disconnect()
        }
    }
}

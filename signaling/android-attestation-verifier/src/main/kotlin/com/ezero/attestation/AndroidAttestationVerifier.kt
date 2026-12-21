package com.ezero.attestation

import com.android.keyattestation.verifier.AttestationApplicationId
import com.android.keyattestation.verifier.AttestationApplicationIdConstraint
import com.android.keyattestation.verifier.AttestationPackageInfo
import com.android.keyattestation.verifier.ConstraintConfig
import com.android.keyattestation.verifier.GoogleTrustAnchors
import com.android.keyattestation.verifier.SecurityLevel
import com.android.keyattestation.verifier.VerificationResult
import com.android.keyattestation.verifier.VerifiedBootState
import com.android.keyattestation.verifier.Verifier
import com.android.keyattestation.verifier.challengecheckers.ChallengeMatcher
import com.google.protobuf.ByteString
import java.io.ByteArrayInputStream
import java.math.BigInteger
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import java.time.Instant
import java.util.Base64

/**
 * Server-side policy verifier. Call only from a trusted server component after it has loaded
 * the outstanding, single-use challenge and exact package/certificate policy from server state.
 *
 * The caller must NOT copy these expected values from the untrusted request body.
 */
class AndroidAttestationVerifier(
    private val revokedSerials: () -> Set<String> = GoogleRevocationStatusSource(),
    private val now: () -> Instant = Instant::now,
) {
    data class Policy(
        val packageName: String,
        /** Lowercase or uppercase hexadecimal SHA-256 of the APK signing certificate. */
        val signingCertificateSha256: String,
        val minimumSecurityLevel: SecurityLevel = SecurityLevel.TRUSTED_ENVIRONMENT,
    )

    data class Request(
        /** Server-generated, single-use attestation challenge, Base64URL without padding. */
        val expectedChallengeBase64Url: String,
        /** Previously approved Android P-256 public key SPKI, Base64 standard encoding. */
        val expectedDeviceSpkiBase64: String,
        /** X.509 DER certificates from Android KeyStore getCertificateChain(), leaf first. */
        val certificateChainBase64: List<String>,
    )

    enum class Reason {
        MALFORMED_INPUT,
        CERTIFICATE_CHAIN_INVALID,
        CHALLENGE_MISMATCH,
        APPLICATION_ID_MISMATCH,
        DEVICE_KEY_MISMATCH,
        SECURITY_LEVEL_TOO_LOW,
        DEVICE_NOT_LOCKED_OR_BOOT_UNVERIFIED,
        REVOCATION_UNAVAILABLE_OR_REJECTED,
    }

    sealed interface Outcome {
        data class Accepted(
            val securityLevel: SecurityLevel,
            val verifiedBootState: VerifiedBootState,
        ) : Outcome
        data class Rejected(val reason: Reason) : Outcome
    }

    fun verify(request: Request, policy: Policy): Outcome {
        val challenge = decodeUrl(request.expectedChallengeBase64Url, 32, 128)
            ?: return Outcome.Rejected(Reason.MALFORMED_INPUT)
        val expectedSpki = decodeStandard(request.expectedDeviceSpkiBase64, 80, 256)
            ?: return Outcome.Rejected(Reason.MALFORMED_INPUT)
        if (!Regex("^[A-Za-z0-9_.]{3,160}$").matches(policy.packageName)) {
            return Outcome.Rejected(Reason.MALFORMED_INPUT)
        }
        val certDigest = decodeHexSha256(policy.signingCertificateSha256)
            ?: return Outcome.Rejected(Reason.MALFORMED_INPUT)
        if (request.certificateChainBase64.size !in 2..8) {
            return Outcome.Rejected(Reason.MALFORMED_INPUT)
        }

        val chainBytes = ArrayList<ByteArray>(request.certificateChainBase64.size)
        var total = 0
        for (encoded in request.certificateChainBase64) {
            val bytes = decodeStandard(encoded, 1, 16 * 1024)
                ?: return Outcome.Rejected(Reason.MALFORMED_INPUT)
            total += bytes.size
            if (total > 96 * 1024) return Outcome.Rejected(Reason.MALFORMED_INPUT)
            chainBytes += bytes
        }

        val chain = try {
            val factory = CertificateFactory.getInstance("X.509")
            chainBytes.map { bytes ->
                factory.generateCertificate(ByteArrayInputStream(bytes)) as X509Certificate
            }
        } catch (_: Exception) {
            return Outcome.Rejected(Reason.CERTIFICATE_CHAIN_INVALID)
        }

        val expectedAppId = AttestationApplicationId(
            setOf(AttestationPackageInfo(policy.packageName, BigInteger.ZERO)),
            setOf(ByteString.copyFrom(certDigest)),
        )
        val verifier = try {
            Verifier(
                GoogleTrustAnchors,
                revokedSerials,
                { now() },
                expectedAppId,
                ConstraintConfig(
                    attestationApplicationId = AttestationApplicationIdConstraint.STRICT,
                ),
            )
        } catch (_: Exception) {
            return Outcome.Rejected(Reason.REVOCATION_UNAVAILABLE_OR_REJECTED)
        }

        val result = try {
            verifier.verify(chain, ChallengeMatcher(challenge))
        } catch (_: Exception) {
            // Revocation fetch and all parsing/validation failures fail closed.
            return Outcome.Rejected(Reason.REVOCATION_UNAVAILABLE_OR_REJECTED)
        }

        if (result === VerificationResult.ChallengeMismatch) {
            return Outcome.Rejected(Reason.CHALLENGE_MISMATCH)
        }
        if (result !is VerificationResult.Success) {
            return Outcome.Rejected(
                if (result.toString().contains("Attestation application ID", ignoreCase = true)) {
                    Reason.APPLICATION_ID_MISMATCH
                } else {
                    Reason.CERTIFICATE_CHAIN_INVALID
                },
            )
        }
        if (!result.publicKey.encoded.contentEquals(expectedSpki)) {
            return Outcome.Rejected(Reason.DEVICE_KEY_MISMATCH)
        }
        if (!isAcceptedSecurityLevel(result.securityLevel, policy.minimumSecurityLevel)) {
            return Outcome.Rejected(Reason.SECURITY_LEVEL_TOO_LOW)
        }
        if (!isTrustedBoot(result.deviceLocked, result.verifiedBootState)) {
            return Outcome.Rejected(Reason.DEVICE_NOT_LOCKED_OR_BOOT_UNVERIFIED)
        }
        return Outcome.Accepted(result.securityLevel, result.verifiedBootState)
    }

    private fun decodeUrl(value: String, min: Int, max: Int): ByteArray? = try {
        if (value.isBlank() || value.length > max * 2) null
        else Base64.getUrlDecoder().decode(value).takeIf { it.size in min..max }
    } catch (_: Exception) { null }

    private fun decodeStandard(value: String, min: Int, max: Int): ByteArray? = try {
        if (value.isBlank() || value.length > max * 2) null
        else Base64.getDecoder().decode(value).takeIf { it.size in min..max }
    } catch (_: Exception) { null }

    private fun decodeHexSha256(value: String): ByteArray? = try {
        if (!Regex("^[A-Fa-f0-9]{64}$").matches(value)) null
        else value.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
    } catch (_: Exception) { null }
}

/** Isolated policy predicates keep negative security cases independently testable. */
internal fun isAcceptedSecurityLevel(
    actual: SecurityLevel,
    minimum: SecurityLevel,
): Boolean = actual != SecurityLevel.SOFTWARE && actual.value >= minimum.value

internal fun isTrustedBoot(
    deviceLocked: Boolean,
    verifiedBootState: VerifiedBootState,
): Boolean = deviceLocked && verifiedBootState == VerifiedBootState.VERIFIED

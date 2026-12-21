package com.ezero.attestation

import com.android.keyattestation.verifier.SecurityLevel
import com.android.keyattestation.verifier.VerifiedBootState
import java.io.File
import java.security.cert.CertificateFactory
import java.io.ByteArrayInputStream
import java.util.Base64
import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertFalse

class AndroidAttestationVerifierTest {
    private val verifier = AndroidAttestationVerifier(
        revokedSerials = { emptySet() },
        // The pinned Google fixture's leaf certificate is valid only from Nov 7–21, 2026.
        now = { Instant.parse("2026-11-10T00:00:00Z") },
    )

    @Test
    fun rejectsMalformedChallengeAndCertificateChain() {
        val result = verifier.verify(
            AndroidAttestationVerifier.Request("bad", "bad", listOf("bad")),
            AndroidAttestationVerifier.Policy("com.ezero.connect", "0".repeat(64)),
        )
        assertEquals(
            AndroidAttestationVerifier.Outcome.Rejected(AndroidAttestationVerifier.Reason.MALFORMED_INPUT),
            result,
        )
    }

    @Test
    fun rejectsWrongPackagePolicyAgainstRealGoogleTestFixture() {
        val fixture = fixture("testdata/frankel/sdk37/TEE_EC_2026.pem")
        val request = fixtureRequest(fixture)
        val result = verifier.verify(
            request,
            AndroidAttestationVerifier.Policy("com.ezero.not-the-attested-app", "103938ee4537e59e8ee792f654504fb8346fc6b346d0bbc4415fc339fcfc8ec1"),
        )
        assertIs<AndroidAttestationVerifier.Outcome.Rejected>(result)
    }

    @Test
    fun rejectsChallengeMismatchAgainstRealGoogleTestFixture() {
        val fixture = fixture("testdata/frankel/sdk37/TEE_EC_2026.pem")
        val request = fixtureRequest(fixture).copy(
            expectedChallengeBase64Url = Base64.getUrlEncoder().withoutPadding().encodeToString("wrong-server-challenge-value-32bytes".toByteArray()),
        )
        val result = verifier.verify(
            request,
            AndroidAttestationVerifier.Policy("com.google.android.attestation", "103938ee4537e59e8ee792f654504fb8346fc6b346d0bbc4415fc339fcfc8ec1"),
        )
        assertIs<AndroidAttestationVerifier.Outcome.Rejected>(result)
    }

    @Test
    fun rejectsRevokedAttestationCertificateSerial() {
        val fixture = fixture("testdata/frankel/sdk37/TEE_EC_2026.pem")
        val failClosed = AndroidAttestationVerifier(
            revokedSerials = { setOf(fixture.leafSerialHex) },
            now = { Instant.parse("2026-11-10T00:00:00Z") },
        )
        val result = failClosed.verify(
            fixtureRequest(fixture),
            AndroidAttestationVerifier.Policy(
                "com.google.android.attestation",
                "103938ee4537e59e8ee792f654504fb8346fc6b346d0bbc4415fc339fcfc8ec1",
            ),
        )
        assertIs<AndroidAttestationVerifier.Outcome.Rejected>(result)
    }

    @Test
    fun rejectsWrongSigningCertificateDigest() {
        val fixture = fixture("testdata/frankel/sdk37/TEE_EC_2026.pem")
        val result = verifier.verify(
            fixtureRequest(fixture),
            AndroidAttestationVerifier.Policy(
                "com.google.android.attestation",
                "0".repeat(64),
            ),
        )
        assertIs<AndroidAttestationVerifier.Outcome.Rejected>(result)
    }

    @Test
    fun rejectsUnlockedDeviceEvenWhenBootStateIsVerified() {
        assertFalse(isTrustedBoot(false, VerifiedBootState.VERIFIED))
    }

    @Test
    fun rejectsUnverifiedBootEvenWhenDeviceIsLocked() {
        assertFalse(isTrustedBoot(true, VerifiedBootState.UNVERIFIED))
    }

    @Test
    fun rejectsSoftwareSecurityLevel() {
        assertFalse(isAcceptedSecurityLevel(SecurityLevel.SOFTWARE, SecurityLevel.TRUSTED_ENVIRONMENT))
    }

    @Test
    fun acceptsTrustedLockedTeeFixtureWhenAllExpectedBindingsMatch() {
        val fixture = fixture("testdata/frankel/sdk37/TEE_EC_2026.pem")
        val request = fixtureRequest(fixture)
        val result = verifier.verify(
            request,
            AndroidAttestationVerifier.Policy(
                "com.google.android.attestation",
                "103938ee4537e59e8ee792f654504fb8346fc6b346d0bbc4415fc339fcfc8ec1",
                SecurityLevel.TRUSTED_ENVIRONMENT,
            ),
        )
        assertIs<AndroidAttestationVerifier.Outcome.Accepted>(result)
    }


    @Test
    fun rejectsWhenRevocationStatusCannotBeObtained() {
        val fixture = fixture("testdata/frankel/sdk37/TEE_EC_2026.pem")
        val failClosed = AndroidAttestationVerifier(
            revokedSerials = { throw IllegalStateException("revocation source unavailable") },
            now = { Instant.parse("2026-11-10T00:00:00Z") },
        )
        val result = failClosed.verify(
            fixtureRequest(fixture),
            AndroidAttestationVerifier.Policy(
                "com.google.android.attestation",
                "103938ee4537e59e8ee792f654504fb8346fc6b346d0bbc4415fc339fcfc8ec1",
            ),
        )
        assertEquals(
            AndroidAttestationVerifier.Outcome.Rejected(
                AndroidAttestationVerifier.Reason.REVOCATION_UNAVAILABLE_OR_REJECTED,
            ),
            result,
        )
    }

    @Test
    fun rejectsWhenAttestedPublicKeyDoesNotMatchApprovedDeviceKey() {
        val fixture = fixture("testdata/frankel/sdk37/TEE_EC_2026.pem")
        val wrongSpki = Base64.getEncoder().encodeToString(ByteArray(91) { 7 })
        val result = verifier.verify(
            fixtureRequest(fixture).copy(expectedDeviceSpkiBase64 = wrongSpki),
            AndroidAttestationVerifier.Policy(
                "com.google.android.attestation",
                "103938ee4537e59e8ee792f654504fb8346fc6b346d0bbc4415fc339fcfc8ec1",
            ),
        )
        assertEquals(
            AndroidAttestationVerifier.Outcome.Rejected(
                AndroidAttestationVerifier.Reason.DEVICE_KEY_MISMATCH,
            ),
            result,
        )
    }

    private data class Fixture(val chain: List<ByteArray>, val leafSpki: ByteArray, val leafSerialHex: String)

    private fun fixture(path: String): Fixture {
        val pem = File("../vendor/android-keyattestation/$path").readText()
        val certs = Regex("-----BEGIN CERTIFICATE-----([\\s\\S]*?)-----END CERTIFICATE-----")
            .findAll(pem)
            .map { Base64.getMimeDecoder().decode(it.groupValues[1]) }
            .toList()
        require(certs.size >= 2)
        val factory = CertificateFactory.getInstance("X.509")
        val leaf = factory.generateCertificate(ByteArrayInputStream(certs.first())) as java.security.cert.X509Certificate
        return Fixture(certs, leaf.publicKey.encoded, leaf.serialNumber.toString(16))
    }

    private fun fixtureRequest(fixture: Fixture): AndroidAttestationVerifier.Request =
        AndroidAttestationVerifier.Request(
            expectedChallengeBase64Url = "MTQ2YWFmMTYtNzgxNC00ZTQ0LWFjZGItZTVkNjUyYTdiNjAy",
            expectedDeviceSpkiBase64 = Base64.getEncoder().encodeToString(fixture.leafSpki),
            certificateChainBase64 = fixture.chain.map { Base64.getEncoder().encodeToString(it) },
        )
}

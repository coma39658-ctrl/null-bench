package com.ezero.attestation

/**
 * This module is a verifier library, not a public HTTP service. It deliberately has no
 * unauthenticated network listener or environment-driven trust policy.
 */
fun main() {
    System.err.println("E-ZERO Android Attestation Verifier is a server-side library; invoke it from a trusted server adapter.")
    kotlin.system.exitProcess(2)
}

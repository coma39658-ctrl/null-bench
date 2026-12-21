plugins {
    kotlin("jvm") version "2.2.0"
    application
}

dependencies {
    implementation("com.android.keyattestation:keyattestation:0.1-SNAPSHOT")

    testImplementation(kotlin("test-junit5"))
    testRuntimeOnly("org.junit.jupiter:junit-jupiter-engine:5.10.2")
}

kotlin {
    jvmToolchain(21)
}

application {
    mainClass.set("com.ezero.attestation.VerifierMainKt")
}

tasks.test {
    useJUnitPlatform()
}

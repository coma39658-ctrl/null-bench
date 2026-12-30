# E-ZERO Secure Connect URL and App Portability Plan

Status: STAGING DESIGN ONLY / NOT IMPLEMENTED / NOT DEPLOYED.
Date: 2026-12-30

## Goal

Keep E-ZERO Secure Connect available from the existing central E-ZERO website while making it independently addressable and ready for a future Android Google Play release. Preserve the existing a05 page, saved friends, QR, call flow, Root identity, and all other central-site modules until a replacement passes its gates.

## Current verified starting point

- Current public project site: https://coma39658-ctrl.github.io/null-bench/
- Current Secure Connect page route: /null-bench/ezero_trusted_friends_staging_20261106.html
- Current HTML links to ./secure-connect-staging.webmanifest.
- The current manifest uses relative id, start_url, and scope (./), so its install identity and navigation scope are tied to the current page directory.
- The Android package identified by the staging gate is com.ezero.connect.
- The existing browser Root identity is origin-scoped and its signer checks the canonical origin https://coma39658-ctrl.github.io. Changing host/origin is therefore a security migration, not a simple URL rename.
- The existing Pages release workflow is manual and requires scripts/build_ezero_public_pages_release_20261217.py; that script was not found on main during this audit. No Pages release is authorized by this plan.

## URL strategy

### Phase A — preserve the current trusted origin

Keep the existing canonical origin and working page URL unchanged while the locked-screen and Answer-to-a05 work is completed.

Proposed clean route for a future public entry point, subject to build and route tests:

https://coma39658-ctrl.github.io/null-bench/secure-connect/

This route would be a friendly entry point within the existing GitHub Pages project site. The central home page can link to it. It does not require a new domain and does not change the browser origin. It is not yet created or published.

Do not change the current manifest id/scope or Root signer origin as part of this phase.

### Phase B — independent website hosting

A genuinely separate host requires a domain controlled by the project owner, for example a future connect subdomain of an owned domain. No owned custom domain has been confirmed in this audit, so no real hostname is selected or invented here.

Before changing origin:
1. Verify domain ownership and HTTPS.
2. Define the canonical Secure Connect origin and exact redirect/canonical URL behavior.
3. Audit every Origin allowlist, Content-Security-Policy connect-src, Worker PUBLIC_ORIGIN, CORS rule, invite origin, OAuth/Firebase configuration, manifest scope, and API endpoint.
4. Design a Root identity migration using the already-authorized Root identity and independently verified fingerprint. Never create a replacement Root merely to make a new host work.
5. Verify saved-friend identity continuity and existing call authorization across the origin transition.
6. Keep the old origin available during a tested migration and rollback window.

No redirects, DNS, CORS, Worker, Root, or production changes are included now.

### Phase C — Google Play Store Android app

The Android app can be published as a native Android application using the existing package identity com.ezero.connect, subject to Play Console ownership, signing, policy, privacy, and release requirements. A custom website domain is not itself a prerequisite for publishing a native APK/AAB.

For verified Android App Links between a future website and the Android app:
- host /.well-known/assetlinks.json at the chosen HTTPS host root;
- bind the exact package name and production signing-certificate SHA-256 fingerprint;
- verify the association from Android before advertising links as verified.
- Keep the native app API/backend origins explicit and independent of website page paths.

Do not claim verified App Links until the association file and Android verification have both passed. A GitHub Pages project subpath alone does not provide a separate host-root association file for that project path.

## Required separation of concerns

- Central website: home page, navigation, and links to E-ZERO modules.
- Secure Connect web app: independently addressable UI and static assets, with its own manifest and release artifact.
- Android app: native package com.ezero.connect, sharing the approved backend contracts but not depending on the central home page being open.
- Backend services: explicit API origins and authorization contracts; never infer authority from a page URL.
- Root trust: origin changes require an approved migration ceremony; do not silently move or recreate Root identity.

## Acceptance gates before any public URL change

1. Source inventory proves all Secure Connect assets and their relative paths.
2. Automated build creates both central-site navigation and the standalone Secure Connect artifact from the same reviewed source.
3. Tests verify base paths, manifest id/start_url/scope, CSP, canonical URLs, and no accidental references to preview Workers.
4. Existing a05 QR, friend/block, and foreground WebRTC regression tests pass unchanged.
5. The locked-screen Android FCM and Answer handoff gates pass separately.
6. Real two-phone tests prove native ringtone, Answer/Reject, and media handoff.
7. A separate Root/origin migration review passes before any host change.
8. Rollback to the current known-good URL is demonstrated.

## Explicit non-actions

This document does not create a domain, change DNS, change GitHub Pages settings, modify HTML/manifest/Android code, alter Worker bindings or secrets, deploy, merge PR #352, publish an APK/AAB, migrate Root identity, or delete the existing website/page.

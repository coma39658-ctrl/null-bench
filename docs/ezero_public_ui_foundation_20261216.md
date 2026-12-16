# E-ZERO Public UI Foundation — 2026-12-16

## Scope
This branch contains the Public home prototype, a read-only saved-friend renderer, and an explicit Public QR onboarding flow. It does not replace the verified Preview page, connect to any Worker, or change call, ringtone, microphone permission, WebRTC, device identity, or Preview friend storage.

## UX rules
- Saved friends first; audio and video entries remain disabled until a separate Public call stack is audited.
- Add-friend opens a separate panel; it does not start camera access.
- Camera permission is requested only after the user presses Scan QR. The scanner requests video only, never audio.
- A full permanent `EZERO2` code can also be pasted when camera scanning is unsupported or unavailable.
- QR signature and SHA-256 fingerprint are verified before the name/save fields become eligible.
- The user enters a local display name and explicitly presses Save.
- Chat, voice notes, call history, profile editing, update controls, and experimental diagnostics stay outside the first screen.
- No automatic camera/microphone permission prompts.
- Short, plain-language status messages; no technical identifiers on the normal user path.
- Urdu RTL first; later language support must use real translated labels and correctly switch document direction.
- Mobile-first, large touch targets, visible keyboard focus, semantic headings, accessible live status, and reduced-motion support.

## Public QR onboarding
- Module: `js/ezero_public_qr_friend_onboarding_20261216.js`.
- Accepts only a complete permanent `EZERO2.<SPKI>.<SHA-256>.<proof>` token. It rejects temporary `EZERO1` tokens and bare fingerprints.
- Recomputes SHA-256 from SPKI and verifies the P-256 ECDSA proof using the canonical identity origin `https://coma39658-ctrl.github.io`, matching the existing permanent QR protocol.
- Saves only `name`, `fp`, and public `spki` in the current Public browser's localStorage, under the existing friend-list key. The private key is never imported, created, or stored by this flow.
- Enforces a 50-friend cap, rejects duplicates and malformed existing storage, and reads back the saved entry before announcing success.
- No delete/edit controls, no upload, no fetch, no Worker, no call, no inbox permission, no STUN, and no access to IndexedDB/device identity.
- The friend renderer independently recomputes SHA-256 from every stored SPKI before displaying a friend; it never writes or repairs storage.

## Origin isolation
Browser storage is Origin-isolated. Existing Preview/Render friends and identity are not visible to GitHub Pages; the Public list begins empty and requires adding friends again with the permanent QR. This flow does not delete or modify Preview friends or device identity.

## Safety boundary
Call buttons remain disabled. This QR flow only adds a local contact after cryptographic verification and explicit naming consent. It does not establish the real-world identity of the person holding the phone. Do not wire calls or deploy until Public signaling, identity lifecycle, CSP, exact Pages Origin, and physical two-phone tests are independently audited.

## Validation required
1. Run isolated contract CI and evidence registry CI.
2. Review QR scanning and manual paste on supported mobile browsers; camera fallback must remain available.
3. Verify a real permanent QR from two distinct devices on Public origin, including wrong signature, altered fingerprint, duplicate and storage-full cases.
4. Confirm the new Public list is isolated from Preview storage.
5. Keep call controls disabled until Public signaling and identity are independently audited, then perform a new two-phone call test.
6. Keep Public Worker separate from Preview/PR261 namespaces and validate the exact GitHub Pages Origin.

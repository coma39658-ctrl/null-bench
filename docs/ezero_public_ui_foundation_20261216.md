# E-ZERO Public UI Foundation — 2026-12-16

## Scope
This branch contains a Public home prototype and a strictly read-only saved-friend renderer. It does not replace the verified Preview page, connect to any Worker, or change call, ringtone, microphone permission, WebRTC, device identity, or friend-storage data.

## UX rules
- One primary task per screen; saved friends first.
- Only two prominent communication choices: audio and video.
- Add-friend/QR is a separate, clearly named action and remains disabled until its own Public flow exists.
- Chat, voice notes, call history, profile editing, update controls, and experimental diagnostics stay outside the first screen.
- No automatic camera/microphone permission prompts.
- Short, plain-language status messages; no technical identifiers on the normal user path.
- Urdu RTL first; later language support must use real translated labels and correctly switch document direction.
- Mobile-first, large touch targets, visible keyboard focus, semantic headings, accessible live status, and reduced-motion support.
- Empty states explain the next action without implying that a friend or connection already exists.

## Read-only friend rendering
- The local module `js/ezero_public_saved_friends_readonly_20261216.js` reads only `ezero_secure_connect_staging_fingerprints_v0_1` from the current Public browser Origin.
- It validates a maximum of 50 records, unique 64-character lowercase SHA-256 fingerprints, bounded names, and optional SPKI format.
- It renders names and only the first 10 fingerprint characters using `textContent`; malformed data is not repaired or rewritten.
- It has no storage writes/deletes, IndexedDB access, device-identity calls, network requests, call controls, media access, or friend-removal controls.
- Browser storage is Origin-isolated. Existing Preview/Render friends and identity are not visible to GitHub Pages; the Public list will initially be empty and requires a separate future QR onboarding flow.

## Safety boundary
The call and QR controls remain disabled. This module is display-only and does not implement saving, editing, deleting, identity management, calls, or signaling. Do not wire it into production until a separate review verifies Public Origin isolation, its own Worker/configuration, CSP, translations, and regression coverage.

## Next validation
1. Run the isolated contract test and CI.
2. Review visual hierarchy on narrow Android screens and larger screens.
3. Add real English and Arabic translations before enabling language switching.
4. Design and audit a Public-only QR onboarding and friend-save flow; do not transfer Preview browser storage.
5. Wire call buttons only after Public signaling and identity are independently audited, then run a new two-phone physical test.
6. Keep Public Worker separate from Preview/PR261 namespaces and validate the exact GitHub Pages Origin.

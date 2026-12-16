# E-ZERO Public UI Foundation — 2026-12-16

## Scope
This branch adds a presentation-only Public home prototype. It does not replace the verified Preview page, does not connect to any Worker, and does not change call, ringtone, microphone permission, WebRTC, identity, or friend-storage code.

## UX rules
- One primary task per screen; saved friends first.
- Only two prominent communication choices: audio and video.
- Add-friend/QR is a separate, clearly named action.
- Chat, voice notes, call history, profile editing, update controls, and experimental diagnostics stay outside the first screen.
- No automatic camera/microphone permission prompts.
- Short, plain-language status messages; no technical identifiers on the normal user path.
- Urdu RTL first; later language support must use real translated labels and correctly switch document direction.
- Mobile-first, large touch targets, visible keyboard focus, semantic headings, accessible live status, and reduced-motion support.
- Empty states explain the next action without implying that a friend or connection already exists.

## Safety boundary
The prototype intentionally has disabled controls and an explicit “design only” notice. It contains no scripts, external URLs, API calls, Worker endpoints, identity resets, or call implementation. Do not wire it into production until a separate review verifies Public Origin isolation, its own Worker/configuration, CSP, translations, and regression coverage.

## Next validation
1. Review the visual hierarchy on narrow Android screens and larger screens.
2. Add real English and Arabic translations before enabling language switching.
3. Integrate saved-friend rendering only after verifying storage and identity isolation.
4. Wire call buttons only to the already verified call path, then run the two-phone physical test.
5. Keep Public Worker separate from Preview/PR261 namespaces and validate the exact GitHub Pages Origin.

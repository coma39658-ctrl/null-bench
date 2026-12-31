# E-ZERO Public Secure Connect — Product & UX Vision (STAGING)

Status: **DESIGN BASELINE / STAGING ONLY**  
Publication status: **NOT PUBLISHED**  
Implementation status: **SPECIFICATION ONLY; individual capabilities must be independently implemented and verified**.

## Product principle

**Advanced technology inside; simple experience outside.**

E-ZERO should feel modern, trustworthy, AI-enabled, accessible, and calm—not crowded with buttons, repeated permission prompts, or technical jargon. The public experience is mobile-first and responsive, with clear Urdu RTL and English LTR support and a structure that can grow as future modules are built.

## Non-negotiable preservation boundary

- Preserve the proven a05 baseline and its current live route and design.
- Do not replace, overwrite, or casually refactor the a05 page, its CSS/JS, QR flow, saved-friend behavior, or working foreground audio/video call path.
- Build the public experience as a separate route/package. Integrate a05 capabilities through a reviewed, explicit boundary only after compatibility tests.
- No merge, deployment, DNS/origin change, Play Store release, production setting change, or destructive cleanup is authorized by this document.
- Do not change STUN/TURN configuration as part of this design work.
- Do not describe CI/browser rendering as proof of real device, WebRTC, push delivery, or locked-screen call behavior.

## Public information architecture

1. **Home / Start** — concise explanation of what E-ZERO does, one primary “Start” action, and a small number of secondary links.
2. **Secure Connect** — verified/saved friends, QR-based friend invitation/add flow, friend identity/status information, and clear call/chat actions.
3. **Chat** — private messaging capability only when the messaging implementation and security contract are verified. Until then, show a clearly marked planned/coming-soon state; do not fake a working chat.
4. **Audio & Video Calls** — preserve the a05 consent-based WebRTC path. Request microphone/camera permission only when needed and after the user's action/acceptance. Clearly distinguish foreground calling from locked-screen incoming-call support.
5. **AI Assistant** — simple natural-language help, onboarding, feature guidance, and troubleshooting. Show only capabilities actually connected and tested; never imply the AI can access or perform actions it cannot.
6. **Privacy & Security** — plain-language privacy notice, permissions explanation, identity/trust model, block/unblock controls, data handling and safety guidance.
7. **Help & Accessibility** — short onboarding, FAQs, support/contact route when available, keyboard/screen-reader accessibility, readable contrast, scalable text, reduced-motion support, and low-bandwidth resilience.
8. **Future Feature Space** — consistent reserved cards/slots for future E-ZERO modules (including a TV/media area if that is what the owner intends). Future modules remain visibly “Coming Soon” or “In development” until implemented, reviewed, and tested. Do not expose inactive controls as if they work.

## Secure Connect functional requirements

- QR codes must be treated as invitation/bootstrap material, not as proof of identity by themselves. Show clear confirmation of the friend being added and preserve the existing a05 verified-friend flow.
- Preserve the existing trusted-friend and saved-contact behavior; do not silently create duplicate identities or weaken existing trust checks.
- Keep Block and Unblock explicit, understandable, persistent according to the approved security contract, and scoped to the intended friend.
- Keep Delete distinct from Block. Deleting a local contact must not silently remove security records or affect unrelated contacts.
- Do not expose reusable invite links, private room identifiers, guest tokens, SDP/ICE data, signing keys, or other internal call secrets in the public UI.
- Validate origins and signed/one-time call authorization on the server side; never trust client-supplied relationship identifiers as authority.
- Request camera, microphone, notification, and other permissions only at the point they are needed, with a short explanation. Never repeatedly prompt without a meaningful user action.
- Provide clear states for pending, connected, unavailable, blocked, failed, and missed calls; do not mislabel delivery as ringing or ringing as a connected call.
- Locked-screen incoming call with native ringtone, Answer/Reject, cancellation/expiry, offline queue and missed-call recovery remains a separate implementation and physical-device verification milestone. Target ring duration and signed FCM policy must follow the approved Android contract; no claim of completion before phone tests.

## AI-era experience

- AI should reduce steps: explain the next useful action, answer questions, help with onboarding, and provide understandable troubleshooting.
- Keep AI assistance optional and unobtrusive; the core calling/contact experience must remain usable without AI.
- Clearly disclose when a response is AI-generated where appropriate.
- Do not send private messages, QR payloads, contact details, call secrets, or sensitive data to an AI service unless an explicit, reviewed privacy/security design authorizes it.
- Never make unsupported claims such as “fully secure,” “end-to-end encrypted,” “always rings,” or “works offline.” Use precise, verified descriptions.

## Visual and interaction direction

- Premium, contemporary visual language with restrained color, strong typography, generous spacing, and clear hierarchy.
- Mobile-first layouts; large accessible touch targets; minimal navigation; one obvious primary action per screen.
- Avoid button overload, nested menus, unnecessary animations, and repeated permission dialogs.
- Urdu RTL and English LTR layouts must be tested independently; support Arabic where the product's language resources are ready.
- Use consistent cards and icons for future modules, but make inactive modules non-interactive or clearly disabled.
- Keep loading, empty, offline, error, success, and permission-denied states designed—not just the ideal screen.

## Release and evidence gates

For every capability, record status as **PLANNED / IMPLEMENTED / SOURCE-VERIFIED / CI-PASS / BROWSER-PASS / DEVICE-PASS / PUBLICLY-DEPLOYED**. These are distinct evidence levels and must not be conflated.

Before public release:
- Compare the new public route against the a05 baseline and confirm the existing a05 route remains unchanged.
- Run asset, route, responsive, RTL/LTR, accessibility, privacy, and security checks.
- Verify every visible action has a real implemented behavior or is explicitly marked as planned.
- Test QR add/save, friend list, Block/Unblock, chat (if implemented), audio/video calling, and error/recovery flows on supported physical devices.
- Verify Android locked-screen ringing and Answer/Reject on physical devices separately; CI alone is insufficient.
- Review privacy/legal requirements for intended public markets, including applicable Saudi PDPL obligations.
- Obtain explicit owner approval before merge, deployment, or publication.

## Current baseline and scope

- Existing a05 reference: `https://ezero-connect-clean-preview-20261120.onrender.com/ezero_trusted_friends_staging_20261106.html`
- a05 baseline SHA: `a05c500531893b5f1b1d94ba4a81d397d0a29742`
- Proposed candidate route from the portability plan: `https://coma39658-ctrl.github.io/null-bench/secure-connect/`
- The proposed candidate route is not live or published merely because this specification exists.
- This document records the product direction; it does not assert that chat, AI, TV/media, push, or locked-screen calling has already been implemented.

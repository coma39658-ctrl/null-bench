# E-ZERO Origin Compatibility Design V1

Status: **DRAFT DESIGN ONLY. No code, deployment, Worker setting, secret, relationship, or device change.**

## Goal

Resolve the known mismatch between the a05 page origin and the exact-origin checks in the browser signaling Worker, pending-call gateway, and Friendship Registry, without weakening the existing a05 trust boundary or breaking foreground calling.

This document is an architecture gate. It is not authorization to deploy an adapter or change any live configuration.

## Confirmed source constraints

1. The browser signaling Worker compares the WebSocket request `Origin` to `env.PUBLIC_ORIGIN`.
2. The pending-call gateway requires the request Origin and the signed invite payload Origin to equal its configured `PUBLIC_ORIGIN`.
3. The Friendship Registry requires the request Origin to equal its configured `PUBLIC_ORIGIN`, and call authorization binds the signed invite Origin and the stored relationship transcript Origin to that same value.
4. The current configuration uses `https://coma39658-ctrl.github.io` for these source-level `PUBLIC_ORIGIN` values.
5. The known Render preview page has a different browser Origin. Merely adding a CORS response header or changing one Worker variable cannot satisfy all three checks.
6. The current relationship record is derived from its signed transcript. Silently changing its Origin would invalidate the existing binding and is prohibited.

These are source/config findings only. They do not establish the live deployed Worker values or current stored relationship data.

## Non-negotiable safety properties

- Preserve the current GitHub Pages Origin, existing WebSocket route, current saved-friend relationships, a05 baseline, and foreground call path.
- No wildcard Origin, suffix matching, Origin forwarded in an untrusted client header, caller-supplied expected Origin, or broad CORS allowlist.
- Never rewrite a signed invite's Origin or relationship ID after signing.
- Never change an existing relationship transcript, fingerprint, identity key, QR record, block state, or saved-friend record as a side effect.
- Do not put room IDs, guest tokens, SDP, ICE, reusable invite URLs, or private signing material in FCM.
- No STUN/TURN changes, new WebRTC engine, or alternate identity store.
- Fail closed whenever Origin, relationship authorization, signature, or mapping proof is absent or ambiguous.

## Candidate A — use the already configured canonical Origin

**Preferred first investigation; not yet verified.**

If the exact a05 staging HTML and its required scripts can be served at the already configured canonical GitHub Pages Origin, and the existing page parser accepts that exact path, use that canonical URL for staging tests. This avoids introducing an Origin alias and keeps the existing relationship transcript's Origin unchanged.

Before considering this viable, read-only verification must establish all of the following:

- The published GitHub Pages URL serves the exact approved a05 HTML bytes (or a reviewed equivalent) and expected JavaScript assets.
- The exact pathname and query/fragment behavior pass the existing a05 invite parser.
- The page's current signaling endpoint and all required API endpoints are the intended staging services.
- The current foreground WebSocket and saved-friend call flow remain unchanged.
- No redirect changes the effective Origin or path.
- The actual published page is not assumed equivalent merely because the repository contains a file with the same name.

If any condition fails, do not silently copy or deploy the page. Record the precise failure and evaluate Candidate B.

## Candidate B — independently enrolled Origin-scoped relationship

Use only if the a05 page must remain on a different Origin and Candidate A is not viable.

The safe conceptual model is a **separate Origin-scoped relationship enrollment**, not an Origin header adapter:

1. Both friends explicitly consent to a new staging relationship for the exact new HTTPS Origin.
2. Each participant completes the existing mutual signed-handshake process with the new Origin included in the signed transcript.
3. The Registry creates a distinct relationship ID derived from that new transcript.
4. Call invites are signed for that exact Origin and the new relationship ID.
5. The Gateway and Registry authorize only that exact pair: relationship ID + participant fingerprints + Origin.
6. Revoke/Block state must be checked consistently with the existing friend-pair security policy before any call is authorized.
7. The old relationship remains untouched and continues to authorize only its original Origin.

This is additive enrollment and requires a separately reviewed data model and user-consent UX. It must not silently clone, migrate, or auto-activate existing relationships. It must not make the client the authority for choosing an Origin.

### Required isolation

- Separate relationship ID and transcript for the new Origin.
- Server-side validation of both participants' signatures and exact Origin.
- Explicit revocation and replay protection.
- No fallback from an unknown Origin to the old relationship.
- No automatic fallback from failed new-Origin authorization to unauthenticated foreground signaling.
- No cross-Origin reuse of a signed invite.
- A failed or partially completed enrollment must not affect the old relationship.

## Rejected shortcuts

| Shortcut | Decision | Reason |
|---|---|---|
| Add Render to CORS only | REJECT | Does not satisfy Registry transcript and signed-invite Origin checks. |
| Change only Gateway `PUBLIC_ORIGIN` | REJECT | Registry and WebSocket checks remain inconsistent. |
| Change shared `PUBLIC_ORIGIN` everywhere in place | REJECT | Could break existing GitHub Pages foreground calling and old transcript bindings. |
| Trust `X-Forwarded-Origin` or a client-supplied Origin field | REJECT | Client-controlled Origin assertion is not an authorization proof. |
| Rewrite invite Origin or relationship ID in the adapter | REJECT | Breaks the caller's signature and trust binding. |
| Reuse old relationship ID with a new Origin | REJECT | Relationship ID is derived from the signed transcript. |
| Wildcard CORS / accept any HTTPS Origin | REJECT | Broadens the attack surface and does not establish mutual consent. |

## Required read-only checks before choosing a candidate

1. Fetch the exact published GitHub Pages a05 URL and compare its HTML/JS assets with the reviewed a05 source commit.
2. Verify the exact effective Origin and pathname after redirects.
3. Inspect the page's configured Worker/API endpoints without printing secrets.
4. Confirm whether the active saved-friend relationship transcript Origin is GitHub Pages or another value through an authorized read-only Registry diagnostic; do not expose public keys or private data in logs.
5. Inspect deployed Worker configuration and service bindings read-only; do not change them.
6. Verify the existing foreground WebSocket health and call contract using non-destructive synthetic tests only.

If those checks cannot be performed or the live data is unavailable, mark the result **UNKNOWN_NOT_PROVEN**, not PASS.

## Acceptance tests for any later implementation

- Existing canonical-Origin WebSocket succeeds exactly as before.
- Wrong Origin is rejected at the WebSocket, pending-call Gateway, and Registry.
- A signed invite for Origin A is rejected at Origin B.
- A relationship enrolled for Origin A cannot authorize Origin B.
- A new Origin relationship requires both participants' fresh signed consent.
- Old relationship ID, transcript, block state, and friend records remain byte-for-byte unchanged.
- Revocation and Block deny calls on the new Origin as required by the authoritative friend-pair policy.
- Duplicate call IDs/nonces and duplicate enrollment requests are safely rejected or handled idempotently.
- No invite capability appears in FCM, logs, analytics, persistent Android preferences, or notification extras.
- Existing a05 foreground calling and two-phone WebRTC remain physically verified after any implementation.

## Decision gate

**Current decision: NO IMPLEMENTATION YET.**

Investigate Candidate A first because it may preserve the existing Origin and relationship without changing the trust model. Candidate B is a separate, consent-gated relationship enrollment project, not a quick CORS fix.

No Kotlin handoff implementation should proceed until one candidate is verified end-to-end at source/config level and the exact deployed Origin/Registry compatibility is established. Even then, Android lock-screen ringtone and Answer-to-WebRTC require separate physical two-phone verification.

## Evidence boundary

- Source facts above: source-level review only.
- GitHub Actions checks: validate the files/tests actually run; not proof of live Cloudflare configuration.
- Cloudflare dashboard values and active Registry records: **UNKNOWN_NOT_PROVEN** until read-only inspected.
- Physical Android locked-screen ringing and WebRTC: **UNKNOWN_NOT_PROVEN** until observed on two devices.

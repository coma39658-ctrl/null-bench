# E-ZERO Origin-Scoped Friend-Pair Coordinator — Implementation Contract V1

Status: **STAGING DESIGN ONLY / NOT IMPLEMENTED / NOT DEPLOYED**
Parent: PR #354, protocol `E-ZERO-ORIGIN-SCOPED-RELATIONSHIP-1`.
This is a design-only artifact. It does not authorize runtime changes, merge, deployment, secret changes, or edits to frozen a05.

## 1. Non-negotiable invariants

1. Existing a05 relationship, saved-friend entry, Origin, QR payloads, keys, Block/Unblock records, and foreground WebRTC remain unchanged.
2. New Origin relationship uses a distinct protocol, relationship ID, replay namespace, and Registry record. Never reuse old relationship IDs, room IDs, invites, guest tokens, QR payloads, SDP, ICE, or FCM capabilities.
3. Both participants independently sign the exact same server-issued canonical transcript. One signature or client assertion cannot activate it.
4. Signing uses each participant's existing non-exportable key on the source-Origin page. Target Origin is bound in the signed transcript; no key export or cross-Origin IndexedDB access is assumed.
5. Origins are exact canonical HTTPS entries in a server-side allowlist. No wildcard CORS, forwarded Origin, Origin rewriting, suffix matching, or shared `PUBLIC_ORIGIN` mutation.
6. Pair-wide Block is authoritative across all Origin relationships for that pair. Missing, stale, contradictory, unverified, or unavailable pair state denies authorization.
7. This is additive. Existing call authorization is not silently routed through the new protocol until a separate reviewed integration change.
8. Source/CI success is not evidence of live Registry state, real-device consent, Android ringing, or WebRTC operation.

## 2. Stable Friend-Pair identity

- Resolve exactly two participants only from an active, server-verified source relationship. Never trust a client-supplied pair.
- Re-verify each fingerprint against its public key in that authoritative relationship.
- Sort canonical uppercase colon-delimited SHA-256 fingerprints bytewise.
- Compute:
  `pairId = SHA256(UTF8("E-ZERO-FRIEND-PAIR-COORDINATOR-V1\n" + fpA + "\n" + fpB))`
- Store both sorted fingerprints and re-check membership on every operation. Hash equality alone is not membership proof.
- Different keys mean a different pair. Key rotation/identity migration requires a separately consented protocol; never silently alias pairs.

## 3. Coordinator ownership and serialization

Use one Durable Object per full lowercase-hex `pairId`. It is the serialization point for pair enrollment, pair Block state, idempotency, and Origin relationship references.

All mutations for a pair execute inside that object's serialized critical section and use storage transactions when multiple keys change atomically. Do not assume transactions span multiple Durable Objects. Per-Origin relationship objects are subordinate records; coordinator state is authoritative.

Logical record (not a migration): `schemaVersion`, `pairId`, sorted `participants[{fingerprint,publicKeySpki}]`, `status=ACTIVE|REVOKED`, `blockState=CLEAR|BLOCKED`, signed `blockEvents` with sequence/digest/signer/time, `originRelationships[{origin,relationshipId,status,transcriptHash,timestamps}]`, bounded `challenges`, bounded `idempotency`, `updatedAt`. Exact storage layout, limits, retention, and compaction require separate review and tests.

## 4. Proposed API boundary (not existing routes)

Public exact-Origin routes:
- `POST /v1/origin-relationships/challenge`
- `POST /v1/origin-relationships/consent`
- `POST /v1/origin-relationships/finalize`

Each request requires exact source `Origin`, allowlisted target Origin, strict content type, bounded body, exact JSON keys, canonical transcript hash, expiry/replay validation, and participant resolution from the active source relationship.

The server creates an unpredictable challenge and canonical transcript binding protocol, pair ID, sorted participants, source and target Origins, source relationship ID, deterministic new relationship ID derivation, challenge ID, nonce, timestamps, and purpose.

Consent accepts one signature per participant over identical canonical bytes. Verify against the public key in the authoritative source relationship. Reject duplicate/unknown signers, key substitution, hash mismatch, altered Origins, expired challenge, or changed source relationship.

Finalize requires both distinct valid signatures and a clear pair Block state. Re-read source relationship and pair state immediately before activation. Exact retries are idempotent; changed content under the same idempotency key conflicts.

Private service-binding routes (not public):
- `POST /internal/v1/pairs/resolve`
- `POST /internal/v1/pairs/block-state`
- `POST /internal/v1/pairs/relationship-authorize`

Private routes require a dedicated internal secret, no browser Origin header, exact schemas, bounded payloads, and constant-time secret comparison. They must not be exposed through `workers.dev` or public routing. This contract creates or specifies no secret values.

## 5. Two-phase activation (no cross-DO transaction assumption)

1. In the pair coordinator, validate signatures, challenge expiry, allowlist, active source relationship, and clear Block state. Persist immutable `FINALIZE_INTENT` with transcript hash and deterministic new relationship ID.
2. Derive the new ID from domain-separated canonical transcript; it must differ from source relationship ID.
3. Call the target relationship object with idempotent `create-if-absent`. It independently validates the complete transcript and both signatures; it must not trust a coordinator boolean.
4. Existing target object is acceptable only if every immutable field and proof matches exactly; otherwise conflict and fail closed.
5. In one coordinator storage transaction, mark target relationship ACTIVE and record exact returned ID/hash; complete intent.
6. Until step 5, public resolution and call authorization treat target relationship as inactive.
7. Recovery replays only the same immutable intent. Never infer consent or create a replacement.
8. If subordinate object creation succeeds but coordinator commit fails, the object remains unreachable/inactive through the coordinator view until the exact intent is safely completed.

Serialize challenge, consent, finalize, revoke, and Block/Unblock for the pair. Test finalize racing with Block/revoke, duplicate finalize, restart, and failure after each step.

## 6. Pair-wide Block and Unblock

- A valid Block from either participant immediately changes pair state to BLOCKED at the coordinator serialization boundary and denies new calls/enrollment across all Origin relationships.
- Block is keyed by pair ID, never only by Origin or relationship ID.
- Unblock requires two fresh distinct signatures over one canonical event bound to pair ID, current Block sequence, nonce, and expiry.
- One participant cannot clear a Block. Replay, stale sequence, conflicting state, or incomplete proofs leave it BLOCKED.
- Pair-state read failure, missing coordinator, invalid proof, or coordinator outage denies calls and enrollment.
- Block/Unblock never deletes or recreates saved friends, QR, keys, relationships, or other friends.
- Existing local Block state is not silently imported or cleared. Before enabling a pair, an explicit mutually authenticated reconciliation must establish authoritative initial state. Disagreement or unverifiable old state means deny the new path pending review.
- Complete pair-wide enforcement cannot be claimed until every applicable call authorizer consults this coordinator fail-closed. Call-path inventory and integration are a separate reviewed change.

## 7. Revocation, clocks, replay

- Either participant may revoke only the selected new Origin relationship using a signed Origin-bound statement. Pair Block remains a separate operation.
- Revoking source relationship prevents new challenges from it. Existing separately consented relationships are not silently deleted; if authority cannot be verified, deny.
- Challenge lifetime maximum 120 seconds. Signature freshness/skew maximum 30 seconds unless a later version explicitly changes it; these clocks are separate.
- Server time is authoritative; timestamps are safe integer milliseconds.
- Replay/idempotency records survive challenge lifetime plus skew and retry window. Bounded-store exhaustion fails closed.

## 8. Exact Origin allowlist

Canonical Origin is exactly `https://<host>`: no path, query, fragment, userinfo, explicit port, trailing slash, whitespace, backslash, trailing dot, IP literal, or non-HTTPS scheme. Require raw input equal canonical serialization and exact equality to a configured allowlist entry. Never infer trust from suffix, subdomain, Referer, forwarded headers, or client `expectedOrigin`.

Request Origin is checked as source Origin; target Origin is independently checked against transcript and allowlist. Existing `PUBLIC_ORIGIN` stays unchanged. New allowlist config is isolated and requires explicit review and rollback plan before runtime work.

## 9. Required test matrix

**Identity:** participant order yields same pair ID; changed key yields different ID; unknown/revoked source, substituted SPKI, malformed fingerprints, and client-selected pair are rejected.

**Consent:** exactly two distinct signatures over identical canonical bytes; reject one/duplicate signer, wrong key, altered field/Origin/source relationship, expired/future challenge, replay nonce, and noncanonical input. Exact retry returns same result; changed digest conflicts.

**Concurrency/recovery:** simultaneous finalize creates one record; finalize-vs-Block and finalize-vs-revoke obey serialization; duplicate consent/finalize deterministic; crash after intent, subordinate creation, and before coordinator commit recovers only same intent; transaction failure never exposes partial activation; capacity exhaustion/outage fail closed.

**Block/calls:** Block from either side denies both directions/all target Origins; one-sided/stale/replayed/conflicting unblock denies; only two valid signatures clear exact current sequence; enumerate every call authorizer before claiming enforcement; unrelated pairs unchanged.

**Origin/isolation:** exact allowlisted Origin only; reject HTTP, wildcard, sibling/suffix-confusion, explicit port, path/query/fragment, userinfo, trailing slash, IP, whitespace, and forwarded-Origin spoof. Verify no old IDs, QR, invite, room, guest token, keys, SDP, ICE, or FCM state is copied.

## 10. Rollout gates

1. Review coordinator ownership, storage/retention, Block reconciliation, and complete call-authorizer inventory.
2. Implement pure pair-ID/transcript/Origin helpers with fixed vectors only.
3. Build a local Durable Object harness for serialization, transactions, and crash points.
4. Implement isolated staging coordinator behind private bindings only; do not alter existing Registry routes or shared `PUBLIC_ORIGIN`.
5. Add read-only diagnostics exposing only pair status, protocol version, and opaque relationship references—not keys, signatures, invites, tokens, or secrets.
6. Review exact diffs/permissions and CI; request separate explicit approval before any staging deployment.
7. Before enabling a pair, obtain both participants' consent and reconcile prior Block state. Missing proof means deny.
8. Integrate each call authorizer only in a separate reviewed change; coordinator outage must deny.
9. Verify two real devices on each approved Origin, including identity, consent, Block/Unblock, and existing a05 foreground WebRTC. CI is not phone proof.

## 11. Out of scope

No changes to existing Registry runtime, Worker routes, Durable Object schema, Android, HTML, QR, FCM, call delivery, WebRTC/SDP/ICE, STUN, Render, Cloudflare deployment, Firebase, GitHub secrets, or production configuration. No merge/deployment, automatic migration, key export, Origin rewrite, wildcard CORS, relationship ID reuse, or destructive cleanup.

**Acceptance boundary:** design contract only. Runtime work waits for section 10 review. Label evidence separately: source, CI, deployed service, physical devices.

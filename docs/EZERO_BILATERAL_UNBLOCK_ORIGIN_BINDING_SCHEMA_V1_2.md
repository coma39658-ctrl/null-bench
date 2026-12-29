# E-ZERO Bilateral Unblock Origin-Binding Schema Clarification V1.2

Status: **PROPOSED DOCUMENTATION ONLY / NOT IMPLEMENTED / NOT DEPLOYED**
Applies to PR #362 together with PR #364 V1.1. This file resolves the conflicting Unblock Origin fields only. It does not authorize runtime work, merge, deployment, or changes to existing E-ZERO components.

## 1. Normative precedence

For the new-protocol `UNBLOCK` statement only, this clarification supersedes the single-`sourceOrigin` and single-`sourceRelationshipId` fields in §5 of PR #362. The V1.1 requirement for two participant-source entries and a separate coordination Origin is normative.

The PR #362 `BLOCK` statement remains unchanged: it has one actor, one `sourceOrigin`, and one `sourceRelationshipId`.

## 2. Exact Unblock statement fields

The canonical Unblock statement has exactly these fields; no extras or omissions:

| Field | Type / rule |
|---|---|
| `protocol` | Exact string `E-ZERO-FRIEND-PAIR-ACCESS-1` |
| `version` | Integer `1` |
| `purpose` | Exact string `UNBLOCK` |
| `pairId` | Lowercase 64-character hex; independently recomputed by server |
| `participantSources` | Array of exactly two entries, sorted by ascending canonical fingerprint ASCII bytes |
| `coordinationOrigin` | One exact canonical HTTPS Origin, independently allowlisted; used only for challenge/consent relay |
| `expectedStateVersion` | Exact current Pair Coordinator state version |
| `blockedEventDigest` | Lowercase SHA-256 hex digest of the current accepted Block event |
| `nonce` | 32 lowercase hex characters, unique for pair + purpose + challenge |
| `issuedAt` | Server-assigned safe integer Unix milliseconds |
| `expiresAt` | Server-assigned safe integer Unix milliseconds; after issuedAt and no more than 120,000 ms later |

Each `participantSources` entry has exactly:

| Field | Type / rule |
|---|---|
| `fingerprint` | Exact authoritative participant fingerprint; entries distinct and sorted |
| `sourceOrigin` | That participant's exact canonical HTTPS source Origin; separately allowlisted |
| `sourceRelationshipId` | Active server-resolved relationship ID for that participant at their source Origin |

The two participant fingerprints must be exactly the authoritative pair membership. The server resolves both relationship IDs and SPKIs from Registry records; client-supplied values are selectors only and never proof of membership or key ownership. Both relationships must be ACTIVE, unrevoked, and bound to the same pair at challenge issuance and again at commit.

There is deliberately no top-level `sourceOrigin`, `sourceRelationshipId`, or `participantFingerprints` field in the Unblock statement. The participant set is derived from the two `participantSources[].fingerprint` values. This avoids duplicate representations that could disagree.

## 3. Origin checks and proof submission

- The challenge/consent relay request uses `coordinationOrigin`, which must be an exact separately allowlisted Origin.
- Each participant receives the exact same immutable canonical statement bytes at their own source-Origin page.
- Participant A's signature is created on A's `sourceOrigin`; participant B's signature is created on B's `sourceOrigin`.
- When a proof is submitted, the authenticated HTTP `Origin` must exactly equal the `sourceOrigin` belonging to that proof's `signerFingerprint` in `participantSources`.
- The relay Origin never substitutes for a participant source Origin.
- Each signature verifies against the Registry-held SPKI for the corresponding authoritative participant.
- No wildcard CORS, Origin forwarding, rewriting, shared `PUBLIC_ORIGIN` change, or cross-Origin IndexedDB access is allowed.

The proof set has exactly two entries, sorted by `signerFingerprint`, each with exactly `signerFingerprint` and `signature`. There must be one and only one valid proof for each participant. Both signatures cover the exact same canonical statement bytes and digest.

## 4. Commit invariants

Inside the single Pair Durable Object serialization boundary and storage transaction, re-read and require:
1. Pair state remains BLOCKED.
2. `stateVersion` equals `expectedStateVersion`.
3. Current Block digest equals `blockedEventDigest`.
4. Both source relationships remain ACTIVE and unrevoked.
5. Both participant fingerprints, source Origins, relationship IDs, and Registry-held SPKIs are unchanged from challenge resolution.
6. Both signatures are valid, distinct, and within the same 30,000 ms freshness window.
7. The challenge nonce is unused and the challenge is unexpired.

Any mismatch fails closed and requires a new challenge and two new signatures. A source relationship change cannot be silently rebound into an in-flight Unblock.

## 5. Required vector cases

Before runtime work, fixed vectors must cover:
- canonical statement bytes with two distinct participantSources and one coordinationOrigin;
- swapped participantSources rejected or canonicalized before challenge issuance (the signed bytes must already be sorted);
- missing/extra/duplicate participant source entry;
- same Origin for both participants where policy forbids it, unallowlisted coordination Origin, and wrong proof-submission Origin;
- relationship ID or SPKI change between challenge and commit;
- one signature, duplicate signer, unknown signer, wrong-key signature, or signatures over different bytes;
- Block digest/state-version race and freshness/expiry boundaries.

## 6. Safety boundary

This is a documentation-only clarification. No runtime, Worker, Durable Object, Android, a05, QR, FCM, WebRTC, STUN, Render, Cloudflare deployment, CORS, `PUBLIC_ORIGIN`, secrets, or production settings are changed. Keep the related PRs Draft and unmerged. This file is not evidence of implementation, CI crypto validation, deployed behavior, or physical-device behavior.

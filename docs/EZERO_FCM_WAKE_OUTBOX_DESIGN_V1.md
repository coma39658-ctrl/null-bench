# E-ZERO FCM Wake Outbox Design V1

Status: design-only, test-only branch. Not implemented, deployed, or phone-verified.

## 1. Problem and invariant

The Queue DO durably admits one signed call invite before the private Coordinator sends an opaque signed FCM wake. If provider submission fails after Queue admission, the invite remains pending but no durable dispatch intent currently guarantees another wake attempt. Conversely, an exact retry after a successful dispatch must not create a duplicate wake.

The outbox must preserve these invariants:

- Queue admission and creation of the dispatch intent are one atomic Durable Object transaction.
- A retry for the same callId, nonce, and canonical signed-invite digest reuses the same dispatch record; it never extends expiresAt or creates a second pending call.
- A changed payload for the same callId or nonce is rejected.
- FCM carries only the opaque signed wake hint; it never carries the invite, room ID, guest token, SDP, ICE, or reusable invite URL.
- Provider acceptance is recorded as provider submission only; it is not device-delivery or ringing proof.
- Cancellation, claim, reject, expiry, and Block must suppress future wake attempts. A sender already in flight must re-check authoritative state before submitting where possible; delivery races remain explicitly bounded and must be tested.
- Retry attempts stop at the signed invite's original expiresAt. No retry may refresh or extend call TTL.

## 2. Durable dispatch record

Proposed per-call record, stored beside the Queue replay fence:

- callId, nonce, payloadDigest, installationId
- expiresAt copied exactly from the verified invite
- dispatchState: PENDING, LEASED, SUBMITTED, STOPPED, EXHAUSTED, QUARANTINED
- attemptCount, nextAttemptAt, leaseUntil
- lastProviderResultClass, updatedAt, stateVersion

No FCM token or private key is copied into the outbox. Resolve the currently enrolled installation/token through the existing protected enrollment resolver at dispatch time. The signed wake is freshly signed per attempt using the existing sender contract and original call identity/expiry.

## 3. State transitions

1. Queue create validates the signed call and replay fences.
2. In one transaction, create/update the pending call, paired replay fences, and a single outbox record in PENDING. Exact retry returns dispatchRequired=false and references the existing record; it does not create a new intent.
3. A dispatcher claims due work with a bounded lease and monotonic attempt count in a transaction.
4. Before sending, dispatcher revalidates that the Queue call is still pending, unexpired, and not blocked/cancelled/rejected/claimed. Pair-wide Block checks are a prerequisite and are not implemented by this design.
5. Submit the opaque signed wake to FCM.
6. On provider acceptance, transition to SUBMITTED with provider message reference/class and timestamp. Do not label this delivered or ringing.
7. On transient provider failure, return to PENDING with bounded exponential backoff and jitter, capped by expiresAt; on permanent invalid-token/auth/config failure, transition to QUARANTINED or EXHAUSTED according to a reviewed error taxonomy.
8. On cancel, claim, reject, expiry, or authoritative Block, atomically transition to STOPPED and prevent future dispatch claims.
9. A lease timeout permits recovery after a worker crash. A repeated send after an ambiguous network timeout may produce a duplicate provider submission; exactly-once delivery cannot be promised unless FCM offers a suitable idempotency primitive. The design must state this residual risk and rely on bounded retries plus client-side callId/nonce deduplication.

## 4. Required safeguards

- Never retry beyond original expiresAt; use a single fixed expiry across all attempts.
- Bounded attempts, maximum retry window, capped backoff, and jitter; exact numerical policy must be measured and reviewed before implementation.
- No retry on malformed payload, invalid signature, unauthorized Origin, revoked installation, permanent provider rejection, or Block.
- Re-resolve enrollment and verify installation binding before each attempt; do not persist raw FCM tokens in Queue storage.
- Use per-call transaction/lease ownership and monotonic stateVersion to prevent two dispatchers from concurrently claiming the same attempt.
- Keep dispatch state separate from replay fences; replay fences cannot be evicted while live.
- Store minimal provider metadata only; redact tokens, signed payloads, and secrets from logs.
- Queue/Registry availability failure is fail-closed for new dispatch; never bypass authorization.
- Cancellation/Block races require tests for dispatch-before-cancel, cancel-before-claim, lease-expiry, provider-timeout ambiguity, and stale worker completion.
- The existing Coordinator dispatchRequired=false guard remains necessary for exact retry but is not a substitute for an outbox.

## 5. Local test matrix before any staging integration

- Atomic Queue + outbox creation; injected transaction failure leaves neither partial record.
- Exact retries return the same intent without extending expiry or incrementing attempts.
- Changed digest, callId collision, nonce collision, and corrupt paired records fail closed.
- Two concurrent dispatchers produce one active lease.
- Worker crash before provider request, during provider request, and after provider acceptance but before state commit.
- Lease expiry and reconstruction resume only eligible work.
- Transient failure retries with bounded backoff; permanent failure quarantines.
- Original expiry boundary stops retries exactly at/after expiry.
- Cancel/claim/reject/expiry/Block prevent new dispatch claims; stale lease completion cannot overwrite STOPPED.
- Provider accepted is never represented as device delivered, ringtone audible, or call answered.
- Per-call isolation: failure or capacity exhaustion for one call does not alter unrelated call records.

## 6. Integration gates and exclusions

Before runtime implementation, separately review the Gateway and Coordinator response contracts, Pair Coordinator/Block enforcement at Gateway, Coordinator, Queue Claim, and final Answer, 30-second versus 120-second lifecycle mismatch, replay retention/capacity sizing, and the Android signed wake verifier/key provisioning contract.

This document does not change runtime code, Worker routes, Durable Object bindings or migrations, FCM configuration, secrets, CORS, PUBLIC_ORIGIN, deployment, Render, Android, a05, QR, WebRTC, STUN, or existing friendships. It does not claim FCM delivery, locked-screen ringing, or physical-phone behavior.

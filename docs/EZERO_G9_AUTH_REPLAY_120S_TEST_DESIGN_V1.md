# E-ZERO G9 Authorization, Replay and 120-Second Lifecycle Test Design V1

Status: DOCUMENTATION ONLY / TEST DESIGN / NOT IMPLEMENTED / NOT DEPLOYED
Related: G9 read-only audit; PR #353 120-second lifecycle; PR #360 isolated Queue DO harness; PR #369 Pair Coordinator local harness design; G3-G8 gates.
Safety boundary: preserve frozen a05, existing saved-friend relationships, QR, identity keys, foreground WebRTC, STUN and current production routing. No runtime code or production configuration is changed by this document.

## 1. Decision and scope

G9 test design is ready for a separate, isolated local test implementation. It is not authorization to change runtime code, merge, deploy, provision secrets, alter Cloudflare bindings, or modify Render.

The selected product target remains a maximum 120-second signed incoming-call lifetime, because the locked-screen ringtone requirement is up to 120 seconds. This target is not yet end-to-end implemented: the inspected Registry and browser saved-call client still enforce 30 seconds, while PR #353's Gateway, private Coordinator and Queue branch enforce 120 seconds.

The test suite must first make this mismatch visible as a failing compatibility test. Only after a separately reviewed runtime change updates every required validator may the complete 120-second suite be expected to pass.

G9 has four test boundaries:
1. Signed invite lifetime consistency from browser/client through Registry, Gateway, Coordinator and Queue.
2. Exact idempotent duplicate Registry authorization for the same callId + nonce + signed-invite digest.
3. Replay resistance and retention under concurrency, high volume, restart/eviction and capacity pressure.
4. Separation of call lifetime, claim challenge lifetime, device-proof nonce retention and cancellation-proof freshness.

Pair-wide Block enforcement at Queue Claim and final Answer is tracked as a G5/G6 integration gate and must be represented as an explicit dependency/failing integration test, not falsely claimed as delivered by G9.

## 2. Test-only architecture

Create a nested isolated test harness under `tests/cloudflare-do-harness/` or a separately named G9 test-only directory after checking the current harness layout. Reuse the pinned Cloudflare Vitest/workerd approach from PR #360 where compatible.

Required properties:
- Pin direct and transitive dependencies and commit the lockfile.
- Use real local Cloudflare Durable Object runtime and actual production DO classes/helpers imported without copying their logic into test mocks.
- Use isolated test-only Wrangler configuration and namespaces. No production service bindings, secrets, deployments, or production data.
- Mock only external service boundaries (FCM provider, enrollment lookup, and HTTP transport) with deterministic fixtures; do not mock Durable Object storage, transaction serialization, alarms, or the Registry/Queue authorization logic under test.
- Use deterministic clock control and barriers for races. Record exact injected time at each boundary.
- Keep test fixture keys synthetic and fixed. Never use production private keys, FCM credentials, installation tokens or real invite capabilities.
- Tests must assert observable status, persisted DO state, alarm state, replay ledger state and call count, not source strings alone.
- A test-only failure must not change or gate the frozen a05 production service.

The test harness must identify exactly which production helper/class each test imports. If a source module cannot be imported without starting production Worker routing, extract only pure validation helpers in a separately reviewed later runtime change; do not fork duplicate implementations into tests and call them production proof.

## 3. Normative timing model to test

The signed invite has one absolute `issuedAt` and `expiresAt` pair. Its total lifetime must be at most 120,000 ms. All stages compare against the same signed values; no stage may silently mint a new expiry or extend the invite.

| Clock | Target | Meaning |
|---|---:|---|
| Signed call invite lifetime | 120,000 ms maximum | Total caller-authorized incoming-call window |
| Allowed caller clock lead | Existing explicit 5,000 ms rule | Do not widen without separate review |
| Queue claim challenge | Existing maximum 60,000 ms, capped by invite expiry | Recipient proof challenge, not a call extension |
| Cancellation proof freshness | 30,000 ms | Separate cancellation anti-replay clock; retain independently |
| Android ringtone service | Up to remaining invite lifetime, maximum 120,000 ms | Must stop at server-signed expiry and local terminal action |
| Device proof nonce retention | At least its accepted proof/replay window | Separate from invite lifetime; never use it to extend the call |

Boundary vectors must cover 29,999 / 30,000 / 30,001 ms and 119,999 / 120,000 / 120,001 ms. The intended rule is:
- Any valid positive lifetime up to and including 120,000 ms may be accepted by every call-invite validator once the 120-second contract is implemented.
- 120,001 ms must be rejected by every call-invite validator.
- At exact expiry, the call is expired; a claim, answer or wake must not revive it.
- The test must expose the current 30-second Registry/client mismatch before any runtime fix.
- Cancellation proof freshness remains independently 30 seconds; 30,001 ms is rejected even when the call invite still has time remaining.

## 4. Registry authorization and exact retry tests

Use the actual Friendship Registry relationship Durable Object and a real isolated DO storage runtime.

Required cases:
- First valid invite authorization writes one replay record and returns `idempotent:false`.
- Exact same callId, nonce and canonical signed-invite digest returns `idempotent:true` without adding another record.
- Same callId with a different nonce is rejected.
- Same nonce with a different callId is rejected.
- Same callId + nonce with changed signed bytes/digest is rejected.
- Changed relationship, caller, recipient, mode, Origin, expiry, or signing key is rejected.
- A byte-identical retry after a simulated downstream transient failure returns the documented idempotent result.
- A retry after invite expiry is denied even if an old replay record remains.
- Concurrent exact retries produce one logical authorization record and deterministic idempotent responses.
- Concurrent conflicting requests reusing callId or nonce produce at most one winner; all others are rejected.
- Reconstructing/evicting the Registry DO does not lose durable replay protection.
- Missing, corrupt or unreadable replay state fails closed; it never silently treats the call as unused.
- Relationship DO namespace isolation prevents one relationship's call/replay record from affecting another relationship.

The Gateway and private Coordinator must each revalidate the signed invite at their own trust boundary. A caller-provided `authorized:true` flag or unverified authorization receipt must never bypass Registry verification.

## 5. Gateway → Coordinator → Queue idempotency tests

Use actual Gateway/Coordinator request validation and actual Queue DO. External enrollment/FCM calls may be deterministic fakes.

Required cases:
- Gateway authorizes, then Coordinator performs the exact Registry retry; the request is idempotent and creates exactly one Queue record.
- Coordinator retries after a response-loss simulation; it must not create a second Queue record or a second logically distinct call.
- Enrollment lookup fails before Queue creation: no pending record is created; exact retry may succeed after dependency recovery.
- Queue create fails before commit: no false success is returned.
- Queue commits but the response is lost: retry discovers the same logical call and returns a deterministic idempotent outcome, not a conflicting duplicate or silent overwrite.
- FCM provider failure after Queue commit: Queue state remains pending until signed expiry/cancel; response clearly distinguishes queued-but-wake-failed from delivered. Provider acceptance is never reported as device delivery.
- Repeated wake dispatch uses the same call identity and cannot extend `expiresAt`.
- Caller Cancel racing with Coordinator retry or FCM dispatch leaves one terminal outcome and does not resurrect the call.
- Recipient Busy remains enforced for a live pending call.
- Expired pending calls become MISSED exactly once; repeated alarm delivery and DO reconstruction do not duplicate missed-call records.
- A second recipient installation or changed installation binding cannot claim the original pending call.

## 6. Replay ledger capacity and retention tests

Current Registry `usedCalls`, Queue `createdCalls`, Queue `deviceProofNonces`, and browser in-memory duplicate tracking have different purposes. Tests must keep them separate.

For each server-side ledger:
- Insert 255, 256, 257, 512 and a load exceeding the maximum expected accepted rate during the full retention window.
- Keep all test records unexpired while applying capacity pressure.
- Attempt replay of the earliest still-unexpired record after each insertion boundary.
- Assert the replay remains rejected; no unexpired replay fence may be silently evicted.
- Expire selected records, compact only expired records, then verify all still-live replay fences remain.
- Verify capacity exhaustion fails closed for new authorizations rather than evicting unexpired records.
- Verify deterministic cleanup after expiry, alarm retry and DO reconstruction.
- Verify exact idempotent retry remains possible only for the identical tuple/digest while within its accepted window.
- Verify changed bytes with the same identifiers remain rejected.
- Verify the ledger's storage key includes the correct security scope and cannot collide across relationship/installation/pair namespaces.
- Verify corruption, missing index, partial write or failed transaction denies new authorization until safely recovered.

Do not choose a larger arbitrary array as the fix. The implementation design must specify a durable indexed/partitioned representation or a proven maximum event-rate and storage capacity with explicit fail-closed admission. Any retention duration and compaction policy must be justified against maximum invite lifetime, retry behavior, clock skew and replay threat model.

Browser Set behavior is only a UI duplicate-suppression test: page reload and Set overflow must not weaken server-side replay guarantees. Browser memory must not be cited as authoritative security evidence.

## 7. Cancellation and terminal-state tests

- Cancellation proof at 29,999 ms and 30,000 ms follows the explicit 30-second policy; 30,001 ms is rejected.
- Cancellation never changes signed invite expiry or extends the 120-second ring window.
- Caller Cancel, recipient Reject, Answer/Claim, expiry and missed-call transition are idempotent and mutually consistent.
- Once terminal, a pending call cannot be recreated by replaying the same callId/nonce.
- Cancel arriving before Queue creation is handled by an explicit documented race protocol; it must not leave a late-arriving pending call ringing.
- Expiry and cancel alarms racing result in one terminal state.
- Answer after expiry is rejected even if a stale notification remains visible.
- Offline missed-call sync after reconnect reports the terminal state without reopening the call.

## 8. Pair Block integration dependency tests

These tests are not proof that G9 itself implements Pair Coordinator. They are required integration gates for safe end-to-end call admission:

- Block after initial Gateway authorization but before private Coordinator admission denies the new call.
- Block after Queue insertion but before Claim denies Claim.
- Block after Claim but before final Answer denies Answer.
- Pair Coordinator unavailable, corrupt, stale, unreconciled or unknown at any required boundary fails closed.
- Unblock cannot race with an older Block or stale authorization to restore permission.
- Unrelated Pair state remains unchanged.
- The final Answer must perform a fresh server-authoritative Pair check; Android installation signature alone is insufficient.

Until the actual Pair Coordinator runtime and these boundary checks exist, mark these tests BLOCKED/NOT IMPLEMENTED. Do not substitute Registry relationship authorization for Pair-wide Block.

## 9. Evidence and release gates

Evidence labels:
- SOURCE: exact source helper/DO implementation inspected.
- LOCAL DO: actual workerd/Cloudflare DO runtime, durable storage, concurrency and reconstruction.
- CI: reproducible workflow run on the exact commit.
- STAGING WORKER: deployed staging endpoints and config verified read-only.
- PHYSICAL DEVICE: actual Android screen locked/off, default ringtone audible through speaker, Answer/Reject/cancel/expiry and WebRTC media verified.

Passing local DO tests is not staging or physical-device proof. Passing CI is not proof of FCM delivery, audible ringing or WebRTC.

Release sequence:
1. IMPLEMENT NOW (test-only): add isolated G9 harness, pinned lockfile, deterministic vectors and actual Registry/Queue DO tests; keep all changes outside production runtime.
2. DEFER: runtime 120-second alignment until the test suite proves all boundaries and a separate narrow code review identifies every required validator.
3. DEFER: replay-ledger schema/capacity implementation until storage, retention, atomicity, migration and recovery are specified and tested.
4. DEFER: Pair Coordinator checks at Gateway, private Coordinator, Queue Claim and final Answer until G3/G4/G7/G8 and Pair runtime gates close.
5. REJECT: silently dropping unexpired replay records, bypassing Registry with caller flags, broad CORS/PUBLIC_ORIGIN changes, new WebRTC engine, STUN changes, QR reset, or claiming physical call success from source/CI.

## 10. Explicit non-actions

This is a test design only. It does not create test code, alter production modules, change Worker routes or DO bindings, create namespaces, add secrets, modify CORS or `PUBLIC_ORIGIN`, deploy Cloudflare/Render, merge PRs, modify Android/a05/QR/WebRTC/STUN, change existing friendships, or alter Block records.

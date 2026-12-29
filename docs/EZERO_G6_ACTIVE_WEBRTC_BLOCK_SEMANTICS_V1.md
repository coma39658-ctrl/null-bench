# E-ZERO G6 Active WebRTC Call Block Semantics — Safety Decision V1

Status: **DOCUMENTATION ONLY / PROPOSED SEMANTICS / NOT IMPLEMENTED / NOT DEPLOYED**
Related: PR #361 G6 gap; PR #369 local DO harness design; PR #373 sticky Block reconciliation; PR #357 lifecycle race matrix.

## 1. Decision required

The existing Pair-wide Block contract protects enrollment and new-call authorization. It does not currently define what happens when a WebRTC session is already established. Existing source does not establish a server-authoritative active-session registry or a verified Block-to-active-WebRTC teardown path.

This document proposes the following user-visible semantics without claiming they exist today.

## 2. Normative behavior proposal

### 2.1 Block commit

When a valid Block event is durably committed by the authoritative Pair Coordinator:

1. The pair enters BLOCKED at a new monotonic state version/digest.
2. New call admission, private Coordinator admission, Queue Claim and final Answer must deny.
3. The Block commit must not be rolled back by retries, stale authorization, old invites, delayed FCM or an older Unblock proof.
4. The Block operation must trigger active-call termination handling for every known active session belonging to that pair.
5. A later bilateral Unblock may permit new calls only; it must never revive an old WebRTC session or old invite.

### 2.2 Endpoint that initiated Block

The endpoint that successfully initiates Block must immediately, locally and fail-closed:

- stop local microphone/camera tracks;
- close its active RTCPeerConnection and associated data/signaling channels;
- clear the active call UI and prevent automatic reconnect/rejoin;
- retain the Block state and reject any stale invite/session event.

This local action must not wait for FCM, remote acknowledgement or network availability. If the local device cannot confirm teardown, UI must not claim that the active call was safely ended.

### 2.3 Remote endpoint

The other endpoint must terminate the active session after receiving an authenticated, replay-protected Block event or equivalent authoritative signaling message. It must stop media tracks, close RTCPeerConnection/channels and reject stale reconnect attempts.

**Offline limitation:** if the remote device is disconnected or the peer-to-peer media path remains alive without an available revocation channel, immediate remote termination cannot be guaranteed by a server-side Block record alone. The system must not display or promise “both phones disconnected immediately” without an acknowledgement or verified transport teardown. On reconnect, the remote endpoint must fetch authoritative pair state before allowing media or reconnect.

### 2.4 Existing session vs queued call

- PENDING / unclaimed invite: cancel or deny; never claim after Block.
- CLAIMED but not final Answer: deny final Answer; invalidate the claim/invite.
- ESTABLISHED WebRTC session: invoke the separate active-session termination procedure above.
- ENDED session: never resume from old invite, room token or cached UI state.
- Unblock: permits only newly authorized calls; it does not restore a previous session.

## 3. What source currently proves

| Capability | Source evidence | Status |
|---|---|---|
| Relationship-scoped new-call authorization | Registry `/v1/authorize-call` and relationship DO | VERIFIED in inspected source |
| Pair-wide Block at Gateway/Coordinator | No Pair Coordinator check in inspected path | NOT PRESENT |
| Pair-wide Block at Queue Claim | No Pair Coordinator lookup in Queue Claim | NOT PRESENT |
| Final Answer server-side pair check | Not established | UNKNOWN_NOT_PROVEN |
| Active WebRTC session registry | Not identified in inspected source | UNKNOWN_NOT_PROVEN |
| Block event closes local microphone/camera/RTCPeerConnection | No verified integration identified | UNKNOWN_NOT_PROVEN |
| Remote authenticated Block delivery and teardown | No verified integration identified | UNKNOWN_NOT_PROVEN |
| Offline remote termination | No mechanism can guarantee this without a live revocation/transport path | NOT GUARANTEED |

The current Queue `/v1/claim` moves a pending record to CLAIMED/ANSWERED and returns the invite. That Queue state is not proof that a WebRTC session is established. The inspected cancellation endpoint handles pending-call cancellation; it is not an active-session termination protocol.

## 4. Required separate tests

A future isolated implementation must include deterministic tests for:

1. Block while caller is in an established audio session: blocker stops local tracks and closes RTCPeerConnection.
2. Block while caller is in an established video session: camera and microphone tracks stop and connection closes.
3. Remote endpoint receives valid Block event: remote tracks and connection close.
4. Invalid signature, wrong Pair ID, wrong Origin, stale state version, duplicate event and replay: reject without state rollback.
5. Block races active-session registration: session cannot become active after Block linearizes.
6. Block races session rejoin/reconnect: stale invite and cached room data cannot revive media.
7. Block during PENDING: Queue Claim denied.
8. Block during CLAIMED but before Answer: final Answer denied.
9. Block after session is ENDED: no automatic resurrection.
10. Unblock after Block: old callId, invite, room token and session cannot be reused.
11. Remote device offline during Block: blocker-side local teardown succeeds; remote immediate teardown is reported UNKNOWN until authenticated delivery/acknowledgement; reconnect performs authoritative state check before media.
12. FCM/provider acceptance without device acknowledgement is not counted as remote teardown.
13. Unrelated pair active call remains unaffected.
14. Repeated Block and termination messages are idempotent; retries cannot restart media.

Tests must assert actual media track state, RTCPeerConnection state and durable pair/session state where a real WebRTC-capable test environment exists. Source-text checks alone are insufficient.

## 5. Design constraints

- Do not claim a server can directly close an already-established peer-to-peer RTCPeerConnection unless a verified control path exists.
- Do not introduce STUN/TURN changes or new media engines.
- Do not use FCM delivery acceptance as proof that a device received the event or stopped media.
- Do not let Unblock revive an old session or invite.
- Do not change frozen a05, QR, saved-friend records, keys or current foreground call behavior as part of this documentation step.
- Any future active-session registry, signed revocation event, Android/iOS integration or WebRTC teardown hook requires its own source review, local tests and explicit implementation approval.

## 6. Disposition

**PROPOSED SEMANTICS:** Block denies all new and not-yet-answered calls; the initiating endpoint immediately tears down its own active media; the remote endpoint tears down on authenticated event receipt. Remote immediate teardown while offline is not guaranteed and must be reported honestly.

**IMPLEMENT NOW:** keep this as a separate G6 design/test contract only.

**DEFER:** active-session registry, signed revocation transport, WebRTC/Android teardown integration, Worker/DO runtime changes and device testing until the architecture and exact source integration points are separately reviewed.

**REJECT:** claiming that Pair-wide Block already terminates established calls on both devices, or treating Queue cancellation as active WebRTC termination.

No runtime, Worker route, DO binding/schema/migration, secret, CORS, PUBLIC_ORIGIN, Render, Cloudflare deployment, Android, a05, QR, WebRTC, STUN, existing relationship or Block record is changed. No merge or deployment is authorized.

# Worker Block Registry — Test Cases v1

All actors, fingerprints, call IDs, and storage contents below are synthetic. Run only against a newly isolated test Worker and isolated test namespace.

## WR-01 — Blocked peer call is denied
**Setup:** Owner A blocks peer B.  
**Action:** B requests call authorization toward A.  
**Expected:** server denies authorization; no call invitation/acceptance is delivered.  
**Required evidence:** Worker response plus durable Block record read-back.  
**Proposed code:** `PEER_BLOCKED`.

## WR-02A — Block commits before call authorization
**Setup:** Owner A and peer B are initially unblocked.  
**Action:** Commit A→B Block; only after the Block operation reports durable success, submit B's call authorization.  
**Expected:** call is denied.  
**Proposed code:** `PEER_BLOCKED`.

## WR-02B — Call authorization linearizes before Block
**Setup:** Owner A and peer B are initially unblocked.  
**Action:** Cause a call authorization decision to complete before the Block transaction commits; then commit Block.  
**Expected:** audit trail shows the exact ordering. The system must apply its documented active-call policy (for example, revoke/terminate a pending invitation or allow only the already-authorized in-flight call). The policy must be explicit and tested; this specification does not assume one.  
**Required evidence:** durable ordering/version markers and resulting pending-call state.  
**Proposed code if a conflict is rejected:** `BLOCK_STATE_CONFLICT`.

## WR-03 — Delete and re-add does not clear Block
**Setup:** A blocks B; B is also present in the friend/contact relation.  
**Action:** Delete the friend/contact relation, then re-add the same verified identity.  
**Expected:** Block record remains; call authorization is still denied until A explicitly unblocks B.  
**Required evidence:** Block record read-back before/after contact mutation and denied call.  
**Proposed code:** `PEER_BLOCKED`.

## WR-04 — Registry storage unavailable fails closed
**Setup:** Isolated test Worker simulates durable storage read/write failure or unavailable registry binding.  
**Action:** Request call authorization.  
**Expected:** no authorization, invitation, or fallback allow decision.  
**Proposed code:** `BLOCK_REGISTRY_UNAVAILABLE`.

## WR-05 — Only Block owner can unblock
**Setup:** A blocks B.  
**Action:** B attempts to remove A's Block record; then A performs Unblock.  
**Expected:** B's request is denied and state is unchanged; A's authenticated Unblock succeeds and is durable.  
**Proposed code for unauthorized request:** `BLOCK_OWNER_REQUIRED`.

## WR-06 — One Block does not affect another peer
**Setup:** A blocks B; A has a separate unblocked peer C.  
**Action:** B and C independently request calls.  
**Expected:** B denied; C evaluated normally and is not denied because of B's record.  
**Proposed code for B:** `PEER_BLOCKED`.

## WR-07 — Cross-device consistency
**Setup:** A's two authenticated devices access the same server-authoritative relationship state.  
**Action:** Device 1 blocks B; Device 2 immediately requests current Block state and attempts authorization for B.  
**Expected:** Device 2 observes the committed Block and cannot authorize B.  
**Required evidence:** same owner/peer key, server read-back, both device request/response correlation IDs. No client-local storage may be the authority.

## WR-08 — Persistence across Worker/object restart
**Setup:** A blocks B and receives durable success.  
**Action:** restart/evict the isolated Durable Object or Worker instance, then query state and attempt call authorization.  
**Expected:** Block persists and call remains denied.  
**Required evidence:** pre/post restart durable record and authorization result.

## WR-09 — Replay/stale authorization
**Setup:** A blocks B after a synthetic call authorization nonce/version has been issued or consumed.  
**Action:** replay the old authorization request or stale decision.  
**Expected:** replay/stale request cannot bypass current Block state.  
**Required evidence:** nonce/replay decision and current Block version checked server-side.

## WR-10 — Storage failure during Block mutation
**Setup:** Block Registry storage write fails.  
**Action:** A attempts to Block B.  
**Expected:** API must not report Block success. The system must not represent an uncommitted Block as durable; subsequent authorization follows fail-closed policy when registry integrity is uncertain.  
**Proposed code:** `BLOCK_REGISTRY_UNAVAILABLE`.

## Race/ordering acceptance rule
A concurrency test is PASS only if the Worker exposes a deterministic, auditable ordering/linearization point for Block and Call authorization. A JavaScript mock queue or single-threaded simulation is not sufficient evidence. For Durable Objects, test the actual storage API and the deployed class/config in an isolated environment; do not assume every asynchronous operation is automatically atomic.

## Out of scope
No changes to a05, PR306, the existing signaling Worker, live friend data, STUN/TURN, Render, Firebase, Android, or production configuration.

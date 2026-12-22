# Evidence Matrix — What Counts as PASS

| Evidence level | What it proves | What it does not prove |
|---|---|---|
| Static source review | Code/config contains a particular path or guard | Runtime behavior or deployment |
| Unit test | Isolated function/model behavior | Worker storage, concurrency, live service |
| Worker integration test | Isolated deployed Worker behavior with synthetic identities | Production deployment or real phones |
| Durable storage/restart test | State persists across the tested object restart/eviction | Cross-device UI or production account configuration |
| Cross-device Worker test | Two independent clients observe the same committed server state | Android background wake or WebRTC media |
| Real two-phone test | The specific tested devices and network completed the tested flow | General reliability for all devices/networks |

## Minimum PASS evidence per case
- Exact isolated Worker deployment/version and namespace identity.
- Exact test source SHA and test run URL/result.
- Synthetic owner/peer fingerprints and request correlation IDs (redacted identifiers only).
- Server-side durable state before/after the operation.
- HTTP/RPC status and machine-readable result.
- For race cases: timestamped or versioned linearization order and resulting call state.
- For restart cases: proof that the object/instance restarted or was evicted, followed by durable read-back.
- No use of live friend records or production credentials.

## Release gate
Any FAIL, missing artifact, ambiguous ordering, unavailable durable read-back, or unverified deployment means **NO RELEASE**. Static checks and mock tests must never be promoted to Worker integration PASS.

## Safety boundary
This specification branch must remain separate from a05 and PR306. No merge, deploy, Worker binding, production secret, Render setting, Firebase, STUN/TURN, or user-data operation is authorized by these documents.

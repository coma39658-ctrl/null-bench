# Proposed Worker Failure Codes

These are specification labels, not existing E-ZERO API guarantees. Do not implement or depend on them until an API contract is separately approved.

| Code | Meaning | Expected handling |
|---|---|---|
| `PEER_BLOCKED` | Authenticated caller/peer is blocked by the relationship owner | Deny call authorization; do not disclose unnecessary private details |
| `BLOCK_REGISTRY_UNAVAILABLE` | Authoritative Block state cannot be read or safely committed | Fail closed; no call authorization and no false Block success |
| `BLOCK_OWNER_REQUIRED` | Requester is not the owner authorized to remove this Block | Deny mutation; preserve state |
| `BLOCK_STATE_CONFLICT` | Version/order precondition failed or operation cannot be safely linearized | Deny/retry only under an explicit safe policy; never silently allow |
| `INVALID_IDENTITY` | Identity/fingerprint is malformed or not authenticated | Deny request |
| `REPLAY_REJECTED` | Nonce/request has already been consumed or is stale | Deny request |

## Response contract requirements
- Codes must be stable machine-readable identifiers, not free-form messages.
- Responses must not reveal whether an unrelated identity exists.
- A denied or failed mutation must not be reported as committed.
- Log correlation IDs and state versions, but never log private keys, invite capabilities, guest tokens, or secrets.
- Client display text is separate from the machine code.

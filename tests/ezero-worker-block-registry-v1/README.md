# E-ZERO Worker Block Registry — Test Specification v1

**Status:** specification only. No executable tests, production code, Worker binding, deployment, or user data changes.

**Base:** a05 `a05c500531893b5f1b1d94ba4a81d397d0a29742`

## Purpose
Define isolated integration tests for a future server-authoritative friend Block Registry. The current a05 signaling Worker and local browser blocklist are not assumed to provide this capability.

## Scope
- Synthetic identities and calls only.
- Tests must run against an isolated, non-production Worker environment.
- No connection to the a05 production/preview Worker, live friend records, Render, Firebase, STUN/TURN, or Android devices.
- Do not deploy, merge, or alter a05 as part of this specification.

## Required semantics
1. Block state is owned by the blocking identity and the blocked peer identity.
2. Friend deletion/re-addition must not clear a Block record.
3. Call authorization must consult authoritative Block state server-side.
4. Storage/authorization uncertainty fails closed.
5. Cross-device decisions must resolve through the same authoritative server state.
6. Concurrent Block and Call operations need a documented linearization/ordering rule.

## Files
- `worker-block-registry.spec.md`: test cases and expected outcomes.
- `failure-codes.md`: proposed stable failure-code meanings.
- `evidence-matrix.md`: evidence required before any PASS claim.

## External design references
- Cloudflare Durable Object rules and concurrency: https://developers.cloudflare.com/durable-objects/best-practices/rules/
- Durable Objects concepts and strongly consistent per-object storage: https://developers.cloudflare.com/durable-objects/concepts/what-are-durable-objects/
- SQLite-backed Durable Object Storage and transactions: https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/

These references inform test design only; they do not prove any E-ZERO Worker is deployed or correct.

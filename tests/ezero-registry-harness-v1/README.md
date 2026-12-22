# E-ZERO Registry Harness v1 — isolated mock tests

**Status: test-only, mock-only, not connected to E-ZERO runtime.**

This directory exercises a small in-memory model of friend, block, device and call authorization rules. It does not import or modify the a05 application, PR306 code, Android host, Workers, Render, Firebase, STUN/TURN, or real user data.

## Requirements
- Node.js 20 or newer (built-in `node:test`; no third-party packages).
- Run from the repository root:
  `node --test tests/ezero-registry-harness-v1/*.test.mjs`

## Scope and limits
- The mocks are specifications made executable, not production implementations.
- A passing mock test proves only that this mock behaves as asserted.
- It does **not** prove server-side authorization, durable storage, cross-device consistency, real Worker atomicity, push delivery, WebRTC, or physical-phone behavior.
- SB-09F device revocation is intentionally separate from friend blocking.
- SB-09G is a deterministic serialized model; real concurrent Worker requests still require an isolated Worker integration test.

## Test inventory
- SB-09A blocked peer call is denied.
- SB-09B deleting and re-adding a contact does not clear the block.
- SB-09C blocking one friend does not affect another.
- SB-09D only the block owner may unblock.
- SB-09E two simulated devices receive the same registry decision.
- SB-09F revoked device is denied (separate device-registry test).
- SB-09G block/call race is serialized; a call after the block commit is denied.
- Additional fail-closed, invalid identity, and replay checks.

All data is synthetic. Test output must not be described as live E-ZERO verification.

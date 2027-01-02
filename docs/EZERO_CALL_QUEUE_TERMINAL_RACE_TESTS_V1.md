# E-ZERO Call Queue Terminal Race Tests V1

Status: **ISOLATED DRAFT STAGING TESTS — NO PRODUCTION OR RUNTIME CHANGES**.

## Scope

These tests exercise the existing `EzeroOfflineCallQueue` source for three terminal-state races:

1. Answer versus caller Cancel.
2. Answer versus expiry alarm.
3. Reject versus caller Cancel.

They assert a single final pending state and one matching missed-call history entry. The expiry case asserts that an expired call is not returned as an Answered invite.

## Test model boundary

The fixture supplies a serialized Durable Object input gate around request handlers and explicitly routes the alarm through the same gate. This is a deterministic serialization model for testing the current state transitions; it is **not** the Cloudflare runtime, a deployed Durable Object, or proof of platform scheduling behavior. The test results must be labelled CI/model evidence only.

The tests do not modify the queue implementation, extend its 30-second pending limit, change Android, change FCM, or connect a05. They do not prove 120-second ringing, native ringtone, lock-screen UI, live delivery, or WebRTC handoff.

## Run

`node --check tests/ezero_call_queue_terminal_race_v1.test.mjs`

`node --test tests/ezero_call_queue_terminal_race_v1.test.mjs`

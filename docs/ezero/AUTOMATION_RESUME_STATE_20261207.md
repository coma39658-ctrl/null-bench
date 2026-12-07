# E-ZERO Automation Resume State — 2026-12-07

## Purpose
Keep E-ZERO work resumable across chat sessions and keep project work isolated in the correct GitHub branch/worktree. This file is a durable checkpoint, not proof that local Termux folders can be controlled remotely.

## Operating invariants
- Preserve all prior E-ZERO work, evidence, decisions, backups, QR identities, saved-friend records, browser storage, and production behavior.
- Never reset, clear, regenerate, overwrite, or migrate device identity or trusted-friend storage as part of automation.
- Keep evidence labels distinct: VERIFIED / UNVERIFIED / UNKNOWN. Static or CI PASS is not physical two-phone proof.
- Read-only inspection first.
- No merge, deployment, Cloudflare/Render mutation, environment-variable change, or production change without separate explicit approval.
- A chat ending must never be treated as permission to perform a write action.
- Keep existing PR269 intact; do not retarget or merge it.

## Current project checkpoint
- Repository: coma39658-ctrl/null-bench
- Automation branch: ezero-automation-verification-20261207
- Branch starting point: 1aaa197c36a1b999ed79a087188c7fafcb27c1c8
- Existing PR: #269, still separate and must remain unchanged.
- PR269 base branch: ezero-pr266-handshake-timeout-experiment
- PR269 head branch: ezero-pr266-origin-isolation-fix-20261206
- Existing PR269 work must be preserved as inherited history, not copied destructively.
- The local-only extended static contract in Termux is not yet present in GitHub; recover or reconstruct it only after verifying the original and backup.
- Existing smoke test is not a real WebRTC or cryptographic proof.

## Verified issue requiring repair
The current PR266 synthetic relay smoke sends `{t:"signal", payload:...}` only. The Worker contract requires the outer envelope to include `kind`, `callId`, and `signalId`; the answer additionally requires `inReplyToSignalId` linked to the offer's signal ID. Therefore the current smoke test is structurally incomplete and must not be described as passing relay verification until corrected and tested against the actual Worker contract.

## Automation requirements
1. Session checkpoint: persist current task, branch, commit SHA, verified findings, unresolved questions, test status, and explicit approval boundaries in a tracked file.
2. Resume: on a new chat/session, inspect this checkpoint and current GitHub branch/PR state before continuing; never assume the checkpoint is still current.
3. Folder/worktree routing: choose or create a separate task worktree only after checking existing folders and uncommitted changes. Never move, overwrite, or delete an existing worktree automatically. If local Termux access is unavailable, state that limitation and use GitHub-hosted branch paths/workflows instead.
4. Evidence ledger: record each test's exact command/workflow, commit SHA, result, date, and evidence class. CI/static success must not be promoted to physical-device proof.
5. Recovery: if a chat ends, resume from this file plus GitHub's latest state; do not rely on chat history alone.
6. Safety gate: CI may run syntax/static/local synthetic tests. Deploy workflows must remain manual and must not be triggered by normal pushes.

## Next implementation sequence
- Inspect repository layout and current Worker source paths on the automation branch.
- Build a no-deploy CI test for the Worker signal envelope and smoke contract; fix the smoke only after matching the exact Worker message schema.
- Add a machine-readable session checkpoint and an append-only evidence log.
- Add safe folder/worktree routing instructions/scripts that refuse destructive actions and never require nano/vim.
- Add GitHub Actions resume/validation workflow that runs on push to this automation branch only; no deploy steps.
- Run syntax/static tests and report exact results.
- Keep all physical two-phone testing explicitly pending until directly observed on both phones.

## Status
- Branch existence: VERIFIED by successfully fetching a tracked file from it.
- Branch base SHA: VERIFIED from the project checkpoint context; verify current branch head before each write.
- New automation implementation: IN PROGRESS.
- Worker live relay: UNVERIFIED.
- Real two-phone audio/video: UNKNOWN / NOT PROVEN.
- Merge/deploy/Cloudflare/Render changes: NOT AUTHORIZED.

 
## 2026-12-07 automation update
- Synthetic PR266 smoke envelope was corrected against the inspected Worker source.
- No-deploy workflow run **47880299688** completed **successfully** on commit `f7f5498a085ead6a16f1347f754a977c7e428a4d`.
- Passed: Node syntax checks, PR266 origin-isolation contract, signal-envelope contract, Bash syntax, and safe worktree-router static contract.
- Added `scripts/ezero_safe_worktree_router_20261207.sh`. It is designed to be sourced in Bash/Termux; it selects an already registered branch worktree or adds a separate worktree only if the destination is absent. It does not move/delete/reset/clean existing worktrees.
- The router has not been executed on the user's Android device. Local folder switching remains unverified until user runs it locally.
- Live Worker relay remains UNVERIFIED; physical two-phone audio/video remains UNKNOWN / NOT PROVEN.
- No merge, deploy, Cloudflare/Render mutation, or device/browser identity change was performed.

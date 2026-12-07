#!/usr/bin/env bash
# E-ZERO read-only resume inspector.
# Run from anywhere inside the intended Git worktree:
#   bash scripts/ezero_readonly_resume_inspector_20261207.sh
# This script never changes directory, fetches, pulls, writes, or mutates Git state.

set -u

branch_expected="ezero-automation-verification-20261207"
checkpoint="docs/ezero/AUTOMATION_STATE_20261207.json"
ledger="docs/ezero/AUTOMATION_EVIDENCE_LEDGER.md"

repo_root="$(git rev-parse --show-toplevel 2>/dev/null)" || {
  printf '%s\n' "SAFE STOP: current directory is not inside a Git worktree."
  exit 2
}

printf '%s\n' "=== E-ZERO READ-ONLY RESUME INSPECTION ==="
printf 'Repository root: %s\n' "$repo_root"
printf 'Current directory: %s\n' "$PWD"
printf 'Expected automation branch: %s\n' "$branch_expected"

current_branch="$(git -C "$repo_root" branch --show-current 2>/dev/null || true)"
head_sha="$(git -C "$repo_root" rev-parse HEAD 2>/dev/null || true)"
printf 'Current branch: %s\n' "${current_branch:-DETACHED_OR_UNKNOWN}"
printf 'HEAD: %s\n' "${head_sha:-UNKNOWN}"

if [[ "$current_branch" == "$branch_expected" ]]; then
  printf '%s\n' "Branch check: MATCH"
else
  printf '%s\n' "Branch check: DOES_NOT_MATCH (inspection only; no switch attempted)"
fi

printf '\n%s\n' "--- Working tree status (read-only) ---"
git -C "$repo_root" status --short --branch

printf '\n%s\n' "--- Registered worktrees (read-only) ---"
git -C "$repo_root" worktree list --porcelain

printf '\n%s\n' "--- Local branch refs (no network) ---"
git -C "$repo_root" show-ref --verify "refs/heads/$branch_expected" 2>/dev/null || true
git -C "$repo_root" show-ref --verify "refs/remotes/origin/$branch_expected" 2>/dev/null || true

printf '\n%s\n' "--- Latest local commits (read-only) ---"
git -C "$repo_root" log -5 --date=iso-strict --format='%h %H %ad %s' HEAD 2>/dev/null || true

printf '\n%s\n' "--- Machine-readable checkpoint ---"
if [[ -f "$repo_root/$checkpoint" ]]; then
  cat "$repo_root/$checkpoint"
else
  printf 'CHECKPOINT MISSING: %s\n' "$checkpoint"
fi

printf '\n%s\n' "--- Recent evidence ledger entries ---"
if [[ -f "$repo_root/$ledger" ]]; then
  tail -n 12 "$repo_root/$ledger"
else
  printf 'EVIDENCE LEDGER MISSING: %s\n' "$ledger"
fi

printf '\n%s\n' "--- Safety boundary ---"
printf '%s\n' "READ-ONLY: no fetch/pull, checkout/switch, worktree add/remove/move, mkdir, file write, reset, clean, commit, push, merge, or deploy."
printf '%s\n' "This local inspection does not prove live Worker relay or physical two-phone calling."

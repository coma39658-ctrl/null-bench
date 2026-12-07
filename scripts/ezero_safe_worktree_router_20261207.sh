#!/usr/bin/env bash
# E-ZERO safe worktree router for Termux/Bash.
# Source this file; executing it as a child process cannot change the caller's directory.
# Never deletes, moves, overwrites, resets, cleans, or switches an existing worktree.

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  printf '%s\n' 'ERROR: source this script to change the current shell directory.' >&2
  printf '%s\n' 'Example: source scripts/ezero_safe_worktree_router_20261207.sh' >&2
  exit 2
fi

ezero_route_main() {
  local branch="ezero-automation-verification-20261207"
  local repo_root parent target registered existing_branch
  repo_root="$(git rev-parse --show-toplevel 2>/dev/null)" || {
    printf '%s\n' 'ERROR: current directory is not inside a Git worktree.' >&2
    return 2
  }

  parent="${HOME}/EZERO_WORKTREES"
  mkdir -p "$parent" || {
    printf '%s\n' 'ERROR: cannot create the dedicated E-ZERO worktree parent.' >&2
    return 2
  }
  parent="$(cd "$parent" && pwd -P)" || return 2
  target="$parent/$branch"

  # If the intended folder exists, only enter it when Git already registers it.
  if [[ -e "$target" ]]; then
    registered="$(git -C "$repo_root" worktree list --porcelain |
      awk -v wanted="$target" '$1=="worktree" && $2==wanted {found=1} END {if(found) print "yes"}')"
    if [[ "$registered" != "yes" ]]; then
      printf 'SAFE STOP: target exists but is not a registered worktree: %s\n' "$target" >&2
      return 3
    fi
    if [[ "$(git -C "$target" branch --show-current 2>/dev/null)" != "$branch" ]]; then
      printf 'SAFE STOP: registered target is not on expected branch: %s\n' "$branch" >&2
      return 3
    fi
    cd "$target" || return 2
    printf 'E-ZERO worktree selected: %s\n' "$PWD"
    return 0
  fi

  # Reuse the branch's existing worktree rather than trying to check it out twice.
  existing_branch="$(git -C "$repo_root" worktree list --porcelain |
    awk -v wanted="refs/heads/$branch" '
      $1=="worktree" {path=$2}
      $1=="branch" && $2==wanted {print path; exit}
    ')"
  if [[ -n "$existing_branch" ]]; then
    cd "$existing_branch" || return 2
    printf 'E-ZERO existing branch worktree selected: %s\n' "$PWD"
    return 0
  fi

  # Add a new separate worktree only when the destination is absent and branch is available.
  if git -C "$repo_root" show-ref --verify --quiet "refs/heads/$branch"; then
    git -C "$repo_root" worktree add "$target" "$branch" || return 4
  elif git -C "$repo_root" show-ref --verify --quiet "refs/remotes/origin/$branch"; then
    git -C "$repo_root" worktree add -b "$branch" "$target" "origin/$branch" || return 4
  else
    printf 'SAFE STOP: branch is not available locally or as origin/%s; no fetch was attempted.\n' "$branch" >&2
    return 5
  fi

  cd "$target" || return 2
  printf 'E-ZERO new separate worktree selected: %s\n' "$PWD"
}

ezero_route_main
_ezero_route_status=$?
unset -f ezero_route_main
return "$_ezero_route_status"

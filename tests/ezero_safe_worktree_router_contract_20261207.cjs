"use strict";
const fs = require("node:fs");
const assert = require("node:assert/strict");

const path = "scripts/ezero_safe_worktree_router_20261207.sh";
const source = fs.readFileSync(path, "utf8");
assert.match(source, /BASH_SOURCE\[0\].*==.*\$0/);
assert.match(source, /worktree list --porcelain/);
assert.match(source, /git worktree add "\$target" "\$branch"/);
assert.match(source, /git worktree add -b "\$branch" "\$target" "origin\/\$branch"/);
assert.match(source, /SAFE STOP: target exists but is not a registered worktree/);
assert.match(source, /SAFE STOP: registered target is not on expected branch/);
assert.match(source, /existing branch worktree selected/);
assert.match(source, /no fetch was attempted/);
for (const forbidden of ["worktree remove", "worktree prune", "worktree move", "git clean", "git reset --hard", "rm -rf", "git checkout -f", "git switch --force"]) {
  assert.ok(!source.includes(forbidden), "router must not contain destructive operation: " + forbidden);
}
console.log("EZERO_SAFE_WORKTREE_ROUTER_STATIC_CONTRACT: PASS");

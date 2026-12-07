#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const scriptPath = path.join(__dirname, "..", "scripts", "ezero_readonly_resume_inspector_20261207.sh");
const source = fs.readFileSync(scriptPath, "utf8");

const required = [
  "git rev-parse --show-toplevel",
  "git -C \"$repo_root\" branch --show-current",
  "git -C \"$repo_root\" status --short --branch",
  "git -C \"$repo_root\" worktree list --porcelain",
  "git -C \"$repo_root\" show-ref --verify",
  "git -C \"$repo_root\" log -5",
  "AUTOMATION_STATE_20261207.json",
  "AUTOMATION_EVIDENCE_LEDGER.md",
  "no fetch/pull",
  "does not prove live Worker relay"
];

for (const token of required) {
  if (!source.includes(token)) {
    throw new Error("Missing required read-only inspection element: " + token);
  }
}

const forbiddenCommands = [
  /^\s*git\b.*\b(fetch|pull|checkout|switch|reset|clean|commit|push|merge)\b/m,
  /^\s*git\b.*\bworktree\s+(add|remove|move|prune)\b/m,
  /^\s*(rm|mv|mkdir|touch|tee)\b/m,
  /^\s*cd\s+/m,
  /^\s*cat\s+[^|]*\s*>\s*[^&]/m
];

for (const pattern of forbiddenCommands) {
  if (pattern.test(source)) {
    throw new Error("Potential state-changing command detected: " + pattern);
  }
}

console.log("EZERO_READONLY_RESUME_INSPECTOR_CONTRACT: PASS");

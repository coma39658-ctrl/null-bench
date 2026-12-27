"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");

const source = fs.readFileSync(
  "js/ezero_simple_home_staging_20261113.js",
  "utf8"
);
const match = source.match(
  /if\(action==="add"\)\{([\s\S]*?)\n  \}\n  if\(action==="chat"/
);
assert.ok(match, "Add Friend action handler must exist");

const handler = match[1];
const createGate = handler.indexOf('if(create&&!create.hidden)');
const scanGate = handler.indexOf('else if(scan&&!scan.hidden)');

assert.ok(createGate >= 0, "Add Friend must check whether local identity creation is still required");
assert.ok(scanGate > createGate, "Create identity must be offered before starting friend QR scanning");
assert.match(handler, /create\.focus\(\)/, "Creation requires an explicit user action");
assert.match(handler, /create\.scrollIntoView\(/, "Creation control must be brought into view");
assert.doesNotMatch(handler, /create\.click\(\)/, "Identity creation must never be triggered without consent");

console.log("PASS permanent QR add-friend prerequisite order");

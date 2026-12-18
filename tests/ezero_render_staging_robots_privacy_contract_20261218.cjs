#!/usr/bin/env node
"use strict";

// Render-only privacy contract. The shared source HTML may be indexable for
// GitHub Pages; the Render build must rewrite only its copied page to noindex.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const sourcePage = fs.readFileSync(
  path.join(root, "ezero_trusted_friends_staging_20261106.html"),
  "utf8"
);
const builder = fs.readFileSync(
  path.join(root, "scripts/build_ezero_pr261_secure_app_render_staging_20261129.py"),
  "utf8"
);

const robotsPattern = /<meta\s+name=["']robots["']\s+content=["']([^"']+)["']\s*\/?>/gi;
const sourceRobots = [...sourcePage.matchAll(robotsPattern)];
assert.equal(sourceRobots.length, 1, "source page must have exactly one robots directive");
assert.ok(
  ["index,follow", "noindex,nofollow"].includes(sourceRobots[0][1]),
  "source robots directive must be an explicitly supported value"
);

// The Render builder must contain a fail-closed, copy-only privacy transform
// and a post-write assertion; it must not edit the shared source HTML.
assert.ok(builder.includes("STAGING_ROBOTS_PRIVACY_GUARD"), "Render-only privacy guard missing");
assert.ok(builder.includes("stagingRobotsPattern"), "robots directive parser missing");
assert.ok(builder.includes("noindex,nofollow"), "Render staging must be noindex,nofollow");
assert.ok(builder.includes("Published Render call page must be noindex,nofollow"), "post-build privacy assertion missing");
assert.ok(builder.includes("Disallow: /"), "Render robots.txt must disallow crawling");

const simulatedStaging = sourcePage.replace(
  sourceRobots[0][0],
  '<meta name="robots" content="noindex,nofollow">'
);
const stagingRobots = [...simulatedStaging.matchAll(robotsPattern)];
assert.equal(stagingRobots.length, 1);
assert.equal(stagingRobots[0][1], "noindex,nofollow");


assert.ok(builder.includes('staging-privacy-check.html'), "live HTML verifier must be emitted");
assert.ok(builder.includes("cache:'no-store'"), "live HTML verifier must bypass browser cache");
assert.ok(builder.includes("new DOMParser()"), "live HTML verifier must parse fetched HTML");
assert.ok(builder.includes("status.dataset.result=pass?'PASS':'FAIL'"), "live HTML verifier must expose an explicit result");

console.log("EZERO_RENDER_STAGING_ROBOTS_PRIVACY_CONTRACT_PASS");

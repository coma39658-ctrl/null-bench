"use strict";
const fs = require("node:fs");
const assert = require("node:assert/strict");

const html = fs.readFileSync("ezero_trusted_friends_staging_20261106.html", "utf8");
const config = fs.readFileSync("js/ezero_auto_signaling_config_pr261_staging_20261129.js", "utf8");

const configuredWorker = config.match(/websocketOrigin\s*:\s*["']([^"']+)["']/);
assert.ok(configuredWorker, "Configured signaling worker websocketOrigin must exist");

const cspMeta = html.match(/<meta[^>]*http-equiv=["']Content-Security-Policy["'][^>]*>/i);
assert.ok(cspMeta, "HTML Content-Security-Policy meta tag must exist");
const policyContent = cspMeta[0].match(/\bcontent="([^"]*)"/i);
assert.ok(policyContent, "CSP meta tag must contain a content attribute");

const connectSrc = policyContent[1]
  .split(";")
  .map((directive) => directive.trim())
  .find((directive) => directive.startsWith("connect-src "));
assert.ok(connectSrc, "CSP must contain a connect-src directive");

assert.ok(
  connectSrc.split(/\s+/).includes(configuredWorker[1]),
  `Configured signaling worker ${configuredWorker[1]} must be allowed by CSP connect-src`
);

console.log("PR262_SIGNALING_CSP_WORKER_ORIGIN_CONTRACT: PASS");

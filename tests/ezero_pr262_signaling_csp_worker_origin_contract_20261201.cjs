"use strict";
const fs = require("node:fs");
const assert = require("node:assert/strict");

function parseAttributes(tag) {
  const attrs = Object.create(null);
  const body = tag.replace(/^<meta\b/i, "").replace(/\/?\s*>$/, "");
  const re = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  let match;
  while ((match = re.exec(body))) {
    attrs[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? "";
  }
  return attrs;
}

function extractConnectSrc(html) {
  const tags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const attrs = parseAttributes(tag);
    if ((attrs["http-equiv"] || "").trim().toLowerCase() !== "content-security-policy") continue;
    const directives = (attrs.content || "")
      .split(";")
      .map((directive) => directive.trim())
      .filter(Boolean);
    return directives.find((directive) => /^connect-src\s+/i.test(directive)) || null;
  }
  return null;
}

function assertWorkerAllowed(html, configuredWorker) {
  assert.ok(configuredWorker, "Configured signaling worker websocketOrigin must exist");
  const connectSrc = extractConnectSrc(html);
  assert.ok(connectSrc, "CSP must contain a connect-src directive");
  assert.ok(
    connectSrc.split(/\s+/).slice(1).includes(configuredWorker),
    \`Configured signaling worker \${configuredWorker} must be allowed by CSP connect-src\`
  );
}

const html = fs.readFileSync("ezero_trusted_friends_staging_20261106.html", "utf8");
const config = fs.readFileSync("js/ezero_auto_signaling_config_pr261_staging_20261129.js", "utf8");
const configuredWorker = config.match(/websocketOrigin\s*:\s*["']([^"']+)["']/);
assertWorkerAllowed(html, configuredWorker?.[1]);

// Regression fixtures: attribute order, casing, and quote style must not
// make the contract parser miss a valid CSP meta element.
const worker = "wss://signaling.example.workers.dev";
assertWorkerAllowed(
  \`<META content="default-src 'none'; connect-src 'self' \${worker}; object-src 'none'" http-equiv="Content-Security-Policy">\`,
  worker
);
assertWorkerAllowed(
  \`<meta http-equiv='content-security-policy' content='default-src &#39;none&#39;; connect-src &#39;self&#39; \${worker}; object-src &#39;none&#39;'>\`,
  worker
);
assert.equal(
  extractConnectSrc('<meta http-equiv="Content-Security-Policy" content="default-src \\'none\\'; img-src \\'self\\'">'),
  null,
  "A policy without connect-src must fail closed"
);

console.log("PR262_SIGNALING_CSP_WORKER_ORIGIN_CONTRACT: PASS");

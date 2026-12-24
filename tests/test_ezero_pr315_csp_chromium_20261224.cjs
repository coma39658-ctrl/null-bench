#!/usr/bin/env node
"use strict";

/*
 * PR315 CSP browser gate.
 * Runs only against the generated local static bundle and loopback origins.
 * No Cloudflare, Render, Workers, GitHub Pages, real phone, or WebRTC peer.
 */
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const { chromium } = require("./browser-harness/node_modules/playwright");

const ROOT = process.cwd();
const OUT = path.join(ROOT, "dist_ezero_pr313_cloudflare_preview");
const PAGE_PATH = "/ezero_trusted_friends_staging_20261106.html";
const STATIC_ORIGIN = "http://127.0.0.1:41741";
const PROBE_ORIGIN = "http://127.0.0.1:41742";
const violations = [];
const consoleErrors = [];
const failedLocalRequests = [];
let probeRequests = 0;
let websocketUpgrades = 0;

const staticServer = http.createServer((req, res) => {
  const decoded = decodeURIComponent(new URL(req.url, STATIC_ORIGIN).pathname);
  const file = path.resolve(OUT, "." + decoded);
  if (!file.startsWith(OUT + path.sep) && file !== path.join(OUT, "index.html")) {
    res.writeHead(403).end();
    return;
  }
  const fs = require("node:fs");
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404).end("not found");
    return;
  }
  const ext = path.extname(file).toLowerCase();
  const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
    ".webmanifest": "application/manifest+json" };
  res.writeHead(200, { "content-type": types[ext] || "application/octet-stream", "cache-control": "no-store" });
  require("node:fs").createReadStream(file).pipe(res);
});
const probeServer = http.createServer((req, res) => {
  probeRequests++;
  res.writeHead(200, { "access-control-allow-origin": "*", "content-type": "text/plain" }).end("probe-ok");
});
probeServer.on("upgrade", (_req, socket) => {
  websocketUpgrades++;
  socket.destroy();
});

function listen(server, port) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
}
function close(server) {
  return new Promise(resolve => server.close(() => resolve()));
}

(async () => {
  let browser;
  try {
    await listen(staticServer, 41741);
    await listen(probeServer, 41742);
    browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
    const context = await browser.newContext();
    const page = await context.newPage();

    page.on("console", msg => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("requestfailed", req => {
      if (req.url().startsWith(STATIC_ORIGIN)) failedLocalRequests.push({
        url: req.url(), error: req.failure()?.errorText || "unknown"
      });
    });
    page.on("pageerror", error => consoleErrors.push("PAGEERROR: " + error.message));
    await page.addInitScript(() => {
      window.__cspViolations = [];
      document.addEventListener("securitypolicyviolation", event => {
        window.__cspViolations.push({
          directive: event.effectiveDirective,
          blockedURI: event.blockedURI,
          disposition: event.disposition
        });
      });
    });

    const response = await page.goto(STATIC_ORIGIN + PAGE_PATH, { waitUntil: "load", timeout: 30000 });
    assert.equal(response.status(), 200, "static page must load over loopback HTTP");
    await page.locator(".ezero-static-preview-warning").waitFor({ state: "visible" });
    assert.equal(await page.locator("#ezeroUnifiedCard").count(), 1, "main E-ZERO UI root must exist");
    assert.equal(await page.locator(".contacts-card").count(), 1, "saved-friends UI section must exist");
    assert.equal(await page.locator("#friendsList").count(), 1, "saved-friends list root must exist");

    const bannerBorder = await page.locator(".ezero-static-preview-warning").evaluate(el =>
      getComputedStyle(el).borderTopWidth);
    assert.equal(bannerBorder, "2px", "same-origin preview CSS must style the warning banner");

    const sameOrigin = await page.evaluate(async () => {
      const result = await fetch(location.href, { cache: "no-store", credentials: "same-origin" });
      return { ok: result.ok, status: result.status };
    });
    assert.equal(sameOrigin.ok, true, "same-origin fetch must remain permitted");

    const crossOriginFetch = await page.evaluate(async url => {
      try {
        const response = await fetch(url, { mode: "cors", cache: "no-store" });
        return { blocked: false, status: response.status };
      } catch (error) {
        return { blocked: true, name: error.name };
      }
    }, PROBE_ORIGIN + "/fetch-probe");
    assert.equal(crossOriginFetch.blocked, true, "cross-origin fetch must be blocked by CSP");

    const crossOriginWebSocket = await page.evaluate(url => new Promise(resolve => {
      let settled = false;
      const finish = value => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      try {
        const socket = new WebSocket(url);
        socket.addEventListener("open", () => {
          socket.close();
          finish({ blocked: false, event: "open" });
        });
        socket.addEventListener("error", () => finish({ blocked: true, event: "error" }));
        setTimeout(() => {
          try { socket.close(); } catch (_) {}
          finish({ blocked: true, event: "timeout-or-policy-block" });
        }, 1200);
      } catch (error) {
        finish({ blocked: true, event: error.name });
      }
    }), PROBE_ORIGIN.replace(/^http:/, "ws:") + "/ws-probe");
    assert.equal(crossOriginWebSocket.blocked, true, "cross-origin WebSocket must not open");

    await page.waitForTimeout(250);
    const observedViolations = await page.evaluate(() => window.__cspViolations);
    assert.ok(observedViolations.some(v => v.directive === "connect-src" &&
      String(v.blockedURI).includes("41742")), "browser must report connect-src violations for the probe origin");
    assert.equal(probeRequests, 0, "cross-origin HTTP probe must never reach the second local origin");
    assert.equal(websocketUpgrades, 0, "cross-origin WebSocket must never reach the second local origin");
    assert.deepEqual(failedLocalRequests, [], "all copied same-origin assets must load successfully");

    const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
    assert.match(csp, /connect-src 'self'/);
    assert.doesNotMatch(csp, /wss:\/\//, "static CSP must not allowlist external Worker WebSockets");

    console.log("PASS: local E-ZERO page, saved-friends UI roots, and preview CSS load in Chromium");
    console.log("PASS: same-origin fetch remains allowed");
    console.log("PASS: cross-origin fetch and WebSocket are blocked by enforced connect-src");
    console.log("PASS: CSP violations observed; neither probe request reached the second loopback origin");
    console.log("PASS: all copied same-origin assets loaded; no deployment or real phone involved");
    console.log("CSP violations:", JSON.stringify(observedViolations));
    if (consoleErrors.length) {
      console.log("INFO: browser console/page errors:", JSON.stringify(consoleErrors));
    }
    await context.close();
  } catch (error) {
    console.error("FAIL: PR315 CSP browser gate:", error.stack || error);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close().catch(() => {});
    await close(probeServer);
    await close(staticServer);
  }
})();

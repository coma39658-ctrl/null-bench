#!/usr/bin/env node
"use strict";

/*
 * PR317 console-classification correction.
 * Local-only Chromium test: generated static bundle + loopback origins.
 * No Cloudflare, Render, Workers, GitHub Pages, real phones, or WebRTC peers.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { chromium } = require("./browser-harness/node_modules/playwright");

const ROOT = process.cwd();
const OUT = path.join(ROOT, "dist_ezero_pr313_cloudflare_preview");
const PAGE_PATH = "/ezero_trusted_friends_staging_20261106.html";
const STATIC_ORIGIN = "http://127.0.0.1:41741";
const PROBE_ORIGIN = "http://127.0.0.1:41742";
const violations = [];
const pageErrors = [];
const consoleErrors = [];
const failedLocalRequests = [];
const pageHttpErrors = [];
const statusSentinels = new Map();
let probeRequests = 0;
let websocketUpgrades = 0;

const staticServer = http.createServer((req, res) => {
  const pathname = new URL(req.url, STATIC_ORIGIN).pathname;
  if (pathname === "/__test/status-404") {
    res.writeHead(404, { "content-type": "text/plain" }).end("intentional-test-404");
    return;
  }
  if (pathname === "/__test/status-500") {
    res.writeHead(500, { "content-type": "text/plain" }).end("intentional-test-500");
    return;
  }
  let decoded;
  try { decoded = decodeURIComponent(pathname); }
  catch { res.writeHead(400).end("bad path"); return; }
  const file = path.resolve(OUT, "." + decoded);
  if (!file.startsWith(OUT + path.sep) && file !== path.join(OUT, "index.html")) {
    res.writeHead(403).end();
    return;
  }
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404).end("not found");
    return;
  }
  const ext = path.extname(file).toLowerCase();
  const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
    ".webmanifest": "application/manifest+json" };
  res.writeHead(200, { "content-type": types[ext] || "application/octet-stream", "cache-control": "no-store" });
  fs.createReadStream(file).pipe(res);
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
      if (msg.type() !== "error") return;
      const message = msg.text();
      const expectedSentinelStatus = /Failed to load resource: the server responded with a status of (404|500)/i.test(message);
      const expectedProbeCsp = /41742\/(fetch-probe|ws-probe)/i.test(message) &&
        /(Content Security Policy|violates|Refused to connect)/i.test(message);
      const expectedAppWorkerCsp = /wss:\/\/ezero-(browser-signaling-pr266-staging-20261206|trusted-inbox-pr261-staging-20261129)\.coma39658\.workers\.dev/i.test(message) &&
        /(Content Security Policy|violates|Refused to connect)/i.test(message);
      consoleErrors.push({ expectedTestDiagnostic: expectedSentinelStatus || expectedProbeCsp || expectedAppWorkerCsp, message });
    });
    page.on("pageerror", error => pageErrors.push(error.message));
    page.on("requestfailed", req => {
      if (req.url().startsWith(STATIC_ORIGIN)) failedLocalRequests.push({
        url: req.url(), error: req.failure()?.errorText || "unknown"
      });
    });
    page.on("response", response => {
      const url = response.url();
      if (response.status() < 400) return;
      const parsed = new URL(url);
      const pathname = parsed.pathname;
      if (parsed.origin === STATIC_ORIGIN &&
          (pathname === "/__test/status-404" || pathname === "/__test/status-500")) {
        statusSentinels.set(pathname, response.status());
      } else {
        pageHttpErrors.push({ url, status: response.status() });
      }
    });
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
    assert.ok(response, "navigation must return a document response");
    assert.equal(response.status(), 200, "main static page must return HTTP 200");
    await page.locator(".ezero-static-preview-warning").waitFor({ state: "visible" });
    assert.equal(await page.locator("#ezeroUnifiedCard").count(), 1, "main E-ZERO UI root must exist");
    assert.equal(await page.locator(".contacts-card").count(), 1, "saved-friends UI section must exist");
    assert.equal(await page.locator("#friendsList").count(), 1, "saved-friends list root must exist");
    assert.equal(await page.locator(".ezero-static-preview-warning").evaluate(el =>
      getComputedStyle(el).borderTopWidth), "2px", "same-origin preview CSS must style the warning banner");

    const sameOrigin = await page.evaluate(async () => {
      const result = await fetch(location.href, { cache: "no-store", credentials: "same-origin" });
      return { ok: result.ok, status: result.status };
    });
    assert.equal(sameOrigin.ok, true, "same-origin fetch must remain permitted");

    // Prove the response-status observer sees HTTP errors (which do not emit
    // requestfailed in Playwright), then exclude these deliberate sentinels
    // from the real page-asset error assertion.
    const sentinelStatuses = await page.evaluate(async () => {
      const statuses = [];
      for (const path of ["/__test/status-404", "/__test/status-500"]) {
        const result = await fetch(path, { cache: "no-store" });
        statuses.push({ path, status: result.status });
      }
      return statuses;
    });
    assert.deepEqual(sentinelStatuses.map(x => x.status), [404, 500]);
    await page.waitForTimeout(50);
    assert.equal(statusSentinels.get("/__test/status-404"), 404, "observer must capture HTTP 404");
    assert.equal(statusSentinels.get("/__test/status-500"), 500, "observer must capture HTTP 500");

    const crossOriginFetch = await page.evaluate(async url => {
      try {
        const result = await fetch(url, { mode: "cors", cache: "no-store" });
        return { blocked: false, status: result.status };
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
    const probeViolations = observedViolations.filter(v =>
      v.directive === "connect-src" && String(v.blockedURI).includes("41742"));
    assert.ok(probeViolations.some(v => String(v.blockedURI).startsWith("http")),
      "browser must report the cross-origin Fetch connect-src violation");
    assert.ok(probeViolations.some(v => String(v.blockedURI).startsWith("ws")),
      "browser must report the cross-origin WebSocket connect-src violation");

    assert.equal(probeRequests, 0, "cross-origin HTTP probe must never reach the second loopback origin");
    assert.equal(websocketUpgrades, 0, "cross-origin WebSocket must never reach the second loopback origin");
    assert.deepEqual(failedLocalRequests, [], "no same-origin static request may fail at transport level");
    assert.deepEqual(pageHttpErrors, [], "no real page document, script, stylesheet, or asset from any origin may return HTTP 4xx/5xx");

    const unexpectedConsoleErrors = consoleErrors.filter(item => !item.expectedTestDiagnostic);
    assert.deepEqual(pageErrors, [], "uncaught JavaScript page errors must fail the browser gate");
    assert.deepEqual(unexpectedConsoleErrors, [], "unexpected browser console errors must fail the browser gate");

    const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
    assert.match(csp, /connect-src 'self'/);
    assert.doesNotMatch(csp, /wss:\/\//, "static CSP must not allowlist external Worker WebSockets");

    console.log("PASS: local E-ZERO page, saved-friends UI roots, and preview CSS load in Chromium");
    console.log("PASS: same-origin fetch remains permitted");
    console.log("PASS: HTTP status observer detects deliberate 404 and 500 responses");
    console.log("PASS: all actual page assets return 2xx and no local request fails");
    console.log("PASS: cross-origin Fetch and WebSocket are separately blocked by connect-src");
    console.log("PASS: both CSP violations observed; neither probe reached the second loopback origin");
    console.log("PASS: no uncaught page errors or unexpected console errors");
    console.log("CSP violations:", JSON.stringify(observedViolations));
    console.log("Explicitly classified test-only console diagnostics:", JSON.stringify(consoleErrors.filter(item => item.expectedTestDiagnostic)));
    await context.close();
  } catch (error) {
    console.error("FAIL: PR317 console-classification correction gate:", error.stack || error);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close().catch(() => {});
    await close(probeServer);
    await close(staticServer);
  }
})();

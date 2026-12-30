import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

const root = new URL("../../dist_ezero_secure_connect_candidate/", import.meta.url);
const port = Number(process.env.EZERO_BROWSER_TEST_PORT || 8765);
const origin = `http://127.0.0.1:${port}`;
const entry = "/secure-connect/ezero_trusted_friends_staging_20261106.html";
const server = spawn(
  "python3",
  ["-m", "http.server", String(port), "--bind", "127.0.0.1", "--directory", root.pathname],
  { stdio: "ignore" },
);
let browser;

try {
  let ready = false;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const response = await fetch(origin + entry);
      if (response.ok) {
        ready = true;
        break;
      }
    } catch {
      // The local server may need a moment to start.
    }
    await delay(250);
  }
  assert.equal(ready, true, "Candidate HTTP server did not become ready");

  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
  });
  const pageErrors = [];
  const localHttpErrors = [];
  const failedLocalRequests = [];

  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("requestfailed", (request) => {
    if (request.url().startsWith(origin)) {
      failedLocalRequests.push(`${request.method()} ${request.url()}: ${request.failure()?.errorText}`);
    }
  });
  page.on("response", (response) => {
    if (response.url().startsWith(origin) && response.status() >= 400) {
      localHttpErrors.push(`${response.status()} ${response.url()}`);
    }
  });

  const response = await page.goto(origin + entry, {
    waitUntil: "load",
    timeout: 30000,
  });
  assert.equal(response?.status(), 200, "Candidate entry page must return HTTP 200");

  const pageInfo = await page.evaluate(async () => {
    const manifestLink = document.querySelector('link[rel="manifest"]');
    const manifestResponse = manifestLink
      ? await fetch(manifestLink.href)
      : null;
    const manifest = manifestResponse?.ok ? await manifestResponse.json() : null;
    const stylesheets = [...document.querySelectorAll('link[rel="stylesheet"]')].map((node) => node.href);
    const scripts = [...document.querySelectorAll('script[src]')].map((node) => node.src);
    const backLink = document.querySelector("#modernBack");
    return {
      title: document.title,
      lang: document.documentElement.lang,
      direction: document.documentElement.dir,
      stylesheetCount: stylesheets.length,
      scriptCount: scripts.length,
      stylesheets,
      scripts,
      manifestStatus: manifestResponse?.status ?? null,
      manifest,
      backLink: backLink?.getAttribute("href") ?? null,
    };
  });

  assert.match(pageInfo.title, /E-ZERO Secure Connect/i, "Expected Secure Connect document title");
  assert.equal(pageInfo.lang, "ur", "Expected Urdu document language");
  assert.equal(pageInfo.direction, "rtl", "Expected right-to-left document direction");
  assert.ok(pageInfo.stylesheetCount >= 1, "Expected linked stylesheets");
  assert.ok(pageInfo.scriptCount >= 1, "Expected linked JavaScript");
  assert.equal(pageInfo.manifestStatus, 200, "Web app manifest must load");
  assert.equal(pageInfo.manifest?.id, "./", "Manifest id must remain route-relative");
  assert.equal(pageInfo.manifest?.start_url, "./", "Manifest start_url must remain route-relative");
  assert.equal(pageInfo.manifest?.scope, "./", "Manifest scope must remain route-relative");
  assert.equal(pageInfo.backLink, "../index.html", "Runtime central-home link must resolve outside candidate route");

  for (const path of [
    "/secure-connect/icon-192.png",
    "/secure-connect/icon-512.png",
    "/secure-connect/assets/ezero_secure_chat_cosmic_pattern_v0_1.svg",
    "/secure-connect/ezero_secure_connect_privacy_v0_2.html",
  ]) {
    const assetResponse = await page.request.get(origin + path);
    assert.equal(assetResponse.status(), 200, `Expected local candidate asset: ${path}`);
  }

  await delay(500);
  assert.deepEqual(localHttpErrors, [], "Candidate made local requests that returned HTTP errors");
  assert.deepEqual(failedLocalRequests, [], "Candidate made local requests that failed");
  assert.deepEqual(pageErrors, [], "Chromium reported uncaught page JavaScript errors");

  console.log("PASS: Chromium loaded the isolated Secure Connect candidate.");
  console.log(`PASS: title, Urdu/RTL layout, ${pageInfo.stylesheetCount} stylesheet(s), and ${pageInfo.scriptCount} script(s).`);
  console.log("PASS: route-relative manifest, runtime home link, icons, SVG background asset, and privacy page.");
  console.log("PASS: no failed local asset requests, local HTTP errors, or uncaught page errors.");
  console.log("LIMIT: this is browser rendering only; it does not test WebRTC, FCM, Android lock-screen ringing, or a live deployment.");
} finally {
  if (browser) await browser.close();
  server.kill("SIGTERM");
}

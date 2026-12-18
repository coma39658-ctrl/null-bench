"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");

const PORT = 18765;
const ORIGIN = "https://ezero-connect-clean-preview-20261120.onrender.com";
let child;
test.before(async () => {
  child = spawn(process.execPath, ["server.js"], {
    env: { ...process.env, PORT: String(PORT) },
    stdio: "ignore"
  });
  const until = Date.now() + 5000;
  while (Date.now() < until) {
    try {
      const r = await fetch("http://127.0.0.1:" + PORT + "/healthz");
      if (r.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error("receiver did not start");
});
test.after(() => { if (child) child.kill(); });

test("health endpoint responds", async () => {
  const r = await fetch("http://127.0.0.1:" + PORT + "/healthz");
  assert.equal(r.status, 200);
});
test("rejects unapproved origin", async () => {
  const r = await fetch("http://127.0.0.1:" + PORT + "/report", {
    method: "POST", headers: { origin: "https://evil.example", "content-type": "application/json" },
    body: JSON.stringify({ schemaVersion: 1, timestamp: Date.now(), events: [], errors: [], failedAssets: [], longTasks: [] })
  });
  assert.equal(r.status, 403);
});
test("accepts only allowlisted diagnostic schema from preview origin", async () => {
  const r = await fetch("http://127.0.0.1:" + PORT + "/report", {
    method: "POST", headers: { origin: ORIGIN, "content-type": "application/json" },
    body: JSON.stringify({
      schemaVersion: 1, timestamp: Date.now(), build: "abc123",
      events: ["pointerdown → #friends (123ms)"], errors: ["TypeError at app.js:10"],
      failedAssets: ["app.js"], longTasks: ["Long task 180ms at 20ms"],
      friendName: "MUST_NOT_BE_USED", fingerprint: "MUST_NOT_BE_USED"
    })
  });
  assert.equal(r.status, 202);
  const body = await r.json();
  assert.equal(body.ok, true);
  assert.ok(body.reportId);
});

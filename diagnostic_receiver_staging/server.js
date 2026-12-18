"use strict";
const http = require("node:http");
const crypto = require("node:crypto");

const PORT = Number(process.env.PORT || 10000);
const ALLOWED_ORIGIN = "https://ezero-connect-clean-preview-20261120.onrender.com";
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 12;
const MAX_BODY = 12 * 1024;
const clients = new Map();

function send(res, status, body, origin) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "access-control-allow-origin": origin === ALLOWED_ORIGIN ? ALLOWED_ORIGIN : "null",
    "vary": "Origin",
    "x-content-type-options": "nosniff"
  });
  res.end(JSON.stringify(body));
}
function boundedString(value, max = 180) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, max);
}
function safeList(value, maxItems, maxLength) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, maxItems).map(v => boundedString(v, maxLength));
}
function rateAllowed(ip, now) {
  const entry = clients.get(ip);
  if (!entry || now - entry.start >= WINDOW_MS) {
    clients.set(ip, { start: now, count: 1 });
    return true;
  }
  if (entry.count >= MAX_PER_WINDOW) return false;
  entry.count += 1;
  return true;
}
const server = http.createServer((req, res) => {
  const origin = req.headers.origin || "";
  if (req.url === "/healthz" && req.method === "GET") {
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
    return res.end('{"status":"ok","service":"ezero-diagnostic-staging"}');
  }
  if (req.method === "OPTIONS" && req.url === "/report") {
    if (origin !== ALLOWED_ORIGIN) return send(res, 403, { ok: false }, origin);
    res.writeHead(204, {
      "access-control-allow-origin": ALLOWED_ORIGIN,
      "access-control-allow-methods": "POST, OPTIONS",
      "access-control-allow-headers": "content-type",
      "access-control-max-age": "600",
      "vary": "Origin"
    });
    return res.end();
  }
  if (req.url !== "/report" || req.method !== "POST") {
    return send(res, 404, { ok: false }, origin);
  }
  if (origin !== ALLOWED_ORIGIN) return send(res, 403, { ok: false }, origin);
  if (!String(req.headers["content-type"] || "").toLowerCase().startsWith("application/json")) {
    return send(res, 415, { ok: false }, origin);
  }
  const ip = req.socket.remoteAddress || "unknown";
  if (!rateAllowed(ip, Date.now())) return send(res, 429, { ok: false }, origin);

  let size = 0;
  const chunks = [];
  req.on("data", chunk => {
    size += chunk.length;
    if (size > MAX_BODY) {
      send(res, 413, { ok: false }, origin);
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });
  req.on("end", () => {
    let input;
    try { input = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
    catch { return send(res, 400, { ok: false }, origin); }
    if (!input || input.schemaVersion !== 1 ||
        !Number.isFinite(input.timestamp) ||
        !Array.isArray(input.events) ||
        !Array.isArray(input.errors) ||
        !Array.isArray(input.failedAssets) ||
        !Array.isArray(input.longTasks)) {
      return send(res, 400, { ok: false }, origin);
    }
    const report = {
      type: "EZERO_PASSIVE_DIAGNOSTIC",
      reportId: crypto.randomUUID(),
      receivedAt: new Date().toISOString(),
      timestamp: Math.trunc(input.timestamp),
      page: "ezero_trusted_friends_staging_20261106.html",
      build: boundedString(input.build, 32),
      events: safeList(input.events, 12, 120),
      errors: safeList(input.errors, 12, 160),
      failedAssets: safeList(input.failedAssets, 12, 100),
      longTasks: safeList(input.longTasks, 12, 80)
    };
    // Deliberately log only the allowlisted, sanitized payload. Never log IP,
    // headers, request body, URL query, identity, friend, QR or call data.
    process.stdout.write(JSON.stringify(report) + "\n");
    return send(res, 202, { ok: true, reportId: report.reportId }, origin);
  });
});
server.listen(PORT, "0.0.0.0", () => {
  process.stdout.write("E-ZERO diagnostic receiver ready on port " + PORT + "\n");
});

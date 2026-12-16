const assert = require("node:assert/strict");
const fs = require("node:fs");
const source = fs.readFileSync(
  "signaling/cloudflare/src/worker_pr261_signed_call_challenge_v2_20261130.js",
  "utf8"
);

assert.match(source, /async webSocketClose\(ws, code, reason, wasClean\)/);
assert.match(source, /stage:"websocket_close"/);
assert.match(source, /closeCode:Number\.isInteger\(code\).*\?code:null/);
assert.match(source, /closeReason:typeof reason==="string"\?safeCloseReason\(reason\):"unknown"/);
assert.match(source, /wasClean:typeof wasClean==="boolean"\?wasClean:null/);
assert.match(source, /const CLOSE_REASON_ALLOWLIST = new Set\(/);
assert.match(source, /CLOSE_REASON_ALLOWLIST\.has\(reason\)/);

const errorHandler = source.match(
  /async webSocketError\(ws, error\) \{([\s\S]*?)\n  \}/
);
assert.ok(errorHandler, "webSocketError handler must be present");
assert.match(errorHandler[1], /stage:"websocket_error"/);
assert.match(errorHandler[1], /errorType:error instanceof Error\?"Error":typeof error/);
assert.doesNotMatch(errorHandler[1], /error\.(message|stack)|JSON\.stringify\(error\)/);
assert.match(errorHandler[1], /await this\.webSocketClose\(ws\)/);

console.log("PR266_WORKER_DISCONNECT_DIAGNOSTICS_CONTRACT_PASS");

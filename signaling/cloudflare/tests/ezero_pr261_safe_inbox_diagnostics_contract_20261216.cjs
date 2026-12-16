"use strict";
const fs=require("node:fs");
const assert=require("node:assert/strict");
const file="signaling/cloudflare/src/trusted_inbox_pr261_staging_v1.js";
const source=fs.readFileSync(file,"utf8");
assert.match(source,/function diag\\(stage,role="unknown",code=""\\)/);
for(const stage of [
  "origin_rejected","challenge_sent","hello_rejected",
  "owner_authenticated","caller_authenticated","caller_not_trusted",
  "trust_updated","invite_received","invite_rejected",
  "invite_forward_failed","invite_forwarded","receipt_rejected",
  "delivery_ack_sent","socket_closed","socket_error"
]) assert.ok(source.includes('"'+stage+'"'),"missing diagnostic stage: "+stage);
assert.match(source,/const DIAG_ROLES=new Set\\(\\["pending","owner","caller","unknown"\\]\\)/);
assert.match(source,/const DIAG_CODES=new Set\\(/);
const start=source.indexOf("function diag(");
const end=source.indexOf("\\n}\\n",start)+3;
const helper=source.slice(start,end);
for(const forbidden of ["fingerprint","callId","invite","token","proof","sdp","pub","sig","origin"])
  assert.ok(!helper.toLowerCase().includes(forbidden.toLowerCase()),
    "diagnostic helper must not include sensitive field: "+forbidden);
assert.match(helper,/const entry=\\{event:"PR261_INBOX_DIAG",stage\\}/);
assert.match(helper,/entry\\.role=DIAG_ROLES\\.has\\(role\\)\\?role:"unknown"/);
assert.match(helper,/if\\(DIAG_CODES\\.has\\(code\\)\\)entry\\.code=code/);
assert.match(helper,/console\\.log\\(JSON\\.stringify\\(entry\\)\\)/);
assert.equal((source.match(/console\\.log/g)||[]).length,1,
  "only the allowlisted diagnostic helper may log");
assert.match(source,/diag\\("invite_forwarded","caller"\\)/);
assert.match(source,/diag\\("delivery_ack_sent","owner"\\)/);
console.log("PR261_SAFE_DIAGNOSTICS_CONTRACT_PASS");

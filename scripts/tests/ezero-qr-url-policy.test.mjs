import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { isSafeInviteUrl } = require("../../js/ezero_secure_invite_url_policy_v1.js");
const origin = "https://coma39658-ctrl.github.io";
const path = "/null-bench/ezero_trusted_friends_staging_20261106.html";
const room = "r".repeat(32), token = "t".repeat(43);
const invite = (query = "") => origin + path + query + "#room=" + room + "." + token;

test("Q01 accepts canonical HTTPS audio invitation", () => {
  assert.equal(isSafeInviteUrl(invite(), origin), true);
});
test("Q02 accepts only supported audio/video modes", () => {
  assert.equal(isSafeInviteUrl(invite("?mode=audio"), origin), true);
  assert.equal(isSafeInviteUrl(invite("?mode=video"), origin), true);
  assert.equal(isSafeInviteUrl(invite("?mode=screen"), origin), false);
});
test("Q03 preserves supported UI language parameter", () => {
  for (const lang of ["ur", "en", "ar"]) assert.equal(isSafeInviteUrl(invite("?lang=" + lang), origin), true);
  assert.equal(isSafeInviteUrl(invite("?lang=fr"), origin), false);
});
test("Q04 rejects foreign origin and non-HTTPS schemes", () => {
  assert.equal(isSafeInviteUrl(invite().replace(origin, "https://evil.example"), origin), false);
  assert.equal(isSafeInviteUrl(invite().replace("https:", "http:"), origin), false);
});
test("Q05 rejects lookalike and nested paths", () => {
  assert.equal(isSafeInviteUrl(origin + "/null-bench/extra/ezero_trusted_friends_staging_20261106.html#room=" + room + "." + token, origin), false);
  assert.equal(isSafeInviteUrl(origin + path + "/suffix#room=" + room + "." + token, origin), false);
});
test("Q06 rejects URL username and password", () => {
  assert.equal(isSafeInviteUrl("https://user:pass@coma39658-ctrl.github.io" + path + "#room=" + room + "." + token, origin), false);
});
test("Q07 rejects unexpected query parameters", () => {
  assert.equal(isSafeInviteUrl(invite("?redirect=https://evil.example"), origin), false);
  assert.equal(isSafeInviteUrl(invite("?token=secret"), origin), false);
});
test("Q08 rejects duplicate query parameters", () => {
  assert.equal(isSafeInviteUrl(invite("?mode=audio&mode=video"), origin), false);
  assert.equal(isSafeInviteUrl(invite("?lang=ur&lang=en"), origin), false);
});
test("Q09 rejects invalid room or token lengths and malformed fragments", () => {
  assert.equal(isSafeInviteUrl(origin + path + "#room=short." + token, origin), false);
  assert.equal(isSafeInviteUrl(origin + path + "#room=" + room + "." + "t".repeat(42), origin), false);
  assert.equal(isSafeInviteUrl(origin + path + "#other=" + room + "." + token, origin), false);
});
test("Q10 rejects explicit non-default ports", () => {
  assert.equal(isSafeInviteUrl("https://coma39658-ctrl.github.io:8443" + path + "#room=" + room + "." + token, origin), false);
});
test("Q11 rejects non-string inputs and missing origin", () => {
  assert.equal(isSafeInviteUrl(null, origin), false);
  assert.equal(isSafeInviteUrl(invite(), ""), false);
});
test("Q12 allows query parameter ordering without changing the invite", () => {
  assert.equal(isSafeInviteUrl(invite("?lang=ur&mode=video"), origin), true);
});

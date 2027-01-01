import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const baseline = "a05c500531893b5f1b1d94ba4a81d397d0a29742";
const frozenFile = path => execFileSync("git", ["show", `${baseline}:${path}`], { encoding: "utf8" });
const page = frozenFile("ezero_trusted_friends_staging_20261106.html");
const signaling = frozenFile("js/ezero_trusted_stage_signaling_v0_1.js");
const canonical = "https://coma39658-ctrl.github.io/null-bench/ezero_trusted_friends_staging_20261106.html";
const canonicalUrl = new URL(canonical);

function parseLegacyRoomInvite(value) {
  let url;
  try { url = new URL(value, canonical); } catch { return null; }
  if (url.origin !== canonicalUrl.origin || url.pathname !== canonicalUrl.pathname) return null;
  const match = /^#room=([A-Za-z0-9_-]{32})\.([A-Za-z0-9_-]{43})$/.exec(url.hash);
  if (!match) return null;
  const mode = url.searchParams.get("mode") || "audio";
  if (mode !== "audio" && mode !== "video") return null;
  return { room: match[1], guestToken: match[2], mode };
}

test("A01 frozen HTML declares the exact canonical a05 URL", () => {
  assert.match(page, new RegExp(canonical.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});

test("A02 frozen HTML loads the existing signaling script", () => {
  assert.match(page, /\.\/js\/ezero_trusted_stage_signaling_v0_1\.js\?v=20261201wsdiag2/);
  assert.match(signaling, /window\.EZERO_AUTO_CALL\s*=\s*Object\.freeze/);
});

test("A03 legacy URL parser requires same origin/path and exact room/token lengths", () => {
  assert.match(signaling, /u\.origin!==location\.origin\|\|u\.pathname!==location\.pathname/);
  assert.match(signaling, /\^#room=\(\[A-Za-z0-9_-\]\{32\}\)\\\.\(\[A-Za-z0-9_-\]\{43\}\)\$/);
  assert.deepEqual(parseLegacyRoomInvite(canonical + "#room=" + "r".repeat(32) + "." + "t".repeat(43)), {
    room: "r".repeat(32), guestToken: "t".repeat(43), mode: "audio"
  });
});

test("A04 legacy parser preserves explicit audio/video mode", () => {
  const fragment = "#room=" + "r".repeat(32) + "." + "t".repeat(43);
  assert.equal(parseLegacyRoomInvite(canonical + "?mode=video" + fragment)?.mode, "video");
  assert.equal(parseLegacyRoomInvite(canonical + "?mode=audio" + fragment)?.mode, "audio");
});

test("A05 legacy parser rejects foreign origin and different path", () => {
  const fragment = "#room=" + "r".repeat(32) + "." + "t".repeat(43);
  assert.equal(parseLegacyRoomInvite("https://evil.example" + canonicalUrl.pathname + fragment), null);
  assert.equal(parseLegacyRoomInvite("https://coma39658-ctrl.github.io/null-bench/other.html" + fragment), null);
});

test("A06 legacy parser rejects malformed room/token fragments", () => {
  assert.equal(parseLegacyRoomInvite(canonical + "#room=short.token"), null);
  assert.equal(parseLegacyRoomInvite(canonical + "#room=" + "r".repeat(32) + "." + "t".repeat(42)), null);
});

test("A07 legacy parser rejects unsupported call modes", () => {
  const fragment = "#room=" + "r".repeat(32) + "." + "t".repeat(43);
  assert.equal(parseLegacyRoomInvite(canonical + "?mode=screen" + fragment), null);
});

test("A08 EZERO-CALL1 authorization code is not a legacy room URL", () => {
  assert.equal(parseLegacyRoomInvite(canonical + "#EZERO-CALL1." + "x".repeat(40)), null);
  assert.match(signaling, /openInvite\(link\)\s*\{[\s\S]*?invitation\(link,false\)/);
});

test("A09 frozen HTML does not load the previously claimed saved-call verifier module", () => {
  assert.doesNotMatch(page, /ezero_connect_saved_calls_v1\.js/);
  assert.doesNotMatch(page, /verifyIncomingCallInvite/);
  assert.doesNotMatch(signaling, /verifyIncomingCallInvite/);
});

test("A10 future EZERO-CALL1 verifier and accepted-call adapter remain explicitly unimplemented", () => {
  assert.doesNotMatch(signaling, /EZERO-CALL1/);
  assert.doesNotMatch(signaling, /createRoomInviteForAcceptedCall/);
});

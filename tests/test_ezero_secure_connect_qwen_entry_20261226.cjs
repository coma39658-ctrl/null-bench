'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const page = 'ezero_secure_connect_communications_v0_3.html';
const studio = 'ezero_ai_studio_v0_1.html';
const baseline = 'a05c500531893b5f1b1d94ba4a81d397d0a29742';
const candidate = fs.readFileSync(page, 'utf8');
const anchor = '<a id="ezeroQwenAssistant" href="https://coma39658-ctrl.github.io/null-bench/ezero_ai_studio_v0_1.html" aria-label="موجودہ E-ZERO Qwen AI معاون کھولیں">🤖 E-ZERO AI معاون</a>';
assert.equal((candidate.match(/id="ezeroQwenAssistant"/g) || []).length, 1, 'Qwen entry must exist exactly once');
assert.ok(candidate.includes(anchor), 'Qwen entry must point to the existing AI Studio');
const original = execFileSync('git', ['show', baseline + ':' + page], {encoding:'utf8'});
assert.equal(candidate.replace('  ' + anchor + '\n', ''), original,
  'Only the single approved Qwen link may differ from a05; calling, QR, CSP and friend code must remain byte-identical');
assert.ok(fs.existsSync(studio), 'Existing Qwen AI Studio page must be present');

const seen = new Set();
const queue = [page, studio];
function addRef(from, raw) {
  const clean = raw.trim().replace(/^['"]|['"]$/g, '');
  if (!clean || /^(?:[a-z]+:|#|data:|mailto:|tel:|javascript:)/i.test(clean)) return;
  const pathname = decodeURIComponent(clean.split(/[?#]/, 1)[0]);
  if (!pathname) return;
  const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(from), pathname));
  assert.ok(!resolved.startsWith('../') && resolved !== '..', 'Asset escapes site root: ' + from + ' -> ' + raw);
  if (!seen.has(resolved)) queue.push(resolved);
}
while (queue.length) {
  const file = queue.shift();
  if (seen.has(file)) continue;
  seen.add(file);
  assert.ok(fs.existsSync(file) && fs.statSync(file).isFile(), 'Missing local dependency: ' + file);
  const body = fs.readFileSync(file, 'utf8');
  if (/\.html?$/i.test(file)) {
    for (const m of body.matchAll(/(?:src|href)=["']([^"'#]+)["']/gi)) addRef(file, m[1]);
  } else if (/\.css$/i.test(file)) {
    for (const m of body.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gi)) addRef(file, m[2]);
    for (const m of body.matchAll(/@import\s+(?:url\()?\s*['"]([^'"]+)['"]/gi)) addRef(file, m[1]);
  } else if (/\.webmanifest$|\.json$/i.test(file)) {
    const data = JSON.parse(body);
    for (const icon of data.icons || []) if (icon.src) addRef(file, icon.src);
  }
}
console.log('QWEN_EXISTING_STUDIO_LINK: PASS');
console.log('A05_CALL_QR_FRIEND_CSP_BYTE_PRESERVATION: PASS');
console.log('STATIC_HTML_CSS_MANIFEST_DEPENDENCIES: PASS (' + seen.size + ' files)');

execFileSync('python3', ['scripts/build_ezero_secure_qwen_preview_20261226.py'], {stdio:'inherit'});
const out = 'dist_ezero_secure_qwen_preview_20261226';
assert.ok(fs.existsSync(path.join(out, page)), 'Connect page absent from publish bundle');
assert.ok(fs.existsSync(path.join(out, studio)), 'Existing AI Studio absent from publish bundle');
assert.ok(fs.existsSync(path.join(out, 'index.html')), 'Preview landing page absent');
assert.ok(fs.existsSync(path.join(out, 'robots.txt')), 'Crawler exclusion absent');
const published = [];
function walk(dir) {
  for (const item of fs.readdirSync(dir, {withFileTypes:true})) {
    const full = path.join(dir, item.name);
    if (item.isDirectory()) walk(full);
    else published.push(path.relative(out, full).split(path.sep).join('/'));
  }
}
walk(out);
assert.ok(!published.some(p => /^(?:README\.md|\.git|\.github|tests|scripts|package\.json)(?:\/|$)/i.test(p)),
  'Repository/control/test files must never be published');
assert.ok(published.length < 200, 'Bundle unexpectedly broad; require manual review');
console.log('PUBLISH_ROOT_ISOLATION: PASS (' + published.length + ' files)');
console.log('NOTE: runtime-generated URLs and live Gateway/network behaviour are not proven by static tests.');

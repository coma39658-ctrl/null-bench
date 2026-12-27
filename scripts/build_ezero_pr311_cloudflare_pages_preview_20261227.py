#!/usr/bin/env python3
"""Build a minimal, isolated, PUBLIC test-only HTTPS static site.

Source is the PR staging branch, not the public GitHub Pages deployment.
Only the explicit call-page dependencies, its privacy page, icons and one CSS
background are published. No .git, repo docs, secrets, test logs or home site.
The Trusted Inbox and QR room signaling use separate isolated Cloudflare Workers.
This build rewrites only this preview's Worker origins; production GitHub Pages
and its signaling configuration remain untouched.
"""
from __future__ import annotations

import hashlib
import html
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
# Fail the staging build if the new signed-inbox browser/Worker origin contract drifts.
subprocess.run(["node", "tests/ezero_trusted_inbox_staging_origin_contract_20261113.cjs"], cwd=ROOT, check=True)
subprocess.run(["node", "tests/ezero_inbox_scale_isolation_contract_20261113.cjs"], cwd=ROOT, check=True)
subprocess.run(["node", "tests/ezero_pr311_pages_build_contract_20261227.cjs"], cwd=ROOT, check=True)
subprocess.run(["node", "tests/ezero_two_profile_identity_isolation_pr262_20261130.cjs"], cwd=ROOT, check=True)
subprocess.run(["node", "tests/ezero_safe_update_preservation_contract_20261130.cjs"], cwd=ROOT, check=True)
subprocess.run(["node", "tests/ezero_pr262_trusted_inbox_challenge_replay_contract_20261130.cjs"], cwd=ROOT, check=True)
subprocess.run(["node", "tests/ezero_pr262_permanent_qr_consent_contract_20261130.cjs"], cwd=ROOT, check=True)
subprocess.run(["node", "tests/ezero_pr262_saved_peer_fingerprint_display_contract_20261130.cjs"], cwd=ROOT, check=True)
subprocess.run(["node", "tests/ezero_pr262_storage_corruption_duplicate_guard_20261130.cjs"], cwd=ROOT, check=True)
subprocess.run(["node", "tests/ezero_pr262_peer_fingerprint_reset_contract_20261130.cjs"], cwd=ROOT, check=True)
subprocess.run(["node", "tests/ezero_pr262_shared_friend_storage_writers_contract_20261130.cjs"], cwd=ROOT, check=True)
subprocess.run(["node", "tests/ezero_saved_friends_reset_staging_20261216.cjs"], cwd=ROOT, check=True)
subprocess.run(["node", "tests/ezero_pr311_signaling_worker_contract_20261227.cjs"], cwd=ROOT, check=True)
subprocess.run(["node", "tests/ezero_pr156_preview_signaling_origin_contract_20261118.cjs"], cwd=ROOT, check=True)
OUT = ROOT / "dist_ezero_pr311_cloudflare_pages_preview_20261227"
CALL = "ezero_trusted_friends_staging_20261106.html"
PRIVACY = "ezero_secure_connect_privacy_v0_2.html"
ALLOWED_SUFFIXES = {".css", ".js", ".png", ".svg", ".webmanifest"}
ATTR = re.compile(r"""(?:src|href)\s*=\s*["'](\.{1,2}/[^"'<>]+)["']""", re.I)
CSS_URL = re.compile(r"""url\(\s*["']?([^)"']+)["']?\s*\)""", re.I)
SRC = re.compile(r"""(?:<script\b|<link\b)[^>]*?(?:src|href)=["'](\./[^"'<>]+)["']""", re.I)
fingerprint = os.environ.get("CF_PAGES_COMMIT_SHA", "")
if not re.fullmatch(r"[a-fA-F0-9]{40}", fingerprint):
    proc = subprocess.run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture_output=True, text=True)
    fingerprint = proc.stdout.strip() if proc.returncode == 0 else "unknown"
short = fingerprint[:12]

if OUT.exists():
    shutil.rmtree(OUT)
OUT.mkdir(parents=True)
seen: set[str] = set()

def local(raw: str, parent: Path) -> Path | None:
    value = html.unescape(raw).strip()
    if not value or value.startswith(("data:", "http:", "https:", "blob:", "#", "//")):
        return None
    clean = urlsplit(value).path
    if not clean.startswith(("./", "../")):
        return None
    resolved = (parent / clean).resolve()
    try:
        resolved.relative_to(ROOT)
    except ValueError as exc:
        raise RuntimeError("Unsafe static path outside repo") from exc
    return resolved

def put(path: Path) -> None:
    relative = path.relative_to(ROOT).as_posix()
    if relative in seen:
        return
    if path.suffix not in ALLOWED_SUFFIXES:
        raise RuntimeError("Disallowed static resource: " + relative)
    if not path.is_file():
        raise RuntimeError("Missing required static resource: " + relative)
    seen.add(relative)
    dest = OUT / relative
    dest.parent.mkdir(parents=True, exist_ok=True)
    data = path.read_bytes()
    if path.suffix == ".css":
        css = data.decode("utf-8")
        for raw in CSS_URL.findall(css):
            ref = local(raw, path.parent)
            if ref is not None:
                put(ref)
    if path.suffix == ".webmanifest":
        cfg = json.loads(data)
        cfg["name"] = "E-ZERO Secure App — STAGING TEST"
        cfg["short_name"] = "E-ZERO TEST"
        cfg["id"] = "./ezero-secure-app-staging-20261107"
        cfg["start_url"] = "./" + CALL
        cfg["scope"] = "./"
        for icon in cfg.get("icons", []):
            ref = local(icon.get("src", ""), path.parent)
            if ref is not None:
                put(ref)
        data = (json.dumps(cfg, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    if relative == "js/ezero_trusted_inbox_stage_config_20261106.js":
        cfg = data.decode("utf-8")
        old_inbox_config = "wss://ezero-trusted-inbox-pr261-staging-20261129.coma39658.workers.dev"
        if cfg.count("enabled:true") != 1 or cfg.count(old_inbox_config) != 1:
            raise RuntimeError("Unexpected trusted-inbox configuration: fail closed")
        cfg = cfg.replace(old_inbox_config, "wss://ezero-pr311-inbox-preview-20261227.coma39658.workers.dev", 1)
        data = cfg.encode("utf-8")
    if relative == "js/ezero_auto_signaling_config_pr261_staging_20261129.js":
        cfg = data.decode("utf-8")
        old_signaling = "wss://ezero-browser-signaling-pr266-staging-20261206.coma39658.workers.dev"
        if cfg.count(old_signaling) != 1 or cfg.count("enabled:true") != 1:
            raise RuntimeError("Unexpected PR266 signaling browser config: fail closed")
        cfg = cfg.replace(old_signaling, "wss://ezero-pr311-signaling-preview-20261227.coma39658.workers.dev", 1)
        data = cfg.encode("utf-8")
    if relative == "js/ezero_auto_signaling_lab_config_20261106.js":
        # This preview uses a DIFFERENT Cloudflare Worker whose one allowed
        # WebSocket Origin is the Cloudflare Pages HTTPS test hostname.
        current = data.decode("utf-8")
        old_ws = "wss://ezero-browser-signaling-pilot.coma39658.workers.dev"
        new_ws = "wss://ezero-browser-signaling-pr156-preview-v2.coma39658.workers.dev"
        if current.count(old_ws) != 1:
            raise RuntimeError("Unexpected signaling Worker source: fail closed")
        data = current.replace(old_ws, new_ws, 1).encode("utf-8")
    dest.write_bytes(data)

def linked_documents(source: str, source_name: str) -> None:
    path = ROOT / source_name
    for raw in ATTR.findall(source):
        candidate = local(raw, path.parent)
        if candidate is not None and candidate.suffix in ALLOWED_SUFFIXES:
            put(candidate)

call_html = (ROOT / CALL).read_text(encoding="utf-8")
build_marker = '<meta name="ezero-build-id" content="source-pr262-v1">'
if call_html.count(build_marker) != 1:
    raise RuntimeError("Missing or duplicate safe-update source build marker")
call_html = call_html.replace(
    build_marker,
    '<meta name="ezero-build-id" content="' + html.escape(short) + '">',
    1
)
privacy_html = (ROOT / PRIVACY).read_text(encoding="utf-8")
linked_documents(call_html, CALL)
linked_documents(privacy_html, PRIVACY)

# Keep strict Origin isolation. Replace ONLY this copy's CSP allowlist,
# never relax the existing production GitHub Pages signaling policy.
old_ws = "wss://ezero-browser-signaling-pilot.coma39658.workers.dev"
previous_pr266_ws = "wss://ezero-browser-signaling-pr266-staging-20261206.coma39658.workers.dev"
new_ws = "wss://ezero-pr311-signaling-preview-20261227.coma39658.workers.dev"
pr156_ws = "wss://ezero-browser-signaling-pr156-preview-v2.coma39658.workers.dev"
if call_html.count(old_ws) != 1 or call_html.count(previous_pr266_ws) != 1 or call_html.count(pr156_ws) != 1:
    raise RuntimeError("Unexpected PR261 signaling CSP: fail closed")
call_html = call_html.replace(old_ws, new_ws, 1)
# Remove both existing staging endpoints so this Pages preview can reach only its own Worker.
call_html = call_html.replace(previous_pr266_ws, "", 1)
call_html = call_html.replace(pr156_ws, "", 1)
# Permit only the isolated signed-inbox Worker on the Cloudflare Pages preview CSP.
old_inbox = "wss://ezero-trusted-friends-inbox-staging.coma39658.workers.dev"
legacy_inbox = "wss://ezero-trusted-inbox-pr156-preview-v2.coma39658.workers.dev"
source_inbox = "wss://ezero-trusted-inbox-pr261-staging-20261129.coma39658.workers.dev"
new_inbox = "wss://ezero-pr311-inbox-preview-20261227.coma39658.workers.dev"
if call_html.count(old_inbox) != 1 or call_html.count(legacy_inbox) != 1 or call_html.count(source_inbox) != 1:
    raise RuntimeError("Unexpected PR261 inbox CSP: fail closed")
# Remove retired endpoints and replace the PR261 Render-only endpoint with this isolated Pages Worker.
call_html = call_html.replace(old_inbox, "", 1)
call_html = call_html.replace(legacy_inbox, "", 1)
call_html = call_html.replace(source_inbox, new_inbox, 1)

# Existing scripts and media engine are not changed; only the preview copies
# of navigation, page metadata and incompatible inbox configuration differ.
old_site_url = "https://coma39658-ctrl.github.io/null-bench/" + CALL
call_html = call_html.replace(old_site_url, "./" + CALL)
call_html = call_html.replace(
    "https://coma39658-ctrl.github.io/null-bench/icon-512.png", "./icon-512.png")
call_html = call_html.replace(
    'href="./ezero_secure_connect_preview_v0_1.html#qr"',
    'href="./' + CALL + '#ezeroProfileFirstGate"')
call_html = call_html.replace(
    '<link rel="manifest" href="./secure-connect-staging.webmanifest">',
    '<link rel="manifest" href="./secure-connect-staging.webmanifest">\n'
    '<link rel="stylesheet" href="./css/ezero_pages_two_phone_stage_pr311_20261227.css">')
body = re.search(r"<body\b[^>]*>", call_html, re.I)
if not body:
    raise RuntimeError("Cannot find call page body")
notice = (
    '<aside class="ezero-stage-banner" role="note" aria-label="Staging test notice">'
    '<strong>🧪 E-ZERO Secure App — دو فونوں کے لیے ٹیسٹ ورژن</strong> '
    '<span>یہ عوامی پروڈکشن ورژن نہیں ہے۔ Build SHA (software version): '
    + html.escape(short)
    + ' — یہ فون کی مستقل شناخت نہیں ہے۔ محفوظ دوست کے لیے الگ Preview Inbox موجود ہے؛ کال کی کامیابی صرف حقیقی WebRTC کنکشن سے ثابت ہوگی۔ '
    'نام اور تصویر صرف آپ کی اجازت کے بعد verified WebRTC رابطے پر شیئر ہوتی ہیں۔'
    '</span></aside>')
call_html = call_html[:body.end()] + "\n" + notice + call_html[body.end():]

# Isolated Cloudflare Pages preview only: every build receives distinct JS/CSS URLs.
# A second phone must not silently reuse an older cached script/stylesheet
# when the HTML itself has changed. GitHub Pages assets stay untouched.
def asset_version(match: re.Match[str]) -> str:
    prefix, url = match.group(1), match.group(2)
    plain = url.split("?", 1)[0]
    if plain.startswith("./") and plain.endswith((".js", ".css")):
        return prefix + plain + "?build=" + short + '"'
    return match.group(0)
call_html = re.sub(r'((?:src|href)=")(\./[^"]+)"', asset_version, call_html)
(OUT / CALL).write_text(call_html, encoding="utf-8")

privacy_html = privacy_html.replace(
    'href="./ezero_secure_connect_live_p2p_v0_1.html"',
    'href="./' + CALL + '"')
privacy_html = privacy_html.replace(
    "<body>", '<body>\n<p class="ezero-privacy-stage">'
    '🧪 E-ZERO Secure App STAGING — آزمائشی ورژن؛ '
    'سگنلنگ سرور نیٹ ورک میٹاڈیٹا وصول کر سکتا ہے۔</p>', 1)
(OUT / PRIVACY).write_text(privacy_html, encoding="utf-8")

css = """
.ezero-stage-banner{position:relative;z-index:2;padding:12px 16px;margin:0 auto 8px;
background:#0f4937;color:#fff;border:2px solid #b89545;border-radius:10px;
font:600 14px/1.65 system-ui,sans-serif;max-width:1000px;text-align:center;}
.ezero-stage-banner strong{display:block;font-size:16px;color:#fff4c8;}
.ezero-stage-banner span{display:block;}
"""
(OUT / "css" / "ezero_pages_two_phone_stage_pr311_20261227.css").write_text(css, encoding="utf-8")
seen.add("css/ezero_pages_two_phone_stage_pr311_20261227.css")

landing = """<!doctype html><html lang="ur" dir="rtl"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>E-ZERO Secure App — TEST ONLY</title></head>
<body style="background:#092b20;color:white;font:17px system-ui;padding:24px;line-height:1.8">
<main><h1>🧪 E-ZERO Secure App — آزمائشی سائٹ</h1>
<p>یہ مستقل عوامی ورژن نہیں ہے۔ اس کا مقصد دو حقیقی فونوں پر QR، آڈیو، ویڈیو اور پروفائل کا تجرباتی ٹیسٹ ہے۔</p>
<p><a style="color:#bde6b0" href="./ezero_trusted_friends_staging_20261106.html">دو موبائلوں کا ٹیسٹ صفحہ کھولیں</a></p>
<p><a style="color:#bde6b0" href="https://coma39658-ctrl.github.io/null-bench/">اصل E-ZERO مرکزی ویب سائٹ</a></p>
</main></body></html>"""
# Browser-accessible, non-secret deployment diagnostic. Never reports a call as working.
diagnostic = """<!doctype html><html lang="ur" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self' https://ezero-pr311-inbox-preview-20261227.coma39658.workers.dev; base-uri 'none'">
<meta name="robots" content="noindex,nofollow"><title>E-ZERO Inbox Diagnostic</title></head>
<body style="background:#102b22;color:#fff;font:17px system-ui;padding:24px">
<h1>E-ZERO Inbox — سرور جانچ</h1><p id="result">جانچ شروع نہیں ہوئی</p>
<button id="check" type="button">سرور چیک کریں</button>
<p>یہ صرف سرور کی دستیابی کی جانچ ہے، کال یا دوستوں کے رابطے کا ثبوت نہیں۔</p>
<a style="color:#b5e5ca" href="./ezero_trusted_friends_staging_20261106.html">واپس</a>
<script src="./js/ezero_inbox_health_diagnostic_20261113.js"></script></body></html>"""
(OUT / "inbox-health-staging.html").write_text(diagnostic, encoding="utf-8")
health_js = """document.getElementById('check').addEventListener('click',async()=>{
const el=document.getElementById('result');el.textContent='سرور چیک ہو رہا ہے…';
try{const response=await fetch('https://ezero-pr311-inbox-preview-20261227.coma39658.workers.dev/health',{cache:'no-store',signal:AbortSignal.timeout(8000)});
const data=await response.json();
el.textContent=response.ok&&data.purpose==='trusted-inbox-staging'?'سرور نے درست جواب دیا؛ WebSocket اور کال ابھی غیر تصدیق شدہ ہیں':'سرور کا جواب غیر متوقع ہے: '+response.status;
}catch(e){el.textContent='براؤزر سے سرور کی تصدیق نہیں ہوئی (نیٹ ورک یا CORS)';}
});"""
(OUT / "js/ezero_inbox_health_diagnostic_20261113.js").write_text(health_js, encoding="utf-8")
(OUT / "index.html").write_text(landing, encoding="utf-8")
(OUT / "robots.txt").write_text("User-agent: *\nDisallow: /\n", encoding="utf-8")

# Preserve the Apache-2.0 legal notice when distributing the offline QR reader.
vendor_notice = ROOT / "js/vendor/LICENSE-jsQR-Apache-2.0.txt"
if not vendor_notice.is_file():
    raise RuntimeError("Bundled QR decoder license missing: fail closed")
license_dest = OUT / "licenses/jsQR-Apache-2.0.txt"
license_dest.parent.mkdir(parents=True, exist_ok=True)
shutil.copyfile(vendor_notice, license_dest)

# A build must never publish source control or unrelated project materials.
result_files = [p for p in OUT.rglob("*") if p.is_file()]
if not result_files or any(p.name.startswith(".") for p in result_files):
    raise RuntimeError("Invalid staging publication")
if not (OUT / "js/ezero_trusted_stage_signaling_v0_1.js").is_file():
    raise RuntimeError("QR signaling missing")
if not (OUT / "js/ezero_profile_first_verified_friends_v0_1.js").is_file():
    raise RuntimeError("Profile gating missing")
if not (OUT / "secure-connect-staging.webmanifest").is_file():
    raise RuntimeError("Isolated manifest missing")
if "enabled:true" not in (OUT / "js/ezero_trusted_inbox_stage_config_20261106.js").read_text():
    raise RuntimeError("Isolated PR311 staging inbox must remain enabled")
signaling_config = OUT / "js/ezero_auto_signaling_config_pr261_staging_20261129.js"
signaling_endpoint = "wss://ezero-pr311-signaling-preview-20261227.coma39658.workers.dev"
pr156_signaling_endpoint = "wss://ezero-browser-signaling-pr156-preview-v2.coma39658.workers.dev"
if not signaling_config.is_file() or signaling_endpoint not in signaling_config.read_text():
    raise RuntimeError("Dedicated PR311 signaling Worker not bound in browser config")
if pr156_signaling_endpoint in (OUT / CALL).read_text():
    raise RuntimeError("PR156 signaling endpoint must not be published in PR311 preview")
if "wss://ezero-browser-signaling-pr266-staging-20261206.coma39658.workers.dev" in (OUT / CALL).read_text():
    raise RuntimeError("Previous PR266 signaling endpoint must not be published in PR311 preview")
if signaling_endpoint not in (OUT / CALL).read_text():
    raise RuntimeError("Dedicated PR311 signaling WSS missing from browser CSP")
if "wss://ezero-pr311-inbox-preview-20261227.coma39658.workers.dev" not in (OUT / CALL).read_text():
    raise RuntimeError("PR311 signed inbox WSS missing from browser CSP")
if "wss://ezero-trusted-inbox-pr156-preview-v2.coma39658.workers.dev" in (OUT / CALL).read_text():
    raise RuntimeError("Legacy PR156 inbox fallback must not be published in PR311 preview")
if "wss://ezero-pr311-inbox-preview-20261227.coma39658.workers.dev" not in (OUT / "js/ezero_trusted_inbox_stage_config_20261106.js").read_text():
    raise RuntimeError("PR311 signed inbox WSS missing from browser config")
if "wss://ezero-pr311-signaling-preview-20261227.coma39658.workers.dev" not in (OUT / CALL).read_text():
    raise RuntimeError("Dedicated PR311 signaling WSS missing from preview Content Security Policy")
print(f"PR311_PAGES_STATIC_BUNDLE_PASS files={len(result_files)} commit={short}")

# PR311 Pages isolation: pin the branch alias; never accept arbitrary Pages origins.
PAGES_ORIGIN = "https://ezero-pr311-cloudflare-pages-isolation-20261227.ezero-pr311-isolated-staging.pages.dev"
if PAGES_ORIGIN not in (OUT / CALL).read_text(encoding="utf-8"):
    # Origin is bound by the dedicated Worker configurations; this marker makes the intended
    # Pages hostname explicit in the build output for the deployment preflight.
    (OUT / "pages-preview-origin.txt").write_text(PAGES_ORIGIN + "\n", encoding="utf-8")
else:
    raise RuntimeError("Unexpected Pages origin leaked into source HTML; fail closed")

#!/usr/bin/env python3
"""Build a local-only, static Cloudflare preview bundle for PR #313.

This builder copies only local assets referenced by the E-ZERO staging page.
It deliberately disables all network signaling in the preview CSP and never
contacts Cloudflare, Render, GitHub Pages, or existing E-ZERO Workers.
"""
from __future__ import annotations

import json
import re
import shutil
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dist_ezero_pr313_cloudflare_preview"
PAGE = "ezero_trusted_friends_staging_20261106.html"
ALLOWED = {".css", ".js", ".png", ".jpg", ".jpeg", ".webp", ".svg", ".webmanifest", ".ico", ".woff", ".woff2"}
ATTR = re.compile(r"""(?:src|href)\s*=\s*["']([^"']+)["']""", re.I)
CSS_URL = re.compile(r"""url\(\s*["']?([^)"']+)["']?\s*\)""", re.I)

if OUT.exists():
    shutil.rmtree(OUT)
OUT.mkdir(parents=True)
seen: set[str] = set()

def resolve_local(raw: str, parent: Path) -> Path | None:
    value = raw.strip()
    if not value or value.startswith(("data:", "http:", "https:", "blob:", "#", "//", "mailto:", "tel:")):
        return None
    path = urlsplit(value).path
    if not path.startswith(("./", "../")):
        return None
    candidate = (parent / path).resolve()
    try:
        candidate.relative_to(ROOT)
    except ValueError as exc:
        raise RuntimeError("Asset escapes repository: " + value) from exc
    return candidate

def copy_asset(path: Path) -> None:
    rel = path.relative_to(ROOT).as_posix()
    if rel in seen:
        return
    if path.suffix.lower() not in ALLOWED:
        return
    if not path.is_file():
        raise RuntimeError("Missing local preview asset: " + rel)
    seen.add(rel)
    target = OUT / rel
    target.parent.mkdir(parents=True, exist_ok=True)
    data = path.read_bytes()
    if path.suffix.lower() == ".css":
        css = data.decode("utf-8")
        for raw in CSS_URL.findall(css):
            asset = resolve_local(raw, path.parent)
            if asset is not None:
                copy_asset(asset)
    elif path.suffix.lower() == ".webmanifest":
        manifest = json.loads(data)
        for item in manifest.get("icons", []):
            asset = resolve_local(item.get("src", ""), path.parent)
            if asset is not None:
                copy_asset(asset)
    target.write_bytes(data)

source = (ROOT / PAGE).read_text(encoding="utf-8")
for raw in ATTR.findall(source):
    asset = resolve_local(raw, ROOT)
    if asset is not None:
        copy_asset(asset)

# Make this preview strictly static: no WebSocket, fetch, signaling, or
# external Worker requests. Friend storage/UI can be examined locally only.
csp = re.compile(r'(<meta\s+http-equiv=["\']Content-Security-Policy["\']\s+content=["\'])(.*?)(["\']\s*/?>)', re.I)
source, count = csp.subn(
    r"\1default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'\3",
    source, count=1
)
if count != 1:
    raise RuntimeError("Expected exactly one CSP meta tag; refusing unsafe preview build")

source = re.sub(
    r'<meta name="ezero-build-id" content="[^"]*">',
    '<meta name="ezero-build-id" content="pr313-static-preview-20261224">',
    source, count=1
)
source = source.replace(
    '<meta name="robots" content="noindex,nofollow">',
    '<meta name="robots" content="noindex,nofollow">\n<meta name="referrer" content="no-referrer">'
)
banner = (
    '<aside role="note" class="ezero-static-preview-warning">'
    '<strong>E-ZERO PR #313 — STATIC PREVIEW ONLY</strong><br>'
    'یہ صرف UI اور مقامی Friend Store جانچ ہے۔ حقیقی کال، سگنلنگ، Worker یا آف لائن بیل اس Preview میں فعال نہیں۔'
    '</aside>'
)
source, body_count = re.subn(r'(<body\b[^>]*>)', r'\1\n' + banner, source, count=1, flags=re.I)
if body_count != 1:
    raise RuntimeError("Could not add static-preview safety banner")

# The preview CSP intentionally blocks inline styles. Keep the warning banner
# visibly styled through a same-origin stylesheet instead of a style attribute.
preview_css = (
    ".ezero-static-preview-warning{margin:8px;padding:10px;border:2px solid #b7791f;"
    "border-radius:10px;background:#fff8e6;color:#4a3510}"
)
(OUT / "ezero-static-preview.css").write_text(preview_css, encoding="utf-8")
source, head_count = re.subn(
    r"(</head\s*>)",
    lambda match: '<link rel="stylesheet" href="./ezero-static-preview.css">\\n' + match.group(1),
    source,
    count=1,
    flags=re.I,
)
if head_count != 1:
    raise RuntimeError("Could not attach same-origin static-preview stylesheet")
if 'class="ezero-static-preview-warning"' not in source or 'style=' in banner:
    raise RuntimeError("Static-preview warning markup failed CSP-safe validation")
(OUT / PAGE).write_text(source, encoding="utf-8")

(OUT / "index.html").write_text(
    '<!doctype html><html lang="ur" dir="rtl"><meta charset="utf-8">'
    '<meta name="robots" content="noindex,nofollow">'
    '<meta name="referrer" content="no-referrer">'
    '<title>E-ZERO PR313 Static Preview</title>'
    '<p>PR #313 static UI preview only.</p>'
    '<p><a href="./' + PAGE + '">E-ZERO محفوظ دوست — Preview کھولیں</a></p></html>',
    encoding="utf-8"
)

if not (OUT / PAGE).is_file() or not seen:
    raise RuntimeError("Static preview output is empty")
print("PASS: static-only PR313 bundle built; copied", len(seen), "local assets")
print("PASS: preview CSP permits connect-src self only; no Worker endpoint is enabled")

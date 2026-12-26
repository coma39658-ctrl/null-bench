#!/usr/bin/env python3
"""Build a fail-closed, minimal E-ZERO Secure Connect + existing Qwen preview bundle."""
from __future__ import annotations
import json
import re
import shutil
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dist_ezero_secure_qwen_preview_20261226"
ENTRY = (
    "ezero_secure_connect_communications_v0_3.html",
    "ezero_ai_studio_v0_1.html",
)
ALLOWED = {
    ".html", ".css", ".js", ".mjs", ".webmanifest", ".json",
    ".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".ico",
    ".woff", ".woff2", ".ttf", ".otf", ".mp3", ".wav", ".ogg",
    ".mp4", ".webm", ".wasm", ".txt",
}
ATTR = re.compile(r"""(?:src|href|poster|data-src)\s*=\s*["']([^"']+)["']""", re.I)
CSS_URL = re.compile(r"""url\(\s*["']?([^)"']+)["']?\s*\)""", re.I)
CSS_IMPORT = re.compile(r"""@import\s+(?:url\()?\s*["']([^"']+)["']""", re.I)
JS_IMPORT = re.compile(r"""(?:\\bimport\\s+(?:[^'"]*?\\s+from\\s+)?|\\bimport\\s*\\()\\s*["']([^"']+)["']""")
seen: set[str] = set()
queue = list(ENTRY)

def local_ref(parent: Path, raw: str) -> Path | None:
    raw = raw.strip()
    if not raw or raw.startswith(("#", "//")):
        return None
    parts = urlsplit(raw)
    if parts.scheme or parts.netloc or not parts.path:
        return None
    decoded = unquote(parts.path)
    if not decoded.startswith(("./", "../")):
        return None
    candidate = (parent / decoded).resolve()
    try:
        candidate.relative_to(ROOT)
    except ValueError as exc:
        raise RuntimeError(f"Path escapes repository: {parent.relative_to(ROOT)} -> {raw}") from exc
    if candidate.suffix.lower() not in ALLOWED:
        raise RuntimeError(f"Disallowed local asset type: {candidate.relative_to(ROOT)}")
    return candidate

def add(parent: Path, raw: str) -> None:
    item = local_ref(parent, raw)
    if item is not None:
        rel = item.relative_to(ROOT).as_posix()
        if rel not in seen:
            queue.append(rel)

if OUT.exists():
    shutil.rmtree(OUT)
OUT.mkdir(parents=True)
while queue:
    rel = queue.pop(0)
    if rel in seen:
        continue
    source = (ROOT / rel).resolve()
    try:
        source.relative_to(ROOT)
    except ValueError as exc:
        raise RuntimeError(f"Resolved path escapes repository: {rel}") from exc
    if not source.is_file() or source.suffix.lower() not in ALLOWED:
        raise RuntimeError(f"Missing or disallowed dependency: {rel}")
    seen.add(rel)
    body = source.read_bytes()
    text = body.decode("utf-8") if source.suffix.lower() not in {".png", ".jpg", ".jpeg", ".webp", ".gif", ".ico", ".woff", ".woff2", ".ttf", ".otf", ".mp3", ".wav", ".ogg", ".mp4", ".webm", ".wasm"} else ""
    ext = source.suffix.lower()
    if ext == ".html":
        for match in ATTR.finditer(text):
            add(source.parent, match.group(1))
        for match in re.finditer(r"""srcset\s*=\s*["']([^"']+)["']""", text, re.I):
            for candidate in match.group(1).split(","):
                add(source.parent, candidate.strip().split()[0])
    elif ext == ".css":
        for pattern in (CSS_URL, CSS_IMPORT):
            for match in pattern.finditer(text):
                add(source.parent, match.group(1))
    elif ext in {".js", ".mjs"}:
        for match in JS_IMPORT.finditer(text):
            add(source.parent, match.group(1))
        if rel == "js/ezero_secure_connect_public_entry_redirect_v0_1.js":
            # Preview-only exception: keep this app page open on its isolated Render host.
            old_guard = 'if(host==="localhost"||host==="127.0.0.1")return;'
            new_guard = 'if(host==="localhost"||host==="127.0.0.1"||host.endsWith(".onrender.com"))return;'
            if text.count(old_guard) != 1:
                raise RuntimeError("Unexpected entry redirect guard; fail closed")
            text = text.replace(old_guard, new_guard, 1)
            body = text.encode("utf-8")
    elif ext in {".webmanifest", ".json"}:
        try:
            manifest = json.loads(text)
        except json.JSONDecodeError as exc:
            raise RuntimeError(f"Invalid JSON manifest: {rel}") from exc
        for icon in manifest.get("icons", []) if isinstance(manifest, dict) else []:
            if icon.get("src"):
                add(source.parent, icon["src"])
    dest = OUT / rel
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, dest)

# Add a noindex landing page and explicit crawler exclusion; never publish the repository root.
(OUT / "index.html").write_text("""<!doctype html><html lang="ur" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>E-ZERO isolated preview</title></head><body><h1>E-ZERO محدود Preview</h1><p><a href="./ezero_secure_connect_communications_v0_3.html">Secure Connect کھولیں</a></p><p><a href="./ezero_ai_studio_v0_1.html">موجودہ Qwen AI Studio کھولیں</a></p><p>یہ آزمائشی سائٹ ہے؛ Production نہیں۔</p></body></html>""", encoding="utf-8")
(OUT / "robots.txt").write_text("User-agent: *\nDisallow: /\n", encoding="utf-8")
files = sorted(p.relative_to(OUT).as_posix() for p in OUT.rglob("*") if p.is_file())
if not all((OUT / p).is_file() for p in files) or not set(ENTRY).issubset(seen):
    raise RuntimeError("Bundle integrity check failed")
if any(p.startswith(".") or "/." in p for p in files):
    raise RuntimeError("Hidden/control files must never be published")
print(f"SAFE_PREVIEW_BUNDLE_PASS files={len(files)} bytes={sum((OUT/p).stat().st_size for p in files)}")
print("ENTRYPOINTS=" + ",".join(ENTRY))

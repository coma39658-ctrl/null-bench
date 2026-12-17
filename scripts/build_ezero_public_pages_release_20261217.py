#!/usr/bin/env python3
"""Build a minimal GitHub Pages artifact for the frozen E-ZERO public release candidate.

This copies only the saved-friend call page, its local CSS/JS/vendor assets,
manifest/icons, and privacy page. It never copies repository docs, tests,
workflow files, source records, or private test data.
"""
from __future__ import annotations
import json
import re
import shutil
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dist_ezero_public_pages"
CALL = "ezero_trusted_friends_staging_20261106.html"
PRIVACY = "ezero_secure_connect_privacy_v0_2.html"
MANIFEST = "secure-connect-staging.webmanifest"
ALLOWED = {".css", ".js", ".png", ".svg", ".webmanifest", ".woff", ".woff2", ".jpg", ".jpeg", ".webp"}
ATTR = re.compile(r"""(?:src|href)\s*=\s*["']([^"'<>]+)["']""", re.I)
CSS_URL = re.compile(r"""url\(\s*["']?([^)"']+)["']?\s*\)""", re.I)
seen: set[str] = set()

def local_ref(raw: str, parent: Path) -> Path | None:
    value = raw.strip()
    if not value or value.startswith(("data:", "http:", "https:", "blob:", "#", "//", "mailto:", "javascript:")):
        return None
    path = urlsplit(value).path
    if not path.startswith(("./", "../")):
        return None
    target = (parent / path).resolve()
    try:
        target.relative_to(ROOT)
    except ValueError as exc:
        raise RuntimeError("Static path escapes repository root: " + raw) from exc
    return target

def copy_asset(source: Path) -> None:
    rel = source.relative_to(ROOT).as_posix()
    if rel in seen:
        return
    if not source.is_file():
        raise RuntimeError("Missing required public asset: " + rel)
    if source.suffix.lower() not in ALLOWED:
        raise RuntimeError("Disallowed asset type in public bundle: " + rel)
    seen.add(rel)
    target = OUT / rel
    target.parent.mkdir(parents=True, exist_ok=True)
    data = source.read_bytes()
    if source.suffix.lower() == ".css":
        css = data.decode("utf-8")
        for raw in CSS_URL.findall(css):
            dep = local_ref(raw, source.parent)
            if dep is not None:
                copy_asset(dep)
    if source.name == MANIFEST:
        manifest = json.loads(data.decode("utf-8"))
        for icon in manifest.get("icons", []):
            dep = local_ref(icon.get("src", ""), source.parent)
            if dep is not None:
                copy_asset(dep)
    target.write_bytes(data)

def collect_html_assets(filename: str) -> None:
    source = ROOT / filename
    html = source.read_text(encoding="utf-8")
    for raw in ATTR.findall(html):
        dep = local_ref(raw, source.parent)
        if dep is not None and dep.suffix.lower() in ALLOWED:
            copy_asset(dep)

def main() -> None:
    page = (ROOT / CALL).read_text(encoding="utf-8")
    if '<meta name="robots" content="index,follow">' not in page:
        raise RuntimeError("Public page must explicitly enable indexing.")
    if "ezero-browser-signaling-public-pages-20261217.coma39658.workers.dev" not in page:
        raise RuntimeError("Public signaling Worker missing from page CSP.")
    if "ezero-trusted-inbox-public-pages-20261217.coma39658.workers.dev" not in page:
        raise RuntimeError("Public Trusted Inbox Worker missing from page CSP.")
    if "ezero-browser-signaling-pr266-staging-20261206" in page or "ezero-trusted-inbox-pr261-staging-20261129" in page:
        raise RuntimeError("Preview Worker hostname leaked into public page.")
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)
    collect_html_assets(CALL)
    collect_html_assets(PRIVACY)
    # The app's back link points to ./index.html; keep the repository's existing
    # unrelated root index out of the public artifact and provide a small E-ZERO landing page.
    landing = """<!doctype html>
<html lang="ur" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="index,follow">
<meta name="theme-color" content="#0b3426">
<title>E-ZERO Secure Connect</title></head>
<body style="font-family:system-ui,sans-serif;background:#0b3426;color:#fff;max-width:760px;margin:3rem auto;padding:1.5rem;line-height:1.8">
<h1>E-ZERO محفوظ دوست</h1>
<p>محفوظ دوستوں سے رابطے اور دو فونوں کے درمیان کال کے لیے E-ZERO Secure Connect کھولیں۔</p>
<p><a style="color:#d9f99d" href="./ezero_trusted_friends_staging_20261106.html">E-ZERO محفوظ دوست کھولیں</a></p>
<p><a style="color:#d9f99d" href="./ezero_secure_connect_privacy_v0_2.html">رازداری کی پالیسی</a></p>
</body></html>
"""
    (OUT / "index.html").write_text(landing, encoding="utf-8")
    shutil.copy2(ROOT / CALL, OUT / CALL)
    shutil.copy2(ROOT / PRIVACY, OUT / PRIVACY)
    # Every collected asset path is now present. Record a deterministic manifest.
    missing = [p for p in sorted(seen) if not (OUT / p).is_file()]
    if missing:
        raise RuntimeError("Public artifact dependency closure incomplete: " + ", ".join(missing))
    report = {
        "source_baseline": "a05c500531893b5f1b1d94ba4a81d397d0a29742",
        "call_page": CALL,
        "asset_count": len(seen),
        "assets": sorted(seen),
        "preview_workers_included": False,
        "private_test_data_included": False,
    }
    (OUT / "release-assets.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print("EZERO_PUBLIC_PAGES_BUNDLE_PASS")
    print("PUBLIC_ASSET_COUNT=" + str(len(seen)))
    print("OUTPUT=" + str(OUT))

if __name__ == "__main__":
    main()

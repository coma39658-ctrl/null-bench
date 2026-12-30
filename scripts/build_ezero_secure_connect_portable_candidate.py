#!/usr/bin/env python3
"""Build an isolated Secure Connect route candidate without modifying source files."""
from __future__ import annotations

import hashlib
import json
import re
import shutil
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist_ezero_secure_connect_candidate"
OUT = DIST / "secure-connect"
ENTRY = "ezero_trusted_friends_staging_20261106.html"
TARGET = "https://coma39658-ctrl.github.io/null-bench/secure-connect/"
LOCAL_REF = re.compile(r'''(?:src|href)=["']([^"'#]+)["']''', re.I)


def local_path(ref: str) -> str | None:
    path = urlsplit(ref).path.removeprefix("./")
    if not path or path.startswith("/") or path == "index.html":
        return None
    if ".." in Path(path).parts:
        raise SystemExit(f"Unsafe parent-relative asset reference: {ref}")
    return path


def main() -> None:
    source = ROOT / ENTRY
    manifest_source = ROOT / "secure-connect-staging.webmanifest"
    if not source.is_file() or not manifest_source.is_file():
        raise SystemExit("Required source HTML or staging manifest is missing")

    if DIST.exists():
        shutil.rmtree(DIST)
    OUT.mkdir(parents=True)

    # Keep existing CSS/JS trees intact so runtime imports and vendor assets work.
    for directory in ("css", "js"):
        src_dir = ROOT / directory
        if not src_dir.is_dir():
            raise SystemExit(f"Required asset directory missing: {directory}")
        shutil.copytree(src_dir, OUT / directory)

    for icon in ("icon-192.png", "icon-512.png"):
        src_icon = ROOT / icon
        if not src_icon.is_file():
            raise SystemExit(f"Required app icon missing: {icon}")
        shutil.copy2(src_icon, OUT / icon)

    # Copy only Secure Connect HTML dependencies. Never package the central
    # index or unrelated E-ZERO modules into this standalone route candidate.
    pending = [source]
    copied: set[str] = set()
    while pending:
        page = pending.pop()
        rel_page = page.relative_to(ROOT).as_posix()
        if rel_page in copied:
            continue
        copied.add(rel_page)
        html = page.read_text(encoding="utf-8")
        for match in LOCAL_REF.finditer(html):
            rel = local_path(match.group(1))
            if not rel or rel.startswith(("css/", "js/")) or rel in ("icon-192.png", "icon-512.png"):
                continue
            candidate = ROOT / rel
            if not candidate.is_file():
                raise SystemExit(f"Missing local dependency referenced by {rel_page}: {rel}")
            if candidate.suffix.lower() == ".html":
                if candidate.name.startswith(("ezero_secure_connect_", "ezero_trusted_friends_")):
                    pending.append(candidate)
                else:
                    raise SystemExit(f"Unexpected non-Secure-Connect HTML dependency: {rel}")
            else:
                destination = OUT / rel
                destination.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(candidate, destination)

    for rel in sorted(copied):
        src = ROOT / rel
        html = src.read_text(encoding="utf-8")
        if rel == ENTRY:
            html = html.replace('./secure-connect-staging.webmanifest', './manifest.webmanifest')
            html = re.sub(
                r'(<meta\s+property="og:url"\s+content=")[^"]*(")',
                r'\1' + TARGET + r'\2', html, flags=re.I
            )
            html = html.replace('href="./index.html"', 'href="../../index.html"')
            html = html.replace(
                'href="https://coma39658-ctrl.github.io/null-bench/ezero_trusted_friends_staging_20261106.html"',
                f'href="{TARGET}"'
            )
        else:
            html = html.replace('href="./index.html"', 'href="../../index.html"')
        (OUT / Path(rel).name).write_text(html, encoding="utf-8")

    original_manifest = json.loads(manifest_source.read_text(encoding="utf-8"))
    original_manifest["id"] = "./"
    original_manifest["start_url"] = "./"
    original_manifest["scope"] = "./"
    original_manifest["shortcuts"] = [
        {**shortcut, "url": "./"} for shortcut in original_manifest.get("shortcuts", [])
    ]
    original_manifest["name"] = "E-ZERO Secure Connect"
    original_manifest["short_name"] = "E-ZERO Connect"
    (OUT / "manifest.webmanifest").write_text(
        json.dumps(original_manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8"
    )

    report = {
        "candidate_only": True,
        "published": False,
        "target_url": TARGET,
        "entry": ENTRY,
        "entry_sha256": hashlib.sha256((OUT / ENTRY).read_bytes()).hexdigest(),
        "source_entry_sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
        "copied_html": sorted(copied),
        "manifest": "manifest.webmanifest",
    }
    report_path = DIST / "build-report.json"
    report_path.write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8"
    )
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()

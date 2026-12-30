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
PRIVACY = "ezero_secure_connect_privacy_v0_2.html"
TARGET = "https://coma39658-ctrl.github.io/null-bench/secure-connect/"
COSMIC_PATTERN = "ezero_secure_chat_cosmic_pattern_v0_1.svg"


def main() -> None:
    source = ROOT / ENTRY
    manifest_source = ROOT / "secure-connect-staging.webmanifest"
    privacy_source = ROOT / PRIVACY
    pattern_source = ROOT / "assets" / COSMIC_PATTERN
    for path, label in (
        (source, "Secure Connect entry HTML"),
        (manifest_source, "staging manifest"),
        (privacy_source, "Secure Connect privacy page"),
        (pattern_source, "Secure Connect decorative SVG asset"),
    ):
        if not path.is_file():
            raise SystemExit(f"Required {label} is missing: {path.relative_to(ROOT)}")

    if DIST.exists():
        shutil.rmtree(DIST)
    OUT.mkdir(parents=True)

    # Keep complete CSS/JS trees intact so relative imports and vendor assets work.
    for directory in ("css", "js"):
        src_dir = ROOT / directory
        if not src_dir.is_dir():
            raise SystemExit(f"Required asset directory missing: {directory}")
        shutil.copytree(src_dir, OUT / directory)

    # The nested candidate has no local index.html. Correct only copied runtime
    # navigation assignments so the parent-site link resolves to the site root.
    back_link_pattern = re.compile(r"""(back\.href\s*=\s*["'])\./index\.html(["'])""")
    for script in (OUT / "js").rglob("*.js"):
        runtime = script.read_text(encoding="utf-8")
        runtime, _ = back_link_pattern.subn(r"\1../index.html\2", runtime)
        script.write_text(runtime, encoding="utf-8")

    # Include only the SVG referenced by the Secure Connect stylesheet.
    (OUT / "assets").mkdir()
    shutil.copy2(pattern_source, OUT / "assets" / COSMIC_PATTERN)

    for icon in ("icon-192.png", "icon-512.png"):
        src_icon = ROOT / icon
        if not src_icon.is_file():
            raise SystemExit(f"Required app icon missing: {icon}")
        shutil.copy2(src_icon, OUT / icon)

    copied = {ENTRY, PRIVACY}
    for rel in sorted(copied):
        src = ROOT / rel
        html = src.read_text(encoding="utf-8")
        if rel == ENTRY:
            html = html.replace("./secure-connect-staging.webmanifest", "./manifest.webmanifest")
            html = re.sub(
                r'(<meta\s+property="og:url"\s+content=")[^"]*(")',
                r"\1" + TARGET + r"\2", html, flags=re.I
            )
            # The icon is copied beside the candidate entry, not at the site root.
            html = re.sub(
                r'(<meta\s+property="og:image"\s+content=")[^"]*icon-512\.png(")',
                r"\1" + TARGET + "icon-512.png" + r"\2", html, flags=re.I
            )
            # The route is /null-bench/secure-connect/, so its parent is the site root.
            html = html.replace('href="./index.html"', 'href="../index.html"')
            html = html.replace(
                'href="./ezero_secure_connect_preview_v0_1.html#qr"',
                'href="../ezero_secure_connect_preview_v0_1.html#qr"'
            )
            html = html.replace(
                'href="https://coma39658-ctrl.github.io/null-bench/ezero_trusted_friends_staging_20261106.html"',
                f'href="{TARGET}"'
            )
        else:
            # Keep privacy policy beside the standalone entry page.
            html = html.replace(
                'href="./ezero_secure_connect_live_p2p_v0_1.html"',
                f'href="./{ENTRY}"'
            )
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
        "copied_extra_assets": ["assets/" + COSMIC_PATTERN],
        "manifest": "manifest.webmanifest",
    }
    (DIST / "build-report.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8"
    )
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()

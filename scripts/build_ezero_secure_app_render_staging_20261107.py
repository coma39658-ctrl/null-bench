#!/usr/bin/env python3
"""Build an isolated, local-only E-ZERO Public QR onboarding test preview."""
from pathlib import Path
import os
import re
import shutil

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dist_ezero_secure_app_two_phone_staging"
HTML = "ezero_public_home_prototype_20261216.html"
ASSETS = (
    "js/ezero_public_saved_friends_readonly_20261216.js",
    "js/ezero_public_qr_friend_onboarding_20261216.js",
)
if OUT.exists():
    shutil.rmtree(OUT)
(OUT / "js").mkdir(parents=True)
page = (ROOT / HTML).read_text(encoding="utf-8")
if 'data-public-ui-contract="qr-onboarding-v1"' not in page:
    raise SystemExit("Public QR onboarding contract marker missing")
if "ezero-public-save-friend" not in page or "ezero-public-scan-qr" not in page:
    raise SystemExit("QR controls missing")
if "https://coma39658-ctrl.github.io" not in (ROOT / ASSETS[1]).read_text(encoding="utf-8"):
    raise SystemExit("Canonical identity origin binding missing")
page = page.replace(
    '<meta name="viewport"',
    '<meta name="robots" content="noindex,nofollow">\\n  <meta name="viewport"',
    1,
)
banner = (
    '<aside role="note" aria-label="QR test only" '
    'style="margin:10px;padding:12px;border:2px solid #b89545;border-radius:12px;'
    'background:#fff8e8;color:#513d12;text-align:center;font-weight:700">'
    '🧪 عارضی QR ٹیسٹ — عوامی ریلیز نہیں۔ کال، Worker اور فون کی مستقل شناخت اس ٹیسٹ میں شامل نہیں۔'
    '</aside>'
)
page = page.replace("<body>", "<body>\\n" + banner, 1)
(OUT / "index.html").write_text(page, encoding="utf-8")
for asset in ASSETS:
    source = ROOT / asset
    if not source.is_file():
        raise SystemExit("Missing QR test asset: " + asset)
    target = OUT / asset
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, target)
(OUT / "robots.txt").write_text("User-agent: *\\nDisallow: /\\n", encoding="utf-8")
files = [p for p in OUT.rglob("*") if p.is_file()]
if len(files) != 4:
    raise SystemExit("Unexpected published file set: " + str(len(files)))
print("PUBLIC_QR_ONBOARDING_PREVIEW_BUILD_PASS files=4 commit=" +
      os.environ.get("RENDER_GIT_COMMIT", "unknown")[:12])

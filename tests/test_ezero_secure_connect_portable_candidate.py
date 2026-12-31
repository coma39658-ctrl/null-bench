import hashlib
import json
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "build_ezero_secure_connect_portable_candidate.py"
OUT = ROOT / "dist_ezero_secure_connect_candidate"
ROUTE = OUT / "secure-connect"
ENTRY = "ezero_trusted_friends_staging_20261106.html"
PRIVACY = "ezero_secure_connect_privacy_v0_2.html"
PATTERN = "ezero_secure_chat_cosmic_pattern_v0_1.svg"
TARGET = "https://coma39658-ctrl.github.io/null-bench/secure-connect/"


class PortableCandidateBuildTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        subprocess.run([sys.executable, str(SCRIPT)], cwd=ROOT, check=True, capture_output=True, text=True)

    def test_build_is_candidate_only_and_not_published(self):
        report = json.loads((OUT / "build-report.json").read_text(encoding="utf-8"))
        self.assertTrue(report["candidate_only"])
        self.assertFalse(report["published"])
        self.assertEqual(report["target_url"], TARGET)

    def test_entry_runtime_assets_icons_and_css_background_exist(self):
        self.assertTrue((ROUTE / ENTRY).is_file())
        self.assertTrue((ROUTE / "css").is_dir())
        self.assertTrue((ROUTE / "js" / "ezero_trusted_friend_foreground_client_candidate_v0_1.js").is_file())
        self.assertTrue((ROUTE / "js" / "vendor" / "ezero-qrcode-generator-mit.js").is_file())
        self.assertTrue((ROUTE / "icon-192.png").is_file())
        self.assertTrue((ROUTE / "icon-512.png").is_file())
        self.assertTrue((ROUTE / "assets" / PATTERN).is_file())
        css = (ROUTE / "css" / "ezero_secure_connect_modern_communications_v0_3.css").read_text(encoding="utf-8")
        self.assertIn('url("../assets/' + PATTERN + '")', css)

    def test_manifest_scope_and_start_url_are_self_contained(self):
        manifest = json.loads((ROUTE / "manifest.webmanifest").read_text(encoding="utf-8"))
        self.assertEqual(manifest["id"], "./")
        self.assertEqual(manifest["start_url"], "./")
        self.assertEqual(manifest["scope"], "./")
        self.assertTrue(all(x["url"] == "./" for x in manifest.get("shortcuts", [])))

    def test_entry_links_resolve_to_candidate_or_central_site(self):
        html = (ROUTE / ENTRY).read_text(encoding="utf-8")
        self.assertIn('href="./manifest.webmanifest"', html)
        self.assertIn('href="../index.html"', html)
        self.assertIn('href="../ezero_secure_connect_preview_v0_1.html#qr"', html)
        self.assertIn('href="./' + PRIVACY + '"', html)
        self.assertIn('href="' + TARGET + '"', html)
        self.assertIn('content="' + TARGET + '"', html)
        self.assertNotIn('href="../../index.html"', html)

    def test_runtime_back_links_resolve_to_central_site(self):
        expected = (
            "ezero_unified_nav_v0_1.js",
            "ezero_one_request_lab_20261106.js",
            "ezero_trusted_stage_one_request_v0_1.js",
        )
        for name in expected:
            runtime = (ROUTE / "js" / name).read_text(encoding="utf-8")
            self.assertIn('back.href="../index.html"', runtime)
            self.assertNotIn('back.href="./index.html"', runtime)

    def test_open_graph_image_uses_candidate_local_icon(self):
        html = (ROUTE / ENTRY).read_text(encoding="utf-8")
        self.assertIn(
            '<meta property="og:image" content="' + TARGET + 'icon-512.png">',
            html,
        )
        self.assertNotIn(
            'https://coma39658-ctrl.github.io/null-bench/icon-512.png',
            html,
        )

    def test_privacy_back_link_returns_to_candidate_entry(self):
        html = (ROUTE / PRIVACY).read_text(encoding="utf-8")
        self.assertIn('href="./' + ENTRY + '"', html)
        self.assertNotIn('ezero_secure_connect_live_p2p_v0_1.html', html)

    def test_candidate_does_not_package_central_home_or_unrelated_modules(self):
        self.assertFalse((ROUTE / "index.html").exists())
        report = json.loads((OUT / "build-report.json").read_text(encoding="utf-8"))
        self.assertTrue(all(Path(name).name.startswith(("ezero_secure_connect_", "ezero_trusted_friends_")) for name in report["copied_html"]))
        self.assertIn(ENTRY, report["copied_html"])
        self.assertIn(PRIVACY, report["copied_html"])
        self.assertNotIn("index.html", report["copied_html"])
        self.assertEqual(report["copied_extra_assets"], ["assets/" + PATTERN])

    def test_build_preserves_original_entry_bytes(self):
        report = json.loads((OUT / "build-report.json").read_text(encoding="utf-8"))
        self.assertEqual(report["source_entry_sha256"], hashlib.sha256((ROOT / ENTRY).read_bytes()).hexdigest())
        self.assertTrue((ROOT / "secure-connect-staging.webmanifest").is_file())


if __name__ == "__main__":
    unittest.main()

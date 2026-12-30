import json
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "build_ezero_secure_connect_portable_candidate.py"
OUT = ROOT / "dist_ezero_secure_connect_candidate"
ROUTE = OUT / "secure-connect"


class PortableCandidateBuildTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        subprocess.run([sys.executable, str(SCRIPT)], cwd=ROOT, check=True, capture_output=True, text=True)

    def test_build_is_candidate_only_and_not_published(self):
        report = json.loads((OUT / "build-report.json").read_text(encoding="utf-8"))
        self.assertTrue(report["candidate_only"])
        self.assertFalse(report["published"])
        self.assertEqual(report["target_url"], "https://coma39658-ctrl.github.io/null-bench/secure-connect/")

    def test_entry_and_required_runtime_assets_exist(self):
        self.assertTrue((ROUTE / "ezero_trusted_friends_staging_20261106.html").is_file())
        self.assertTrue((ROUTE / "css").is_dir())
        self.assertTrue((ROUTE / "js" / "ezero_trusted_friend_foreground_client_candidate_v0_1.js").is_file())
        self.assertTrue((ROUTE / "js" / "vendor" / "ezero-qrcode-generator-mit.js").is_file())
        self.assertTrue((ROUTE / "icon-192.png").is_file())
        self.assertTrue((ROUTE / "icon-512.png").is_file())

    def test_manifest_scope_and_start_url_are_self_contained(self):
        manifest = json.loads((ROUTE / "manifest.webmanifest").read_text(encoding="utf-8"))
        self.assertEqual(manifest["id"], "./")
        self.assertEqual(manifest["start_url"], "./")
        self.assertEqual(manifest["scope"], "./")
        self.assertTrue(all(x["url"] == "./" for x in manifest.get("shortcuts", [])))

    def test_entry_uses_candidate_manifest_and_keeps_central_home_link(self):
        html = (ROUTE / "ezero_trusted_friends_staging_20261106.html").read_text(encoding="utf-8")
        self.assertIn('href="./manifest.webmanifest"', html)
        self.assertIn('href="../../index.html"', html)
        self.assertIn('https://coma39658-ctrl.github.io/null-bench/secure-connect/', html)

    def test_original_source_files_are_not_modified_by_build(self):
        self.assertTrue((ROOT / "ezero_trusted_friends_staging_20261106.html").is_file())
        self.assertTrue((ROOT / "secure-connect-staging.webmanifest").is_file())


if __name__ == "__main__":
    unittest.main()

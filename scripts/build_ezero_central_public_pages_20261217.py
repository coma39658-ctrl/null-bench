#!/usr/bin/env python3
"""Build the original central E-ZERO site with the verified a05c500 call page."""
from __future__ import annotations
import hashlib, json, re, shutil, sys
from pathlib import Path
from urllib.parse import urlsplit
MAIN=Path(__file__).resolve().parents[1]
RELEASE=Path(sys.argv[1]).resolve()
OUT=MAIN/"dist_ezero_central_public"
CALL="ezero_trusted_friends_staging_20261106.html"
ATTR=re.compile(r"""(?:src|href)\s*=\s*["']([^"'<>]+)["']""",re.I)
CSSURL=re.compile(r"""url\(\s*["']?([^)"']+)["']?\s*\)""",re.I)
ALLOWED={".html",".css",".js",".mjs",".png",".svg",".webmanifest",".woff",".woff2",".jpg",".jpeg",".webp",".wasm"}
seen=set(); manifest={}
def local_rel(raw,src,root):
 value=raw.strip()
 if not value or value.startswith(("data:","http:","https:","blob:","#","//","mailto:","javascript:")): return None
 path=urlsplit(value).path
 if not path: return None
 child=((root/path.lstrip("/")) if path.startswith("/") else (src.parent/path)).resolve()
 try: return child.relative_to(root.resolve()).as_posix()
 except ValueError: raise RuntimeError("Local dependency escaped source root: "+raw)
def copy_rel(root,rel,release_priority=False):
 rel=Path(rel).as_posix()
 if rel.startswith(("../","/")) or any(x in rel.split("/") for x in (".git","tests","noqr-preview")): return
 src=(root/rel).resolve()
 try: src.relative_to(root.resolve())
 except ValueError: raise RuntimeError("Path escaped source root: "+rel)
 if not src.is_file(): raise RuntimeError("Missing public dependency: "+str(src))
 ext=src.suffix.lower()
 if ext not in ALLOWED: return
 key=(str(root.resolve()),rel)
 if key in seen: return
 seen.add(key); data=src.read_bytes(); dest=OUT/rel; dest.parent.mkdir(parents=True,exist_ok=True)
 if release_priority or not dest.exists():
  dest.write_bytes(data); manifest[rel]=hashlib.sha256(data).hexdigest()
 if ext==".html":
  for raw in ATTR.findall(data.decode("utf-8")):
   childrel=local_rel(raw,src,root)
   if childrel is None: continue
   child=(root/childrel).resolve()
   if childrel=="index.html": continue
   if child.suffix.lower()==".html":
    if childrel==CALL: copy_rel(RELEASE,CALL,True)
    else: copy_rel(root,childrel,release_priority)
   elif child.suffix.lower() in ALLOWED: copy_rel(root,childrel,release_priority)
 elif ext==".css":
  for raw in CSSURL.findall(data.decode("utf-8")):
   childrel=local_rel(raw,src,root)
   if childrel is not None: copy_rel(root,childrel,release_priority)
 elif ext==".webmanifest":
  for icon in json.loads(data.decode("utf-8")).get("icons",[]):
   raw=icon.get("src","")
   childrel=local_rel(raw,src,root)
   if childrel is not None: copy_rel(root,childrel,release_priority)
def main():
 call=RELEASE/CALL
 if not (MAIN/"index.html").is_file() or not call.is_file(): raise RuntimeError("Central index or verified call page missing")
 page=call.read_text(encoding="utf-8")
 for token in ['name="robots" content="index,follow"',"ezero-browser-signaling-public-pages-20261217.coma39658.workers.dev","ezero-trusted-inbox-public-pages-20261217.coma39658.workers.dev"]:
  if token not in page: raise RuntimeError("Verified call page marker missing: "+token)
 if "ezero-browser-signaling-pr266-staging-20261206" in page or "ezero-trusted-inbox-pr261-staging-20261129" in page: raise RuntimeError("Preview Worker hostname in public call page")
 if OUT.exists(): shutil.rmtree(OUT)
 OUT.mkdir(parents=True)
 copy_rel(MAIN,"index.html")
 copy_rel(MAIN,"null_bench_public.html")
 # Keep the source homepage byte-for-byte unchanged; route only the published artifact's Null Bench entries to the standalone page.
 published_index=OUT/"index.html"
 published_html=published_index.read_text(encoding="utf-8")
 published_html=published_html.replace('href="#try"', 'href="./null_bench_public.html"')
 published_index.write_text(published_html,encoding="utf-8")
 copy_rel(RELEASE,CALL,True)
 copy_rel(RELEASE,"ezero_secure_connect_privacy_v0_2.html",True)
 idx=(OUT/"index.html").read_text(encoding="utf-8")
 for marker in ['id="platform-modules"','id="benchmark006c"','id="vehicle-obd"','id="industrial-intelligence"','id="support"']:
  if marker not in idx: raise RuntimeError("Central website module missing: "+marker)
 report={"central_index_source":"main","secure_connect_source_branch":"ezero-public-release-a05c50053189-20261217","secure_connect_file":CALL,"secure_connect_source_sha256":hashlib.sha256(call.read_bytes()).hexdigest(),"file_count":len(manifest),"files":manifest,"legacy_secure_connect_landing_page":"not_published","workers_deployed_by_this_workflow":False}
 (OUT/"ezero-public-release-manifest.json").write_text(json.dumps(report,indent=2)+"\n",encoding="utf-8")
 print("EZERO_CENTRAL_PUBLIC_PAGES_BUILD_PASS"); print("PUBLIC_FILE_COUNT="+str(len(manifest))); print("CALL_SOURCE_SHA256="+report["secure_connect_source_sha256"])
if __name__=="__main__": main()

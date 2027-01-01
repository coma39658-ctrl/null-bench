#!/usr/bin/env python3
"""Build a self-contained, non-deployed E-ZERO QR validation preview archive."""
from __future__ import annotations
import argparse, html.parser, json, os, re, shutil, sys, zipfile
from pathlib import Path
from urllib.parse import unquote, urlsplit

PAGE = "ezero_trusted_friends_staging_20261106.html"
URL_RE = re.compile(r"url\\(\\s*(['\\\"]?)(.*?)\\1\\s*\\)", re.I)
IMPORT_RE = re.compile(r"@import\\s+(?:url\\()?\\s*(['\\\"])(.*?)\\1", re.I)

class Refs(html.parser.HTMLParser):
    def __init__(self):
        super().__init__(); self.refs=[]
    def handle_starttag(self, tag, attrs):
        a=dict(attrs)
        if tag=="script" and a.get("src"): self.refs.append(a["src"])
        if tag=="link" and a.get("href"): self.refs.append(a["href"])
        if tag in ("img","source","video","audio") and a.get("src"): self.refs.append(a["src"])
        if tag=="video" and a.get("poster"): self.refs.append(a["poster"])

def local_path(ref, parent):
    u=urlsplit(ref)
    if u.scheme or u.netloc or ref.startswith(("#","//")): return None
    raw=unquote(u.path)
    if not raw: return None
    p=(parent.parent / raw).resolve()
    root=Path.cwd().resolve()
    try: rel=p.relative_to(root)
    except ValueError: raise ValueError("reference escapes repository: "+ref)
    if not p.is_file(): raise FileNotFoundError("missing local asset: "+str(rel))
    return rel.as_posix()

def collect():
    page=Path(PAGE)
    if not page.is_file(): raise FileNotFoundError(PAGE)
    found=set(); todo=[PAGE]
    while todo:
        name=todo.pop()
        if name in found: continue
        found.add(name); p=Path(name)
        if p.suffix.lower()==".html":
            parser=Refs(); parser.feed(p.read_text(encoding="utf-8"))
            refs=parser.refs
        elif p.suffix.lower()==".css":
            src=p.read_text(encoding="utf-8")
            refs=[m.group(2) for m in URL_RE.finditer(src) if m.group(2)]
            refs += [m.group(2) for m in IMPORT_RE.finditer(src)]
        elif p.name.endswith(".webmanifest") or p.suffix.lower()==".json":
            try: data=json.loads(p.read_text(encoding="utf-8"))
            except Exception: data={}
            refs=[]
            for icon in data.get("icons",[]) if isinstance(data,dict) else []:
                if isinstance(icon,dict) and icon.get("src"): refs.append(icon["src"])
        else: refs=[]
        for ref in refs:
            rel=local_path(ref,p)
            if rel and rel not in found: todo.append(rel)
    return sorted(found)

def build(out):
    files=collect()
    dest=Path(out); dest.parent.mkdir(parents=True,exist_ok=True)
    with zipfile.ZipFile(dest,"w",zipfile.ZIP_DEFLATED) as z:
        for name in files: z.write(name,name)
        manifest={"kind":"E-ZERO-QR-VALIDATION-PREVIEW","status":"STATIC_ARTIFACT_NOT_DEPLOYED",
                  "entry":PAGE,"files":files,
                  "source_branch":os.environ.get("GITHUB_REF_NAME","local"),
                  "source_commit":os.environ.get("GITHUB_SHA","unknown"),
                  "limitations":["ZIP is not an HTTPS website","No live QR/device/WebRTC proof"]}
        z.writestr("PREVIEW-MANIFEST.json",json.dumps(manifest,indent=2)+"\\n")
    print(json.dumps({"archive":str(dest),"file_count":len(files),"files":files},indent=2))

def self_test():
    assert local_path("https://example.com/a.js",Path(PAGE)) is None
    assert local_path("#section",Path(PAGE)) is None
    try: local_path("../../outside.js",Path(PAGE))
    except ValueError: pass
    else: raise AssertionError("path traversal was not rejected")
    files=collect()
    assert PAGE in files
    assert "js/ezero_secure_invite_url_policy_v1.js" in files
    assert any(x.endswith(".css") for x in files)
    print("PREVIEW_PACKAGE_SELF_TEST_PASS")

if __name__=="__main__":
    ap=argparse.ArgumentParser()
    ap.add_argument("--output",default="dist/ezero-qr-validation-preview.zip")
    ap.add_argument("--self-test",action="store_true")
    a=ap.parse_args()
    try:
        self_test()
        if not a.self_test: build(a.output)
    except Exception as e:
        print("PREVIEW_PACKAGE_FAILED:",e,file=sys.stderr); sys.exit(1)

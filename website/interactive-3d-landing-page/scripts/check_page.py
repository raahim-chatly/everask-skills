#!/usr/bin/env python3
"""Check a finished 3D landing page against the ship rules before delivering it.

Usage:
    python3 check_page.py <index.html>

Errors (exit 1): an external URL other than the pinned three.js CDN and Google Fonts;
a local import or asset (./file, .glb/.gltf/.hdr/.jpg/.png/.mp3/...); the kit still
imported instead of inlined; a QA hook or window.__ debug handle left in; no import map;
no <canvas>; no viewport meta; no prefers-reduced-motion rule; more than two Google
Font families.
Warnings: three.js not pinned to 0.160.0; no world sheet comment; no <noscript>; no
aria-live region; no <title>; file over 1.5 MB.

Prints JSON {"ok", "errors": [...], "warnings": [...], "bytes", "urls": [...]}.
Stdlib only; reads the file, never fetches anything.
"""

import json
import re
import sys
import urllib.parse

ALLOWED_HOSTS = {"cdn.jsdelivr.net", "fonts.googleapis.com", "fonts.gstatic.com"}
ASSET_EXT = r"\.(?:glb|gltf|fbx|obj|hdr|exr|ktx2?|jpe?g|png|webp|gif|avif|svg|mp3|wav|ogg|m4a|mp4|webm)\b"


def check(path):
    html = open(path, encoding="utf-8").read()
    errors, warnings = [], []

    urls = sorted(set(re.findall(r"""https?://[^\s'"`)<>]+""", html)))
    for u in urls:
        host = urllib.parse.urlparse(u).hostname or ""
        if host not in ALLOWED_HOSTS:
            errors.append(f"external URL not allowed (no external assets): {u}")
        elif host == "cdn.jsdelivr.net" and "/npm/three@" not in u:
            errors.append(f"only three.js may come from jsDelivr: {u}")

    # code without /* */ and <!-- --> comments: the inlined kit's header mentions its own import line
    code = re.sub(r"<!--.*?-->", "", re.sub(r"/\*.*?\*/", "", html, flags=re.S), flags=re.S)
    if re.search(r"""from\s+['"]\./ambient-kit\.js['"]""", code):
        errors.append("the kit is imported, not inlined: run build_page.py --ship")
    for m in re.finditer(r"""(?:from\s+|import\s*\(\s*|src\s*=\s*|href\s*=\s*)['"](\.{0,2}/[^'"]+)['"]""", code):
        errors.append(f"local file reference (the page must be one self-contained file): {m.group(1)}")
    for m in re.finditer(r"""['"][^'"\s]*""" + ASSET_EXT + r"""['"]""", html, re.I):
        if not m.group(0).strip("'\"").startswith("data:"):
            errors.append(f"asset file reference (draw it in code instead): {m.group(0)}")

    if "QA-HOOK" in html or re.search(r"window\.__\w+", html):
        errors.append("QA hook or window.__ debug handle left in: build with --ship")
    if 'type="importmap"' not in html and "type='importmap'" not in html:
        errors.append("no <script type=\"importmap\"> for three.js")
    elif "three@0.160.0" not in html:
        warnings.append("three.js is not pinned to 0.160.0 (the kit is tested on r160)")
    if not re.search(r"<canvas\b", html, re.I):
        errors.append("no <canvas>")
    if not re.search(r"""<meta[^>]+name=["']?viewport""", html, re.I):
        errors.append("no viewport meta (mobile)")
    if "prefers-reduced-motion" not in html:
        errors.append("no prefers-reduced-motion handling")
    families = set()
    for href in re.findall(r"""fonts\.googleapis\.com/css2?\?([^'"]+)""", html):
        families |= {f.split(":")[0] for f in urllib.parse.parse_qs(href.replace("&amp;", "&")).get("family", [])}
    if len(families) > 2:
        errors.append(f"more than two Google Font families: {sorted(families)}")

    if "WORLD NAME" not in html and "WORLD SHEET" not in html:
        warnings.append("no world sheet comment at the top of the file")
    if "<noscript" not in html.lower():
        warnings.append("no <noscript> line")
    if "aria-live" not in html:
        warnings.append("no aria-live status region")
    if not re.search(r"<title>[^<]+</title>", html, re.I):
        warnings.append("no <title>")
    size = len(html.encode("utf-8"))
    if size > 1_500_000:
        warnings.append(f"file is {size // 1024} KiB; trim unused kit modules")
    return {"ok": not errors, "errors": errors, "warnings": warnings, "bytes": size, "urls": urls}


def main(argv):
    if len(argv) != 1:
        print(__doc__, file=sys.stderr)
        return 2
    try:
        result = check(argv[0])
    except OSError as exc:
        result = {"ok": False, "errors": [f"cannot read {argv[0]}: {exc}"], "warnings": []}
    print(json.dumps(result, indent=2))
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

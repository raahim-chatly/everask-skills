#!/usr/bin/env python3
"""Turn a world page that imports the kit into one self-contained HTML file.

Usage:
    python3 build_page.py <world.html> <out.html> [--kit <ambient-kit.js>] [--ship]

<world.html> is the page you develop, with one line
    import * as K from './ambient-kit.js';
inside its <script type="module">. The build replaces that line with the whole kit,
wrapped as `const K = (() => { ...; return { ... }; })();`, and moves the kit's own
three.js imports to the top of the module (skipping any the page already has), so
every `K.foo` keeps working and the file needs nothing next to it.

--kit   path to ambient-kit.js (default: ../templates/ambient-kit.js next to this script)
--ship  also delete the QA block (everything between /* QA-HOOK:START */ and
        /* QA-HOOK:END */). Build without --ship for qa_render.py, with --ship for the
        file you deliver.

Prints a JSON summary: {"out", "bytes", "kit_exports", "imports_added", "qa_hook"}.
Exit 1 with {"error": ...} if the page has no kit import line or the kit is unreadable.
Stdlib only.
"""

import json
import os
import re
import sys

KIT_IMPORT = re.compile(r"""^[ \t]*import\s+\*\s+as\s+K\s+from\s+['"]\./ambient-kit\.js['"];?[ \t]*\n""", re.M)
IMPORT_LINE = re.compile(r"""^[ \t]*import\s[^;]*?from\s+['"][^'"]+['"];?[ \t]*$""", re.M)
EXPORT_DECL = re.compile(r"^export\s+(?:async\s+)?(const|let|var|function\*?|class)\s+([A-Za-z_$][\w$]*)", re.M)
QA_BLOCK = re.compile(r"[ \t]*/\*\s*QA-HOOK:START\b.*?/\*\s*QA-HOOK:END\b[^*]*\*/[ \t]*\n?", re.S)


def norm(line):
    return re.sub(r"\s+", " ", line.strip().rstrip(";")).replace("{ ", "{").replace(" }", "}")


def build(page_path, out_path, kit_path, ship):
    page = open(page_path, encoding="utf-8").read()
    try:
        kit = open(kit_path, encoding="utf-8").read()
    except OSError as exc:
        return {"error": f"cannot read kit at {kit_path}: {exc}"}
    m = KIT_IMPORT.search(page)
    if not m:
        return {"error": "no line `import * as K from './ambient-kit.js';` in the page's module script"}

    kit_imports = IMPORT_LINE.findall(kit)
    body = IMPORT_LINE.sub("", kit)
    names = [n for _, n in EXPORT_DECL.findall(body)]
    body = EXPORT_DECL.sub(lambda e: e.group(0)[len("export "):].lstrip(), body)

    # the module script that holds the kit import: hoist the kit's imports above it,
    # skipping ones the page already declares
    module_start = page.rfind("<script", 0, m.start())
    module_open_end = page.index(">", module_start) + 1
    existing = {norm(l) for l in IMPORT_LINE.findall(page[module_open_end:])}
    added = [l.strip() for l in kit_imports if norm(l) not in existing]

    wrapped = ("/* ---- ambient-kit.js (inlined by build_page.py) ---- */\n"
               "const K = (() => {\n" + body.strip() + "\n"
               "return { " + ", ".join(names) + " };\n})();\n"
               "/* ---- end of ambient-kit.js ---- */\n")
    out = page[:m.start()] + wrapped + page[m.end():]
    if added:
        out = out[:module_open_end] + "\n" + "\n".join(added) + out[module_open_end:]
    had_hook = bool(QA_BLOCK.search(out))
    if ship:
        out = QA_BLOCK.sub("", out)
    with open(out_path, "w", encoding="utf-8") as fh:
        fh.write(out)
    return {"out": out_path, "bytes": len(out.encode("utf-8")), "kit_exports": len(names),
            "imports_added": added, "qa_hook": ("removed" if ship else "kept") if had_hook else "none"}


def main(argv):
    args = [a for a in argv if not a.startswith("--")]
    if len(args) < 2:
        print(__doc__, file=sys.stderr)
        return 2
    kit = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "templates", "ambient-kit.js")
    if "--kit" in argv:
        kit = argv[argv.index("--kit") + 1]
        args = [a for a in args if a != kit]
    result = build(args[0], args[1], kit, "--ship" in argv)
    print(json.dumps(result, indent=2))
    return 1 if "error" in result else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

#!/usr/bin/env python3
"""Check that every getElementById(...) target in src/ exists in index.html.

The monolith had markup and script in one file, so a missing id was caught
immediately. After splitting, the two can drift apart silently: the code just
receives `null` and the feature stops working (or throws on a later .textContent).

This check parses index.html for id="" attributes and compares against every
literal getElementById('...') / querySelector('#...') in the modules.

Usage: python tools/check_dom_ids.py
"""
import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent.parent
APP = REPO / "APP"
HTML = APP / "index.html"
SRC = APP / "src"

# Ids that are created at runtime (modal shells, dynamic lists) are declared
# here so the checker does not flag them; keep this list short and justified.
RUNTIME_IDS = {
    "selfCheckReportBox",  # injected by runUiSelfCheck when absent
}


def html_ids() -> set:
    text = HTML.read_text(encoding="utf-8")
    return set(re.findall(r'\bid\s*=\s*["\']([^"\']+)["\']', text))


def js_template_ids() -> set:
    """Ids that the modules render themselves (modal bodies, dynamic lists).

    These live inside template literals, e.g.
        `<input id="puzzleAnswerInput" ...>`
    so they are legitimately absent from index.html.
    """
    ids = set()
    for path in sorted(SRC.glob("*.js")):
        code = path.read_text(encoding="utf-8")
        ids |= set(re.findall(r'\bid\s*=\s*\\?["\']([^"\'\\$]+)\\?["\']', code))
        ids |= set(re.findall(r'\bid\s*=\s*"\$\{', code))  # dynamic ids: ignore
    return ids


def referenced_ids() -> dict:
    refs = {}
    for path in sorted(SRC.glob("*.js")):
        code = path.read_text(encoding="utf-8")
        for m in re.finditer(r"getElementById\(\s*['\"]([^'\"]+)['\"]\s*\)", code):
            line = code.count("\n", 0, m.start()) + 1
            refs.setdefault(m.group(1), []).append(f"{path.name}:{line}")
        for m in re.finditer(r"querySelector(?:All)?\(\s*['\"]#([\w-]+)['\"]\s*\)", code):
            line = code.count("\n", 0, m.start()) + 1
            refs.setdefault(m.group(1), []).append(f"{path.name}:{line}")
    return refs


def main() -> int:
    if not HTML.exists():
        print(f"missing {HTML}")
        return 1
    ids = html_ids() | js_template_ids()
    refs = referenced_ids()

    missing = {k: v for k, v in refs.items() if k not in ids and k not in RUNTIME_IDS}
    if missing:
        print(f"{len(missing)} DOM id(s) referenced by JS but absent from index.html:\n")
        for name in sorted(missing):
            where = ", ".join(missing[name][:3])
            more = "" if len(missing[name]) <= 3 else f" (+{len(missing[name]) - 3} more)"
            print(f"  ✗ #{name}  ← {where}{more}")
        print("\nAdd the element to index.html, or drop the reference.")
        return 2

    print(f"OK — {len(refs)} referenced ids, all present in index.html "
          f"({len(ids)} ids total).")
    return 0


if __name__ == "__main__":
    sys.exit(main())

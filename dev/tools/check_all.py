#!/usr/bin/env python3
"""Run every static check in one go.

    python tools/check_all.py

Exit code 0 means the tree is internally consistent. Run this before every
commit — it catches the five ways the module split can silently break:
  1. a file that does not parse (blank page, no line number in the UI)
  2. an undeclared identifier (the checkinPlayer ReferenceError class)
  3. a DOM id referenced by JS but missing from index.html
  4. a version number that disagrees across the three files
  5. a QR token that a real ISO decoder cannot read
"""
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent.parent   # 倉庫根
APP = REPO / "APP"                                    # 可直接部署的網站
TOOLS = Path(__file__).resolve().parent

STEPS = [
    ("module syntax (must parse)", [sys.executable, str(TOOLS / "check_syntax.py")]),
    ("module identifiers", [sys.executable, str(TOOLS / "check_modules.py")]),
    ("DOM id wiring", [sys.executable, str(TOOLS / "check_dom_ids.py")]),
    ("version consistency", [sys.executable, str(TOOLS / "check_version.py")]),
    ("action list vs dispatch", [sys.executable, str(TOOLS / "check_actions.py")]),
    ("QR codes (independent decoder)",
     [sys.executable, str(TOOLS / "verify_qr.py"), str(APP), str(REPO / "build" / "qrpng")]),
]


def main() -> int:
    failed = []
    for label, cmd in STEPS:
        print(f"\n── {label} " + "─" * max(0, 52 - len(label)))
        res = subprocess.run(cmd, cwd=REPO, capture_output=True, text=True)
        out = (res.stdout + res.stderr).strip()
        print(out if out else "(no output)")
        if res.returncode != 0:
            failed.append(label)

    print("\n" + "=" * 60)
    if failed:
        print(f"FAILED: {', '.join(failed)}")
        return 1
    print("ALL CHECKS PASSED")
    return 0


if __name__ == "__main__":
    sys.exit(main())

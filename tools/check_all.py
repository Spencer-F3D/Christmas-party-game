#!/usr/bin/env python3
"""Run every static check in one go.

    python tools/check_all.py

Exit code 0 means the tree is internally consistent. Run this before every
commit — it catches the three ways the module split can silently break:
  1. an undeclared identifier (the checkinPlayer ReferenceError class)
  2. a DOM id referenced by JS but missing from index.html
  3. a QR token that a real ISO decoder cannot read
"""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TOOLS = Path(__file__).resolve().parent

STEPS = [
    ("module identifiers", [sys.executable, str(TOOLS / "check_modules.py")]),
    ("DOM id wiring", [sys.executable, str(TOOLS / "check_dom_ids.py")]),
    ("QR codes (independent decoder)",
     [sys.executable, str(TOOLS / "verify_qr.py"), str(ROOT), str(ROOT / "build" / "qrpng")]),
]


def main() -> int:
    failed = []
    for label, cmd in STEPS:
        print(f"\n── {label} " + "─" * max(0, 52 - len(label)))
        res = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True)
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

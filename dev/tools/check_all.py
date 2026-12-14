#!/usr/bin/env python3
"""Run every static check in one go.

    python tools/check_all.py

Exit code 0 means the tree is internally consistent. Run this before every
commit — it catches the six ways the module split can silently break:
  1. a file that does not parse (blank page, no line number in the UI)
  2. an undeclared identifier (the checkinPlayer ReferenceError class)
  3. a DOM id referenced by JS but missing from index.html
  4. a version number that disagrees across the three files
  5. a QR token that a real ISO decoder cannot read
  6. the action list in src/actions.js drifting from main.js's dispatch
Exit code 2 means at least one check SKIPPED (e.g. node missing) — that is
neither a pass nor a failure, and is reported as such.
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
    skipped = []
    for label, cmd in STEPS:
        print(f"\n── {label} " + "─" * max(0, 52 - len(label)))
        res = subprocess.run(cmd, cwd=REPO, capture_output=True, text=True)
        out = (res.stdout + res.stderr).strip()
        print(out if out else "(no output)")
        # 退出碼 2 是各檢查腳本自訂的 SKIP（例如沒有 node 可做語法檢查）。
        # SKIP 既不是通過也不是失敗，必須單獨列出——否則「沒檢查」會被
        # 印成 "ALL CHECKS PASSED"，而語法錯誤正是最需要這支工具抓的東西。
        if res.returncode == 2:
            skipped.append(label)
        elif res.returncode != 0:
            failed.append(label)

    print("\n" + "=" * 60)
    if failed:
        print(f"FAILED: {', '.join(failed)}")
        return 1
    if skipped:
        print(f"SKIPPED (NOT verified): {', '.join(skipped)}")
        print("其餘檢查通過，但上面這些沒有真正跑起來——不要當成全部通過。")
        return 2
    print("ALL CHECKS PASSED")
    return 0


if __name__ == "__main__":
    sys.exit(main())

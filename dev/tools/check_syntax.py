#!/usr/bin/env python3
"""Parse-check every browser module and the Node helper scripts.

    python tools/check_syntax.py

Each file is fed to `node --check`. That catches syntax errors — an extra
brace, an unterminated string, a mangled edit — which are the one class of
breaking change the other checks cannot see: a file that fails to parse never
runs, so `check_modules.py` (regex over text) and `check_dom_ids.py` (regex
over text) both still pass, and the browser just shows a blank page with
`Uncaught SyntaxError` and no line number in the UI.

This exists because exactly that happened: a stray `}` in `src/sync.js` during
V1.1.0 left `check_all.py` printing ALL CHECKS PASSED while the site was dead.

Exit code 0 means every file parses.
"""
import shutil
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent.parent   # 倉庫根（dev/tools/ 往上三層）
APP = REPO / "APP"                                    # 可直接部署的網站
SRC = APP / "src"
TOOLS = Path(__file__).resolve().parent


def find_node() -> str | None:
    return shutil.which("node")


def main() -> int:
    node = find_node()
    if not node:
        # Not a failure: the checks must stay runnable on a machine with only
        # Python. Say so loudly rather than silently passing as if verified.
        # 回 2（SKIP）而不是 0：回 0 會讓 check_all.py 印出 "ALL CHECKS PASSED"，
        # 把「根本沒檢查語法」當成「語法全部正確」——這正是本工具最想防的白屏類錯誤。
        print("SKIP — node not found on PATH; syntax check could not run.")
        print("       This is NOT a pass. Install Node.js to enable it.")
        return 2

    files = sorted(SRC.glob("*.js")) + sorted(TOOLS.glob("*.mjs"))
    if not files:
        print("no module files found")
        return 1

    problems = []
    for path in files:
        res = subprocess.run([node, "--check", str(path)],
                             capture_output=True, text=True)
        if res.returncode != 0:
            rel = path.relative_to(REPO).as_posix()
            # node prints the offending line and a `^` marker; keep it.
            detail = (res.stderr or res.stdout).strip()
            problems.append((rel, detail))

    if problems:
        for rel, detail in problems:
            print(f"\n{rel}: fails to parse")
            for line in detail.splitlines():
                print(f"  {line}")
        print(f"\n{len(problems)} file(s) will not parse — the page will be blank.")
        return 1

    print(f"OK — {len(files)} files parse cleanly")
    return 0


if __name__ == "__main__":
    sys.exit(main())

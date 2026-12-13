#!/usr/bin/env python3
"""Check that the version number is the same in all three places.

    python tools/check_version.py

The README (§8) states that a release requires `src/version.js`,
`package.json` and `CHANGELOG.md` to agree. Nothing enforced it, so a release
could ship with the badge showing one version and the changelog documenting
another — and the one people actually look at is the badge on screen.

Exit code 0 means all three agree.
"""
import json
import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent.parent
APP = REPO / "APP"
DEV = REPO / "dev"


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def js_version() -> str:
    src = read(APP / "src" / "version.js")
    m = re.search(r"APP_VERSION\s*=\s*'([^']+)'", src)
    if not m:
        raise ValueError("APP/src/version.js: 找不到 APP_VERSION")
    return m.group(1)


def pkg_version() -> str:
    data = json.loads(read(DEV / "package.json"))
    if "version" not in data:
        raise ValueError("dev/package.json: 找不到 version 欄位")
    # package.json 依慣例不帶 V 前綴
    return "V" + str(data["version"]).lstrip("Vv")


def changelog_version() -> str:
    src = read(DEV / "CHANGELOG.md")
    # 取第一個 "## [Vx.y.z]" 標題，也就是最新一版
    m = re.search(r"^##\s*\[(V[0-9]+\.[0-9]+\.[0-9]+)\]", src, re.M)
    if not m:
        raise ValueError("dev/CHANGELOG.md: 找不到 [Vx.y.z] 標題")
    return m.group(1)


def main() -> int:
    try:
        versions = {
            "APP/src/version.js": js_version(),
            "dev/package.json": pkg_version(),
            "dev/CHANGELOG.md": changelog_version(),
        }
    except (ValueError, json.JSONDecodeError) as err:
        print(f"FAIL  {err}")
        return 1

    for name, ver in versions.items():
        print(f"  {name:20} {ver}")

    unique = set(versions.values())
    if len(unique) == 1:
        print(f"\nOK  三處版本號一致：{unique.pop()}")
        return 0

    print("\nFAIL 三處版本號不一致：")
    for name, ver in versions.items():
        print(f"  {name:20} {ver}")
    print("\n請依 README §8 把三處改成同一個版本再提交。")
    return 1


if __name__ == "__main__":
    sys.exit(main())

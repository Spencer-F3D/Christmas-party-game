#!/usr/bin/env python3
"""Keep APP/src/actions.js in sync with the real dispatch chain in APP/src/main.js.

    python dev/tools/check_actions.py

Why this exists: the admin self-check panel needs to know every data-action the
app handles. That list used to be hand-copied into admin.js and silently drifted
- `open-beast-hunt` was handled but missing from the list, so the self-check
reported a phantom "unbound button" on a working feature. Now there is one list
(src/actions.js) and this tool proves it still matches main.js.

Exit code 0 = in sync. Exit code 1 = drift, with the exact missing/extra names.
"""
import re
import sys
from pathlib import Path

TOOLS = Path(__file__).resolve().parent
APP = TOOLS.parent.parent / "APP"
MAIN = APP / "src" / "main.js"
ACTIONS = APP / "src" / "actions.js"


def main() -> int:
    main_src = MAIN.read_text(encoding="utf-8")
    act_src = ACTIONS.read_text(encoding="utf-8")

    # \b 避免把 faction === 'evil' 誤認成 action === 'evil'
    dispatched = set(re.findall(r"\baction === '([a-z0-9-]+)'", main_src))
    # 背景點擊關閉彈窗走 e.target.id 判斷，不在 if/else 鏈上，但仍是有效動作
    dispatched.add("backdrop-close")

    listed = set(re.findall(r"'([a-z0-9-]+)'", act_src))

    missing = sorted(dispatched - listed)
    extra = sorted(listed - dispatched)

    if missing or extra:
        print(f"FAIL actions.js 與 main.js 不一致（actions.js {len(listed)} 項 / main.js {len(dispatched)} 項）")
        if missing:
            print("  main.js 有處理但 actions.js 沒列（自檢會誤報未綁定）：")
            for a in missing:
                print(f"    - {a}")
        if extra:
            print("  actions.js 有列但 main.js 沒有分支（自檢會漏掉真錯）：")
            for a in extra:
                print(f"    - {a}")
        return 1

    print(f"OK  {len(listed)} 個 action 與 main.js 派發鏈完全一致")
    return 0


if __name__ == "__main__":
    sys.exit(main())

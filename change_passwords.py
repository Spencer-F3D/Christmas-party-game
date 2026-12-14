#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""一鍵更換遊戲內所有密碼與口令。

    python change_passwords.py              # 互動模式：逐項詢問（直接 Enter = 保留舊值）
    python change_passwords.py --random     # 三個碼全部隨機生成，印出結果
    python change_passwords.py --show       # 只顯示目前的值，不改任何東西
    python change_passwords.py --admin X --scan Y --mantra Z   # 命令列直接指定

會同步修改三處：
  1. APP/src/secrets.js          —— 單一來源（main.js / game.js import 它）
  2. README.md                   —— 文件記載的密碼（§2 與「已知限制」）
  3. dev/README-技術.md          —— 技術文件記載的密碼（§2.2 與已知限制）

改完之後：
  git add -A && git commit -m "更換密碼" && git push
GitHub Pages 會自動重新部署（約 30 秒）。

注意：這些密碼寫在純前端，玩家開 DevTools 就看得到——換密碼防的是
「不知道密碼的人誤觸主持人功能」，不是防有心人。這是純靜態架構的
已知限制，详见 README「已知限制」一節。
"""
import argparse
import secrets as _secrets
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SECRETS = ROOT / "APP" / "src" / "secrets.js"
README = ROOT / "README.md"
TECH = ROOT / "dev" / "README-技術.md"

# secrets.js 裡的常數名 → (CLI 參數名, 說明, 驗證器)
ITEMS = {
    "ADMIN_PASSWORD": ("admin", "⚙️ 管理員總控台密碼", lambda v: True),
    "CHEAT_SCAN_PASSWORD": ("scan", "⚡ 快捷掃碼解鎖碼", lambda v: True),
    "ALTAR_MANTRA": ("mantra", "🔥 八門長生陣破陣真言（6 位數字）",
                     lambda v: re.fullmatch(r"\d{6}", v or "") is not None),
}


def _js_escape(value: str) -> str:
    """把任意字串轉成可以安全放進 JS 單引號字面值的內容。

    只處理反斜線與單引號就夠了：secrets.js 用的是單引號字串，
    這兩個字元是唯二會提前結束字串或吞掉下一個字元的情況。
    """
    return value.replace("\\", "\\\\").replace("'", "\\'")


def _js_unescape(value: str) -> str:
    """_js_escape 的反向操作，供 read_current 讀回原始值。"""
    out = []
    i = 0
    while i < len(value):
        ch = value[i]
        if ch == "\\" and i + 1 < len(value):
            out.append(value[i + 1])
            i += 2
            continue
        out.append(ch)
        i += 1
    return "".join(out)


def read_current() -> dict:
    """從 secrets.js 讀出三個常數目前的值。"""
    src = SECRETS.read_text(encoding="utf-8")
    out = {}
    for name in ITEMS:
        # 允許字串內含轉義（\\' 或 \\\\），否則改過一次含引號的密碼就再也讀不回來。
        m = re.search(rf"export const {name} = '((?:[^'\\]|\\.)*)';", src)
        if not m:
            sys.exit(f"錯誤：在 {SECRETS} 找不到 {name}（檔案結構被改過？）")
        out[name] = _js_unescape(m.group(1))
    return out


def write_new(values: dict) -> None:
    """把新值寫回 secrets.js（只替換等號右側，註解與結構不動）。

    替代字串一律用 lambda 傳回字面值：re.sub 的第二參數會被當成模板展開，
    密碼裡若含 \\1（→ re.error: invalid group reference）或 \\g<0>（→ 內容膨脹）
    就會壞掉。lambda 的返回值不做模板解析。
    另外值本身要先用 _js_escape 轉義——否則密碼含單引號時會寫出
    `export const ADMIN_PASSWORD = 'ab'cd';` 這種語法錯誤，整頁白屏。
    """
    src = SECRETS.read_text(encoding="utf-8")
    for name, value in values.items():
        literal = _js_escape(value)
        src = re.sub(
            rf"export const {name} = '(?:[^'\\]|\\.)*';",
            lambda _m, n=name, v=literal: f"export const {n} = '{v}';",
            src, count=1)
    SECRETS.write_text(src, encoding="utf-8", newline="\n")


def replace_in_doc(path: Path, old: dict, new: dict) -> int:
    """把文件裡出現的舊密碼全部換成新密碼，回傳替換次數。"""
    if not path.exists():
        return 0
    text = path.read_text(encoding="utf-8")
    n = 0
    for name in ITEMS:
        o, v = old[name], new[name]
        if o and o != v:
            c = text.count(o)
            if c:
                text = text.replace(o, v)
                n += c
    if n:
        path.write_text(text, encoding="utf-8", newline="\n")
    return n


def random_value(name: str) -> str:
    """隨機生成：真言固定 6 位數字；其餘 10 碼英數（去掉易混淆字元）。"""
    if name == "ALTAR_MANTRA":
        return f"{_secrets.randbelow(1000000):06d}"
    alphabet = "abcdefghjkmnpqrstuvwxyz23456789"  # 無 i l o 0 1
    return "".join(_secrets.choice(alphabet) for _ in range(10))


def main() -> int:
    ap = argparse.ArgumentParser(description="一鍵更換遊戲內所有密碼與口令")
    ap.add_argument("--show", action="store_true", help="只顯示目前的值")
    ap.add_argument("--random", action="store_true", help="全部隨機生成")
    for name, (flag, desc, _v) in ITEMS.items():
        ap.add_argument(f"--{flag}", metavar="NEW", default=None, help=f"新的{desc}")
    args = ap.parse_args()

    old = read_current()

    if args.show:
        for name, (flag, desc, _v) in ITEMS.items():
            print(f"{desc}: {old[name]}")
        return 0

    new = dict(old)
    cli_given = False
    for name, (flag, desc, validator) in ITEMS.items():
        v = getattr(args, flag)
        if v is not None:
            if not validator(v):
                sys.exit(f"錯誤：--{flag} 的值不合法（{desc}）。真言必須是 6 位數字。")
            new[name] = v
            cli_given = True

    if args.random:
        for name in ITEMS:
            new[name] = random_value(name)
        cli_given = True

    if not cli_given:
        print("直接 Enter = 保留目前值。\n")
        for name, (flag, desc, validator) in ITEMS.items():
            hint = "（6 位數字）" if name == "ALTAR_MANTRA" else ""
            while True:
                v = input(f"{desc}{hint} [目前: {old[name]}]: ").strip()
                if not v:
                    break
                if validator(v):
                    new[name] = v
                    break
                print("  ✗ 格式不正確，請重輸（真言 = 6 位數字）。")

    changed = [n for n in ITEMS if new[n] != old[n]]
    if not changed:
        print("\n沒有任何值變更，未修改任何檔案。")
        return 0

    write_new(new)
    doc_hits = replace_in_doc(README, old, new) + replace_in_doc(TECH, old, new)

    print("\n✅ 更新完成：")
    for name, (flag, desc, _v) in ITEMS.items():
        mark = "✎" if name in changed else " "
        print(f"  {mark} {desc}: {new[name]}")
    print(f"\n  secrets.js 已更新（main.js / game.js 由 import 自動生效）。")
    print(f"  文件同步替換 {doc_hits} 處（README.md / dev/README-技術.md）。")
    print("\n下一步（讓線上版生效）：")
    print("  git add -A && git commit -m '更換密碼' && git push")
    print("  → GitHub Pages 約 30 秒後自動重新部署。")
    print("\n提醒：新密碼請自行記下；--random 模式的結果只在上面這一行，關掉視窗就找不回來了。")
    return 0


if __name__ == "__main__":
    sys.exit(main())

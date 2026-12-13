# -*- coding: utf-8 -*-
"""密碼管理視窗（雙擊 ①換密碼.bat 執行）。

給完全不懂技術的人用的圖形介面：
  - 三格輸入框 + 「產生隨機密碼」按鈕 + 「儲存並上線」大按鈕
  - 所有變更走 change_passwords.py（單一邏輯來源），成功後自動執行 deploy.sh 上線
"""
import re
import subprocess
import sys
import threading
import tkinter as tk
from pathlib import Path
from tkinter import messagebox, ttk

ROOT = Path(__file__).resolve().parent
SECRETS = ROOT / "APP" / "src" / "secrets.js"
CHANGE = ROOT / "change_passwords.py"
DEPLOY = ROOT / "deploy.sh"

ITEMS = [
    ("ADMIN_PASSWORD", "⚙️ 管理員總控台密碼"),
    ("CHEAT_SCAN_PASSWORD", "⚡ 快捷掃碼解鎖碼"),
    ("ALTAR_MANTRA", "🔥 破陣真言（6 位數字）"),
]
ENTRY = {}


def read_current():
    src = SECRETS.read_text(encoding="utf-8")
    out = {}
    for name, _ in ITEMS:
        m = re.search(rf"export const {name} = '([^']*)';", src)
        out[name] = m.group(1) if m else ""
    return out


def validate():
    """回傳 (是否全部通過, 第一個錯誤訊息)。"""
    for name, label in ITEMS:
        v = ENTRY[name].get().strip()
        if not v:
            return False, f"「{label}」還沒填。"
        if " " in v or "'" in v or '"' in v or "\\" in v:
            return False, f"「{label}」不能含有空格或引號。"
        if len(v) < 6:
            return False, f"「{label}」太短了，至少 6 個字。"
        if name == "ALTAR_MANTRA" and not re.fullmatch(r"\d{6}", v):
            return False, "「破陣真言」必須是 6 位數字（例如 384625）。"
    return True, ""


class App(tk.Tk):
    def __init__(self):
        super().__init__()
        self.title("崑崙迷陣・密碼管理")
        self.geometry("560x560")
        self.resizable(False, False)
        self.configure(bg="#f4f1ea")

        title = tk.Label(self, text="崑崙迷陣・長生劫\n密碼管理", bg="#f4f1ea",
                         fg="#5a3b1e", font=("Microsoft JhengHei", 16, "bold"))
        title.pack(pady=(18, 4))
        tk.Label(self, text="改完按下面的大按鈕，會自動幫你上線網站。",
                 bg="#f4f1ea", fg="#7a6a55", font=("Microsoft JhengHei", 10)).pack()

        cur = read_current()
        card = tk.Frame(self, bg="#fffdf7", highlightthickness=1,
                        highlightbackground="#d9c9a8")
        card.pack(padx=28, pady=14, fill="x")
        for i, (name, label) in enumerate(ITEMS):
            tk.Label(card, text=label, bg="#fffdf7", fg="#3d2c14",
                     font=("Microsoft JhengHei", 11, "bold")).grid(
                row=i * 3, column=0, sticky="w", padx=18, pady=(14, 2))
            e = tk.Entry(card, show="•", font=("Microsoft JhengHei", 12),
                         width=26, relief="solid", bd=1)
            e.insert(0, cur.get(name, ""))
            e.grid(row=i * 3 + 1, column=0, sticky="w", padx=18, pady=2)
            ENTRY[name] = e
            tk.Label(card, text=f"目前：{cur.get(name, '')}", bg="#fffdf7",
                     fg="#9a8a6e", font=("Microsoft JhengHei", 9)).grid(
                row=i * 3 + 2, column=0, sticky="w", padx=18)

        btns = tk.Frame(self, bg="#f4f1ea")
        btns.pack(pady=8)
        tk.Button(btns, text="🎲 全部產生隨機密碼", command=self.randomize,
                  font=("Microsoft JhengHei", 10), padx=14, pady=6,
                  bg="#e8dfc8", activebackground="#dccfae", bd=0,
                  cursor="hand2").pack(side="left", padx=6)
        tk.Button(btns, text="👁 顯示／隱藏密碼", command=self.toggle_show,
                  font=("Microsoft JhengHei", 10), padx=14, pady=6,
                  bg="#e8dfc8", activebackground="#dccfae", bd=0,
                  cursor="hand2").pack(side="left", padx=6)

        self.save_btn = tk.Button(self, text="💾 儲存並上線網站",
                                  command=self.save, font=("Microsoft JhengHei", 14, "bold"),
                                  bg="#2e7d32", fg="white", activebackground="#1b5e20",
                                  bd=0, padx=30, pady=12, cursor="hand2")
        self.save_btn.pack(pady=14)

        self.status = tk.Label(self, text="", bg="#f4f1ea", fg="#5a3b1e",
                               font=("Microsoft JhengHei", 10), wraplength=500,
                               justify="left")
        self.status.pack(side="bottom", pady=10, padx=16)

    def toggle_show(self):
        new = "" if ENTRY[ITEMS[0][0]].cget("show") else "•"
        for e in ENTRY.values():
            e.config(show=new)

    def randomize(self):
        # --random 會直接寫入 secrets.js，先讀舊值，跑完再讀新值填回輸入框
        r = subprocess.run([sys.executable, str(CHANGE), "--random"],
                           capture_output=True, text=True)
        if r.returncode != 0:
            self.set_status("產生隨機密碼失敗，請改為手動輸入。", error=True)
            return
        new = read_current()
        for name, _ in ITEMS:
            ENTRY[name].delete(0, "end")
            ENTRY[name].insert(0, new.get(name, ""))
        self.set_status("已產生隨機密碼並寫入（還沒上線——按「儲存並上線網站」才會生效）。")

    def set_status(self, text, error=False):
        self.status.config(text=text, fg="#b3261e" if error else "#5a3b1e")

    def save(self):
        ok, msg = validate()
        if not ok:
            messagebox.showwarning("請檢查", msg)
            return
        if not messagebox.askyesno(
                "確認", f"確定要改密碼並立即上線網站嗎？\n\n改完線上的密碼就會變成新的值。"):
            return
        self.save_btn.config(state="disabled", text="⏳ 處理中…（約 1 分鐘）")
        self.set_status("正在儲存並部署，請不要關閉視窗…")
        threading.Thread(target=self._run_deploy, daemon=True).start()

    def _run_deploy(self):
        args = [sys.executable, str(CHANGE)]
        for name, flag in (("ADMIN_PASSWORD", "--admin"),
                           ("CHEAT_SCAN_PASSWORD", "--scan"),
                           ("ALTAR_MANTRA", "--mantra")):
            args += [flag, ENTRY[name].get().strip()]
        step1 = subprocess.run(args, capture_output=True, text=True)
        if step1.returncode != 0:
            self.after(0, self._done, False,
                       "改密碼失敗：\n" + (step1.stderr or step1.stdout))
            return
        step2 = subprocess.run(["bash", str(DEPLOY), f"換密碼（視窗版）"],
                               capture_output=True, text=True)
        ok = step2.returncode == 0
        detail = ""
        m = re.search(r"線上版號：(\S+)", step2.stdout)
        if m:
            detail = f"\n線上版本：{m.group(1)}"
        elif not ok:
            tail = (step2.stdout or "")[-400:]
            detail = "\n部署輸出結尾：\n" + tail
        self.after(0, self._done, ok,
                   "✅ 完成！密碼已更新，網站已上線。" + detail if ok
                   else "❌ 部署失敗（密碼已存好，網站還是舊的）：\n請找懂技術的人看一下。" + detail)

    def _done(self, ok, msg):
        self.save_btn.config(state="normal", text="💾 儲存並上線網站")
        self.set_status(msg)
        messagebox.showinfo("完成" if ok else "失敗", msg)


if __name__ == "__main__":
    App().mainloop()

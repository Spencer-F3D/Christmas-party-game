#!/usr/bin/env python3
"""Assemble the modular ES-module source tree from the original single file.

Slices each top-level declaration out of the original inline <script>, dedents
it, and writes it into a cohesive module with an explicit import header and
`export` keywords. Run once during the V1.0.0 restructure; kept in-repo so the
provenance of every module is documented and reproducible.
"""
import re
import sys
from pathlib import Path

SRC = Path(sys.argv[1])
OUT = Path(sys.argv[2])
text = SRC.read_text(encoding="utf-8")
start = text.index('<script type="module">') + len('<script type="module">')
end = text.index('  </script>', start)
js = text[start:end]


def match_brace(i):
    depth, in_s, j = 0, None, i
    while j < len(js):
        ch = js[j]
        if in_s:
            if ch == "\\":
                j += 2
                continue
            if ch == in_s:
                in_s = None
        elif ch in "\"'`":
            in_s = ch
        elif ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return j + 1
        j += 1
    raise ValueError("unbalanced")


def match_stmt(i):
    """Return index just past the statement starting at js[i], honouring
    brackets and string literals and stopping at a depth-0 semicolon."""
    depth, in_s, j = 0, None, i
    while j < len(js):
        ch = js[j]
        if in_s:
            if ch == "\\":
                j += 2
                continue
            if ch == in_s:
                in_s = None
        elif ch in "\"'`":
            in_s = ch
        elif ch in "([{":
            depth += 1
        elif ch in ")]}":
            depth -= 1
        elif ch == ";" and depth == 0:
            return j + 1
        j += 1
    return len(js)


def grab(name, kind="function"):
    if kind == "function":
        pat = re.compile(r"^    (async )?function " + re.escape(name) + r"\s*\(", re.M)
        m = pat.search(js)
        if not m:
            raise KeyError(f"function {name} not found")
        b = js.index("{", m.start() + len(m.group(0)))
        return js[m.start():match_brace(b)]

    pat = re.compile(r"^    const " + re.escape(name) + r"\s*=", re.M)
    m = pat.search(js)
    if not m:
        raise KeyError(f"const {name} not found")
    val = m.start() + len(m.group(0))
    while js[val] in " \t":
        val += 1
    if js[val] == "{":
        return js[m.start():match_brace(val)]
    return js[m.start():match_stmt(val)]


def dedent(block):
    out = []
    for line in block.split("\n"):
        out.append(line[4:] if line.startswith("    ") else line)
    return "\n".join(out)


def exported(block, name, kind):
    body = dedent(block)
    if kind == "function":
        body = re.sub(r"^(async )?function ", lambda m: "export " + (m.group(1) or "") + "function ", body, count=1)
    else:
        body = re.sub(r"^const ", "export const ", body, count=1)
    return body


def internal(block):
    return dedent(block)


def grab_raw(anchor, occurrence=0):
    """Capture the IIFE statement whose body contains `anchor`: walk back to the
    nearest `(() => {` opener, then forward to the statement terminator."""
    idx = -1
    for _ in range(occurrence + 1):
        idx = js.index(anchor, idx + 1)
    opener = js.rfind("(() => {", 0, idx)
    if opener == -1:
        raise KeyError(f"no IIFE opener before {anchor!r}")
    line_start = js.rfind("\n", 0, opener) + 1
    return js[line_start:match_stmt(line_start)]


MODULES = [
    ("data.js", "// 遊戲靜態資料：職業、場地站點、四象考題、行商目錄、合法 QR 令牌。\n", [
        ("ROLES", "const", True), ("MILITIA_TALENTS", "const", True),
        ("SITE_STATIONS", "const", True), ("FOUR_SYMBOL_PUZZLES", "const", True),
        ("SHOP_CATALOG", "const", True), ("VALID_QR_TOKENS", "const", True),
    ]),
    ("state.js", "// 全域唯一狀態物件。所有畫面皆由此渲染，不另存分散狀態。\n", [
        ("appState", "const", True),
    ]),
    ("ui.js", "import { appState } from './state.js';\nimport { stopCameraScanner } from './scanner.js';\n\n// 通用 UI：提示條、獨佔視圖切換、單一焦點彈窗。\n", [
        ("showToast", "function", True), ("switchExclusiveView", "function", True),
        ("openModal", "function", True), ("closeModal", "function", True),
    ]),
    ("qr.js", "import { VALID_QR_TOKENS } from './data.js';\n\n// 自製 ISO/IEC 18004 QR 編碼器（V2-L / V3-L）與位元組模式解碼器。\n", [
        ("QR_GF_EXP", "const", False), ("QR_GF_LOG", "const", False),
        ("@RAW:for (let i = 255; i < 512; i++)", None, None), ("qrGfMul", "function", False), ("qrComputeRs", "function", False),
        ("_qrCache", "const", False), ("buildStandardQrMatrix", "function", True),
        ("renderQrSvg", "function", True), ("decodeByteModeFromMatrix", "function", True),
        ("getTokenPatterns", "function", True),
    ]),
    ("game.js", "import { appState } from './state.js';\n"
                "import { ROLES, MILITIA_TALENTS, FOUR_SYMBOL_PUZZLES, SHOP_CATALOG } from './data.js';\n"
                "import { showToast, openModal, closeModal, switchExclusiveView } from './ui.js';\n"
                "import { subscribeToRoom, schedulePlayerStateSync } from './sync.js';\n\n"
                "// 核心玩法：報到分角、主畫面渲染、探索、行商、殘碑考題、煉藥與破陣。\n", [
        ("computeRoleStats", "function", True), ("shuffleAndBindSeatsFromCounts", "function", True),
        ("populateSeatDropdown", "function", True), ("checkinPlayer", "function", True),
        ("renderGameView", "function", True), ("pushLog", "function", True),
        ("addInventoryItem", "function", True), ("handleExploreSite", "function", True),
        ("openMerchantModal", "function", True), ("openPuzzleChallengeModal", "function", True),
        ("verifyPuzzleAnswer", "function", True), ("openAltarBreakModal", "function", True),
        ("verifyAltarMantra", "function", True), ("openCraftFurnaceModal", "function", True),
        ("executeCraftPotion", "function", True),
    ]),
    ("scanner.js", "import { appState } from './state.js';\n"
                   "import { SITE_STATIONS, VALID_QR_TOKENS } from './data.js';\n"
                   "import { showToast, openModal, closeModal } from './ui.js';\n"
                   "import { decodeByteModeFromMatrix, getTokenPatterns } from './qr.js';\n"
                   "import { checkinPlayer, handleExploreSite, openMerchantModal,\n"
                   "         openPuzzleChallengeModal, openAltarBreakModal } from './game.js';\n\n"
                   "// 雙軌掃描：原生 BarcodeDetector 優先，否則走純 JS 尋像框透視解碼。\n", [
        ("stopCameraScanner", "function", True), ("toggleCameraTorch", "function", True),
        ("findFinderCentersInBinary", "function", False),
        ("decodeOpticalMatrixFromCanvas", "function", False),
        ("decodeQrFromImageFile", "function", True), ("startCameraScanner", "function", True),
        ("openScannerModal", "function", True), ("handleScannedCode", "function", True),
    ]),
    ("sync.js", "import { appState } from './state.js';\n"
                "import { ROLES } from './data.js';\n"
                "import { showToast, switchExclusiveView } from './ui.js';\n"
                "import { renderGameView, pushLog, populateSeatDropdown } from './game.js';\n"
                "import { refreshAdminMonitorIfOpen } from './admin.js';\n\n"
                "// 同步引擎：Firebase Firestore 雲端為主，BroadcastChannel 本機多視窗為降級備援。\n", [
        ("updateSyncIndicator", "function", False), ("initSyncEngine", "function", True),
        ("subscribeToRoom", "function", True), ("updateRoomStatusBanner", "function", True),
        ("applyRoomDocData", "function", True), ("handleRemotePlayerUpdate", "function", True),
        ("pushRoomStateToSync", "function", True), ("schedulePlayerStateSync", "function", True),
        ("sendAdminPlayerAction", "function", True),
    ]),
    ("admin.js", "import { appState } from './state.js';\n"
                 "import { ROLES, SITE_STATIONS } from './data.js';\n"
                 "import { showToast, openModal, closeModal, switchExclusiveView } from './ui.js';\n"
                 "import { buildStandardQrMatrix, decodeByteModeFromMatrix, renderQrSvg } from './qr.js';\n"
                 "import { computeRoleStats, shuffleAndBindSeatsFromCounts, renderGameView, pushLog } from './game.js';\n"
                 "import { pushRoomStateToSync, schedulePlayerStateSync, sendAdminPlayerAction } from './sync.js';\n\n"
                 "// 主持人總控台（角色配置／玩家監控／單人測試／列印自檢）與列印視圖。\n", [
        ("openAdminAuthModal", "function", True), ("refreshAdminMonitorIfOpen", "function", True),
        ("openAdminConsoleModal", "function", True), ("runUiSelfCheck", "function", True),
        ("launchSoloTestFromAdmin", "function", True),
        ("renderPrintPlayerQrPages", "function", True), ("renderPrintSiteQrPage", "function", True),
    ]),
]

for rel, header, decls in MODULES:
    path = OUT / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    parts = []
    for name, kind, exp in decls:
        if name.startswith("@RAW:"):
            parts.append(dedent(grab_raw(name[5:])))
            continue
        block = grab(name, kind)
        parts.append(exported(block, name, kind) if exp else internal(block))
    path.write_text(header + "\n" + "\n\n".join(parts) + "\n", encoding="utf-8")
    print(f"{rel:16} {sum(p.count(chr(10)) for p in parts):5} lines")

# Event delegation + bootstrap go into main.js.
li = js.index("    document.addEventListener('change'")
boot = js.index("    if (document.readyState === 'loading')")
listeners = dedent(js[li:boot])
init = dedent(grab("initApp"))

MAIN_HEADER = """import { appState } from './state.js';
import { showToast, openModal, closeModal, switchExclusiveView } from './ui.js';
import { checkinPlayer, populateSeatDropdown, pushLog, renderGameView,
         shuffleAndBindSeatsFromCounts, addInventoryItem, openMerchantModal,
         verifyPuzzleAnswer, verifyAltarMantra, executeCraftPotion } from './game.js';
import { initSyncEngine, subscribeToRoom, pushRoomStateToSync,
         schedulePlayerStateSync, sendAdminPlayerAction, updateRoomStatusBanner } from './sync.js';
import { stopCameraScanner, startCameraScanner, toggleCameraTorch,
         handleScannedCode } from './scanner.js';
import { openAdminAuthModal, openAdminConsoleModal, runUiSelfCheck,
         launchSoloTestFromAdmin, renderPrintPlayerQrPages, renderPrintSiteQrPage } from './admin.js';
import { buildStandardQrMatrix, decodeByteModeFromMatrix } from './qr.js';
import { ROLES } from './data.js';
import { APP_VERSION } from './version.js';

// 應用入口：初始化 + 全域單一事件委派。
"""

(OUT / "main.js").write_text(
    MAIN_HEADER + "\n" + init + "\n\n" + listeners +
    "\n\nif (document.readyState === 'loading') {\n"
    "  document.addEventListener('DOMContentLoaded', initApp);\n"
    "} else {\n  initApp();\n}\n",
    encoding="utf-8")
print(f"{'main.js':16} {len((init + listeners).splitlines()):5} lines")

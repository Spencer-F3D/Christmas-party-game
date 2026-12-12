# Changelog

本專案的版本號規則見 `README.md` §8。格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-TW/1.1.0/)。

## [V1.0.0] — 2026-12-12

首發修復版。從使用者提供的單一 HTML 檔（155 KB，含 3664 行內嵌 JS）整理為可維護的靜態網站。

### 修復

- **報到必崩潰（致命）** — `checkinPlayer` 建立玩家物件時，物件字面量被一段錯位的 `camera: { ... }` 插入，導致 `equipment` 與 `inventory` 從未被指派。`renderGameView()` 接著執行 `Object.values(p.equipment)` 直接拋
  `TypeError: Cannot convert undefined or null to object`。
  **整份遊戲因此無法開始**（任何玩家一按「進入房間並領取身份」就失敗）。
  修法：補回 `equipment: { weapon, armor, trinket1, trinket2 }` 與 `inventory: initInventory`，並移除誤植的 `camera` 區塊——掃描器的鏡頭狀態本來就掛在 `appState.camera`（`src/state.js`），不屬於玩家物件。

- **模組級狀態遺失** — 拆分模組時，同步引擎的 `let fbDb / fbAuth / fbUser / roomUnsub / playersUnsub / localChannel / heartbeatInterval / playerSyncDebounceTimer` 與 QR 的 `_cachedTokenPatterns` 未一併帶出，導致
  `ReferenceError: localChannel is not defined`（同步引擎直接降級失效）與
  `ReferenceError: playerSyncDebounceTimer is not defined`（報到後同步失敗）。
  修法：在 `src/sync.js` 與 `src/qr.js` 補回宣告，並加上靜態檢查防止再犯。

### 新增

- 專案拆分為 10 個 ES module（`src/`），HTML／CSS 分離，瀏覽器原生載入，**無建置步驟**。
- `src/version.js` — 版本號單一來源；畫面右上角徽章與 `<title>` 皆由此驅動。
- `tools/check_modules.py` — 抓「被賦值但未宣告」的識別字（本次兩個 bug 的類型）。
- `tools/check_dom_ids.py` — 抓 JS 引用但 `index.html` 缺少的 `id`。
- `tools/verify_qr.py` — 用 **OpenCV 獨立解碼器**驗證每個 QR 令牌（自製編碼器不能只自我相容）。
- `tools/check_all.py` — 一鍵跑完上述三項。
- `tools/build_src.py` — 從原始單檔切出 `src/` 的可追溯工具（一次性，保留供對照）。
- `README.md`、`CHANGELOG.md`、`.gitignore`、`assets/favicon.svg`。

### 變更

- 原始單檔移至 `original/`，僅供對照，**不參與部署**。

### 驗證

- QR：12 個代表性令牌（7 站點 + 3 背號 + 2 職業）全部由 OpenCV 解出，`12 ok / 0 failed`。
- 遊戲流程（瀏覽器實測）：報到 → 主畫面渲染 → 裝備／卸下 → 服用丹藥 → 行商開店 → 探索 → 煉藥 → 破陣 → 管理員登入 → 四個分頁切換 → 單人測試 → 列印視圖 → UI 自檢，全部無 console 錯誤。
- 靜態檢查：`ALL CHECKS PASSED`（10 模組 / 60 個 DOM id / 12 個 QR）。
- `check_modules.py` 已做負向測試：故意移除 `let playerSyncDebounceTimer` 能正確被抓出。

### 已知限制（繼承自原始設計，非本次引入）

- 管理員密碼 `isvbadmin` 與破陣真言 `168415` 寫在前端。
- 未附 Firebase 設定，故預設為 `local` 模式，僅支援同一台電腦的多分頁同步，**不支援 40 人跨手機**。
- 相機 `getUserMedia` 需要 HTTPS 或 localhost。

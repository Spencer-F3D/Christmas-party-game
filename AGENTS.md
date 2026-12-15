# AGENTS.md — 《崑崙迷陣：長生劫》專案交接上下文

> 本檔供 Antigravity / DSH / Claude Code / Cursor 等 agent 在修改本專案檔案時自動載入。
> 內容依實際掃描工作區（2026-12-14，git HEAD `0f73fd9`）撰寫；無法從工作區確認者標「待確認」。
> 改任何程式碼前請先讀 «README.md»（給非技術讀者）與 «dev/README-技術.md»（技術總覽）。

---

## 1. 專案目標與使用情境

- **是什麼**：6～40 人實境互動網頁遊戲（LARP）。玩家用手機掃 QR 探索場地、扮演 14 種職業、兩大陣營對抗，目標是集齊四象殘碑秘數＋陣眼核心後破陣（忠良勝），或在破陣前刺殺皇帝（邪教勝）。
- **使用情境**：線下派對／活動。主持人用「管理員總控台」配置人數、發牌、單人測試、血月模式、列印 QR、監控戰況；玩家用各自的手機連同一房間局號（如 `KL2026`）進入。
- **部署型態**：純靜態網站、零後端、零建置。線上位址 <https://spencer-f3d.github.io/Christmas-party-game/>（GitHub Pages，免費）。
- **非技術讀者入口與專案地圖**：根目錄 `README.md`（§3 含目錄結構與「專案地圖（依任務找檔案）」對照表）、`專案介紹.pdf`。

## 2. 技術架構與目錄職責

- **技術棧**：HTML + CSS + 瀏覽器原生 ES modules（無框架、無打包器、無 npm 執行期相依）；Python 3 開發期檢查腳本；Node.js 僅用於 `check-imports.mjs`。
- **唯一部署目錄**：`APP/`（Pages workflow 只發布此目錄，網址不會出現 `/APP`）。
- **目錄職責**：

| 路徑 | 職責 |
|---|---|
| `APP/index.html` | 唯一入口，HTML 外殼＋全部 DOM 骨架；`<script type="module" src="./src/main.js">` |
| `APP/assets/css/style.css` | 全部樣式（東方玄幻暗金視覺，零外部依賴） |
| `APP/assets/favicon.svg` | 圖示 |
| `APP/src/` | 15 個 ES modules（見 §3） |
| `dev/README-技術.md` | 技術總覽，**接手者先讀** |
| `dev/CHANGELOG.md` | 版本紀錄（Keep a Changelog 格式） |
| `dev/package.json` | 版本號單一來源之一＋npm scripts |
| `dev/tools/` | 開發期檢查工具（`check_all.py` 等，見 §13） |
| `dev/original/` | 收到的原始單檔，**壞的、僅供對照，勿部署** |
| `.github/workflows/pages.yml` | push 到 `main` 且 `APP/**` 變更時發布 `APP/` 到 Pages |
| `change_passwords.py` / `password_gui.ps1` / `①換密碼.bat` | 一鍵換密碼工具 |
| `deploy.sh` / `deploy_lib.ps1` / `deploy_cli.ps1` / `②上線網站.bat` | 部署工具 |

- **路徑紀律**：`APP/` 內所有資源路徑必須是相對路徑（`./assets/...`、`./src/...`）。改成 `/assets/...` 會在 Pages 子路徑下全部 404。

## 3. 核心模組及資料流

- **模組一覽**（行數為掃描時快照）：

| 模組 | 職責 |
|---|---|
| `main.js` (533) | 入口：`initApp()`、全域單一事件委派（`data-action` if/else 鏈）、`window.__KL` 除錯入口（唯讀 state/diagnostics/version） |
| `state.js` (72) | 全域唯一狀態物件 `appState`，所有畫面由此渲染 |
| `data.js` (248) | 職業數值、站點、考題、商店、合法 QR 令牌、`MIN_PLAYERS`/`MAX_PLAYERS` — **遊戲規則資料的單一來源** |
| `game.js` (1883) | 報到、發牌、主畫面渲染、探索、行商、解謎、煉藥、破陣、戰鬥結算、勝負判定 |
| `seeded.js` (79) | 決定性分角（FNV-1a + mulberry32），跨裝置同牌，純函式無依賴 |
| `sync.js` (1176) | 同步引擎：MQTT 為主、BroadcastChannel 降級；遠端結算採納、心跳、房間文件、勝負同步 |
| `mqttlite.js` (270) | 零依賴 MQTT 3.1.1 用戶端（WebSocket 手寫封包） |
| `scanner.js` (671) | 雙軌掃描（BarcodeDetector ＋純 JS 透視解碼） |
| `qr.js` (299) | 自製 ISO/IEC 18004 編碼器＋位元組模式解碼器 |
| `admin.js` (435) | 管理員總控台、列印視圖、UI 自檢 |
| `ui.js` (38) | toast／獨佔視圖切換／彈窗 |
| `actions.js` (66) | `HANDLED_ACTIONS` 清單單一來源（main 派發鏈 ↔ UI 自檢共用） |
| `version.js` (12) | 版本號單一來源 |
| `secrets.js` (22) | 管理員密碼／解鎖密碼／破陣真言單一來源 |

- **資料流（主路徑）**：
  1. `index.html` 載入 `main.js` → `initApp()`：`applyVersionBadge()` → `applyLocalFallbackDeal()`（用 `seeded.js` 算本機共識牌）→ `switchExclusiveView('lobbyView')` → `initSyncEngine()`。
  2. 玩家報到 `checkinPlayer()` → 寫 `appState.player` → `renderGameView()` → `schedulePlayerStateSync(true)` 發心跳。
  3. 所有使用者操作走全域事件委派：`data-action="X"` → `main.js` 的 `action === 'X'` 分支 → 呼叫 `game.js`/`sync.js`/`admin.js` 函式。
  4. 跨裝置：`sync.js` 用 MQTT retained 訊息同步房間文件（`room`）、玩家 shard（`players/+`）、請求（`req`）；主題根 `kunlun-maze/v2`（`sync.js:38`）。
  5. 遠端結算：攻方 `applyRemoteSeatPatch()` 帶 `remoteEventTs` 發布 → 守方 `handleRemotePlayerUpdate()` 採納數值並立即重發（避免被心跳回滾）。
- **刻意循環匯入**：`game.js ↔ sync.js`（`sync` 要 `renderGameView`，`game` 要 `publishAuthoritativeDeal`）。兩邊只在函式體內互相呼叫，不在模組頂層求值；改動時勿把呼叫移到頂層，否則白屏。

## 4. 安裝／啟動／建置／測試指令

- **環境需求**：Python 3.x（檢查腳本）、Node.js（可選，僅供 `check-imports.mjs` 與 syntax 檢查）。遊客用手機只需瀏覽器。
- **無需安裝依賴／無需建置**——直接開靜態伺服器即可。
- **本機啟動**（在專案根目錄）：
  ```bash
  python -m http.server 8080 --directory APP
  # 開 http://127.0.0.1:8080/
  ```
  （`dev/package.json` 的 `npm start` 等價於 `python -m http.server 8080`，但需先在 `dev/` 執行。）
- **測試／檢查**（見 §13）：
  ```bash
  python dev/tools/check_all.py
  node dev/tools/check-imports.mjs
  ```
- **單人測試**：啟動後 → 管理員總控台 → 「單人測試」分頁 → 選職業 → 啟動，免跑場地即可看到完整介面。
- **部署**：`./deploy.sh` 或雙擊 `②上線網站.bat`（會 commit、push、等 Pages 部署）。
- **換密碼**：`python change_passwords.py [--random|--show]` 或雙擊 `①換密碼.bat`。

## 5. 環境變數與設定

- **本專案無執行期環境變數**（純前端，無 `.env`、無後端）。
- **設定來源與位置**（改這些等價於改設定）：

| 設定 | 檔案／位置 | 目前值 |
|---|---|---|
| 管理員密碼 | `APP/src/secrets.js:16` `ADMIN_PASSWORD` | `isvbadmin` |
| 快捷掃碼解鎖密碼 | `APP/src/secrets.js:19` `CHEAT_SCAN_PASSWORD` | `cheatscan` |
| 破陣真言 | `APP/src/secrets.js:22` `ALTAR_MANTRA` | `168415` |
| MQTT 代理 | `APP/src/sync.js:34-35` `DEFAULT_BROKERS` | `wss://broker.hivemq.com:8884/mqtt`（主）、`wss://broker.emqx.io:8084/mqtt`（備） |
| 主題根 | `APP/src/sync.js:38` `TOPIC_ROOT` | `kunlun-maze/v2` |
| 房間殘留期限 | `APP/src/sync.js:42` `STALE_ROOM_MS` | 6 小時 |
| 預設房號／人數 | `APP/src/state.js:5,14` | `KL2026`／20 人 |
| 版本號 | `APP/src/version.js:4`、`dev/package.json`、`dev/CHANGELOG.md` | `V1.5.0` |

- **部署身分**：`deploy.sh` 用 `gh` CLI（需先 `gh auth login`）；`deploy_cli.ps1` 指定 commit user `Spencer-F3D` / `kanhf28@gmail.com`。
- **重要**：密碼勿直接手改 `secrets.js`，一律走 `change_passwords.py`（它會同步 secrets.js＋README＋技術文件）。

## 6. 程式碼與提交規範

- **分支／遠端**：`main`；remote origin = `https://github.com/Spencer-F3D/Christmas-party-game.git`。
- **提交訊息**：帶版本前綴，如 `V1.4.0 同步歸正版：…`（見 `git log`）。
- **版本規則** `V主.次.修`：主＝玩法／資料格式不相容；次＝新增功能；修＝修錯。
- **發版三處同步**：`APP/src/version.js` 的 `APP_VERSION` → `dev/package.json` 的 `version`（去 V）→ `dev/CHANGELOG.md` 新增節。`check_version.py` 會強制一致性。
- **發牌流程**：`check_all.py` 全綠 → commit → `git tag -a Vx.y.z` → `git push origin main --tags` → Pages 自動部署。
- **改規則先改 `data.js`**，不要先改 `game.js` 邏輯（數值與資料應只有一個來源）。
- **改 `data-action` 必須同時改 `actions.js` 與 `main.js` 的派發鏈**（`check_actions.py` 會比對，漂移就失敗）。
- **每次改動前後都跑 §13 的檢查**。

## 7. 外部服務與可靠性考量

- **MQTT 公開代理**（`wss://broker.hivemq.com:8884/mqtt`、`wss://broker.emqx.io:8084/mqtt`）：無需帳號，靠 retained 訊息同步。目前連線可用性**待確認**（依賴外部服務）。
- **⚠️ 代理限制**：`broker.emqx.io` **不投遞 retained**，後進場手機會拿不到牌。換代理前務必確認支援 retained，否則同步鏈斷。
- **GitHub Pages**：免費託管＋Actions 自動部署。線上部署版本目前**待確認**（`deploy.sh` 會 curl 抓 `src/version.js` 比對；本次未執行部署）。
- **GitHub CLI (`gh`)**：部署驗證需要；需 `gh auth login`。
- **相機**：玩家掃 QR 需 HTTPS 或 localhost（`getUserMedia` 限制）。本機區網測試需 ngrok／Cloudflare Tunnel。
- **執行期相依**：無。檢查工具相依 Python（numpy 非必需）、Node.js、OpenCV（`verify_qr.py` 用）、esbuild（可選，供 `check-imports` 打包驗證）。

## 8. 目前開發進度

- **目前版本**：`V1.5.0`（V2 玩法整合版），2026-12-15。
- **git 近期提交**（新→舊）：
  - `0f73fd9` 修復 V1.4.1 回歸：舊局勝負繼承（A）與 debuff 致死不觸發勝利（B）
  - `33b4481` V1.4.1 修復程式碼檢視報告 22 項問題（18 項修復、4 項標註處理）
  - `3b34df8` V1.4.0 同步歸正版：修復遠端結算被心跳回滾的系統性競態
  - `268ec33` V1.3.5 / `4bff86e` V1.3.4 / `286ad28` V1.3.3 / `6c1ce69` V1.3.2 / `e5c67f5` V1.3.2 隔離頻道
- **最新兩次修復重點**：
  - `33b4481`：集中修復 22 項審查問題（皇帝金鐘、邪教勝利、龍影假面、倒地自救、部署腳本安全等）。
  - `0f73fd9`：新增 `resetRoundState()`（發牌時清勝負／破陣／解謎／roomMeta）、`settlePlayerKnockout()`（統一倒地結算），並用 `roundFresh` 門檻擋掉舊 retained 文件灌回勝負。
- **靜態檢查現況**：`check_all.py` 六關全綠（15 模組解析、DOM id、版本三處、55 action、13 QR）、`check-imports.mjs` 全過。
- **工作區狀態**：乾淨（無未提交變更）。

## 9. 未完成事項

- **MinGit 下載無完整性驗證**（`deploy_lib.ps1`）：部署時下載 MinGit 未做 checksum 比對，屬供應鏈風險；作者列為後續追蹤，尚未修。
- **QR 編解碼長度不對稱**（`qr.js:66` vs `:276`）：編碼器允許 51–53 位元組，解碼器拒絕 >50；目前合法令牌皆 ≤15 位元組，**無實際觸發路徑**，屬潛在缺陷。
- **QR 光學回退碼距偏小**（`scanner.js:240,283`）：62 個令牌間最小漢明距離約 5%，髒污／斜角時可能誤配相鄰背號。**靜態推測，未實機驗證**。
- **「心神不寧」(confused) 無實際限制**（`data.js:69` 稱「行動受限」）：目前只顯示狀態，未施加行動限制；其 debuff 傷害已納入 `settlePlayerKnockout`。
- **正式比賽等級的密碼驗證**：目前密碼寫在前端（防君子不防小人），正式比賽需改後端驗證（見 §10）。

## 10. 已知問題與限制

1. **密碼與破陣真言寫在前端**（`secrets.js`）：DevTools 就看得到。派對用途可接受。
2. **公開 MQTT 代理無隱私保證**：任何知道主題規則的人都能訂閱同一房間。
3. **無 Service Worker／離線快取**：場地 Wi-Fi 不穩時先各自載入完成再開始；斷網仍可玩（種子牌），但報到與主持人指令無法同步。
4. **代理殘留 6 小時保存期限**（`STALE_ROOM_MS`）：避免隔週再玩拿到上一場的牌。
5. **`dev/original/` 單檔是壞的**（報到崩潰），僅供對照，勿部署。
6. **主題頻道 `kunlun-maze/v2`**：舊版頁面若仍線上污染新局，把 `TOPIC_ROOT` 升 `v3` 即可整體隔離，不必關舊頁。
7. **同機多分頁測同步不準**：`BroadcastChannel` 會互相補狀態，遮住壞掉的 MQTT 路徑。要用隔離瀏覽器 context（一般＋無痕或兩 profile）驗證雲端同步。
8. **手冊／文件版本漂移**：`README.md` 標題與 `index.html:26` 靜態徽章已同步為 `V1.5.0`，但 `dev/README-技術.md` 部分舊章節仍殘留 V1.2.x／V1.3.x 字樣。

## 11. 重要設計決策

- **決定性發牌（不協調共識）**：用 `房間號＋職業配置＋發牌序號` 當種子（`seeded.js`），40 支手機各自算，結果一致；不需搶先發布、不怕斷線。這是理解同步正確性的關鍵。
- **MQTT retained 作為現況載體**：後進場手機立刻拿到牌／狀態；代價是必須處理 stale 殘留（6 小時期限＋`roundFresh` 門檻）與代理 retained 支援差異。
- **種子牌 vs 權威牌**：開頁先算本機共識牌可立即報到；主持人按「重新發牌」後，帶較大 `dealStamp` 的權威牌覆蓋全場。
- **勝負判定收斂**：`declareVictory()` 寫入 `gameOver` 後冪等（先達成者勝）；`altarBroken` 區分破陣前／後；`resetRoundState()` 在新局重置，`roundFresh` 防止舊 retained 灌回。
- **`data.js` 單一資料來源**、**`actions.js` 單一 action 清單**、**`secrets.js` 單一密碼來源**、**`version.js` 單一版本來源** — 修改時改源頭，不要改副本。
- **模組化而非單檔**：原始 155KB 單檔難以定位 bug；拆模組讓問題在 diff 可見，且 Pages 原生支援 ES modules。

## 12. 常見踩雷點

- **改 `APP` 內路徑用絕對路徑** → Pages 子路徑 404。一律 `./` 相對路徑。
- **改 `data-action` 忘了 `actions.js`** → `check_actions.py` 失敗、UI 自檢誤報。
- **改規則先動 `game.js`** → 數值多來源漂移；應先改 `data.js`。
- **在 `game.js ↔ sync.js` 模組頂層互相呼叫** → 循環匯入在頂層求值變 `undefined`，白屏。只在函式體內呼叫。
- **用手動改 `secrets.js` 換密碼** → 文件不同步；用 `change_passwords.py`。
- **同機多分頁驗 MQTT** → `BroadcastChannel` 遮蔽真實問題；用隔離 context。
- **`http://` 用手機相機** → `getUserMedia` 被拒；要 HTTPS 或 localhost。
- **部署到 EMQX 代理** → 不投遞 retained，後進場拿不到牌。
- **忘記跑 `check-all` 就 commit** → 語法錯的檔案照樣能 commit，上線後白屏且無行號。
- **除錯窗口 `window.__KL`**：只讀 state/diagnostics/version，刻意不暴露 `deal`（防止 F12 繞過總控台重發權威牌）。

## 13. 修改後的驗證方式

**每次改動前後必做（靜態）：**
```bash
python dev/tools/check_all.py        # 六關：語法解析、未宣告識別字、DOM id、版本一致、action 對齊、QR 獨立解碼
node dev/tools/check-imports.mjs     # 具名 import 是否都有對應 export
```
- `check_all.py` 輸出 `ALL CHECKS PASSED`（exit 0）才算過；若出現 `SKIPPED (NOT verified)`（exit 2，例如沒裝 node）代表沒真正檢查，**不可當作通過**。

**實機驗證（功能性改動）：**
1. 起伺服器 `python -m http.server 8080 --directory APP`，開 `http://127.0.0.1:8080/`。
2. 總控台 → 單人測試 → 選職業進場，確認畫面渲染、技能／裝備／行囊／破陣進度正常。
3. 涉及同步的改動：用隔離瀏覽器 context（一般＋無痕）開兩個房間，驗證發牌、報到、遠端結算不被心跳回滾。
4. 涉及勝負的改動：驗證破陣勝、破陣前刺殺皇帝勝、破陣後刺殺不誤判、勝利冪等、換房／重發牌後可重新判勝。
5. 涉及 QR／掃描的改動：`verify_qr.py` 會用 OpenCV 獨立解碼；掃描路徑可用「模擬掃碼」按鈕測。
6. 涉及 UI／DOM 的改動：總控台「工具」分頁 → 「執行全介面按鈕自檢」。

**收尾：** 確認 `git status` 只包含預期檔案、檢查全綠、再 commit/push（push 即觸發 Pages 部署，約 1–2 分鐘後開網站確認版本）。

---

_本檔為交接上下文，僅新增此一檔案；未修改任何專案原有檔案。_

# 《崑崙迷陣：長生劫》— 40 人實境互動網頁遊戲

> **這份是技術文件**，寫給要改程式的人。
> 只想了解「這是什麼遊戲、怎麼玩、怎麼帶場」的人請看根目錄的
> [`README.md`](../README.md) 與 [`專案介紹.pdf`](../專案介紹.pdf)。

> 版本 **V1.1.1（後進場補狀態修復版）** ／ 純靜態網站、零建置、零相依、可直接跑在 GitHub Pages。

這是一個**手機掃碼驅動的實境（LARP）陣營對抗遊戲**。40 位玩家各自用手機加入同一間房，掃描貼在場地各處的實體 QR Code 來探索、解謎、購物、煉藥、互鬥，最後由忠良陣營「破陣」或邪教陣營「弒君」決出勝負。

🌐 **線上直接玩**：<https://spencer-f3d.github.io/Christmas-party-game/>

---

## 0. 三十秒上手（給要接手的人）

```bash
git clone https://github.com/Spencer-F3D/Christmas-party-game.git
cd Christmas-party-game
python -m http.server 8080                  # 任何靜態伺服器都行，不能雙擊 index.html
python dev/tools/check_all.py         # 改任何東西之前先確認環境是綠的
```

開 <http://127.0.0.1:8080/APP/> → 右上角 **⚙️ 管理員總控台**（密碼 `isvbadmin`）→ `solo` 分頁「單人測試」可免跑場地看完整介面。

**三個最常踩的坑**：`file://` 開不起來（ES module 限制）、手機沒 HTTPS 就沒鏡頭、每場要用**不同房間局號**（見 §2.5）。

---

## 1. 一句話讀懂這個遊戲在做什麼

**崑崙山上有座八門長生陣。40 人被困陣中，皇帝（忠良陣營）要湊齊四象殘碑的秘數並啟動陣眼才能破陣逃脫；邪教（含隱藏的方士）則要在破陣前殺掉皇帝。**

玩家在真實場地裡跑動、掃實體 QR Code，每掃一個站點就推進一次遊戲狀態——這是它跟一般網頁遊戲最大的差別：**網絡只是計分板與規則引擎，真正的遊戲發生在場地裡。**

---

## 2. 玩法總覽

### 2.1 兩大陣營與勝利條件

| 陣營 | 成員 | 勝利條件 |
|---|---|---|
| **忠良陣營** | 皇帝、玄甲軍、太醫、欽天監、百草先生、影衛、民兵 | 集滿 **四象殘碑** 4 個秘數 ＋ 取得 **崑崙陣眼核心**（方士身上）→ 掃 `KUNLUN_ALTAR` 陣眼站，輸入六位五行真言破陣 |
| **邪教陣營** | 方士 ☯️、刺客、千機魔匠、五毒教主、夜鶯、隱狼 | 在破陣前 **擊殺皇帝** |

破陣真言固定為 **`168415`**（在 `src/data.js` 內，見 §7 安全性）。

### 2.2 13 個職業

| 職業 | 陣營 | 體力 | 特殊能力 |
|---|---|---|---|
| 皇帝 👑 | 忠良 | 16 | 偽裝顯示 6/6；受擊傷害翻倍 |
| 玄甲軍 ⚔️ | 忠良 | 6 | 前排護衛 |
| 太醫 🩺 | 忠良 | 5 | 治療 |
| 欽天監 🔮 | 忠良 | 5 | 「驗人」探測陣營（隱狼／方士會顯示為平和） |
| 百草先生 🌿 | 忠良 | 5 | 採藥 |
| 影衛 🥷 | 忠良 | 5 | 潛行 |
| 民兵 🛡️ | 忠良 | 6 | 隨機天賦（腳力／採藥／辯才／強健） |
| 方士 ☯️ | 邪教 | 6 | **開局持有崑崙陣眼核心** |
| 刺客 🗡️ | 邪教 | 5 | 高爆發 |
| 千機魔匠 ⚙️ | 邪教 | 5 | 造物 |
| 五毒教主 🦂 | 邪教 | 5 | 放毒 |
| 夜鶯 🐦‍⬛ | 邪教 | 5 | 情報 |
| 隱狼 🐺 | 邪教 | 6 | 隱藏身份 |

預設 40 人配置：皇帝 1、玄甲軍 3、太醫 2、欽天監 2、百草先生 2、影衛 2、民兵 16、方士 1、刺客 3、千機魔匠 2、五毒教主 2、夜鶯 2、隱狼 2。
（可在 `src/state.js` 的 `roleCounts` 調整，或由管理員總控台即時改。）

### 2.3 七個實體站點（要印出來貼在場地上）

| QR 內容 | 站點 | 作用 |
|---|---|---|
| `KUNLUN_EXPLORE` | 探索 | 隨機獲得銀兩／靈草／毒蟲／遭遇 |
| `KUNLUN_MERCHANT` | 行商 | 買賣裝備、丹藥、材料 |
| `KUNLUN_PUZZLE_1` | 東方青龍 | 答對得秘數 `8` |
| `KUNLUN_PUZZLE_2` | 南方朱雀 | 答對得秘數 `既濟` |
| `KUNLUN_PUZZLE_3` | 西方白虎 | 答對得秘數 `16` |
| `KUNLUN_PUZZLE_4` | 北方玄武 | 答對得秘數 `3` |
| `KUNLUN_ALTAR` | 崑崙陣眼 | 集齊後輸入真言破陣 |

另有 `PLAYER_01`–`PLAYER_40`（玩家背號，用於快速報到）與 `ROLE_*`（職業）兩類令牌。
**全部 QR 圖都可以由管理員總控台一鍵列印**（見 §4）。

### 2.4 一場遊戲的流程

```
開場   玩家掃 PLAYER_xx 或手動選背號報到 → 隨機分到職業 →「防窺易容」啟動（對外隱藏真實職業與血量）
探索   跑場地掃 KUNLUN_EXPLORE / MERCHANT 累積資源與裝備
解謎   四人分散去四個方位掃殘碑站，答對得秘數
互鬥   管理員總控台下達攻擊／交易／技能指令，或玩家面對面掃對方背號
破陣   忠良陣營湊齊 4 秘數 + 陣眼核心 → 掃 KUNLUN_ALTAR → 輸入 168415 → 忠良勝
      或邪教在過程中殺掉皇帝 → 邪教勝
```

---

### 2.5 發牌與連線（本專案最需要先理解的一段）

**問題**：每台手機各自亂數洗牌，就會得到 40 份不同的「背號 → 職業」對照表。同一張 `PLAYER_07` 背號牌，玩家看到民兵、主持人看到刺客——這不是延遲問題，是**沒有共同的真相**。

**解法（兩層）**：

| 層 | 誰決定 | 何時生效 | 用途 |
|---|---|---|---|
| **種子牌**（`applyLocalFallbackDeal`） | 每台手機自己算，但用**同一個種子** | 開頁瞬間 | 讓大家能先報到、先看規則。**沒有戳記**，隨時可被蓋掉 |
| **權威牌**（`dealRolesAuthoritative`） | 主持人按「重新發牌」 | 主持人按下時 | 蓋上 `dealStamp` 發布全場，**戳記大的勝出** |

種子 = `FNV-1a(房間局號 + 職業配置 + 發牌序號)`，由 `src/seeded.js` 的 `mulberry32` 產生洗牌序列。所以**即使完全斷網，全場仍然對得上牌**——種子牌只是備援，不是權威。

```
主持人按「🎲 重新發牌」
   └─ 本機洗一份新牌
   └─ dealStamp = Date.now() * 1000 + seq     ← seq 保證同毫秒連按也遞增
   └─ MQTT publish { retain: true }            ← 主路徑：後進場者靠這則補到
   └─ 另有 <room>/req 請求／回應握手            ← 保底：retain 失效時仍能補到
        └─ 全場只接受 dealStamp 更大的一份    ← 連按、雙主持人都會收斂
```

**傳輸層**：`src/mqttlite.js` 是 247 行、零依賴的 MQTT 3.1.1 用戶端（手寫 WebSocket 封包）。
代理順序是 `wss://broker.hivemq.com:8884/mqtt` → `wss://broker.emqx.io:8084/mqtt`，兩者都是公開、免註冊。全部連不上才降級 `local`（只支援同一台電腦多分頁）。

> **代理順序不是任意的，是一個實測結論（V1.1.1）。**
> `broker.emqx.io` **完全不投遞 retained 訊息**。用第三方參考實作 **mqtt.js** 交叉驗證（排除「自己封包寫錯」的可能）：對 EMQX 發布 retained 後，新的訂閱者在三次獨立試驗中都收不到任何東西；同一支腳本對 HiveMQ 立刻收到。兩個代理的跨客戶端**即時**投遞都正常，差別只在 retained。
> 因為「後進場者補狀態」就靠 retained，若連上 EMQX，後進場的手機永遠拿不到牌。所以 HiveMQ 排第一，並補了請求／回應握手當保底（`SNAPSHOT_REQUEST` / `SNAPSHOT` 走 `<room>/req`）。回應前打散 0–300ms、每台最多每 400ms 回應一次，避免 40 台同時回應灌爆代理。

**兩個實務守則**：

1. **每場用不同房間局號**。局號是唯一的隔離手段；兩場同時開又都用預設 `KL2026`，會互相看到對方的牌。
2. **公開代理沒有隱私**。任何知道主題規則的人都能訂閱同一個房間。派對用途可接受，正式比賽請自架 broker。

現場想確認狀態，F12 輸入 `__KL.diagnostics()`：

```js
{ mode: 'mqtt', broker: 'wss://broker.hivemq.com:8884/mqtt', connected: true,
  room: 'KL2026', remotePlayers: 0, dealStamp: 1797089954450001, ... }
```

#### 驗證雲端同步的正確方法（很重要，別用錯方法驗）

**不要用同一台電腦的多個分頁驗同步。** 分頁之間有 `BroadcastChannel` 會互相補狀態，它會把斷掉的 MQTT 路徑完全遮住——看起來同步成功，其實是走本機通道。V1.1.0 就是這樣誤判過，直到真的開第二個瀏覽器 profile 才發現。

正確做法是**隔離的瀏覽器 context**（各自獨立的儲存與廣播），模擬真的不同手機。用 DevTools 驗證的話，開兩個 profile（或一般視窗＋無痕）即可。預期結果：

```js
// 手機 A：主持人發牌後
__KL.state.dealStamp        // 1797092949932002
__KL.state.seatAssignments.PLAYER_03   // 'ROLE_MILITIA'

// 手機 B：不按任何東西，3 秒後
__KL.state.dealStamp        // 必須相同
__KL.state.seatAssignments.PLAYER_03   // 必須相同
```

## 3. 快速開始

```bash
# 需要 Python 3（僅用來起靜態伺服器；不用 Python 跑遊戲）
python -m http.server 8080  # 然後開 /APP/
# 打開 http://127.0.0.1:8080/
```

**不能直接雙擊 `index.html`** —— ES modules 與 `fetch` 在 `file://` 下會被瀏覽器封鎖。任何靜態伺服器都可以（`npx serve`、VS Code Live Server 等）。

### 手機測試

1. 電腦與手機連同一個 Wi-Fi
2. 查電腦 IP：`ipconfig`（Windows）→ 找 IPv4
3. 手機瀏覽器開 `http://<你的IP>:8080/`
4. 手機需 **HTTPS 或 localhost** 才能用相機（`getUserMedia`）。同一區網走 `http://192.168.x.x` 時，Chrome/Safari 會**拒絕開鏡頭**——這是瀏覽器硬限制，不是程式的錯。要真機測掃碼，請用 `ngrok`／Cloudflare Tunnel，或直接部署到 GitHub Pages（自帶 HTTPS）。

---

## 4. 管理員總控台

右上角 **⚙️ 管理員總控台**。

- **密碼：`isvbadmin`**
- 四個分頁：`roles`（職業配置）／`monitor`（玩家監控）／`solo`（單人測試）／`tools`（工具列）

工具列能做：
- 廣播公告（全房間即時看到）
- 一鍵列印 **玩家背號 QR** 與 **站點 QR**（含 4 格靜默區、A4 排版）
- 切換血月模式
- UI 自檢、QR 往返驗證
- 單人測試模式（直接以某職業 + 滿裝進場，方便驗流程）

> 列印出來的 QR 用 `renderQrSvg()` 產生，是**真正的 ISO/IEC 18004** 編碼，手機原生相機、微信、LINE 都能直接掃。此點已用 OpenCV 獨立驗證（見 §6）。

---

## 5. 專案結構

根目錄刻意只放兩樣東西給非技術讀者，其餘全部收進 `dev/`：

```
.
├── APP/                        # ★ 網站本體，也是唯一被部署的資料夾
│   ├── index.html              # 唯一入口（HTML 外殼 + 全部 DOM 骨架）
│   ├── assets/
│   │   ├── css/style.css       # 全部樣式（東方玄幻暗金視覺系統，零外部依賴）
│   │   └── favicon.svg
│   └── src/                    # ES modules，瀏覽器原生載入，無需打包
│       ├── main.js             # 入口：initApp + 全域事件委派 + __KL 除錯入口
│       ├── state.js            # appState 單一狀態物件
│       ├── data.js             # 職業／站點／考題／商店／合法 QR 令牌
│       ├── game.js             # 報到、發牌、主畫面、探索、行商、解謎、煉藥、破陣
│       ├── seeded.js           # 決定性分角（FNV-1a + mulberry32），跨裝置同牌
│       ├── mqttlite.js         # 零依賴 MQTT 3.1.1 用戶端（WebSocket 手寫封包）
│       ├── scanner.js          # 雙軌掃描（BarcodeDetector + 純 JS 透視解碼）
│       ├── qr.js               # 自製 ISO/IEC 18004 編碼器 + 位元組模式解碼器
│       ├── sync.js             # 同步引擎（MQTT 為主，BroadcastChannel 降級）
│       ├── admin.js            # 管理員總控台、列印視圖
│       ├── ui.js               # toast／獨佔視圖／彈窗
│       └── version.js          # 版本號單一來源
├── 專案介紹.pdf                # 給非技術讀者的說明（含改造前後對比）
├── README.md                   # 給非技術讀者的入口說明
├── .github/workflows/pages.yml # 只把 APP/ 發布到 GitHub Pages
└── dev/                        # 以下全部不參與部署
    ├── README-技術.md          # ★ 技術文件（接手的人從這裡開始）
    ├── CHANGELOG.md            # 版本紀錄
    ├── package.json            # 版本號（與 version.js 同步）
    ├── original/               # 收到的原始單檔，僅供對照
    └── tools/                  # 開發期工具
        ├── check_all.py        # ★ 一鍵跑完下面五項
        ├── check_syntax.py     # node --check 每個模組，抓「根本解析不了」的檔案
        ├── check-imports.mjs   # import 的具名符號是否真有 export（Node，零相依）
        ├── check_modules.py    # 找出「用了但沒宣告」的識別字（ReferenceError 類）
        ├── check_dom_ids.py    # 找出 JS 引用但 index.html 沒有的 id
        ├── check_version.py    # 版本號三處是否一致
        ├── verify_qr.py        # 用 OpenCV 獨立驗證每個 QR 令牌
        └── build_src.py        # 一次性：從原始單檔切出 src/（保留可追溯性）
```

⚠️ **`APP/` 內部的路徑全部必須是相對路徑**（`./assets/...`、`./src/...`）。改成 `/assets/...` 開頭，部署到子路徑後會全部 404。


### 模組依賴（注意有循環）

```
main.js ──► game.js ──► sync.js ──► game.js   ← 循環：sync 需要 renderGameView，
   │           │            │                     game 需要 publishAuthoritativeDeal
   │           └──► seeded.js        （純函式，無依賴）
   └──────► sync.js ──► mqttlite.js
```

`game.js ↔ sync.js` 是**刻意的循環匯入**，在 ES module 下可行：兩邊都只在函式體內互相呼叫，不在模組頂層求值時使用對方。這也是為什麼 `tools/check-imports.mjs` 會用 `esbuild --bundle` 再驗一次——循環匯入一旦在頂層求值就會變成 `undefined`，那時只會看到白屏。

### 為什麼拆成模組而不是維持單檔

原始檔是 **155 KB 的單一 HTML**，HTML／CSS／3664 行 JS 全混在一起。拆開的三個實際理由：

1. **讓 bug 看得見** —— 單檔裡 `checkinPlayer` 的物件字面量被一段錯位的 `camera: {...}` 插進去，導致 `equipment` 從未初始化，任何人報到都直接崩潰。拆成模組後這段問題在 diff 裡一眼可見。
2. **接手成本** —— 13 個職業、7 個站點、雙軌掃描、同步引擎全在一個檔案裡，新人無法定位。
3. **GitHub Pages 原生支援 ES modules**，不需要任何建置步驟或打包器。

---

## 6. 品質檢查（每次改動前請先跑）

```bash
python dev/tools/check_all.py          # 四項靜態檢查（含版本號一致性）
node dev/tools/check-imports.mjs       # import / export 對不對得上
```

全過才算綠的：

| 檢查 | 抓什麼 | 為什麼需要 |
|---|---|---|
| `check_syntax.py` | 檔案能不能被解析（`node --check`） | **最容易被忽略的一項。** 語法錯的檔案根本不會執行，而 `check_modules.py`／`check_dom_ids.py` 都只是對文字跑正則，所以照樣會過——瀏覽器只給你一句沒有行號的 `Uncaught SyntaxError` 和一片白屏。V1.1.0 開發中就發生過一次（`sync.js` 一個多餘的 `}`），已做負向測試 |
| `check_modules.py` | 被賦值／更新但從未宣告的名字 | 這正是 V1.0.0 修掉的 bug 類型。拆模組時遺失了模組級 `let`，只有點下特定按鈕才會 `ReferenceError`，一般載入測試抓不到 |
| `check_dom_ids.py` | JS 引用但 `index.html` 不存在的 `id` | 拆檔後 markup 與程式可能各自漂移，`getElementById` 只會回 `null`，功能靜默失效 |
| `check_version.py` | `src/version.js`、`package.json`、`CHANGELOG.md` 三處版本號是否一致 | README §8 要求三處同步，但先前沒有任何東西在管。畫面徽章讀 `version.js`，最容易漏改的就是它——玩家看到 V1.1.0、程式其實已經不同版。已做負向測試 |
| `dev/tools/verify_qr.py` | 每個 QR 令牌能否被 **OpenCV（獨立解碼器）** 讀出 | 自製編碼器若只「自我相容」於自製解碼器，可能整批印出掃不動的 QR。**必須用外部解碼器驗** |
| `check-imports.mjs` | 具名 import 是否真有對應 export；有無改名殘骸 | 對不上時瀏覽器只給一句沒有行號的錯誤，整頁白屏 |

`check_modules.py` 已做負向測試（故意刪掉 `let playerSyncDebounceTimer`，確認會被抓到）。
`check_syntax.py` 同樣做過負向測試（在 `sync.js` 尾端注入一個 `}`，確認 `check_all.py` 會 FAILED）。
`check_version.py` 也做過負向測試（把 `package.json` 改成 `1.2.0`，確認回報不一致且 exit 1）。

> **V1.1.0 修過一次誤報**：`check_modules.py` 曾對 `publish(topic, payloadStr, { retain = false } = {})` 回報 `retain` 未宣告，但那個變數明明宣告得好好的。修的是檢查器的正則，不是原始碼——會誤報的檢查器會訓練人忽略它。


---

## 7. 已知限制與安全性

這些是**現狀事實**，不是待辦事項的猜測：

1. **管理員密碼與破陣真言寫在前端程式碼裡**
   `src/main.js` 的 `isvbadmin`、`src/game.js` 的 `168415`（另有測試解鎖碼 `cheatscan`）。任何玩家都可以用 DevTools 看到。
   → 對派對遊戲而言可接受（防君子不防小人）；若要辦正式比賽，需改成後端驗證。

2. **使用公開 MQTT 測試代理，沒有隱私保證**
   主代理 `wss://broker.hivemq.com:8884/mqtt`（備援 `wss://broker.emqx.io:8084/mqtt`）都免費、免註冊，但任何知道主題規則的人都能訂閱同一房間。主題含 `kunlun-maze/v1` 前綴，對派對用途可接受；正式比賽請自架 broker（改 `src/sync.js` 的 `DEFAULT_BROKERS` 常數即可）。
   **房間局號是唯一的隔離手段**：兩場同時開又都用預設 `KL2026`，會互相看到對方的牌。
   **換代理前務必確認它支援 retained 訊息**（見 §2.5）：EMQX 不支援，換成它會讓後進場的手機永遠拿不到牌。

3. **相機需要 HTTPS**（見 §3）。GitHub Pages 自帶 HTTPS，已滿足。

4. **沒有 Service Worker／離線快取**。場地 Wi-Fi 不穩時建議先各自載入完成再開始。
   斷網時遊戲仍可進行（種子牌保證全場同牌），但報到狀態與主持人指令無法同步。

5. **代理殘留資料有 6 小時保存期限**（`src/sync.js` 的 `STALE_ROOM_MS`）。
   公開代理的 retained 訊息會一直留著，若不設期限，隔週再玩時新玩家會拿到上一場的牌。超過 6 小時的房間文件與玩家檔一律視為過期丟棄。

6. **`original/` 內的單檔仍含上述前端密碼**，且它是壞的（報到會崩潰）。留著只為對照，**不要部署它**。

---

## 8. 版本規則

格式 **`V主.次.修`**，三處必須同步：

1. `src/version.js` → `APP_VERSION`（畫面右上角徽章與 `<title>` 都讀這裡）
2. `package.json` → `version`（去掉 `V`）
3. `CHANGELOG.md` → 新增一節

| 位數 | 何時 +1 | 例子 |
|---|---|---|
| 主 | 玩法／資料格式不相容 | 改掉勝利條件 |
| 次 | 新增功能 | 新增第 5 個殘碑站點 |
| 修 | 只修錯 | 修好報到崩潰 |

發版流程：

```bash
# 1. 改 src/version.js + package.json + CHANGELOG.md
# 2. 跑檢查
python dev/tools/check_all.py
# 3. 提交並打 tag
git add -A
git commit -m "V1.0.1：修正 XXX"
git tag -a V1.0.1 -m "V1.0.1 修正 XXX"
git push origin main --tags
```

GitHub Pages 會自動重新部署（見 §9）。

---

## 9. 部署（GitHub Pages，免費）

本專案是純靜態、無建置步驟，推送即上線。

**設定方式已改為 GitHub Actions**，因為網站本體在 `APP/` 子資料夾：

- GitHub Pages 的「分支部署」只接受 `/` 或 `/docs` 兩個根目錄，**不接受 `/APP`**。
  REST API 會直接回 422，訊息是「`/APP` is not a possible value. Must be one of the following: /, /docs」。
- 因此改用 `.github/workflows/pages.yml`：push 到 `main` 且 `APP/**` 有變動時，
  把 `APP/` 打包上傳成 Pages 產物。
- Repo 的 Pages `build_type` 已是 `workflow`，不需要再手動設定。

網址仍是 `https://spencer-f3d.github.io/Christmas-party-game/`（`APP/` 是發布根目錄，
所以網址**不會**出現 `/APP`）。

⚠️ 由於站台在子路徑（`/Christmas-party-game/`）下，`APP/` 內的資源引用都必須維持
**相對路徑**（`./assets/...`、`./src/...`）。若改成 `/assets/...` 開頭，部署後會全部 404。

---

## 10. 給接手者的第一個小時

1. 讀 `src/data.js`（5 分鐘）—— 職業、站點、考題、商店，遊戲的「資料」全在這。
2. 讀 `src/game.js` 的 `checkinPlayer` → `renderGameView`（15 分鐘）—— 這是主迴圈。
3. 讀 `src/seeded.js` + §2.5（10 分鐘）—— **這是理解「為什麼 40 人能對上牌」的關鍵**，不讀這段會一直懷疑同步壞了。
4. 跑 `python -m http.server 8080  # 然後開 /APP/`，用管理員總控台 → `solo` 分頁的單人測試進場（5 分鐘）—— 免跑場地就能看到完整介面。
5. 跑 `python dev/tools/check_all.py` + `node dev/tools/check-imports.mjs`（2 分鐘）—— 確認你的環境是綠的。
6. 想改規則？先改 `data.js`，不要改 `game.js` 的邏輯。

### 常見誤區

- 改完程式沒看到效果 → 瀏覽器快取了 ES module，硬重新整理（Ctrl+Shift+R）。
- 手機打不開鏡頭 → 幾乎都是 HTTP 而非 HTTPS（§3）。
- 兩個分頁不同步 → 看右上角徽章。顯示「📡 本機多視窗同步」代表 MQTT 沒連上，不是牌有問題。
- **「我用兩個分頁測同步都正常」不代表雲端正常。** 同一台電腦的分頁有 `BroadcastChannel` 會互相補狀態，壞掉的 MQTT 路徑會被完全遮住。要驗雲端請用隔離 context（§2.5）。
- 全場職業不一致 → 檢查 `__KL.diagnostics().dealStamp`。戳記不同代表有人在不同的房間／收到不同份牌。
- **後進場的人拿不到牌** → 先看 `__KL.diagnostics().broker` 是不是 `emqx`。EMQX 不投遞 retained，V1.1.1 已把 HiveMQ 排第一並補握手，但若有人把順序改回去就會復發（§2.5）。
- 「怎麼有上一場的玩家名字」→ 代理殘留資料，已被 6 小時期限擋掉；若仍出現，代表那筆資料的 `updatedAt` 是新的（有人在跑舊版頁面）。
- QR 掃不到 → 先跑 `dev/tools/verify_qr.py`；若通過就是列印尺寸／對比度問題，不是編碼問題。
- 版本徽章和 CHANGELOG 對不上 → 跑 `python dev/tools/check_version.py`，它會直接告訴你哪一處沒改。

### 交接檢查清單（換人做之前確認）

- [ ] `python dev/tools/check_all.py` 印出 `ALL CHECKS PASSED`
- [ ] `node dev/tools/check-imports.mjs` 沒有 `MISSING EXPORT`
- [ ] **用隔離的瀏覽器 context 測同步，不要用同一台電腦的分頁**（理由見 §2.5：
      分頁間有 `BroadcastChannel` 會補狀態，會讓壞掉的雲端路徑看起來正常）。
      開法：一般視窗＋無痕視窗，或兩個不同的瀏覽器 profile。
- [ ] context A 發牌 → context B **不按任何東西**，`__KL.state.dealStamp`
      與皇帝座位都和 A 相同
- [ ] context B 報到 → context A 的狀態列顯示「已報到：1 / 40 人」，
      `__KL.diagnostics().remotePlayers` 含該背號
- [ ] context A 重新發牌 → B 的職業跟著換（戳記更新）
- [ ] **發牌後才開的新 context C** 也能立刻拿到同一份牌（這是 V1.1.1 修的那條路）
- [ ] 兩個不同房間局號同時開，確認牌不會互相污染
- [ ] 實機（手機 + HTTPS）掃一次 `PLAYER_01` QR 能報到
- [ ] 列印視圖的 QR 用手機原生相機掃得動

---

## 11. 授權與致謝

本專案為活動用客製作品。字型與圖示皆為系統內建或 Unicode，**無外部字型／圖片依賴**，可離線承載。

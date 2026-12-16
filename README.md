# 《崑崙迷陣：長生劫》V1.5.3

> 6～40 人手機掃碼實境（LARP）陣營對抗遊戲 · 純靜態網站 · 零建置 · 零依賴
> 線上玩：<https://spencer-f3d.github.io/Christmas-party-game/>

---

## 1. 這是什麼？（30 秒版）

一群人各自用手機打開同一個網址、加入同一場遊戲，然後在真實場地裡跑動，
**掃描貼在各處的 QR Code** 來探索、解謎、買賣、煉藥、互打。
最後不是忠良陣營「破陣」，就是邪教陣營「弒君」。

**不用下載 App、不用註冊、不用付費，手機有瀏覽器就能玩。**
網站只是計分板與規則引擎 —— 真正的遊戲發生在場地裡。

| | |
|---|---|
| 陣營 | 忠良（皇帝＋護衛隊） vs 邪教（含隱藏身份的方士） |
| 人數 | 6 / 10 / 20 / 30 / 40 五檔，主持人在總控台一鍵切換 |
| 職業 | 14 個，各有血量／攻防／技能冷卻（見 §4） |
| 場地站點 | 9 個實體 QR 站點（陣眼祭壇、四象殘碑 1～4、黑市行商、神農秘谷、秘境探索、異獸巢穴）＋ 4 張提示碑文 |
| 同步 | MQTT over WebSocket（公開免費代理），斷線時降級為同機多視窗 |
| 時長 | 約 60～90 分鐘 |

---

## 2. 我要做什麼？（依身份選一條）

### 🎮 我只是想玩玩看

1. 打開 <https://spencer-f3d.github.io/Christmas-party-game/>
2. 輸入名字、選一個背號，按「進入房間並領取身份」
3. 沒人在現場也能玩：右上角 **⚙️ 管理員總控台** → 輸入管理員密碼 → `solo` 分頁 →
   「單人測試」，一個人就能把整場走完一遍（管理員密碼請問主持人或專案負責人，
   可用根目錄 `①換密碼.bat` 自行設定）

### 🎉 我想在活動上帶一場

看 **[專案介紹.pdf](專案介紹.pdf)**。從「這遊戲在做什麼」講到「當天要準備什麼、
主持人怎麼開場、出問題怎麼辦」，完全不需要技術背景。

最短流程：

1. 主持人開網站 → 管理員總控台 → 設房間局號（例如 `KL2026`）
2. 選人數檔（6/10/20/30/40）→ 按「重新發牌」
3. 玩家開同一網址，**輸入同一個局號**報到
4. 把 QR Code 印出來貼在場地各站點（總控台可一鍵列印全部）
5. 開始玩

> ⚠️ **每場一定要換一個新的房間局號。** 局號是唯一的隔離手段，兩場同時開
> 又都用預設值，會互相看到對方的牌。

### 🔧 我要接手改程式

**先讀 [dev/README-技術.md](dev/README-技術.md)**，那是完整的技術文件。
本文件只給「最小可動」的資訊，讓你今天就能跑起來。

```bash
git clone https://github.com/Spencer-F3D/Christmas-party-game.git
cd Christmas-party-game

python dev/tools/check_all.py                  # ① 先確認環境是綠的（必跑）
python -m http.server 8080 --directory APP     # ② 起本機伺服器
# 開 http://127.0.0.1:8080/
```

**兩個必知的坑：**

- **不能雙擊 `index.html`。** ES module 與 `fetch` 在 `file://` 下被瀏覽器封鎖，只會白屏。
- **`--directory APP` 不能省。** 少了它，`http.server` 服務的是 repo 根目錄，
  首頁會變成 `Directory listing for /`，而且 `./src/...` 相對路徑會全部 404。

---

### 🧰 一鍵工具（repo 根目錄）

**給非技術使用者（推薦，雙擊即可）：全新電腦什麼都不用裝——Windows 10/11 內建 PowerShell，第一次使用會自動下載免安裝版 Git（約 50MB，存在使用者資料夾，不需管理員權限），並問一次「GitHub 權杖（token）」（問專案負責人拿，只問一次，之後都自動）。**

| 檔案 | 用途 |
| --- | --- |
| `①換密碼.bat` | 雙擊彈出圖形視窗：三格輸入框填新密碼（或按「🎲 全部產生隨機密碼」），按「💾 儲存並上線網站」一次搞定（自動改檔 + 上線） |
| `②上線網站.bat` | 雙擊把目前內容部署上線（輸入說明後 Enter 即可） |

**給技術使用者：**

| 腳本 | 用途 | 用法 |
| --- | --- | --- |
| `password_gui.ps1` | `①換密碼.bat` 背後的 WPF 圖形介面（Windows 內建 PowerShell，零依賴） | `powershell -File password_gui.ps1` |
| `deploy_lib.ps1` | 共用庫：自動下載 MinGit、Windows 認證管理員存取、部署與部署狀態輪詢 | 被 ①② 引用，不單獨執行 |
| `deploy_cli.ps1` | `②上線網站.bat` 背後的命令列介面 | `powershell -File deploy_cli.ps1` |
| `change_passwords.py` | 一鍵更換全部密碼：管理員密碼、快捷掃碼解鎖碼、破陣真言 | `python change_passwords.py`（互動）／`--random`（全隨機）／`--show`（只看）／`--admin X --scan Y --mantra Z`（直接指定） |
| `deploy.sh` | 技術版部署上線（需已裝 git + gh + Python） | `./deploy.sh "訊息"`／`--tag V1.3.0`（發新版順便打 tag） |

換完密碼記得部署上線（用 `①換密碼.bat` 會自動部署），線上版才會生效（約 30 秒）。密碼與口令的單一來源是 `APP/src/secrets.js`，遊戲程式（`main.js` / `game.js`）由 import 自動生效；文件不再寫死明文密碼，避免全文替換誤改風險。

---

## 3. 這個資料夾裡有什麼

```
.
├── APP/                        ★ 網站本體，也是唯一被部署的資料夾
│   ├── index.html              唯一入口（HTML 外殼 + 全部 DOM 骨架）
│   ├── assets/css/style.css    全部樣式（東方玄幻暗金，零外部依賴）
│   ├── assets/favicon.svg
│   └── src/                    ES modules，瀏覽器原生載入，無需打包
│       ├── main.js             入口：initApp + 全域事件委派 + __KL 除錯入口
│       ├── actions.js          data-action 清單單一來源（派發鏈 ↔ 自檢共用）
│       ├── state.js            appState 單一狀態物件
│       ├── data.js             ★ 職業／站點／考題／商店／異獸／合法 QR 令牌
│       ├── game.js             ★ 報到、發牌、主畫面、戰鬥、探索、解謎、煉藥、破陣
│       ├── seeded.js           決定性分角（FNV-1a + mulberry32），跨裝置同牌
│       ├── mqttlite.js         零依賴 MQTT 3.1.1 用戶端（手寫 WebSocket 封包）
│       ├── scanner.js          雙軌掃描（BarcodeDetector + 純 JS 透視解碼）
│       ├── qr.js               自製 ISO/IEC 18004 編碼器 + 位元組模式解碼器
│       ├── sync.js             同步引擎（MQTT 為主，BroadcastChannel 降級）
│       ├── admin.js            管理員總控台、列印視圖
│       ├── ui.js               toast／獨占視圖／彈窗
│       ├── secrets.js          管理員密碼／解鎖密碼／破陣真言單一來源
│       └── version.js          版本號單一來源
├── ①換密碼.bat / ②上線網站.bat 給非技術使用者的一鍵換密碼與部署工具
├── AGENTS.md                   AI 協作與專案交接上下文
├── 專案介紹.pdf                給非技術讀者的完整說明書
├── README.md                   本文件
├── .github/workflows/pages.yml 只把 APP/ 發布到 GitHub Pages
└── dev/                        以下全部不參與部署
    ├── README-技術.md          ★ 技術文件（接手的人從這裡開始）
    ├── CHANGELOG.md            版本紀錄
    ├── package.json            版本號（與 version.js 同步）
    ├── original/               收到的原始單檔與 V2 草案，僅供對照（勿部署）
    └── tools/                  開發期檢查工具
        ├── check_all.py        ★ 一鍵跑完全部檢查
        ├── check_syntax.py     node --check 每個模組
        ├── check-imports.mjs   import 的具名符號是否真有 export
        ├── check_modules.py    找出「用了但沒宣告」的識別字
        ├── check_dom_ids.py    JS 引用但 index.html 不存在的 id
        ├── check_actions.py    actions.js 清單是否與 main.js 派發鏈一致
        ├── check_version.py    三處版本號是否一致
        ├── verify_qr.py        用 OpenCV（外部解碼器）驗證每個 QR 令牌
        └── build_src.py        一次性：從原始單檔切出 src/
```

⚠️ **`APP/` 內的路徑全部必須是相對路徑**（`./assets/...`、`./src/...`）。
改成 `/assets/...` 開頭，部署到子路徑（`/Christmas-party-game/`）後會全部 404。

### 專案地圖（依任務找檔案）

| 你想做什麼 | 先看哪個檔案 | 連動檔案／注意事項 |
|---|---|---|
| 修改職業數值、天賦、站點、考題、商店、異獸 | `APP/src/data.js` | 規則與數值的單一來源，改規則先改這裡 |
| 修改報到、戰鬥、技能、探索、解謎、煉藥、破陣、勝負 | `APP/src/game.js` | 注意 `game.js ↔ sync.js` 僅能在函式體內互叫 |
| 新增／修改按鈕與點擊事件 | `APP/src/actions.js`、`APP/src/main.js` | 兩邊必須同步，否則 `check_actions.py` 會擋 |
| 修改跨裝置連線、MQTT 同步、房間文件、心跳 | `APP/src/sync.js`、`APP/src/mqttlite.js` | 維持支援 retained 訊息（勿改用 EMQX 作主代理） |
| 修改發牌演算法與天賦決定性分配 | `APP/src/seeded.js` | 純函式、無依賴，確保斷網全場同牌 |
| 修改相機掃碼、照片解碼、QR 產生與列印 | `APP/src/scanner.js`、`APP/src/qr.js` | 保留雙軌掃描（原生＋純 JS 解碼器） |
| 修改管理員總控台、單人測試、海報列印、自檢 | `APP/src/admin.js` | 與 `APP/index.html` 的總控台／列印視圖 DOM 連動 |
| 修改畫面骨架與靜態版號徽章 | `APP/index.html`、`APP/assets/css/style.css` | 新增 `id` 時確保 JS 參照一致（`check_dom_ids.py`） |
| 更換管理員密碼／解鎖碼／破陣真言 | `①換密碼.bat` 或 `change_passwords.py` | **勿手改 `secrets.js`**，腳本會同步更新文件 |
| 升級版本號與發行紀錄 | `APP/src/version.js`、`dev/package.json`、`dev/CHANGELOG.md` | 三處必一致（`check_version.py`），並同步 `index.html`／`README.md`／`AGENTS.md` |
| 開發期靜態檢查與上線部署 | `dev/tools/check_all.py`、`node dev/tools/check-imports.mjs` | 全綠後執行 `②上線網站.bat` 或 `./deploy.sh` |

---

## 4. 遊戲內容速查

### 14 個職業

數值單一來源是 `APP/src/data.js` 的 `ROLES`。V1.2.0 起技能會**真的**扣血、上狀態、進冷卻。

| 陣營 | 職業 | 血／攻／防 | 技能 | 冷卻 |
|---|---|---|---|---|
| 忠良 | 皇帝 👑 | 10 / 2 / 2 | 天子詔令（虎符徵召・天威震懾，限 2 次） | 180s |
| 忠良 | 玄甲軍 ⚔️ | 7 / 2 / 2 | 忠魂護駕（300s 代扛一次傷害） | 180s |
| 忠良 | 太醫 🩺 | 7 / 1 / 2 | 回春妙手（+2 血、解裂傷／中毒，可自療） | 90s |
| 忠良 | 欽天監 🔭 | 6 / 1 / 1 | 星象推演（龍影假面會誤導成「疑似龍氣」） | 90s |
| 忠良 | 巡城尉 🛡️ | 7 / 2 / 2 | 鐵鎖緝拿（心神不寧＋1 傷害） | 120s |
| 忠良 | 百草先生 🌿 | 7 / 1 / 1 | 神農賜福（靈草 +2、體力 +1） | 150s |
| 忠良 | 影衛 🥷 | 7 / 3 / 1 | 暗影潛行 | 90s |
| 忠良 | 民兵 🪖 | 6 / 2 / 1 | 不屈戰意（體力 +1） | 120s |
| 邪教 | 方士 🔮 | 8 / 2 / 2 | 邪陣獻祭（**開局持陣眼核心**） | 150s |
| 邪教 | 刺客 🗡️ | 6 / 4 / 1 | 致命一擊（全場最高基礎攻擊） | 180s |
| 邪教 | 五毒教主 🦂 | 7 / 2 / 1 | 萬蠱蝕心（崑崙奇毒） | 150s |
| 邪教 | 隱狼 🐺 | 8 / 3 / 2 | 孤狼嗜血（-3 血、自身 +1） | 180s |
| 邪教 | 夜啼鳥 🐦‍⬛ | 7 / 3 / 1 | 夜啼竊影（偷物品或 12～22 G） | 120s |
| 邪教 | 千機魔匠 ⚙️ | 7 / 2 / 2 | 天羅地網（場地埋陷阱，2 點傷害） | 90s |

### 9 個場地站點與 4 張提示碑文

| QR 內容 | 站點 | 作用 |
|---|---|---|
| `SITE_ALTAR` | 崑崙八門總祭壇 | 集齊四象秘數＋陣眼核心（或崑崙古玉），輸入真言破陣（相容 `KUNLUN_ALTAR`） |
| `SITE_STELE_1` | 東方青龍殘碑 | 掃碼解鎖四選一考題，答對得秘數 `1`（相容 `KUNLUN_PUZZLE_1`） |
| `SITE_STELE_2` | 西方白虎殘碑 | 掃碼解鎖四選一考題，答對得秘數 `6`（相容 `KUNLUN_PUZZLE_2`） |
| `SITE_STELE_3` | 南方朱雀殘碑 | 掃碼解鎖四選一考題，答對得秘數 `8`（相容 `KUNLUN_PUZZLE_3`） |
| `SITE_STELE_4` | 北方玄武殘碑 | 掃碼解鎖四選一考題，答對得秘數 `4`（相容 `KUNLUN_PUZZLE_4`） |
| `SITE_MERCHANT` | 迷陣黑市行商驛站 | 買賣神兵護甲丹藥；一般回收 70%，【辯才】購買 8 折／回收 80%（相容 `KUNLUN_MERCHANT`） |
| `SITE_HERB_VALLEY` | 百草神農秘谷 | 採集崑崙靈草與異域毒蟲（冷卻 30s，【菜農】採草 ×2） |
| `KUNLUN_EXPLORE` | 崑崙秘境探索點 | 隨機銀兩／靈草／毒蟲／遭遇（冷卻 30s，【礦工】銀兩 +50%） |
| `KUNLUN_BEAST` | 異獸巢穴・討伐祭場 | 三階討伐（推薦戰力 5/8/11），賞銀 26/48/85 G（冷卻 180s，高階掉崑崙古玉） |

另有 `HINT_STELE_1`～`4`（4 張提示碑文線索）、`PLAYER_01`–`PLAYER_40`（玩家背號）與 `ROLE_*`（職業）令牌。
**全部 QR 都能由總控台一鍵列印。**

### 勝負條件

- **忠良勝**：湊齊四象殘碑 4 個秘數 ＋ 取得陣眼核心（或崑崙古玉）→ 掃 `SITE_ALTAR` → 輸入破陣真言
- **邪教勝**：在破陣前擊殺皇帝

> 兩條都在 `game.js` 的 `declareVictory` 收斂：判定結果寫進 `appState.gameOver`
> （先達成者勝，不覆寫），並隨 `roomMeta` 的 `gameOver` / `altarBroken` 一起走
> retained 房間文件，所以全場與後進場的裝置都會看到同一個結果。
> 遠端技能打死皇帝時，判定發生在守方裝置採納 `hp = 0` 的那一刻
> （`sync.js` 的 `handleRemotePlayerUpdate`）——攻擊者的 `damageRemoteSeat`
> 只改 shard，不會替守方跑本地結算。

### 傷害結算順序（`game.js` 的 `applyDamage`）

1. **護體金鐘**（皇帝天威震懾 180s）→ 完全免疫，並回報襲擊者背號
2. **忠魂護駕**連結仍在有效期 → 由玄甲軍代扛，扣血寫回護駕者身上
3. 都沒有 → 一般扣血：`max(1, 原始傷害 − 防禦)`，若承受者戴著**龍影假面**再 ×2

> 金鐘排在護駕之前是刻意的：金鐘是皇帝自己的免死金牌，該先消耗掉，
> 而不是讓護駕者白白挨一刀。跨裝置的 `damageRemoteSeat`（`sync.js`）採用同一套
> 順序與同一條公式，防禦值由心跳一併帶上 shard。

負面狀態掛在 `player.debuffs`，每次「消耗行動」由 `processActionDebuffTick` 結算；
民兵【強身】天賦使負面狀態發作間隔延長一倍（每隔一次免除發作）。四種狀態每次行動的損血：
**裂傷 1／普通中毒 1／崑崙奇毒 2／心神不寧 1**（戴龍影假面再 ×2）。

---

## 5. 改東西的規矩

### 改之前先跑檢查（必做）

```bash
python dev/tools/check_all.py        # 六項全綠才算數
node dev/tools/check-imports.mjs     # 具名 import / export 對不對得上
```

| 檢查 | 抓什麼 |
|---|---|
| `check_syntax.py` | 檔案能不能被解析。**最容易被忽略** —— 語法錯的檔案不會執行，但那些跑正則的檢查器照樣會過，瀏覽器只給你一句沒有行號的 `SyntaxError` 和一片白屏 |
| `check_modules.py` | 被賦值但從未宣告的名字（`ReferenceError` 類），只有點下特定按鈕才會炸 |
| `check_dom_ids.py` | JS 引用但 `index.html` 沒有的 `id`，`getElementById` 只回 `null`，功能靜默失效 |
| `check_actions.py` | `src/actions.js` 的清單與 `main.js` 的實際派發分支是否一致 —— 清單手抄會漂移，自檢就會誤報（V1.2.1 的教訓） |
| `check_version.py` | `version.js` / `package.json` / `CHANGELOG.md` 三處版本號是否一致 |
| `verify_qr.py` | 每個 QR 令牌能否被 **OpenCV 這個外部解碼器**讀出 |
| `check-imports.mjs` | 具名 import 是否真有對應 export（改名殘骸會讓整頁白屏） |

### 改規則先改 `data.js`

職業數值、站點、考題、商店、異獸、人數預設全在 `APP/src/data.js`。
**不要**先去改 `game.js` 的邏輯 —— 數值與資料應該只有一個來源。

### 版本規則：`V主.次.修`，三處同步

1. `APP/src/version.js` → `APP_VERSION`（畫面徽章與 `<title>` 都讀這裡，**最容易漏改**）
2. `dev/package.json` → `version`（去掉 `V`）
3. `dev/CHANGELOG.md` → 新增一節

| 位數 | 何時 +1 |
|---|---|
| 主 | 玩法／資料格式不相容 |
| 次 | 新增功能 |
| 修 | 只修錯 |

### 發版流程

```bash
python dev/tools/check_all.py          # 1. 確認全綠
git add -A
git commit -m "V1.2.1：修正 XXX"        # 2. 提交（訊息帶版本號）
git tag -a V1.2.1 -m "V1.2.1 修正 XXX" # 3. 打 tag
git push origin main --tags            # 4. 推送，Pages 自動重新部署
```

---

## 6. 部署（GitHub Pages，免費）

純靜態、無建置，**推送即上線**。

因網站本體在 `APP/`，不能用「分支部署」（GitHub 只接受 `/` 或 `/docs`，
API 對 `/APP` 直接回 422），所以走 `.github/workflows/pages.yml`：
push 到 `main` 且 `APP/**` 有變動時，把 `APP/` 打包成 Pages 產物發布。

網址：<https://spencer-f3d.github.io/Christmas-party-game/>
（`APP/` 是發布根目錄，所以網址**不會**出現 `/APP`）

---

## 7. 常見問題

**Q：需要連網路嗎？**
要，玩家手機要能上網。4G/5G 或場地 Wi-Fi 都可以。

**Q：一定要 40 人嗎？**
不用。總控台可選 6/10/20/30/40 五檔，十幾個人也能玩。

**Q：手機一定要有相機嗎？**
大部分內容要掃 QR，所以需要。沒相機的人可以手動選站點，但體驗差一點。

**Q：可以用同一台電腦開很多分頁測嗎？**
**不行，這樣測不準。** 同一台電腦的分頁之間有 `BroadcastChannel` 會互相補狀態，
壞掉的 MQTT 路徑會被完全遮住 —— 看起來同步成功，其實走的是本機通道。
要驗雲端同步請用**隔離的瀏覽器 context**（一般視窗＋無痕，或兩個 profile）。

**Q：手機打不開鏡頭？**
幾乎都是因為走 `http://` 而非 `https://`。`getUserMedia` 只允許 HTTPS 或 localhost。
GitHub Pages 自帶 HTTPS，已滿足；本機區網測試請用 `ngrok`／Cloudflare Tunnel。

**Q：這是免費的嗎？**
是。網站架在 GitHub Pages，遊戲本身沒有任何費用。

---

## 8. 已知限制（現狀事實，不是猜測）

1. **管理員密碼與破陣真言寫在前端**（單一來源 `APP/src/secrets.js`）。
   DevTools 就看得到。派對用途可接受；正式比賽需改後端驗證。
2. **公開 MQTT 代理沒有隱私保證** —— 主代理 `wss://broker.hivemq.com:8884/mqtt`、
   備援 `wss://broker.emqx.io:8084/mqtt`。任何知道主題規則的人都能訂閱同一房間。
   **換代理前務必確認支援 retained 訊息**：EMQX 不支援，換成它會讓後進場的手機永遠拿不到牌。
3. **沒有 Service Worker／離線快取** —— 場地 Wi-Fi 不穩時請先各自載入完成再開始。
   斷網仍可玩（種子牌保證全場同牌），但報到狀態與主持人指令無法同步。
4. **代理殘留資料有 6 小時保存期限**（`sync.js` 的 `STALE_ROOM_MS`），
   避免隔週再玩時新玩家拿到上一場的牌。
5. **`dev/original/` 內的單檔是壞的**（報到會崩潰），留著只為對照，**不要部署**。
6. **V1.3.2 起主題頻道為 `kunlun-maze/v2`**（`sync.js` 的 `TOPIC_ROOT`）。
   升版時若發現舊版頁面仍在線上污染新局（殘留配額表讓全場變民兵），把 `TOPIC_ROOT`
   的版本號 `v2` 改成 `v3` 即可整體隔離——舊頁面講舊頻道，新頁面聽不見，不必關掉它們。

---

## 9. 接手者的第一個小時

1. `APP/src/data.js`（5 分鐘）—— 職業、站點、考題、商店，遊戲的「資料」全在這。
2. `APP/src/game.js` 的 `checkinPlayer` → `renderGameView`（15 分鐘）—— 主迴圈。
3. `APP/src/seeded.js` + 技術文件 §2.5（10 分鐘）—— **理解「為什麼幾十個人都能對上牌」的關鍵**，
   不讀這段會一直懷疑同步壞了。
4. 起伺服器 → 總控台 `solo` 分頁「單人測試」進場（5 分鐘）—— 免跑場地看到完整介面。
5. `python dev/tools/check_all.py`（2 分鐘）—— 確認環境是綠的。
6. 想改規則？先改 `data.js`。

---

## 目前版本

**V1.5.3**（實戰加固版）· 2026-12-16
依 `V1.5.2` 多 context 實測報告核實並修復 13 項 Bug 與 `N-03`（夜啼鳥 `qty=1` 防複製、禁倒地自復活與同人重整還原、修正辯才 8 折套利、補齊防窺遮罩、金鐘／護駕／陷阱實際回饋、禁倒地魔匠埋陷阱、對局中調人數不重算假牌、背號範圍驗證、單人測試隔離、`roomMeta` tombstone 防併發復活、滿血服藥不消耗、靈草 12G 一致；詳見 [dev/CHANGELOG.md](dev/CHANGELOG.md)）。
歷史紀錄在 [dev/CHANGELOG.md](dev/CHANGELOG.md)。

# Changelog

本專案的版本號規則見 `README.md` §8。格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-TW/1.1.0/)。

## [V1.5.9] — 2026-12-18

**會話重連與寬限強化版。**

### 新增與變更

- **固定玩家身份與分頁會話記憶（`APP/src/session.js`、`APP/src/state.js`、`APP/src/main.js`、`APP/src/game.js`）**：
  - 使用 `sessionStorage`（每個分頁獨立，同機雙開測試互不干擾）儲存由 `crypto.randomUUID()` 生成的固定 `playerId`、`reconnectToken`、房號、背號與姓名，並同步寫入 URL `?room=` 參數。
- **頁面載入自動重連（`APP/src/main.js`、`APP/src/sync.js`、`APP/src/game.js`）**：
  - `initApp()` 偵測到 URL 房間與 `sessionStorage` 內有效會話時，跳過空白大廳直接發送 `REJOIN_ROOM` 與快照請求，驗證 `playerId` 與 `reconnectToken` 通過後自動還原對局狀態或候陣狀態。
- **斷線寬限期（`APP/src/sync.js`、`APP/src/game.js`、`APP/src/admin.js`）**：
  - 設定 `DISCONNECT_GRACE_MS = 25000`（25 秒）；`pagehide` 離開／刷新時發布 `connectionState: 'disconnected'` 與 `graceUntil` 保留完整資料，不立即踢除；寬限期內阻擋他人搶位，同 `playerId + reconnectToken` 重連則取消計時器恢復在線，超時後標記為 `kicked` 並釋放占位；總控台同步顯示斷線保留倒數。
- **道具價格調整（`APP/src/data.js`、`APP/src/game.js`、`APP/src/admin.js`）**：
  - 【九轉回春丹】（`heal_pill`）價格提高 20（由 `18` G 調整為 `38` G）。

## [V1.5.8] — 2026-12-18

**秘谷冷卻與寶甲強化版。**

### 變更

- **百草神農秘谷獨立 3 分鐘冷卻（`APP/src/state.js`、`APP/src/game.js`、`APP/src/admin.js`、`APP/src/data.js`、`APP/index.html`）**：
  - 新增 `appState.lastHerbValleyTime`，`handleHerbValleySite()` 改為每人獨立 `180` 秒（3 分鐘）冷卻，不再與探索點（30 秒）共用計時器。
- **高階防具加血與防禦（`APP/src/data.js`、`APP/src/game.js`、`APP/src/sync.js`、`APP/src/main.js`）**：
  - 【高階・玄武鎮岳鎧】（`dragon_plate`）穿戴時除了防禦 +3 之外，透過 `applyHpBonusToggle()` 同步增加血量上限 +2 與當前體力（卸下時扣回並保留差額防止重複穿脫刷血，跨裝置同步 `armorHpBonusApplied`／`armorBonusHp`）；初階與中階防具維持僅加防禦。
- **移除掃碼手動輸入代碼框（`APP/src/scanner.js`、`APP/src/main.js`、`APP/src/actions.js`）**：
  - 移除 `openScannerModal()` 內的 `#manualCodeInput` 與 `submit-manual-scan` 按鈕，並同步更新 `actions.js` 與 `main.js`，一律使用鏡頭掃描或拍照／選圖解碼。

## [V1.5.7] — 2026-12-18

**古玉機制與版面淨化版。**

### 變更

- **角色與掉落平衡調整（`APP/src/data.js`、`APP/src/game.js`、`APP/src/sync.js`）**：
  - 皇帝（`ROLE_EMPEROR`）基礎血量上限由 `10` 提升至 `20`。
  - 高階異獸【太古崑崙窮奇】不再掉落【崑崙古玉】，改為掉落【九轉回春丹】×1（`dropHealPill: 1`）。
  - 【崑崙古玉】（`relic_jade`）改為擊殺方士（`ROLE_FANGSHI` 血量歸零倒地）時才掉落給擊殺者，透過 `damageRemoteSeat()` 回傳 `fangshiKilled` 與 `grantFangshiRelicIfKilled()` 發放。
- **清除畫面上顯示的真實 QR Code 代碼字串（`APP/index.html`、`APP/src/scanner.js`、`APP/src/admin.js`、`APP/src/main.js`）**：
  - 移除掃碼彈窗手動輸入提示列中的 `SITE_*`、`HINT_STELE_*`、`PLAYER_*` 等代碼舉例與報到無效提示中的代碼字串。
  - 移除遊戲主畫面、大廳規則說明、管理員 QR 預覽清單與分頁列印卡片（玩家背號、場地站點、提示碑文）上顯示給人看的真實 QR Code 文字，僅保留對應名稱與編號。

## [V1.5.6] — 2026-12-17

**毒藥施放掃碼強制版。**

### 變更

- **毒藥道具改為掃碼觸發（`APP/src/main.js`、`APP/src/game.js`）**：
  - `use-item` 處理 `poison_vial` 與 `super_poison_pill` 時，移除 `#poisonTargetInput` 手動背號輸入框；從行囊點擊「施毒」時改為引導開啟掃碼器。
  - `openScannedPlayerInteractionModal()` 面對面互動視窗內的毒藥按鈕加上 `data-from-scanner="1"`，點選後直接鎖定當前掃描對象開啟確認視窗。
  - `confirm-use-poison` 改為檢查 `data-target` 且必須與 `appState.scannedTargetNum` 一致，防止未掃碼遠端下毒。

## [V1.5.5] — 2026-12-17

**對人技能掃碼強制版。**

### 變更

- **技能施放改為掃碼觸發（`APP/src/game.js`、`APP/src/main.js`、`APP/src/data.js`）**：
  - `openRoleSkillModal()` 移除皇帝【虎符徵召】、太醫治療同伴與其餘對人職業（`targetType === 'target'`）的背號輸入框及遠端施法按鈕，改為引導開啟掃碼器；自我增益（民兵／百草先生）、太醫自療與皇帝【天威震懾】維持可直接施展。
  - `main.js` 的 `execute-skill-manual`（僅放行 `data-self="1"`）與 `emperor-summon` 擋下無掃碼遠端調用，`use-skill-on-target` 驗證 `appState.scannedTargetNum` 與目標背號一致。
- **掃碼器與目標狀態防護（`APP/src/scanner.js`、`APP/src/main.js`、`APP/src/ui.js`）**：
  - 遊戲中且未解鎖測試快捷掃碼（`!appState.cheatScanUnlocked`）時，封鎖在掃碼器手動輸入 `PLAYER_XX` 背號，並調整提示文字與輸入框佔位符（報到與已解鎖測試模式不受影響）。
  - `closeModal()` 重設 `appState.scannedTargetNum = null`，避免關閉面對面互動視窗後殘留上次掃描目標。

## [V1.5.4] — 2026-12-17

**總控監控修正版。**

### 修復

- **管理員總控台（`APP/src/state.js`、`APP/src/ui.js`、`APP/src/admin.js`）**：
  - 新增 `appState.adminModalOpen` 狀態旗標，僅在 `openAdminConsoleModal` 開啟總控台時為 `true`，於 `closeModal()` 或開啟其他一般彈窗時自動重設為 `false`。
  - `refreshAdminMonitorIfOpen()` 改為檢查 `appState.adminModalOpen`，修復總控台停留在「👥 玩家狀態」分頁關閉後，開啟其他遊戲彈窗時被心跳或遠端同步自動重開並覆蓋畫面的問題。

## [V1.5.3] — 2026-12-16

**實戰加固版。** 依 `V1.5.2` 多 context 實測報告（`bug_addV2`）核實並修復 13 項 Bug 與 1 項時間戳遺漏（`N-03`）：

### 修復

- **物品守恆與經濟平衡（`APP/src/game.js`、`APP/src/sync.js`、`APP/src/data.js`、`APP/src/main.js`）**：
  - `executeNightingaleSteal` 與 `handleRemotePlayerUpdate` 行囊比對移除 `|| 1` 誤判，修正偷取 `qty === 1` 物品時造成複製的問題。
  - 民兵【辯才】行商回收折率調整為 `80%`（向下取整，不超過買價），消除 8 折買入、9 折賣出之無限刷銀兩套利。
  - 滿血且無裂傷時服用【九轉回春丹】、無對應毒素時服用解毒丹藥改為提示不消耗。
  - 百草先生【神農賜福】產出的靈草統一為 `price: 12` 與 `12G` 描述，與行商實際回收價一致。
- **報到、重整與背號範圍驗證（`APP/src/game.js`、`APP/src/sync.js`）**：
  - `checkinPlayer` 阻止倒地／同頁重返大廳重置復活；於 90 秒內同背號同名重新整理頁面時可放行並由遠端 shard 還原血量（含 0 HP）、裝備、行囊、異常與冷卻。
  - `applyLocalFallbackDeal`、`checkinPlayer` 與 `tryLeaveWaitingCamp` 驗證背號範圍與底牌存在性，不再開放 1–5 人局的 6 席假座位，亦不再把縮減人數後的超額候陣玩家配成民兵。
- **防窺遮罩與戰鬥回饋（`APP/src/game.js`、`APP/src/sync.js`、`APP/src/state.js`、`APP/src/scanner.js`）**：
  - 防窺模式下隱藏面對面互動彈窗的技能名、技能結果彈窗內文，以及 HUD 的負面狀態與護駕膠囊。
  - `damageRemoteSeat` 與 `applyDamage` 回傳實際結算結果（`'shield'`／`'guarded'`／`'hit'`），修復攻擊被金鐘／護駕擋下時的錯誤戰報、隱狼被金鐘擋下仍回血，以及陷阱被吸收顯示「承受 0 點傷害」的文案。
  - 禁止倒地（`hp <= 0`）的千機魔匠掃碼埋設陷阱。
- **總控台、單人測試隔離與併發同步（`APP/src/admin.js`、`APP/src/main.js`、`APP/src/sync.js`）**：
  - 對局中（`dealStamp > 0`）調整職業人數改為僅預備下一局配置，不再重算假牌或清空現行破陣進度／`roomMeta`。
  - 單人測試模式改為本機完全隔離（`isSoloIsolated()` 攔截外部推播，進出以 `_preSoloSnapshot` 保護並還原正式房間狀態）。
  - `roomMeta` 引入 `deletedTraps`／`deletedGuardLinks` tombstone 機制，修正 `metaSeq` 相同併發合併時已消耗陷阱復活的問題。

## [V1.5.2] — 2026-12-16

**全檢深修版。** 依 V1.5.1 測試報告核實並修復 19 項 Bug 及 2 項部分確認之設計缺陷：

### 修復

- **核心玩法與技能結算（`APP/src/game.js`、`APP/src/main.js`）**：
  - 皇帝面對面掃碼 `use-skill-on-target` 與 `executeRoleSkill` 轉呼叫 `executeEmperorDecree('summon', ...)`，並禁止對自己發動虎符徵召。
  - 太醫【回春妙手】在 `#skillTargetInput` 留空時確實執行自療，不再被殘留 `scannedTargetNum` 或必填檢查攔截。
  - 玄甲軍穿脫【龍影假面】改以 `maskBonusHp` 記錄實際扣除量，消除低血量反覆穿脫無限回血漏洞。
  - 倒地（`hp <= 0`）玩家禁止面對面贈銀與贈物。
  - `applyDamage` 或 `processActionDebuffTick` 已觸發 `appState.gameOver` 時，不再開啟一般傷害／結果彈窗覆蓋勝利結算視窗。
- **同步、安全與資料完整（`APP/src/sync.js`、`APP/src/data.js`、`APP/src/ui.js`）**：
  - 跨玩家贈物／偷物與心跳序列化保留物品 `atk`、`def`、`desc`、`exclusiveRole`、`untradeable`，並以 `lookupItemDef` 補齊遠端行囊屬性。
  - 四象殘碑答對後立即呼叫 `pushRoomMetaToSync()`，且 `pushRoomMetaToSync` 保留當前 `assignments`，確保破碑進度跨裝置同步且重整不遺失。
  - 主持人重發牌（`dealRolesAuthoritative` / `applyRemoteAssignments`）傳入 `forceNewRound = true`，同背號抽到相同職業時亦完整重置血量、銀兩、裝備、行囊與冷卻。
  - `nextRemoteEventTs()` 單調遞增事件時間戳搭配 `handledRemoteEventIds` 集合去重；巡城尉、方士、五毒教主改為單一原子 `damageRemoteSeat` 補丁，避免戰報重複或同毫秒吞傷。
  - 夜啼鳥偷竊與毒藥下毒遇皇帝【護體金鐘】時確實消耗金鐘、阻擋負面狀態並通知皇帝襲擊者背號。
  - 新增 `escapeHtml()` 跳脫未知掃碼、玩家姓名、戰報、公告輸入與 QR 預覽輸出；新增 `sanitizeRoomCode()` 過濾房號中的 MQTT 萬用字元 `#` / `+`。
  - 新增 `clearWaitingSeatPresence()` 與 `handleRemotePlayerUpdate` 之候陣 `RESET` 處理，修復候陣營地返大廳自鎖與 MQTT 重置失效。
- **總控台、防窺、QR 與介面（`APP/src/admin.js`、`APP/src/scanner.js`、`APP/assets/css/style.css`）**：
  - 防窺模式下點擊假面空槽顯示空置提示，討伐異獸彈窗與結果隱藏真實戰力與勝率。
  - `launchSoloTestFromAdmin()` 重置 `gameOver` 與 `altarBroken`，局終後切換單人測試不再鎖死。
  - 總控台直輸職業人數與「全部歸零」統一同步 `totalPlayers === 0` 狀態至下拉選單與監控頁。
  - `VALID_QR_TOKENS` 改以 `Set` 去重，修復 `KUNLUN_EXPLORE` 與 `KUNLUN_BEAST` 模板比對失效；`decodeQrFromImageFile` 改為等比例置中繪製，避免長方形相片拉伸變形。
  - 掃碼快速報到維持「真實姓名必填」檢核。
  - 主畫面冷卻秒數每秒自動倒數更新，新增 `.btn:disabled` 樣式與 `.admin-scroll-list` 行動版單層捲動／不壓扁排版。

## [V1.5.1] — 2026-12-16

**全檢修復版。** 依實機瀏覽器測試報告與靜態審查完成 13 項 Bug 與 5 項靜態問題修復：

### 修復（實機測試 BUG-01～13）

- **單人測試與總控台（`APP/src/admin.js`、`APP/src/main.js`、`APP/src/sync.js`）**：
  - 單人測試切角不再被 `#01` 自身心跳鎖死；管理員對本機執行 `RESET` 後立即切回 `lobbyView`。
  - 總控台固定背號加入人數範圍／配額／超額檢核與自動裁剪；調整配置同步更新大廳分母與主畫面；`全部歸零` 不再畫出假民兵；切換血月不再清空自檢輸出。
- **核心玩法與防窺（`APP/src/game.js`、`APP/src/main.js`、`APP/src/data.js`、`APP/src/scanner.js`）**：
  - 皇帝【天子詔令】面板補回 `#skillTargetInput` 目標輸入欄。
  - 防窺易容改為完整遮罩（隱藏煉藥／煉蠱按鈕、千機陷阱卡片、龍影假面／金鐘狀態膠囊、假面裝備槽與明細戰報，並顯示民兵基準攻防）。
  - `declareVictory` 後鎖定所有行動並更新 `#phasePill`；`resetRoundState` 與 `subscribeToRoom` 換房完整清除公告、`roomMeta`（`siteTraps`／`guardLinks`／`beastHuntLog`／`metaSeq`）與暫存目標／冷卻。
  - 候陣營地玩家不可被下毒或贈銀／贈物；五毒散／劇毒蠱丸改為紅色「施毒」按鈕並需確認彈窗；行囊回收估價統一由 `getItemSellPrice` 計算（不可交易品不再顯示估價）；未發牌房間留空姓名亦受必填阻擋。
  - 補齊 `KUNLUN_EXPLORE`、`KUNLUN_BEAST` 至 `SITE_STATIONS`（9 站點），舊碼正規化後統一經過陷阱判定；提示海報工具列標題動態更新。
- **RWD、文案與工具（`APP/assets/css/style.css`、`APP/index.html`、`README.md`、`dev/package.json`）**：
  - 窄螢幕（`≤480px`）修正按鈕直排、裝備槽改 2×2、Toast 移至底部避免遮擋頂欄；修正 `index.html`、`README.md` 規則文案與 `dev/package.json` `start` 腳本。

### 修復（靜態問題 STATIC-01～05）

- MQTT 收到空字串 retained 時清理對應 `remotePlayers[seatCode]` 並刷新座位表。
- `handleSnapshotRequest` 補上只讀 `snapshotRoomMeta()` 且改以 `{ retain: false }` 發送，不再覆寫 broker retained。
- `syncPlayerRoleWithAssignment` 換職業時清理舊職專屬道具／假面狀態並補發新職起始道具。
- `change_passwords.py` 與 `password_gui.ps1` 移除對 `README.md`／`dev/README-技術.md` 的純文字全文替換；`deploy_lib.ps1` 下載 MinGit 前強制驗證官方 SHA-256。

## [V1.5.0] — 2026-12-15

**V2 玩法整合版。** 依新版 HTML 方案整合新玩法至現有純靜態 MQTT 架構，並修正原方案多項邏輯與設計缺陷：

### 新增與調整

- **四象殘碑掃碼解鎖與提示碑文（`APP/src/data.js`、`APP/src/game.js`、`APP/src/scanner.js`）**：
  - 四座殘碑（`SITE_STELE_1..4`）開局預設上鎖，須親臨掃描實體 QR Code 解鎖後始可作答；考題改為四選一古陣真訣（答錯仍受碑靈反噬 1 點傷害）。
  - 新增 4 組提示碑文 QR Code（`HINT_STELE_1..4`），掃描後永久解鎖對應殘碑線索提示；支援管理員總控台「4張提示碑文海報列印」。
- **場地站點與探索／討伐平衡（`APP/src/data.js`、`APP/src/game.js`）**：
  - 場地站點更新為 `SITE_ALTAR`、`SITE_STELE_1..4`、`SITE_MERCHANT`、`SITE_HERB_VALLEY`（神農秘谷 30 秒冷卻採靈草），同時保留舊版 `KUNLUN_*` 代碼向下相容。
  - 異獸討伐改為 180 秒冷卻與動態勝率公式（`computeBeastWinRate`），苦戰勝出時機率觸發餘波擦傷（`grazeDmg`）；高階崑崙窮奇維持掉落【崑崙古玉】；血月期間敗北仍維持額外 +2 傷。
- **民兵四大新天賦與起始行囊（`APP/src/data.js`、`APP/src/game.js`）**：
  - 民兵天賦改為結構化物件：`TALENT_STRONG`（強身：血量上限＋當前血量 +2、負面發作間隔延倍）、`TALENT_ELOQUENT`（辯才：購買 8 折、回收 90%）、`TALENT_MINER`（礦工：探索與討伐銀兩 +50%）、`TALENT_FARMER`（菜農：採集與討伐靈草 ×2）。
  - 起始行囊：玄甲軍自帶專屬【龍影假面】、百草先生帶 2 靈草、五毒教主帶 2 毒蟲、方士帶【崑崙陣眼核心】。
- **面對面掃碼互動與煉丹新配方（`APP/src/game.js`、`APP/src/main.js`）**：
  - 掃描 `PLAYER_XX` 開啟面對面互動彈窗：整合對人技能施放、自訂金額贈銀（`#giftGoldAmountInput`）及可交易道具贈與（`gift-item-target`）。
  - 百草先生可煉製【九轉回春丹】與【清心解毒丸】（清除普通中毒與奇毒）；五毒教主可煉製【五毒散】與【劇毒蠱丸】（實作對掃描目標種下 `super_poison`）。
- **管理員固定背號（`APP/src/admin.js`、`APP/src/game.js`）**：支援發牌前預先指定特定背號職業（`fixedAssignments`），剩餘名額再隨機分配。

### 修正（針對 V2html 原方案缺陷）

- 保留並沿用現有 MQTT 遠端結算主鏈路，避免 V2html 6 個對人技能空殼、夜鶯空座刷錢、倒地玩家自行服藥／卸假面復生、祭壇未驗四碑與核心、無邪教勝利判定及缺少純 JS QR 解碼備援等問題。

## [V1.4.2] — 2026-12-15

**回歸修復版。** 修復 V1.4.1 回歸問題，並正式對齊版本號與發行紀錄：

### 修復

- **舊局勝負繼承（`APP/src/game.js`、`APP/src/sync.js`）**：
  - `game.js` 新增匯出 `resetRoundState()`，於 `dealRolesAuthoritative`、`applyLocalFallbackDeal` 與換房清理時重置 `gameOver`／`altarBroken`／`puzzlesSolved`／`roomMeta`。
  - `applyRemoteAssignments` 僅於 `dealStamp` 前進時重置（同局重播不覆寫本局勝負）。
  - `applyRoomDocData` 新增 `roundFresh` 門檻，阻擋較舊 `dealStamp` 的 retained 殘留灌回舊局勝負。
- **負面狀態致死未觸發勝利（`APP/src/game.js`）**：抽出共用倒地結算 `settlePlayerKnockout(p, sourceLabel)`，`applyDamage` 與 `processActionDebuffTick` 扣血後皆統一呼叫，確保皇帝因負面狀態歸零時亦觸發邪教勝利判定。
- **版本號同步**：將 `APP/src/version.js`、`dev/package.json`、`dev/CHANGELOG.md`、`APP/index.html`、`README.md` 與 `AGENTS.md` 同步更新至 `V1.4.2`。

## [V1.4.1] — 2026-12-14

修復程式碼檢視報告 22 項問題（18 項修復、4 項標註處理）：

### 修復

- **高度（5 項）**：天子詔令 `shield` 模式誤要求目標；實作邪教／忠良勝利條件（`declareVictory` 冪等＋本地/遠端雙路徑＋`roomMeta` 同步）；`change_passwords.py` `re.sub` 替代字串轉義；`password_gui.ps1` `$` 展開與顯示密碼按鈕；部署腳本改以 `PIPESTATUS` 帶出真實失敗狀態。
- **中度（8 項）**：倒地不可服回春丹；龍影假面卸下還原 `maxHp`；管理員人數調整後重算座位表；按鈕自檢結論改由 `unmapped` 決定；夜鶯偷錢不足 12G 退冷卻；虎符徵召探逆黨退還額度；本地／遠端傷害公式統一；倒地者封鎖答題與頒詔。
- **低度（9 項）**：QR 解碼上限對齊 53B；掃碼光學回退門檻調整；`confused` 補 +1 傷害實作；`recPower` 文件對齊 7；`check_all.py` SKIP 不再誤報、`check-imports.mjs` 剝除註解／字串；`mqttlite` 死連線 `onCloseCb` 單次呼叫。

## [V1.4.0] — 2026-12-14

**同步歸正版。** 兩輪全面審查（高／中嚴重度 16 項）後的集中修復版。核心發現是一個
**系統性同步競態**：跨裝置的遠端結算（傷害、偷金、偷物、下毒、贈銀、護駕代扛）寫進
守方的 MQTT retained shard 後，守方裝置只顯示訊息、**不採納數值**——≤20 秒後守方
自己的心跳用本地舊值全量覆蓋 shard，攻方剛結算的結果全部被回滾（夜鶯偷物甚至等於
物品憑空複製）。

### 修復

- **回滾 race（架構級，`APP/src/sync.js` `handleRemotePlayerUpdate`）**：收到 own-seat
  帶新 `remoteEventTs` 的 shard 時，現在會把 hp／gold／debuffs／inventory／
  imperialShieldUntil 採納進 `appState.player`，立即 `renderGameView()` 並
  `schedulePlayerStateSync(true)` 重發，壓掉 shard 上的舊值窗口。心跳 payload 不帶
  `remoteEventTs`，不會自我誤採納；同一時間戳只採納一次（retained 重播安全）。
- **掃碼技能主路徑漏結算（`APP/src/main.js`）**：`use-skill-on-target` 舊邏輯與技能
  結算完全脫節（欽天監不查龍影假面、夜鶯無中生有刷 30G、其他職業只寫日誌不結算），
  整段改為轉呼叫 `executeRoleSkill(parseInt(targetNum, 10))`，統一走冷卻／防窺／
  遠端結算主鏈路。
- **忠魂護駕跨裝置失效（`APP/src/game.js` `applyDamage` 護衛分支）**：本地護駕只寫
  本地 `remotePlayers`，護衛裝置收不到——改用 `applyRemoteSeatPatch` 帶
  `remoteEventTs/Msg` 發布，護衛會收到代扛通知並正確扣血。
- **主持人 RESET 自動復活（`APP/src/sync.js` `sendAdminPlayerAction`）**：過去只發
  空訊息清 retained shard，玩家裝置 `JSON.parse('')` 拋例外被吞，RESET 指令根本收
  不到（人彈不回大廳）。改兩段式：先發帶 `adminCommandId` 的 RESET 指令訊息，再發
  空訊息清座位表。
- **夜鶯偷物是複製不是轉移（`APP/src/game.js` `executeNightingaleSteal`）**：偷到
  物品後不扣目標——補上對目標 shard 的 inventory 扣減（qty-1，0 即移除）經
  `applyRemoteSeatPatch` 發布。
- **千機魔匠埋設入口（`APP/src/scanner.js`）**：全站沒有任何入口生成
  `data-action="plant-trap"`，【天羅地網】根本埋不出去。掃站點時先 `await`
  `triggerSiteTrapIfArmed`（踩中陷阱不再被站點彈窗覆蓋），未踩中且該站無陷阱時開
  埋設確認彈窗；彈窗提供「不埋設，直接進入站點」（`enter-site-direct`，閉包經
  `appState.pendingSiteEnter` 由 main.js 派發），魔匠仍可用探索／行商／破陣等站點
  功能。`plantTrapAtSite` 寫入前補二次檢查（TOCTOU 防覆蓋）。
- **皇帝詔令白耗（`APP/src/game.js` `executeEmperorDecree`）**：對未報到背號詔令
  次數與冷卻已被扣、patch 回 null——補 M1 式目標存在檢查，放在扣次數之前。
- **stale 房間文件晚到永久卡候陣（`APP/src/sync.js` `applyRoomDocData`）**：探測
  窗口跑完後才到達的 stale 文件會把 `roomProbePending` 掛起卻無人收尾——stale
  分支現在同時重跑 `ensureRoomDocPublished()` 重啟探測。
- **易容模式洩漏技名（`APP/src/game.js` `executeRoleSkill` 前置彈窗）**：冷卻中／
  無效目標／未報到的前置彈窗在易容模式下照寫【技名】——統一以 `sk()` 遮蔽包裝。
- **候陣同背號衝突（`APP/src/game.js` `checkinPlayer` / `enterWaitingCamp`）**：
  waiting 檔原本一律放行，兩台手機主持人未發牌前報同號會互蓋——補 waiting 檔
  `lastSeen` 90 秒＋名字比對（同名視為本人重整頁面，放行）。
- **金鐘判定對齊（`APP/src/sync.js` `damageRemoteSeat`）**：遠端版補
  `roleId === 'ROLE_EMPEROR'` 檢查，與本地版一致，防殘留舊值誤免疫。

### 驗證

- `python dev/tools/check_all.py` 六關全綠（15 模組 parse、60 DOM id、版本三處
  一致、55 action 對齊、13 QR 解碼）✓
- `node dev/tools/check-imports.mjs` 無殘骸 import ✓
- 兩輪獨立 subagent 審查（高／中嚴重度 16 項）＋最終修復複審 ✓

## [V1.3.5] — 2026-12-13

**候陣無漏版。** V1.3.1 的「候陣營地」（主持人發牌前報到先進候陣、等權威牌）在真機上
被發現可以完全繞過：手機網路慢時，MQTT 房間探測（retained 最長 2+1.2 秒才回）還沒
完成，玩家就已經按了報到——`isDealAuthoritative()` 走「離線單機局放行」分支，直接領
種子牌進遊戲，候陣營地形同虛設。

### 修復

- **探測窗口內不放行**（`APP/src/sync.js` `isDealAuthoritative()`）：新增分支——
  MQTT 已連上且 `appState.roomProbePending` 為 true 時回 false。呼叫端（報到擋門）
  在探測未完成時會先讓玩家進候陣營地，探測結束後由既有機制（權威牌到達或房間文件
  settle）自然接手。
- **探測旗標生命週期**（`APP/src/sync.js`）：新增 `settleRoomProbe(exists)`；四個
  settle 點——房間文件抵達（`handleIncoming`）、探測窗口收尾（`ensureRoomDocPublished`
  尾段）、broker 連線失敗轉本機模式（`initSyncEngine`）、重連成功重跑探測前重新掛起
  （`onClose` → `roomProbePending = true`）。
- **換房重新掛起**（`APP/src/sync.js` `subscribeToRoom()` roomChanged 分支）：換房等於
  換一場遊戲，舊房間的探測結論對新房間無效——補上 `appState.roomProbePending = true`。
  缺這行時「查詢新房間 → 立刻報到」仍是繞過入口（瀏覽器實測重現後修復）。

### 驗證

- 全新房間 + 立即報到 → 進候陣營地（`probePendingAtCheckin=true` → `waitingView`）✓
- 探測結束（無人發牌）→ 留在候陣營地等主持人 ✓
- 已發牌房間（本機戳記 > 0）→ 直接進遊戲領牌 ✓
- 預設房 KL2026 重載後報到 → 房間文件已存在且帶舊戳記 → 直接進遊戲（歷史房間行為
  不變）✓
- `python dev/tools/check_all.py` 六關全綠 ✓

## [V1.3.4] — 2026-12-13

**任意人數版。** 現場人數常常不是整檔（13、19、23 人），但總控台只給 6/10/20/30/40 五個預設按鈕，主持人只能逐職業手動微調。

### 新增

- **總控台「自訂人數」快捷欄**（`APP/src/admin.js` roles 分頁、`APP/src/main.js` 的
  `apply-custom-count` 分支）：輸入 6～40 任意人數按「套用」即完成配置。策略：以
  最接近的預設檔打底（保留各職業相對比例），特殊職業總數不變，差額全部由民兵吸收
  ——符合「特殊職業照表、群眾人數浮動」的派對直覺。例如 19 人 = 20 人檔民兵 5−1。
- 超範圍（<6 或 >40）顯示 toast 拒絕；特殊職業多到塞不下（負民兵）也拒絕並提示改用微調。
- `APP/src/actions.js` 補列 `apply-custom-count`（action 清單與分發對照檢查會抓漏）。

### 驗證

- `python dev/tools/check_all.py` 全綠（含 action 對照 54→55 項一致）。
- 瀏覽器實測：19 → 民兵4＋特殊15（總和19）；13 → 民兵6＋特殊7（總和13）；
  23 → 民兵8＋特殊15（總和23）；40 → 民兵15＋特殊25；5 → 拒絕（超出下限）。
  配 13 人後「🎲 一鍵隨機分配」發出 13 張牌（皇帝1／玄甲1／民兵6／其餘各1），座位數 13。

## [V1.3.3] — 2026-12-13

**暢掃無礙版。** 手機按「開啟相機」彈「⚠️ 操作發生異常，請重試」。

### 修正

- **`APP/src/main.js`** — 主互動分發器的 `open-scanner` 分支呼叫 `openScannerModal()`，
  但該識別字從未 import（`main.js:13` 只 import 了 `startCameraScanner`／`toggleCameraTorch`／`handleScannedCode`）。
  按鈕一按即拋 `ReferenceError`，被外層 catch 吞成「操作發生異常」。補進 import 後恢復。
  管理員總控台的掃碼入口不受影響（`admin.js` 自行 import 過），所以此 bug 只在
  手機／玩家端報到與遊戲掃碼按鈕上發作。
- **`APP/src/scanner.js` — `startCameraScanner()` 加 8 秒逾時**：`getUserMedia` 在權限彈窗
  被系統吞掉、相機被其他 App 佔用、iOS 設定拒絕等情境下可能永不 resolve，畫面卡在
  「正在啟動後置鏡頭...」。逾時後轉入既有 fallback，狀態條顯示「相機啟動逾時（權限未回應
  或相機被占用）」並引導改用「📸 拍照／選取相片掃碼」或手動輸入。
- `dev/tools/check-imports.mjs` 盲點備忘：該工具只驗「import 的名字有對應 export」，
  不驗「使用的名字有被 import」——本 bug 正是後者。日後檢查別只依賴它。

### 驗證

- `python dev/tools/check_all.py` 全綠；`node dev/tools/check-imports.mjs` OK。
- 本機 `http.server` 實測：點 `open-scanner` 按鈕 → modal 內容正常渲染（modalBody 1895 字元）、
  `<video>` 元素存在、狀態條進入「正在啟動後置鏡頭...」；逾時路徑於自動化瀏覽器（權限被吞）
  實測 8 秒後轉 fallback 訊息。

## [V1.3.2] — 2026-12-13

**隔離頻道版。** 現場實測發現全場玩家「連顯露真身後都是民兵」。逐鏈重現後確認身分鏈路本身無 bug；唯一成立成因是**配額表（roleCounts）被歸零**：發牌照表洗牌，表全 0 就人人無牌，報到時全部 fallback 成民兵（`game.js` 的 `|| 'ROLE_MILITIA'`）。歸零途徑是仍開著的舊版分頁持續把上一場的房間狀態 push 回同一組 MQTT 主題。本版不改玩法，只把新舊版隔離開。

### 變更

- **`APP/src/sync.js` — `TOPIC_ROOT` 從 `kunlun-maze/v1` 升為 `kunlun-maze/v2`**。所有房間／玩家／握手主題都在這個根之下（`getRoomTopics()` 唯一拼接點），改一行即整體切換。效果：已開著的舊版分頁仍在 v1 頻道上講話，但 v2 頁面根本訂閱不到——污染源瞬間變成自言自語的旁觀者，**不必逐一關閉未知數量的舊分頁**。
- **`APP/src/version.js`** — 版本徽章升 V1.3.2「隔離頻道版」。
- **`README.md` §8** — 新增第 6 條：日後若再遇同類污染，把 `TOPIC_ROOT` 版本號再往上改（v3、v4…）即可重演同樣的隔離。

### 驗證

- `grep -rln "kunlun-maze" APP/` 僅命中 `src/sync.js`——主題根確實只有一處拼接點。
- 瀏覽器實測：清空 `seatAssignments` 後 `checkinPlayer('PLAYER_05')` → 民兵 fallback 重現；`applyRemoteAssignments({PLAYER_05: ROLE_EMPEROR}, 30, stamp)` → 立即轉為皇帝（10/10 血）、「顯露真身」顯示皇帝。身分替換鏈路（checkin → syncPlayerRoleWithAssignment → hud）全程正常，證實問題在資料（配額表）而非程式。

## [V1.3.1] — 2026-12-13

**候陣營地版。** V1.3.0 的「報到擋門」擋住了時序問題，卻帶來新的現場摩擦：主持人還沒發牌時，玩家按報到只會得到一句 toast 彈回大廳，什麼也做不了，還會反覆再按。這一版把「等待」變成一個真正的狀態：先登記報到、進候陣營地，發牌後自動進場。

### 新增：候陣營地（waitingView）

- **`APP/index.html` — `#waitingView`（新增視圖）** — 中繼頁：顯示房號、已登記的背號與姓名、「⏳ 等待主持人發牌…」狀態條，以及「返回報到大廳」按鈕。頁面文案明確告知「發牌完成後會自動轉入身分卡，不必重新報到」。
- **`APP/src/ui.js` — `switchExclusiveView()`** — 視圖清單加入 `waitingView`。
- **`APP/src/state.js` — `appState.waitingSeat`（新增欄位）** — 候陣玩家的暫存身分（seatCode／seatNum／name）。此時 `appState.player` 保持 `null`：候陣玩家沒有牌，任何依賴 `player` 的渲染與同步都不該把他當成已入場。
- **`APP/src/game.js`** —
  - `enterWaitingCamp()`（新增）：擋門分支改走這裡。清理跨背號的殘影身分、寫入 `waitingSeat`、填頁面文字、即時同步在場宣告、切到 `waitingView`。
  - `tryLeaveWaitingCamp()`（新增導出）：權威牌抵達（`isDealAuthoritative()` 翻正）時，回填報到表單、清掉 `waitingSeat`、直接呼叫 `checkinPlayer(seatCode)` 正式領牌——自動轉場不經玩家之手。
  - `renderWaitingCampStatus()`（新增導出）：轉場瞬間把狀態條換成「🎴 身分牌已送達，正在轉入遊戲…」。
  - `checkinPlayer()` 擋門分支：toast 彈回改為 `enterWaitingCamp(seatCodeOverride)`。掃碼報到走同一入口，所以 QR 快速報到同樣進候陣。
  - `applyRemoteAssignments()`：收牌後補呼叫 `tryLeaveWaitingCamp()`。
- **`APP/src/sync.js`** —
  - `publishWaitingPlayerPresence()`（新增）：候陣玩家的在場宣告——只送 seatCode／seatNum／name／`waiting: true`／lastSeen，不帶職業血量。主持人座位表立刻看得到「已報到：某某」，但職業欄保持未知。
  - `schedulePlayerStateSync()`：無 `player` 但有 `waitingSeat` 時改送在場宣告。
  - `applyRoomDocData()` 末端補呼叫 `tryLeaveWaitingCamp()`——房間文件更新也可能帶來權威牌。
  - 三處身分清除點（本機 PLAYER_RESET 廣播、換房間、admin RESET）補清 `waitingSeat`，避免候陣殘影跨局漂流。
- **`APP/src/game.js` — 轉場觸發鏈總覽**：`applyRemoteAssignments`（線上收牌）→ `tryLeaveWaitingCamp` → `checkinPlayer`。離線單機局 `isDealAuthoritative` 一律放行，本來就不會進候陣。

### 修正

- `APP/index.html` 頂欄版本徽章的靜態後備文字從 V1.2.0 補到 V1.3.1（正常情況會被 `applyVersionBadge` 覆寫，但首幀閃現的是這個靜態值）。

### 驗證

- `python dev/tools/check_all.py`：六關全綠（語法／模組／DOM id／action 對照 54 項一致／QR 13 枚獨立解碼全中）。
- `node dev/tools/check-imports.mjs`：無未使用 import。
- 瀏覽器實測（本機 `http.server`，雙分頁模擬玩家＋主持人）：玩家選 #05「候陣測試員」報到 → 進候陣營地（房號 TESTV131、座位行正確）→ 主持人分頁輸密碼開總控台「🎲 一鍵隨機分配並同步開局」→ 玩家分頁**約 2 秒內自動轉入主遊戲畫面**，領到 #05 身分（防窺易容、6/6 血、60G、行囊九轉回春丹）。返回大廳再報到（已開局）直接進遊戲不經候陣。全程 console error 為 0。

## [V1.3.0] — 2026-12-13

**等待開局版。** 修一個現場會踩到的時序問題：玩家在主持人還沒發牌前就報到入座，會先領到一份由「房號＋配置」推導的種子牌；等主持人真正發牌後，身分會被權威牌整份覆蓋，等於白報一輪，而且報到表上先出現一堆「還沒到場」的假報到，主持人無法判斷誰真的來了。

### 新增：報到擋門（等待開局）

- **`APP/src/sync.js` — `isDealAuthoritative()`（新增導出）** — 單一來源判定「這場是否已經出現權威牌」：本機發牌戳記 > 0、線上房間文件的戳記 > 0，兩者其一即已開局；線上房間文件存在但戳記為 0，明確是「房間開了、牌還沒發」的中間狀態 → 未開局；純離線單機局（broker 全斷、從未收到房間文件）一律放行，否則單機測試會被鎖死在大廳。
- **`APP/src/game.js` — `checkinPlayer()` 擋門** — 非 admin 且未開局時，報到（按鈕與掃碼兩條路徑都經此函式）直接 toast「主持人尚未發牌，請先等待開局」並返回，不進入座位表。豁免：`appState.isAdmin`（主持人配置／單人測試走 `launchSoloTestFromAdmin`，本就繞開報到）。
- **`APP/src/sync.js` — `updateRoomStatusBanner()`** — 大廳狀態橫幅在「房間存在但未發牌」時改顯示「（等待主持人發牌）」，並對非 admin 多一行黃字提示「⏳ 主持人發牌後才能報到入座」，讓玩家明白為什麼按了報到沒反應。

### 驗證

- `python dev/tools/check_all.py`：語法／模組／DOM id／action 對照全綠；QR 獨立解碼一關因本機缺 opencv 跳過（非本次改動範圍）。
- `node dev/tools/check-imports.mjs`：無未使用 import（`isDealAuthoritative` 已被 `game.js` 正確引用）。

## [V1.2.1] — 2026-12-13

**自檢誤報修復版。** 管理員總控台的全介面自檢會把【討伐異獸】按鈕誤報成「未綁定」，但那顆按鈕實際上運作正常。根因是「app 到底處理了哪些 `data-action`」這份清單被手抄在 `admin.js` 裡，而 V1.2.0 新增討伐異獸等按鈕時只改了 `main.js` 的派發鏈，忘了同步抄寫的那份。

### 修復：清單不再手抄

- **`APP/src/actions.js`（新增）** — `HANDLED_ACTIONS` 單一來源（53 項，排序後 `Object.freeze`）。`admin.js` 的 `runUiSelfCheck()` 改為 import 這份清單，不再自備一份會漂移的副本。
- **`dev/tools/check_actions.py`（新增）** — 從 `main.js` 的 `action === '...'` 分支正則抽出實際派發的動作集合（外加背景點擊關閉的 `backdrop-close`），與 `actions.js` 逐項比對。任何一邊改了另一邊沒跟上，`check_all.py` 直接 FAILED，並列出精確的缺失／多餘名稱。
- **`dev/tools/check_all.py`** — 步驟從五項變六項，新增「action list vs dispatch」一關。

### 順手清理

- 移除 V1.2.0 合併時留下的三個未使用 import（`check-imports.mjs` 標記的改名殘骸）：`admin.js` 的 `ROLE_PRESETS`、`game.js` 的 `pushRoomStateToSync`、`scanner.js` 的 `plantTrapAtSite`。真正的使用處都在 `main.js`。

### 驗證

- `python dev/tools/check_all.py` 全綠（六項，含新的 action 對照：「53 個 action 與 main.js 派發鏈完全一致」）；`node dev/tools/check-imports.mjs` 無未使用 import。
- 瀏覽器實測（本機 `http.server`）：報到（`PLAYER_01` 防窺易容）→ 總控台登入 → 四分頁切換 → 全介面自檢「35 個按鈕 / 53 項處理器 / **0 個未綁定**」（誤報消失）→ QR 往返驗證通過 → 討伐異獸完整流程（彈窗 → 低階討伐成功 +22 G、掉靈草 ×2 → 戰報正確）。全程 console error 為 0。

## [V1.2.0] — 2026-12-13

**A＋B 玩法合併版。** 這個專案原本有兩份平行實作：A 版（標準 ISO QR 碼與雙軌掃描修復版）骨架完整、同步可靠但戰鬥很淺；B 版（40 人實境互動網頁遊戲）玩法豐富但同步與 QR 是半成品。這個版本把 B 版的玩法整併進 A 版的骨架，並把「人數」從寫死 40 人改成 6～40 人彈性配置。

### 新增：14 職業完整數值

`APP/src/data.js` 的 `ROLES` 從「名稱 + 說明」升級成「名稱 + 三圍 + 冷卻 + 次數上限」：

| 陣營 | 職業 | 血／攻／防 | 技能 | 冷卻 |
|---|---|---|---|---|
| 忠良 | 皇帝 | 10 / 2 / 2 | 天子詔令（虎符徵召・天威震懾，限 2 次） | 180s |
| 忠良 | 玄甲軍 | 7 / 2 / 2 | 忠魂護駕 | 180s |
| 忠良 | 太醫 | 7 / 1 / 2 | 回春妙手 | 90s |
| 忠良 | 欽天監 | 6 / 1 / 1 | 星象推演 | 90s |
| 忠良 | 巡城尉 | 7 / 2 / 2 | 鐵鎖緝拿 | 120s |
| 忠良 | 百草先生 | 7 / 1 / 1 | 神農賜福 | 150s |
| 忠良 | 影衛 | 7 / 3 / 1 | 暗影潛行 | 90s |
| 忠良 | 民兵 | 6 / 2 / 1 | 不屈戰意 | 120s |
| 邪教 | 方士 | 8 / 2 / 2 | 邪陣獻祭 | 150s |
| 邪教 | 刺客 | 6 / 4 / 1 | 致命一擊 | 180s |
| 邪教 | 五毒教主 | 7 / 2 / 1 | 萬蠱蝕心 | 150s |
| 邪教 | 隱狼 | 8 / 3 / 2 | 孤狼嗜血 | 180s |
| 邪教 | 夜啼鳥 | 7 / 3 / 1 | 夜啼竊影 | 120s |
| 邪教 | 千機魔匠 | 7 / 2 / 2 | 天羅地網 | 90s |

### 新增：真的會扣血的戰鬥結算

- **`applyDamage()` 三層防護**：皇帝護體金鐘 → 玄甲軍忠魂護駕（護衛者代扛，血 > 1 才成立）→ 一般結算（傷害 − 防禦，龍影假面承受 ×2）。
- **技能冷卻是真的**：`skillCooldownEnd` 寫在玩家身上並同步上線，不是只有畫面文字。冷卻未到就擋下並提示剩餘秒數。
- **症狀會發作**：`processActionDebuffTick()` 在每次施放技能／探索／討伐時結算，中毒與裂傷真的會扣血；民兵【強健】每隔一次免除發作。
- **技能打得到別人身上**：新增 `applyRemoteSeatPatch()` / `damageRemoteSeat()`，把傷害與狀態直接寫進目標背號的 shard 並以 retained 發布，對方裝置收到就自己套用——不再只是「請現場裁決」。

### 新增：龍影假面與場地道具

- **龍影假面（80 G）**：體力上限 +3，但所有傷害 ×2。欽天監觀星時會被誤判為「疑似龍氣」，成為皇帝的最佳掩護。
- **討伐異獸**：新站點 `KUNLUN_BEAST`（冷卻 90 秒）。三階異獸（青銅機關傀／赤炎山魈／崑崙窮奇）依「戰力＝攻＋防」判定，戰力不足硬打會反被咬傷。賞銀 22／42／75 G，掉落靈草、毒蟲、崑崙古玉。
- **場地陷阱**：千機魔匠掃描任一站點即可埋設 2 點傷害陷阱，只對敵營生效，寫在房間共享狀態（`roomMeta.siteTraps`）上，全場可見。

### 新增：6～40 人彈性人數

- `MIN_PLAYERS = 6`、`MAX_PLAYERS = 40`，發牌人數由職業配置總和決定，不再寫死 40。
- 管理員總控台提供 **6 / 10 / 20 / 30 / 40 人** 五檔配置（`ROLE_PRESETS`），一鍵套用並重新發牌。
- 掃描報到改為**依本場人數動態判定**合法背號，6 人場不會要求掃到 `PLAYER_40`。

### 同步層（`APP/src/sync.js`）

- 房間文件新增 `roomMeta`（`guardLinks` / `siteTraps` / `beastHuntLog`），帶 `metaSeq` 遞增序號避免兩台互蓋。
- 玩家 shard 新增 `dragonMaskEquipped`、`skillCooldownEnd`、`emperorUsedCount`、`imperialShieldUntil`、`inventory`，讓別台裝置能正確判定假面／金鐘／可偷物品。
- 別人對我施展技能時寫入 `remoteEventMsg`，收到端只處理「沒處理過的時間戳」，不會每次收到 retained 都重播彈窗。

### 驗證

- `python dev/tools/check_all.py` 全綠（語法、識別字、DOM id、版本三處一致、QR 獨立解碼）。
- 瀏覽器實測：單人測試可完整走完探索／行商／討伐／技能／陷阱流程。

## [V1.1.1] — 2026-12-13

**後進場補狀態修復版。** V1.1.0 的核心機制「後進場的手機一訂閱就拿到現狀」其實從未生效——它依賴的 retained 訊息在**我們預設的代理上根本不會被投遞**。這個版本修掉它，並補上一層不依賴 retained 的握手作為保底。

### 為什麼會沒發現（教訓）

V1.1.0 的驗證全在同一台電腦的多個分頁上做，而同一台電腦的分頁之間有 `BroadcastChannel` 會互相補狀態。**是它把斷掉的 MQTT 路徑完全遮住了**：分頁 B 收到牌，看起來像雲端同步成功，其實是走本機通道。只有「真的拿另一支手機開網頁」才會暴露。

這次改用**隔離的瀏覽器 context**（各自獨立的儲存與廣播通道）模擬四支手機，才複現出問題。

### 修復

- **改用 HiveMQ 作為主代理** — `DEFAULT_BROKERS` 順序改為 `wss://broker.hivemq.com:8884/mqtt` → `wss://broker.emqx.io:8084/mqtt`。
  實測證據（用 **mqtt.js** 這個第三方參考實作交叉驗證，排除「自己封包寫錯」的可能）：對 `broker.emqx.io` 發布 retained 訊息後，新的訂閱者在三次獨立試驗中都**收不到任何東西**；同一支腳本對 `broker.hivemq.com` 立刻收到。兩個代理的跨客戶端即時投遞都正常，差別只在 retained。
- **新增請求／回應握手（`SNAPSHOT_REQUEST` / `SNAPSHOT`）** — 新增主題 `<root>/<room>/req`。
  後進場者發布一則請求，任何**手上已有帶戳記牌面**的頁面回應一次現狀。這樣即使退到不支援 retained 的代理，或主持人已離線只留玩家開著，後進場者仍能補到同一份牌。
  保守設計：回應前打散 0–300ms、每台裝置最多每 400ms 回應一次（避免 40 台同時回應灌爆代理），且收到後仍走原有的戳記比較，所以重複回應無害。
- **`ensureRoomDocPublished()` 先問再建** — 原本等 2 秒沒看到房間文件就自己發一份。在不投遞 retained 的代理上，這會導致「明明有人在玩、卻被當成新房間」而蓋掉戳記。現在先發請求、再等 1.2 秒，仍無回應才自建。
- **重連後主動要一份現狀** — 斷線期間可能漏掉發牌，而 retain 只保存「最後一則」，補不回期間的變化。重連後補發 `SNAPSHOT_REQUEST`。
- **狀態列區分「等待發牌」與「已開局」** — 原本只看「房間文件存在」就顯示「已開局」，但任何頁面開著都會發出房間文件，所以剛部署完、還沒人發牌時第一位訪客也會看到「已開局」。現在只有真正發過牌（戳記 > 0）才顯示「已開局」，中間狀態顯示「等待發牌」——那正是主持人該按發牌的時機。

### 驗證（四個隔離 context，模擬四支手機）

| 檢查 | 結果 |
|---|---|
| 主持人發牌 → 另一支手機 | 戳記、皇帝、`PLAYER_03` 職業完全一致 |
| 玩家報到 → 主持人畫面 | 顯示「已報到：1 / 40 人」，`remotePlayers` 含 `PLAYER_03` |
| 發牌後才開的新手機 | 無需任何操作即取得同一份牌（`dealStamp` 相同、皇帝 `PLAYER_06`） |
| 全程 console error | 0 |

另外單獨驗證握手在 **retained 完全失效的 EMQX** 上仍能補狀態：持有者收到請求並回應 1 次，後進場者收到 1 份完整快照（`dealStamp: 987654321`、`assignments` 齊全）。

## [V1.1.0] — 2026-12-12

**MQTT 權威發牌版。** 把傳輸層從 Firebase（從未附設定、因此一直處於降級狀態）換成 **MQTT over WebSocket**，並把分角從「每台手機各自亂數洗牌」改成「主持人發一份牌、全場收斂到同一份」。這兩件事合起來，才讓 40 人跨手機真的能玩。

### 為什麼要改（問題陳述）

1. **舊版根本沒連上網。** 原始檔從未提供 Firebase 設定，`initSyncEngine()` 必然降級為 `local` 模式，只靠 `BroadcastChannel` 在**同一台電腦的多個分頁**間通訊。40 支手機在現場會是 40 個互不相干的世界。
2. **分角在邏輯上不成立。** 每台手機各自 `Math.random()` 洗牌，就會得到 40 份不同的「背號→職業」對照表。同一張 `PLAYER_07` 背號牌，在玩家手機上是民兵、在主持人手機上可能是刺客。這不是同步問題，是規則本身沒有共同的真相。

### 新增

- **`src/mqttlite.js`（247 行）** — 零依賴的 MQTT 3.1.1 用戶端，直接用 `WebSocket` 手寫封包。
  只實作本專案需要的 subset：CONNECT／SUBSCRIBE／PUBLISH(QoS 0)／PINGREQ，支援 **retain 旗標**。
  - 為什麼不用 `mqtt.js`：那會讓「零建置、零相依、直接丟上 GitHub Pages」的前提失效，還多一個 100 KB 的套件要維護。這裡需要的功能不到 250 行。
  - 代理：`wss://broker.emqx.io:8084/mqtt`（公開、免費、無需註冊），`src/sync.js` 內另有備援代理清單。
- **`src/seeded.js`（79 行）** — 決定性分角。
  `FNV-1a` 把「房間局號 + 職業配置 + 發牌序號」壓成種子，`mulberry32` 由種子產生洗牌序列。**同一 seed 在任何裝置上都算出完全相同的牌**，所以即使同步斷線，全場仍然對得上牌。
- **權威發牌協定** — `publishAuthoritativeDeal()`（`src/sync.js`）／`dealRolesAuthoritative()`（`src/game.js`）。
  主持人按「重新發牌」→ 本機洗一份新牌 → 蓋上 `dealStamp = Date.now() * 1000 + seq` → 以 `retain: true` 發布。
  全體裝置只採信 **戳記更大**的那一份（`applyRoomDocData()`），因此：
  - 後進場的手機一連上就由 retained 訊息拿到同一份牌，不必等主持人再按一次；
  - 主持人連按兩次，最後一次必然勝出（seq 保證同毫秒內也遞增）；
  - 兩台主持人同時按，全場仍會收斂到戳記較大的那一份，不會分裂。
- **舊房間資料自動作廢** — `STALE_ROOM_MS = 6 小時`。
  公開代理的 retained 訊息會一直留著。若不處理，隔週再玩時，新玩家一開頁就會拿到**上一場的牌**（主持人還沒發牌，全場卻已經有一個別人家的皇帝）與**上一場的已報到名單**。現在 `applyRoomDocData()` 與玩家檔都會檢查 `updatedAt`／`lastSeen`，過期就丟掉並由本機覆蓋。
- **`__KL` 現場除錯入口** — `window.__KL.state / .diagnostics() / .deal() / .version`。
  F12 直接看得到連線模式、代理、`dealStamp`、已報到人數，不必翻 console 找 log。
- **`tools/check-imports.mjs`** — 靜態比對每個 `import { ... }` 是否真有對應 `export`。
  ES module 的具名匯入對不上時，瀏覽器只給一句 `does not provide an export named 'X'` 且沒有行號，整頁白屏。此腳本支援跨行 import（`main.js` 就是折行的），並會列出「import 了卻沒用到」的改名殘骸。

### 變更

- **`src/sync.js`** 傳輸層由 Firestore 改為 MQTT；`initSyncEngine()` 會依序嘗試代理清單，全部失敗才降級 `local`。UI 徽章會誠實顯示「☁️ 雲端 40 人連線」或「📡 本機多視窗同步」。
- **`src/sync.js`** `pushRoomStateToSync()` 改為**只在已有戳記時**才附帶 `assignments`。否則某台手機的本機共識牌會被當成權威結果傳出去，蓋掉主持人剛發好的牌。
- **`src/game.js`** `shuffleAndBindSeatsFromCounts()` 拆成兩個語意明確的函式：
  - `applyLocalFallbackDeal()` — 開頁時的種子牌，**沒有戳記**，只是讓大家能先報到；
  - `dealRolesAuthoritative()` — 主持人發牌，**蓋戳記並發布**。
  民兵天賦也改用 `militiaTalentFor(seatCode, roomId, ...)` 由種子決定，否則「強健 +1 血」在主持人與玩家的畫面上會顯示不同數字。
- **`src/game.js`** 新增 `applyRemoteAssignments()` 與 `syncPlayerRoleWithAssignment()`：牌被重發時，**已報到的玩家身分會跟著換**（含體力重置與方士的陣眼核心補發）。沒有這一步，先報到的人會一直停在舊職業，主持人發完牌後他的手機看起來像沒反應。
- **`src/sync.js`** `subscribeToRoom()` 補上 `ensureRoomDocPublished()` 呼叫。這個函式本來就寫好了卻從未被呼叫，等於「誰先開網頁誰當莊」的機制一直沒生效。
- **`src/admin.js`** 自檢頁的「同步引擎狀態」改為 `describeSyncMode()`。原本只判斷 `syncMode === 'firebase'`，換成 MQTT 後即使雲端連得好好的，自檢頁仍會顯示「本機多機同步」——現場看到這行會直接誤判成連線壞了。

- **`src/state.js`** 新增 `syncDetail`／`syncBroker`／`dealStamp` 三個欄位。
- `src/version.js` → **V1.1.0**；`package.json` → `1.1.0`。

### 修復（工具鏈）

- **`tools/check_modules.py` 誤報** — 它對 `publish(topic, payloadStr, { retain = false } = {})` 這種「解構參數帶預設值」回報 `retain` 未宣告，但 `retain` 其實宣告得好好的。
  這是檢查器的正則缺陷（把 `{ retain ` 當成裸識別字）。**修的是工具而不是原始碼** —— 一個會誤報的檢查器會訓練人忽略它，那比沒有檢查器更糟。
- **`tools/check_syntax.py`（新增）** — 開發本版時，`src/sync.js` 因為一次編輯留下了多餘的 `}`，整頁白屏，但 `check_all.py` **照樣印出 `ALL CHECKS PASSED`**。
  原因：`check_modules.py` 與 `check_dom_ids.py` 都只是對原始碼文字跑正則，一個解析不了的檔案對它們而言毫無異常。這是工具鏈的真空區，而它剛好是最致命的一類（網站完全不能用）。
  現在 `check_all.py` 的第一關就是 `node --check` 每個模組，並已做負向測試（注入 `}` → 確認 FAILED）。
  Node 不在 PATH 時會明確印出 `SKIP — ... This is NOT a pass.`，不會假裝驗證過。

### 修復（換房污染）

- **切換房間局號時沿用舊房間的牌（實測抓到）** — `subscribeToRoom()` 只清了 `remotePlayers` / `roomExistsRemote` / `bestDealStamp`，**沒有清 `appState.dealStamp` 與 `seatAssignments`**。
  後果有兩個，都嚴重：
  1. 玩家切到新房間後仍帶著舊房間的職業與戳記，等於「換了場地卻還是上一場的人」；
  2. `pushRoomStateToSync()` 見到戳記 > 0，就會把**舊房間的牌**當成新房間的權威牌發出去，直接污染整場。
  修法：換房時一併清空 `dealStamp`、`seatAssignments`、`announcement`，並把已報到的玩家請回大廳重報到（留著他會在新房間出現一個沒有對應牌的身分），然後用含新 `roomId` 的種子重算一份牌。
  驗證：`KL2026`（皇帝 `PLAYER_20`／`PLAYER_01` = 百草先生）切到 `XMAS2026`（戳記歸零、皇帝 `PLAYER_35`／`PLAYER_01` = 玄甲軍）再切回 `KL2026`（正確取回仍有效的 retained 牌）。


### 驗證（瀏覽器實測，非推論）

- **決定性分角**：兩個獨立分頁（不同 `clientId`）各自載入，算出的牌完全一致——皇帝同在 `PLAYER_38`，13 個職業張數與配置逐項吻合。
- **權威發牌跨裝置**：分頁 1 按下發牌（`dealStamp = 1797089954450001`），分頁 2 經 MQTT 收到同一份牌，皇帝同為 `PLAYER_19`。
- **retained 訊息**：新開第三個分頁，**無需任何操作**即取得同一份牌（戳記與皇帝位置都相同）——證明後進場補狀態有效。
- **報到與玩家同步**：分頁 3 以 `PLAYER_01` 報到 → 分頁 2 立即顯示「已報到：1/40 人」、座位標籤變成「已報到：測試玩家A」，且職業一致（`ROLE_SHADOW_GUARD`）。
- **重發牌後已報到玩家換角**：分頁 1 重新發牌 → 分頁 3 的玩家職業由 `ROLE_SHADOW_GUARD` 自動換成 `ROLE_HERBALIST`，體力重置為滿，畫面同步更新。
- **過期房間資料**：餵入一份 `updatedAt` 為 12 小時前、含 `PLAYER_01: ROLE_EMPEROR` 的舊房間文件 → 被正確丟棄（座位仍是原值、戳記未變、橫幅回到「自由入陣中」）。
- **換房隔離**：`KL2026` → `XMAS2026` → 回 `KL2026`。切換後戳記歸零、已報到清單清空、牌依新 `roomId` 重算（皇帝由 `PLAYER_20` 變 `PLAYER_35`）；切回原房間時正確取回仍有效的 retained 牌。
- **主線全流程**（同一個瀏覽器 session 連續執行，全程 0 console error）：主持人發牌 → 報到（`PLAYER_01` 民兵、7/7 體力、天賦「強健」、`equipment` 四個欄位齊全）→ 探索 ×6 → 行商開店 → 四個殘碑依真實答案全部解出（`puzzlesSolved` 四項皆 true）→ 陣眼錯真言被拒（`⚠️ 真言有誤`，未誤判勝負）→ 掃回陣眼輸入破陣真言 → `🏆 長生陣破・天地清明！`。
- **管理員與列印**：總控台開啟、四個分頁（`roles`/`monitor`/`solo`/`tools`）切換、全介面自檢（35 個按鈕 / 45 個處理器 / **0 個未綁定**）、40 張玩家背號 QR 與 7 張站點 QR 皆完成渲染。
- **靜態檢查**：`ALL CHECKS PASSED`（13 檔語法 / 12 模組 / 53 個 id 引用 / 12 個 QR 令牌）；`node tools/check-imports.mjs` 通過；`esbuild --bundle` 能完整解析整棵依賴樹（含 `game.js ↔ sync.js` 的循環匯入）。
- **負向測試**：對 `sync.js` 注入多餘 `}` → `check_all.py` 正確 FAILED；對 `check_modules.py` 移除 `let playerSyncDebounceTimer` → 正確被抓出。

### 已知限制（現狀事實）

- 使用**公開測試代理**（`broker.emqx.io`）。它不需要註冊，但也**沒有隱私保證**：任何知道主題規則的人都能訂閱同一個房間。主題含 `kunlun-maze/v1` 前綴，對派對用途可接受；正式比賽請自架 broker（換 `BROKERS` 常數即可）。
- 房間局號是唯一的隔離手段。兩場同時開、且用了同一個局號（例如都用預設 `KL2026`），會互相看到對方的牌。**每場請用不同局號。**
- 管理員密碼、破陣真言、測試解鎖碼仍寫在前端（當時集中於 `APP/src/secrets.js`），DevTools 可見（防君子不防小人）。
- 相機 `getUserMedia` 需 HTTPS 或 localhost；GitHub Pages 自帶 HTTPS，已滿足。
- 無 Service Worker／離線快取。場地 Wi-Fi 不穩時，建議全部裝置先載入完成再開場。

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

- 管理員密碼與破陣真言寫在前端。
- 未附 Firebase 設定，故預設為 `local` 模式，僅支援同一台電腦的多分頁同步，**不支援 40 人跨手機**。
- 相機 `getUserMedia` 需要 HTTPS 或 localhost。

// 版本號單一來源。發版時只需改這裡 + package.json + CHANGELOG.md。
// 規則：V主.次.修 —— 主 = 玩法不相容的改版；次 = 新增功能；修 = 修錯。

export const APP_VERSION = 'V1.5.1';
export const APP_VERSION_NAME = '全檢修復版';
export const APP_VERSION_DATE = '2026-12-16';

export const APP_VERSION_NOTE =
  '修復 V1.5.0 實機測試報告 13 項 Bug 與 5 項靜態問題：單人測試切角、RESET 返大廳、' +
  '皇帝虎符目標欄、防窺易容完整遮罩、局終行動鎖定、跨房／開新局完整重置、候陣目標過濾與施毒確認、' +
  '行囊回收估價對齊、未發牌必填姓名、固定背號檢核、9 站點與提示海報標題、行動版 RWD、' +
  'MQTT 空訊息清座、快照補全 roomMeta、轉職道具清理、換密碼腳本隔離與 MinGit SHA-256 校驗。';

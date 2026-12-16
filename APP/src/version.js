// 版本號單一來源。發版時只需改這裡 + package.json + CHANGELOG.md。
// 規則：V主.次.修 —— 主 = 玩法不相容的改版；次 = 新增功能；修 = 修錯。

export const APP_VERSION = 'V1.5.2';
export const APP_VERSION_NAME = '全檢深修版';
export const APP_VERSION_DATE = '2026-12-16';

export const APP_VERSION_NOTE =
  '修復 V1.5.1 實機與靜態核實之 19 項 Bug 及 2 項部分確認缺陷：皇帝掃碼虎符徵召、太醫留空自療、' +
  '跨玩家行囊保留神兵屬性、龍影假面防無限回血、四象破碑進度同步與 retained 保留底牌、' +
  '同職重發牌重置、單調遞增遠端事件去重與原子傷害補丁、夜啼鳥與施毒遇護體金鐘消耗與阻擋、' +
  'HTML/XSS 跳脫、防窺空槽與討伐戰力遮罩、局終單人測試重置、局終不覆蓋勝利彈窗、' +
  '候陣返大廳與 MQTT RESET 清理、總控台人數與歸零同步、QR 令牌去重、掃碼報到必填姓名、' +
  '禁止皇帝自徵與倒地贈送、冷卻倒數即時更新與 disabled 按鈕樣式、房號過濾與行動版彈窗排版、相片等比例縮放。';

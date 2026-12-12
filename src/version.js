// 版本號單一來源。發版時只需改這裡 + package.json + CHANGELOG.md。
// 規則：V主.次.修 —— 主 = 玩法不相容的改版；次 = 新增功能；修 = 修錯。

export const APP_VERSION = 'V1.1.0';
export const APP_VERSION_NAME = 'MQTT 權威發牌版';
export const APP_VERSION_DATE = '2026-12-12';

export const APP_VERSION_NOTE =
  '傳輸層改為 MQTT over WebSocket，分角改由主持人線上權威發牌並以戳記收斂全場；' +
  '同步代理殘留的舊房間資料會依保存期限自動作廢。';

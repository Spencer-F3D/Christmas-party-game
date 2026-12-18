// 版本號單一來源。發版時只需改這裡 + package.json + CHANGELOG.md。
// 規則：V主.次.修 —— 主 = 玩法不相容的改版；次 = 新增功能；修 = 修錯。

export const APP_VERSION = 'V1.5.9';
export const APP_VERSION_NAME = '會話重連與寬限強化版';
export const APP_VERSION_DATE = '2026-12-18';

export const APP_VERSION_NOTE =
  '新增分頁獨立 sessionStorage 固定 playerId／reconnectToken 與 URL ?room= 參數記憶；頁面重整時自動發送 REJOIN_ROOM 跳過大廳還原完整對局；新增 25 秒斷線寬限期避免刷新被誤踢與防搶位；九轉回春丹價格提高 20（18G → 38G）。';

// 版本號單一來源。發版時只需改這裡 + package.json + CHANGELOG.md。
// 規則：V主.次.修 —— 主 = 玩法不相容的改版；次 = 新增功能；修 = 修錯。

export const APP_VERSION = 'V1.0.0';
export const APP_VERSION_NAME = '首發修復版';
export const APP_VERSION_DATE = '2026-12-12';

export const APP_VERSION_NOTE =
  '修復報到後 Object.values(equipment) 崩潰、補回裝備與行囊初始化，並驗證 QR 編碼符合 ISO/IEC 18004。';

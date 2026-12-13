// 版本號單一來源。發版時只需改這裡 + package.json + CHANGELOG.md。
// 規則：V主.次.修 —— 主 = 玩法不相容的改版；次 = 新增功能；修 = 修錯。

export const APP_VERSION = 'V1.3.2';
export const APP_VERSION_NAME = '隔離頻道版';
export const APP_VERSION_DATE = '2026-12-13';

export const APP_VERSION_NOTE =
  '通訊頻道升級為 v2，與舊版頁面完全隔離：已開著的舊分頁不再污染新局的配額表，' +
  '未關的舊頁面會自動變成旁觀者（自言自語），不必逐一關閉。';

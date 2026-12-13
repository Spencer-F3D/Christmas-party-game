// 版本號單一來源。發版時只需改這裡 + package.json + CHANGELOG.md。
// 規則：V主.次.修 —— 主 = 玩法不相容的改版；次 = 新增功能；修 = 修錯。

export const APP_VERSION = 'V1.2.1';
export const APP_VERSION_NAME = '自檢誤報修復版';
export const APP_VERSION_DATE = '2026-12-13';

export const APP_VERSION_NOTE =
  '修掉管理員自檢誤報「討伐異獸」未綁定的問題：data-action 清單改為 src/actions.js 單一來源，' +
  '新增 check_actions.py 對照 main.js 派發鏈，一邊改了另一邊沒跟上會直接讓檢查失敗。';
// 部署測試戳記 1797146252
// 部署測試戳記 1797146262
// 部署測試戳記 1797146268

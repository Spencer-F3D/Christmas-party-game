// 版本號單一來源。發版時只需改這裡 + package.json + CHANGELOG.md。
// 規則：V主.次.修 —— 主 = 玩法不相容的改版；次 = 新增功能；修 = 修錯。

export const APP_VERSION = 'V1.3.3';
export const APP_VERSION_NAME = '暢掃無礙版';
export const APP_VERSION_DATE = '2026-12-13';

export const APP_VERSION_NOTE =
  '修復手機按「開啟相機」報「操作發生異常」：主分發器缺 openScannerModal import；' +
  '開相機加 8 秒逾時保護，權限彈窗被吞時不再卡死，會引導改用拍照或手動輸入。';

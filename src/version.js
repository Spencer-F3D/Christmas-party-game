// 版本號單一來源。發版時只需改這裡 + package.json + CHANGELOG.md。
// 規則：V主.次.修 —— 主 = 玩法不相容的改版；次 = 新增功能；修 = 修錯。

export const APP_VERSION = 'V1.1.1';
export const APP_VERSION_NAME = '後進場補狀態修復版';
export const APP_VERSION_DATE = '2026-12-13';

export const APP_VERSION_NOTE =
  '修復「換一支手機就看不到牌」：EMQX 代理不投遞 retained 訊息，' +
  '導致後進場者永遠拿不到現狀。改以 HiveMQ 優先，並補上請求／回應握手作為保底。';

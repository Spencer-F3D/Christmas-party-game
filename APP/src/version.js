// 版本號單一來源。發版時只需改這裡 + package.json + CHANGELOG.md。
// 規則：V主.次.修 —— 主 = 玩法不相容的改版；次 = 新增功能；修 = 修錯。

export const APP_VERSION = 'V1.3.5';
export const APP_VERSION_NAME = '候陣無漏版';
export const APP_VERSION_DATE = '2026-12-13';

export const APP_VERSION_NOTE =
  '修復「候陣營地被繞過」競態：MQTT 房間探測未完成時報到不再被當成離線局直接發種子牌，' +
  '一律先進候陣營地等主持人發牌；換房時探測重新掛起，不沿用舊房結論。';

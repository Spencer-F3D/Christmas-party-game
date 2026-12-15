// 版本號單一來源。發版時只需改這裡 + package.json + CHANGELOG.md。
// 規則：V主.次.修 —— 主 = 玩法不相容的改版；次 = 新增功能；修 = 修錯。

export const APP_VERSION = 'V1.4.2';
export const APP_VERSION_NAME = '回歸修復版';
export const APP_VERSION_DATE = '2026-12-15';

export const APP_VERSION_NOTE =
  '納入 V1.4.1（程式碼審查 22 項修復：邪教／忠良勝負判定、龍影假面與傷害公式對齊、' +
  '部署與換密碼腳本安全）及 V1.4.2 回歸修復：發牌與換房重置舊局勝負狀態（roundFresh 門檻），' +
  '並統一倒地結算（settlePlayerKnockout），確保負面狀態致死亦觸發勝利判定。';

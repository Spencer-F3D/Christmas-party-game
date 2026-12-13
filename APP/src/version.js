// 版本號單一來源。發版時只需改這裡 + package.json + CHANGELOG.md。
// 規則：V主.次.修 —— 主 = 玩法不相容的改版；次 = 新增功能；修 = 修錯。

export const APP_VERSION = 'V1.4.0';
export const APP_VERSION_NAME = '同步歸正版';
export const APP_VERSION_DATE = '2026-12-14';

export const APP_VERSION_NOTE =
  '修復遠端結算被心跳回滾的系統性競態：跨裝置的傷害／偷金／偷物／下毒／贈銀結果' +
  '現在會被守方裝置採納進本地狀態並立即重發，不再於 20 秒內被心跳覆蓋回去。' +
  '另修復掃碼技能漏結算、忠魂護駕跨裝置失效、主持人 RESET 自動復活、' +
  '夜鶯偷物變複製、千機魔匠埋設入口等項目。';

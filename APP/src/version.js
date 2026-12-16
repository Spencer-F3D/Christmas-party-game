// 版本號單一來源。發版時只需改這裡 + package.json + CHANGELOG.md。
// 規則：V主.次.修 —— 主 = 玩法不相容的改版；次 = 新增功能；修 = 修錯。

export const APP_VERSION = 'V1.5.3';
export const APP_VERSION_NAME = '實戰加固版';
export const APP_VERSION_DATE = '2026-12-16';

export const APP_VERSION_NOTE =
  '修復 V1.5.2（bug_addV2）實測 13 項 Bug 與 N-03：夜啼鳥偷 qty=1 物品防複製、' +
  '禁止倒地返回大廳自復活並支援同人重整還原、修正辯才行商 8 折套利、' +
  '補齊防窺易容技能與狀態遮罩、依金鐘／護駕實際結果回饋攻擊者與陷阱、' +
  '禁止倒地千機魔匠埋陷阱、對局中調整人數不重算假牌／不清空破陣進度、' +
  '驗證背號範圍與底牌防止超額／假席民兵、單人測試完全隔離不污染正式局、' +
  'roomMeta 引入 LWW tombstone 防止併發陷阱復活、滿血／無毒服藥不消耗、統一靈草 12G 描述。';

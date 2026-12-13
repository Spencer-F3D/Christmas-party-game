// 遊戲靜態資料：14 職業完整數值、場地站點、四象考題、異獸階級、行商目錄、合法 QR 令牌。
//
// 數值來源：B 版《40人實境互動網頁遊戲App》的 14 職業平衡表
// （90s / 120s / 150s / 180s 四段冷卻）。A 版骨架原本只有 13 個職業且
// 沒有攻擊/防禦/冷卻欄位，合併時一律以這份為單一數值來源。

export const ROLES = {
  ROLE_EMPEROR: {
    id: 'ROLE_EMPEROR', name: '皇帝', icon: '👑', faction: 'good',
    maxHp: 10, baseAtk: 2, baseDef: 2,
    skillName: '天子詔令', cooldownSec: 180, maxUses: 2,
    targetType: 'special',
    passive: '忠臣核心領袖（10血/2攻/2防）。專屬技能【天子詔令】（冷卻180s，每局限2次）：可選「虎符徵召」與忠臣同回2血並淨化異常（探到逆黨無效並發出威懾密報），或「天威震懾」開啟180s護體金鐘免疫下一次攻擊／偷竊並揭露襲擊者背號。'
  },
  ROLE_XUANJIA: {
    id: 'ROLE_XUANJIA', name: '玄甲軍', icon: '⚔️', faction: 'good',
    maxHp: 7, baseAtk: 2, baseDef: 2,
    skillName: '忠魂護駕', cooldownSec: 180,
    targetType: 'target',
    passive: '忠臣禁衛（7血/2攻/2防）。自帶【龍影假面】（裝備後血量 +3 達 10/10 冒充皇帝，但承傷 ×2 且被欽天監偵查時顯示「疑似龍氣」）。專屬技能【忠魂護駕】（冷卻180s）：掃描或指定同伴建立 300s 護衛連結，代為承受下一次攻擊或陷阱傷害。'
  },
  ROLE_DOCTOR: {
    id: 'ROLE_DOCTOR', name: '太醫', icon: '🩺', faction: 'good',
    maxHp: 7, baseAtk: 1, baseDef: 2,
    skillName: '回春妙手', cooldownSec: 90,
    targetType: 'ally_or_self',
    passive: '忠臣醫官（7血/1攻/2防）。主動技能【回春妙手】（冷卻90s）：為己方或指定同伴恢復 2 點體力並解除【裂傷】或【普通中毒】。'
  },
  ROLE_DIVINER: {
    id: 'ROLE_DIVINER', name: '欽天監', icon: '🔭', faction: 'good',
    maxHp: 6, baseAtk: 1, baseDef: 1,
    skillName: '星象推演', cooldownSec: 90,
    targetType: 'target',
    passive: '忠臣星官（6血/1攻/1防）。主動技能【星象推演】（冷卻90s）：觀測目標氣息；裝備【龍影假面】的玄甲軍會顯示「疑似龍氣」掩護真帝。'
  },
  ROLE_WARDEN: {
    id: 'ROLE_WARDEN', name: '巡城尉', icon: '🛡️', faction: 'good',
    maxHp: 7, baseAtk: 2, baseDef: 2,
    skillName: '鐵鎖緝拿', cooldownSec: 120,
    targetType: 'target',
    passive: '忠臣執法（7血/2攻/2防）。主動技能【鐵鎖緝拿】（冷卻120s）：鎖定目標施加【心神不寧】震懾並造成 1 點壓制傷害。'
  },
  ROLE_HERBALIST: {
    id: 'ROLE_HERBALIST', name: '百草先生', icon: '🌿', faction: 'good',
    maxHp: 7, baseAtk: 1, baseDef: 1,
    skillName: '神農賜福', cooldownSec: 150,
    targetType: 'self',
    passive: '忠臣藥師（7血/1攻/1防）。主動技能【神農賜福】（冷卻150s）：採集雙倍靈草並回血 1 點。【專屬權限】開放丹爐煉製靈藥。'
  },
  ROLE_SHADOW_GUARD: {
    id: 'ROLE_SHADOW_GUARD', name: '影衛', icon: '🥷', faction: 'good',
    maxHp: 7, baseAtk: 3, baseDef: 1,
    skillName: '暗影潛行', cooldownSec: 90,
    targetType: 'target',
    passive: '忠臣陣營（7血/3攻/1防）。主動技能【暗影潛行】（冷卻90s）：潛伏刺探目標動向並發動暗影反制。'
  },
  ROLE_MILITIA: {
    id: 'ROLE_MILITIA', name: '民兵', icon: '🪖', faction: 'good',
    maxHp: 6, baseAtk: 2, baseDef: 1,
    skillName: '不屈戰意', cooldownSec: 120,
    targetType: 'self',
    passive: '忠臣義勇（6血/2攻/1防）。開局覺醒【腳力／採藥／辯才／強健】天賦之一；主動技能【不屈戰意】（冷卻120s）：振奮氣血回復 1 點體力；【強健】天賦每隔一次免除負面狀態發作。'
  },
  ROLE_FANGSHI: {
    id: 'ROLE_FANGSHI', name: '方士', icon: '🔮', faction: 'evil',
    maxHp: 8, baseAtk: 2, baseDef: 2,
    skillName: '邪陣獻祭', cooldownSec: 150,
    targetType: 'target',
    passive: '逆黨術士（8血/2攻/2防）。開局持有【崑崙陣眼核心】！可遮蔽欽天監觀星；主動技能【邪陣獻祭】（冷卻150s）：施咒令目標陷入【心神不寧】並損血。'
  },
  ROLE_ASSASSIN: {
    id: 'ROLE_ASSASSIN', name: '刺客', icon: '🗡️', faction: 'evil',
    maxHp: 6, baseAtk: 4, baseDef: 1,
    skillName: '致命一擊', cooldownSec: 180,
    targetType: 'target',
    passive: '逆黨殺手（6血/4攻/1防），全場最高基礎攻擊力。主動技能【致命一擊】（冷卻180s）：發動高爆發暗殺狙擊目標。'
  },
  ROLE_POISON_LORD: {
    id: 'ROLE_POISON_LORD', name: '五毒教主', icon: '🦂', faction: 'evil',
    maxHp: 7, baseAtk: 2, baseDef: 1,
    skillName: '萬蠱蝕心', cooldownSec: 150,
    targetType: 'target',
    passive: '逆黨毒師（7血/2攻/1防）。主動技能【萬蠱蝕心】（冷卻150s）：對目標種下蠱毒。【專屬權限】開放丹爐煉製奇毒。'
  },
  ROLE_HIDDEN_WOLF: {
    id: 'ROLE_HIDDEN_WOLF', name: '隱狼', icon: '🐺', faction: 'evil',
    maxHp: 8, baseAtk: 3, baseDef: 2,
    skillName: '孤狼嗜血', cooldownSec: 180,
    targetType: 'target',
    passive: '逆黨陣營・偽裝忠臣尋找皇帝（8血/3攻/2防）。可遮蔽欽天監探查；主動技能【孤狼嗜血】（冷卻180s）：猛襲目標並吸取 1 點體力。'
  },
  ROLE_NIGHTINGALE: {
    id: 'ROLE_NIGHTINGALE', name: '夜啼鳥', icon: '🐦‍⬛', faction: 'evil',
    maxHp: 7, baseAtk: 3, baseDef: 1,
    skillName: '夜啼竊影', cooldownSec: 120,
    targetType: 'target',
    passive: '逆黨竊賊（7血/3攻/1防）。主動技能【夜啼竊影】（冷卻120s）：掃描其他玩家 QR Code 或指定目標時，隨機盜取 1 件可交易物品或 12～22 G 銀兩。'
  },
  ROLE_TRAPSMITH: {
    id: 'ROLE_TRAPSMITH', name: '千機魔匠', icon: '⚙️', faction: 'evil',
    maxHp: 7, baseAtk: 2, baseDef: 2,
    skillName: '天羅地網', cooldownSec: 90,
    targetType: 'special',
    passive: '逆黨陷阱師（7血/2攻/2防）。主動技能【天羅地網】（冷卻90s）：掃描場地 QR Code 時可在該站點埋設機關陷阱，其他非逆黨玩家掃描該場地將觸發並承受 2 點陷阱傷害。'
  }
}

// 發牌與總控台一律照這個順序走，確保每一版的職業清單都是同一套。
export const ROLE_ORDER = [
  'ROLE_EMPEROR', 'ROLE_XUANJIA', 'ROLE_DOCTOR', 'ROLE_DIVINER',
  'ROLE_WARDEN', 'ROLE_HERBALIST', 'ROLE_SHADOW_GUARD', 'ROLE_MILITIA',
  'ROLE_FANGSHI', 'ROLE_ASSASSIN', 'ROLE_POISON_LORD', 'ROLE_HIDDEN_WOLF',
  'ROLE_NIGHTINGALE', 'ROLE_TRAPSMITH'
];

export const MILITIA_TALENTS = [
  '腳力（秘境探索冷卻縮短至 20 秒）',
  '採藥（採集靈草獲得雙倍數量）',
  '辯才（迷陣行商購物享 85 折優惠）',
  '強健（初始體力上限 +1，且每隔一次免除負面狀態發作）'
];

export const SITE_STATIONS = [
  { code: 'KUNLUN_EXPLORE', name: '崑崙秘境探索點', sub: '採集靈草毒蟲・搜尋古墓銀兩・遭遇異獸（冷卻30秒）' },
  { code: 'KUNLUN_MERCHANT', name: '迷陣行商據點', sub: '買賣丹藥兵器護甲・裝備道具 70% 回收' },
  { code: 'KUNLUN_BEAST', name: '異獸巢穴・討伐祭場', sub: '討伐青銅機關傀／赤炎山魈／崑崙窮奇，賺取賞銀與稀有掉落（冷卻90秒）' },
  { code: 'KUNLUN_PUZZLE_1', name: '東方青龍殘碑', sub: '甲木方位・河圖數理古陣考題' },
  { code: 'KUNLUN_PUZZLE_2', name: '南方朱雀殘碑', sub: '丙火方位・周易重卦古陣考題' },
  { code: 'KUNLUN_PUZZLE_3', name: '西方白虎殘碑', sub: '庚金方位・干支序數古陣考題' },
  { code: 'KUNLUN_PUZZLE_4', name: '北方玄武殘碑', sub: '壬水方位・天干五合古陣考題' },
  { code: 'KUNLUN_ALTAR', name: '八門長生陣・陣眼祭壇', sub: '集齊四象殘碑＋崑崙陣眼核心・輸入 6 位五行真言破陣' }
];

// 討伐異獸：愈高階賞銀愈多，但需求戰力（攻＋防）也愈高。
// 戰力不足硬打會反被咬傷；血月決戰期間異獸受月華催動而狂暴，
// 反擊傷害額外 +2（見 game.js huntBeast）——這是「血月」期間的主要風險來源。
export const BEAST_TIERS = {
  low: {
    key: 'low', name: '低階・青銅機關傀', icon: '🗿', recPower: 3,
    baseAtk: 2, rewardGold: 22, dropHerb: 2, dropVenom: 0, dropRelic: 0,
    failDamage: 1,
    desc: '青銅銅甲、動作遲緩。戰力 3 以上可穩勝，適合剛開局的民兵。'
  },
  mid: {
    key: 'mid', name: '中階・赤炎山魈', icon: '🐒', recPower: 5,
    baseAtk: 3, rewardGold: 42, dropHerb: 0, dropVenom: 2, dropRelic: 0,
    failDamage: 2,
    desc: '赤炎纏身、爪利如刀。戰力 5 以上可勝，掉異域毒蟲。'
  },
  high: {
    key: 'high', name: '高階・崑崙窮奇', icon: '🐉', recPower: 7,
    baseAtk: 4, rewardGold: 75, dropHerb: 0, dropVenom: 0, dropRelic: 1,
    failDamage: 3,
    desc: '上古凶獸，戰力 7 以上方可一搏。掉【崑崙古玉】，可替代陣眼核心的線索。'
  }
};

export const BEAST_ORDER = ['low', 'mid', 'high'];

export const FOUR_SYMBOL_PUZZLES = {
  1: {
    name: '東方青龍殘碑',
    digit: '8',
    question: '【河圖數理考】《易・繫辭》云：「天一地二，天三地四，天五地六，天七地八，天九地十。」東方青龍屬木，天三生木，請問地「幾」成之？（請輸入阿拉伯數字）',
    answers: ['8'],
    hint: '天機提示：東方甲乙木，河圖口訣「天三生木，地八成之」。'
  },
  2: {
    name: '南方朱雀殘碑',
    digit: '既濟',
    question: '【周易重卦考】八門陣法講究水火交融。若「坎水」在上卦、「離火」在下卦，水火相交各得其正，此六十四卦之卦名為？（請輸入二字或四字卦名）',
    answers: ['既濟', '水火既濟'],
    hint: '天機提示：坎上離下為「水火既濟」卦（若離上坎下則為未濟）。'
  },
  3: {
    name: '西方白虎殘碑',
    digit: '16',
    question: '【干支序數考】十天干中「庚」位列第幾？十二地支中「申」位列第幾？請計算「庚」與「申」之序數總和！（請輸入阿拉伯數字）',
    answers: ['16'],
    hint: '天機提示：甲1乙2丙3丁4戊5己6「庚7」；子1丑2寅3卯4辰5巳6午7未8「申9」，7 + 9 = 16。'
  },
  4: {
    name: '北方玄武殘碑',
    digit: '3',
    question: '【天干五合考】十天干五合之中，「丁壬」合化為何行？該所化五行在河圖中之「生數」為何？（請輸入阿拉伯數字）',
    answers: ['3'],
    hint: '天機提示：丁壬合化木，而木在河圖中的生數為「3」（天三生木）。'
  }
}

export const SHOP_CATALOG = [
  { id: 'heal_pill', name: '九轉回春丹', category: 'consumable', price: 35, desc: '立即回復 2 點體力並解除【裂傷】。' },
  { id: 'antidote', name: '清心解毒丸', category: 'consumable', price: 40, desc: '解除【普通中毒】狀態。' },
  { id: 'super_antidote', name: '神農奇毒丹', category: 'consumable', price: 65, desc: '徹底清除【崑崙奇毒】與所有毒素。' },
  { id: 'bronze_sword', name: '青銅古劍', category: 'weapon', atk: 1, def: 0, price: 60, desc: '【武器】攻擊力 +1，破除妖邪護體。' },
  { id: 'xuantie_blade', name: '玄鐵重鋒刀', category: 'weapon', atk: 2, def: 0, price: 95, desc: '【武器】攻擊力 +2，重擊威懾全場。' },
  { id: 'iron_armor', name: '玄鐵鎖子甲', category: 'armor', atk: 0, def: 1, price: 65, desc: '【防具】防禦力 +1，減免陷阱與異獸傷害。' },
  { id: 'gold_mail', name: '金絲軟蝟甲', category: 'armor', atk: 0, def: 2, price: 100, desc: '【防具】防禦力 +2，貼身護心刀槍難入。' },
  { id: 'jade_talisman', name: '崑崙護心玉', category: 'trinket', atk: 0, def: 1, price: 70, desc: '【隨身道具】防禦力 +1，靈玉溫養經脈。' },
  { id: 'dragon_compass', name: '尋龍羅盤', category: 'trinket', atk: 1, def: 0, price: 75, desc: '【隨身道具】攻擊力 +1，指引秘境寶藏方位。' },
  {
    id: 'ITEM_DRAGON_MASK', name: '🐲 龍影假面', category: 'trinket', atk: 0, def: 0, price: 80,
    desc: '【隨身道具】戴上後血量上限 +3（玄甲軍可達 10/10 冒充皇帝），但受到的傷害 ×2，且被欽天監觀星時顯示「疑似龍氣」。高風險高報酬的偽裝。'
  }
]

export const VALID_QR_TOKENS = [
  ...SITE_STATIONS.map(s => s.code),
  ...ROLE_ORDER,
  ...Array.from({ length: 40 }, (_, i) => `PLAYER_${String(i + 1).padStart(2, '0')}`)
];

/** 人數預設配置。key 是「總人數」，值直接是 roleCounts。 */
export const ROLE_PRESETS = {
  6: {
    ROLE_EMPEROR: 1, ROLE_XUANJIA: 1, ROLE_DOCTOR: 1, ROLE_DIVINER: 0,
    ROLE_WARDEN: 0, ROLE_HERBALIST: 0, ROLE_SHADOW_GUARD: 0, ROLE_MILITIA: 2,
    ROLE_FANGSHI: 0, ROLE_ASSASSIN: 1, ROLE_POISON_LORD: 0, ROLE_HIDDEN_WOLF: 0,
    ROLE_NIGHTINGALE: 0, ROLE_TRAPSMITH: 0
  },
  10: {
    ROLE_EMPEROR: 1, ROLE_XUANJIA: 1, ROLE_DOCTOR: 1, ROLE_DIVINER: 1,
    ROLE_WARDEN: 1, ROLE_HERBALIST: 0, ROLE_SHADOW_GUARD: 0, ROLE_MILITIA: 3,
    ROLE_FANGSHI: 0, ROLE_ASSASSIN: 1, ROLE_POISON_LORD: 0, ROLE_HIDDEN_WOLF: 1,
    ROLE_NIGHTINGALE: 0, ROLE_TRAPSMITH: 0
  },
  20: {
    ROLE_EMPEROR: 1, ROLE_XUANJIA: 2, ROLE_DOCTOR: 1, ROLE_DIVINER: 1,
    ROLE_WARDEN: 1, ROLE_HERBALIST: 1, ROLE_SHADOW_GUARD: 1, ROLE_MILITIA: 5,
    ROLE_FANGSHI: 1, ROLE_ASSASSIN: 2, ROLE_POISON_LORD: 1, ROLE_HIDDEN_WOLF: 1,
    ROLE_NIGHTINGALE: 1, ROLE_TRAPSMITH: 1
  },
  30: {
    ROLE_EMPEROR: 1, ROLE_XUANJIA: 2, ROLE_DOCTOR: 2, ROLE_DIVINER: 1,
    ROLE_WARDEN: 1, ROLE_HERBALIST: 2, ROLE_SHADOW_GUARD: 1, ROLE_MILITIA: 11,
    ROLE_FANGSHI: 1, ROLE_ASSASSIN: 2, ROLE_POISON_LORD: 2, ROLE_HIDDEN_WOLF: 1,
    ROLE_NIGHTINGALE: 2, ROLE_TRAPSMITH: 1
  },
  40: {
    ROLE_EMPEROR: 1, ROLE_XUANJIA: 3, ROLE_DOCTOR: 2, ROLE_DIVINER: 2,
    ROLE_WARDEN: 2, ROLE_HERBALIST: 2, ROLE_SHADOW_GUARD: 2, ROLE_MILITIA: 15,
    ROLE_FANGSHI: 1, ROLE_ASSASSIN: 3, ROLE_POISON_LORD: 2, ROLE_HIDDEN_WOLF: 2,
    ROLE_NIGHTINGALE: 1, ROLE_TRAPSMITH: 2
  }
};

export const MIN_PLAYERS = 6;
export const MAX_PLAYERS = 40;

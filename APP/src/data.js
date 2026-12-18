// 遊戲靜態資料：14 職業完整數值、場地站點、四象考題、異獸階級、行商目錄、合法 QR 令牌。
//
// 數值來源：B 版《40人實境互動網頁遊戲App》的 14 職業平衡表
// （90s / 120s / 150s / 180s 四段冷卻）。A 版骨架原本只有 13 個職業且
// 沒有攻擊/防禦/冷卻欄位，合併時一律以這份為單一數值來源。

export const ROLES = {
  ROLE_EMPEROR: {
    id: 'ROLE_EMPEROR', name: '皇帝', icon: '👑', faction: 'good',
    maxHp: 20, baseAtk: 2, baseDef: 2,
    skillName: '天子詔令', cooldownSec: 180, maxUses: 2,
    targetType: 'special',
    passive: '忠臣核心領袖（20血/2攻/2防）。專屬技能【天子詔令】（冷卻180s，每局限2次）：可選「虎符徵召」與忠臣同回2血並淨化異常（探到逆黨無效並發出威懾密報），或「天威震懾」開啟180s護體金鐘免疫下一次攻擊／偷竊並揭露襲擊者背號。'
  },
  ROLE_XUANJIA: {
    id: 'ROLE_XUANJIA', name: '玄甲軍', icon: '⚔️', faction: 'good',
    maxHp: 7, baseAtk: 2, baseDef: 2,
    skillName: '忠魂護駕', cooldownSec: 180,
    targetType: 'target',
    passive: '忠臣禁衛（7血/2攻/2防）。自帶【龍影假面】（裝備後血量 +3 達 10/10 冒充皇帝，但承傷 ×2 且被欽天監偵查時顯示「疑似龍氣」）。專屬技能【忠魂護駕】（冷卻180s）：掃描同伴 QR Code 建立 300s 護衛連結，代為承受下一次攻擊或陷阱傷害。'
  },
  ROLE_DOCTOR: {
    id: 'ROLE_DOCTOR', name: '太醫', icon: '🩺', faction: 'good',
    maxHp: 7, baseAtk: 1, baseDef: 2,
    skillName: '回春妙手', cooldownSec: 90,
    targetType: 'ally_or_self',
    passive: '忠臣醫官（7血/1攻/2防）。主動技能【回春妙手】（冷卻90s）：為己方或掃描到的同伴恢復 2 點體力並解除【裂傷】或【普通中毒】。'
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
    passive: '忠臣義勇（6血/2攻/1防）。開局覺醒【強身／辯才／礦工／菜農】天賦之一；主動技能【不屈戰意】（冷卻120s）：振奮氣血回復 1 點體力。'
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
    passive: '逆黨竊賊（7血/3攻/1防）。主動技能【夜啼竊影】（冷卻120s）：掃描其他玩家 QR Code 時，隨機盜取 1 件可交易物品或 12～22 G 銀兩。'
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
  { id: 'TALENT_STRONG', name: '💪 強身', short: '強身（血量+2 / 毒傷延緩）', desc: '開局最大與當前血量同步 +2（達 8/8），且負面狀態持續傷害發作間隔延長一倍。' },
  { id: 'TALENT_ELOQUENT', name: '🗣️ 辯才', short: '辯才（購物8折 / 出售80%）', desc: '進入迷陣行商購買商品享有 8 折優惠，出售物品回收價提升至 80%（不超過買價）。' },
  { id: 'TALENT_MINER', name: '⛏️ 礦工', short: '礦工（探索與討伐銀兩 +50%）', desc: '探索秘境或討伐異獸獲得銀兩時，額外獲得 +50% 銀兩加成。' },
  { id: 'TALENT_FARMER', name: '🌿 菜農', short: '菜農（採集靈草 ×2）', desc: '採集或討伐獲得崑崙靈草時，獲得數量變為雙倍（×2）。' }
];

export const DRAGON_MASK_ITEM = {
  id: 'ITEM_DRAGON_MASK',
  name: '🎭 龍影假面',
  category: 'trinket',
  exclusiveRole: 'ROLE_XUANJIA',
  untradeable: true,
  atk: 0,
  def: 0,
  price: 0,
  qty: 1,
  desc: '玄甲軍專屬秘寶。裝備後最大與當前血量同步 +3（達 10/10 冒充皇帝，被偵查時顯示「疑似龍氣」），代價為承受的任何傷害 ×2。僅限玄甲軍裝備，不可出售或贈與。'
};

export const SITE_STATIONS = [
  { code: 'SITE_ALTAR', name: '崑崙八門總祭壇', sub: '集齊四象殘碑＋崑崙陣眼核心・輸入 6 位五行真言破陣' },
  { code: 'SITE_STELE_1', name: '東方青龍殘碑', sub: '掃碼解鎖青龍碑謎題・拓印第一位秘數' },
  { code: 'SITE_STELE_2', name: '西方白虎殘碑', sub: '掃碼解鎖白虎碑謎題・拓印第二位秘數' },
  { code: 'SITE_STELE_3', name: '南方朱雀殘碑', sub: '掃碼解鎖朱雀碑謎題・拓印第三位秘數' },
  { code: 'SITE_STELE_4', name: '北方玄武殘碑', sub: '掃碼解鎖玄武碑謎題・拓印第四位秘數' },
  { code: 'SITE_MERCHANT', name: '迷陣黑市行商驛站', sub: '掃碼接頭黑市行商・買賣神兵丹藥（裝備道具 70% 回收）' },
  { code: 'SITE_HERB_VALLEY', name: '百草神農秘谷', sub: '採集崑崙靈草與異域毒蟲・搜尋秘境銀兩（冷卻3分鐘）' },
  { code: 'KUNLUN_EXPLORE', name: '崑崙秘境探索點', sub: '隨機採集靈草／毒蟲／尋獲銀兩／遭遇異獸（冷卻30秒）' },
  { code: 'KUNLUN_BEAST', name: '異獸巢穴・討伐祭場', sub: '討伐玄甲青銅傀／赤炎狂暴山魈／太古崑崙窮奇（冷卻180秒）' }
];

export const HUNT_COOLDOWN_SEC = 180;

// 討伐異獸：採機率勝率公式與 180 秒冷卻；戰力不足硬打極易遭重創。
// 血月決戰期間異獸受月華催動而狂暴，反擊傷害額外 +2。
export const BEAST_TIERS = {
  low: {
    key: 'low', name: '低階・玄甲青銅傀', icon: '🗿', recPower: 5,
    baseAtk: 3, grazeDmg: 2, rewardGold: 26, dropHerb: 1, dropVenom: 0, dropRelic: 0,
    failDamage: 3,
    desc: '披掛厚重青銅甲的守衛機關獸（推薦戰力 5，猛擊 3 傷；苦戰勝出仍可能遭餘波震傷）。'
  },
  mid: {
    key: 'mid', name: '中階・赤炎狂暴山魈', icon: '🐒', recPower: 8,
    baseAtk: 4, grazeDmg: 3, rewardGold: 48, dropHerb: 0, dropVenom: 1, dropRelic: 0,
    failDamage: 4,
    desc: '盤踞丹房深處的烈焰兇獸（推薦戰力 8，烈焰撲擊 4 傷，攻高防厚極具威脅）。'
  },
  high: {
    key: 'high', name: '高階・太古崑崙窮奇', icon: '🐉', recPower: 11,
    baseAtk: 5, grazeDmg: 3, rewardGold: 85, dropHerb: 0, dropVenom: 0, dropRelic: 0, dropHealPill: 1,
    failDamage: 5,
    desc: '鎮守長生陣眼的上古兇獸（推薦戰力 11，毀滅爪擊 5 傷；勝出可奪得【九轉回春丹】）。'
  }
};

export const BEAST_ORDER = ['low', 'mid', 'high'];

export const FOUR_SYMBOL_PUZZLES = {
  1: {
    id: 'STELE_AZURE_DRAGON',
    siteCode: 'SITE_STELE_1',
    hintQrCode: 'HINT_STELE_1',
    name: '東方青龍碑',
    digit: '1',
    question: '「青龍鎮東方甲乙木，應河圖『天一生水、木得水而榮』之始數。若欲引東木靈脈入陣，當銘刻哪一古陣真訣？」',
    options: [
      { key: '1', label: '【壹】天一始生・甲乙東木之數（1）' },
      { key: '3', label: '【參】三才歸一・離火焚天之數（3）' },
      { key: '7', label: '【柒】七星逆轉・兌金肅殺之數（7）' },
      { key: '9', label: '【玖】九宮極陽・乾天亢龍之數（9）' }
    ],
    answers: ['1', '一', '壹'],
    hint: '📜【青龍碑文殘卷】：「東方甲乙木，春風先動枝；四象之中居左位，河圖天一水生木，非金亦非火，取萬物萌發之始數。」'
  },
  2: {
    id: 'STELE_WHITE_TIGER',
    siteCode: 'SITE_STELE_2',
    hintQrCode: 'HINT_STELE_2',
    name: '西方白虎碑',
    digit: '6',
    question: '「白虎鎮西方庚辛金，主肅殺兵戈。然『剛極易折、兌澤藏柔』，坤陰老策之數幾何方能斂鋒守陣？」',
    options: [
      { key: '2', label: '【貳】兩儀初分・太陰未成之數（2）' },
      { key: '6', label: '【陸】地六成之・坤陰老策之數（6）' },
      { key: '8', label: '【捌】八風不動・艮山止戈之數（8）' },
      { key: '9', label: '【玖】純陽至剛・蠻力硬撼之數（9）' }
    ],
    answers: ['6', '六', '陸'],
    hint: '📜【白虎碑文殘卷】：「秋金肅殺兌為澤，鋒芒畢露反易折；守陣之法貴在剛柔並濟，河圖『地六成之』，介於五與七之間。」'
  },
  3: {
    id: 'STELE_VERMILION_BIRD',
    siteCode: 'SITE_STELE_3',
    hintQrCode: 'HINT_STELE_3',
    name: '南方朱雀碑',
    digit: '8',
    question: '「朱雀鎮南方丙丁火，離明照夜。火借風勢而不滅，過旺則焚陣眼，須依先天八卦幾宮順勢導流？」',
    options: [
      { key: '4', label: '【肆】四象鎖靈・靜水熄焰之數（4）' },
      { key: '5', label: '【伍】五行居中・黃土封火之數（5）' },
      { key: '8', label: '【捌】先天八卦・順勢導流之數（8）' },
      { key: '0', label: '【零】歸墟寂滅・焚盡陣眼之數（0）' }
    ],
    answers: ['8', '八', '捌'],
    hint: '📜【朱雀碑文殘卷】：「離明照夜，火借風勢而不滅，過旺則焚陣眼；乾兌離震巽坎艮坤，依先天八卦全宮導流方為長生之道。」'
  },
  4: {
    id: 'STELE_BLACK_TORTOISE',
    siteCode: 'SITE_STELE_4',
    hintQrCode: 'HINT_STELE_4',
    name: '北方玄武碑',
    digit: '4',
    question: '「玄武鎮北方壬癸水，龜蛇相守、深藏不露。鎮守崑崙四方之神獸總數凡幾，方能以靜制動、藏鋒守拙？」',
    options: [
      { key: '2', label: '【貳】龜蛇二靈・孤陰不生之數（2）' },
      { key: '4', label: '【肆】四象神獸・藏鋒守拙之數（4）' },
      { key: '6', label: '【陸】六合奔湍・水勢氾濫之數（6）' },
      { key: '9', label: '【玖】九幽深淵・寒冰封脈之數（9）' }
    ],
    answers: ['4', '四', '肆'],
    hint: '📜【玄武碑文殘卷】：「北冥玄水深難測，靜水流深勝奔湍；青龍白虎朱雀玄武四象齊聚，破此碑者當以靜制動、藏鋒守拙。」'
  }
};

export const HINT_QR_LIST = [1, 2, 3, 4].map(idx => {
  const st = FOUR_SYMBOL_PUZZLES[idx];
  return {
    code: st.hintQrCode,
    idx,
    title: `提示碑文・${st.name}`,
    sub: `第 ${idx} 座殘碑線索碑文（掃碼解鎖提示）`,
    inscription: st.hint
  };
});

export const SHOP_CATALOG = [
  { id: 'heal_pill', name: '九轉回春丹', category: 'consumable', price: 18, desc: '【丹藥】立即回復 2 點體力並解除【裂傷】。' },
  { id: 'detox_pill', name: '清心解毒丸', category: 'consumable', price: 20, desc: '【丹藥】清除【普通中毒】與【崑崙奇毒】狀態。' },
  { id: 'iron_sword', name: '初階・青銅短劍', category: 'weapon', atk: 1, def: 0, price: 20, desc: '【初階武器】攻擊力 +1。' },
  { id: 'leather_armor', name: '初階・犀皮輕甲', category: 'armor', atk: 0, def: 1, price: 20, desc: '【初階防具】防禦力 +1。' },
  { id: 'xuantie_blade', name: '中階・玄鐵重鋒刀', category: 'weapon', atk: 2, def: 0, price: 42, desc: '【中階武器】攻擊力 +2。' },
  { id: 'gold_mail', name: '中階・金絲軟蝟甲', category: 'armor', atk: 0, def: 2, price: 45, desc: '【中階防具】防禦力 +2。' },
  { id: 'kunlun_halberd', name: '高階・崑崙破陣戟', category: 'weapon', atk: 3, def: 0, price: 75, desc: '【高階神兵】攻擊力 +3，削鐵如泥。' },
  { id: 'dragon_plate', name: '高階・玄武鎮岳鎧', category: 'armor', atk: 0, def: 3, hpBonus: 2, price: 78, desc: '【高階寶甲】防禦力 +3、血量上限 +2，穩如泰山。' },
  { id: 'jade_talisman', name: '崑崙護心玉', category: 'trinket', atk: 0, def: 1, price: 32, desc: '【隨身道具】防禦力 +1，溫養經脈。' },
  { id: 'dragon_compass', name: '尋龍羅盤', category: 'trinket', atk: 1, def: 0, price: 32, desc: '【隨身道具】攻擊力 +1，鎖定破綻。' }
];

export const LEGACY_SITE_ALIAS_MAP = {
  KUNLUN_MERCHANT: 'SITE_MERCHANT',
  KUNLUN_ALTAR: 'SITE_ALTAR',
  KUNLUN_PUZZLE_1: 'SITE_STELE_1',
  KUNLUN_PUZZLE_2: 'SITE_STELE_2',
  KUNLUN_PUZZLE_3: 'SITE_STELE_3',
  KUNLUN_PUZZLE_4: 'SITE_STELE_4'
};

export const LEGACY_SITE_CODES = [
  'KUNLUN_EXPLORE', 'KUNLUN_MERCHANT', 'KUNLUN_BEAST',
  'KUNLUN_PUZZLE_1', 'KUNLUN_PUZZLE_2', 'KUNLUN_PUZZLE_3', 'KUNLUN_PUZZLE_4',
  'KUNLUN_ALTAR'
];

export const VALID_QR_TOKENS = Array.from(new Set([
  ...SITE_STATIONS.map(s => s.code),
  ...HINT_QR_LIST.map(h => h.code),
  ...LEGACY_SITE_CODES,
  ...ROLE_ORDER,
  ...Array.from({ length: 40 }, (_, i) => `PLAYER_${String(i + 1).padStart(2, '0')}`)
]));

const EXTRA_ITEM_DEFS = {
  herb: { id: 'herb', name: '🌿 崑崙靈草', category: 'material', price: 12, desc: '煉藥材料（行商固定回收 12G）。' },
  venom: { id: 'venom', name: '🦂 異域毒蟲', category: 'material', price: 16, desc: '煉毒／解毒材料（行商固定回收 16G）。' },
  altar_core: { id: 'altar_core', name: '🔮 崑崙陣眼核心', category: 'key', price: 0, untradeable: true, desc: '破除八門長生陣不可或缺的核心法器！' },
  relic_jade: { id: 'relic_jade', name: '🟢 崑崙古玉', category: 'trinket', atk: 0, def: 1, price: 90, desc: '【隨身道具】擊殺方士掉落的上古玉髓，防禦力 +1。可與陣眼核心互相替代作為破陣線索。' },
  poison_vial: { id: 'poison_vial', name: '☠️ 五毒散', category: 'consumable', price: 24, desc: '劇毒藥粉，可對目標施毒（每次行動 -1 血）。' },
  super_poison_pill: { id: 'super_poison_pill', name: '🕷️ 劇毒蠱丸', category: 'consumable', price: 36, desc: '劇毒蠱丸，可對目標種下【崑崙奇毒】（每次行動 -2 血）。' },
  antidote: { id: 'antidote', name: '清心解毒丸', category: 'consumable', price: 20, desc: '【丹藥】解除【普通中毒】狀態。' }
};

export function lookupItemDef(id) {
  if (!id) return null;
  if (id === DRAGON_MASK_ITEM.id) return DRAGON_MASK_ITEM;
  return SHOP_CATALOG.find(i => i.id === id) || EXTRA_ITEM_DEFS[id] || null;
}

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

// 遊戲靜態資料：職業、場地站點、四象考題、行商目錄、合法 QR 令牌。

export const ROLES = {
  ROLE_EMPEROR: {
    id: 'ROLE_EMPEROR', name: '皇帝', icon: '👑', faction: 'good', maxHp: 16,
    skillName: '天子威儀',
    passive: '防窺固定顯示 6/6 血；受所有傷害加倍；存活至破陣即勝'
  },
  ROLE_XUANJIA: {
    id: 'ROLE_XUANJIA', name: '玄甲軍', icon: '⚔️', faction: 'good', maxHp: 6,
    skillName: '玄甲重斬',
    passive: '重甲免疫【裂傷】；可對目標發動重斬造成 1 點傷害'
  },
  ROLE_DOCTOR: {
    id: 'ROLE_DOCTOR', name: '太醫', icon: '🩺', faction: 'good', maxHp: 5,
    skillName: '回春銀針',
    passive: '治療目標回復 2 點體力並解除【裂傷】'
  },
  ROLE_DIVINER: {
    id: 'ROLE_DIVINER', name: '欽天監', icon: '🔮', faction: 'good', maxHp: 5,
    skillName: '觀星卜算',
    passive: '探測目標陣營氣息（隱狼與方士會顯示氣息平和）'
  },
  ROLE_HERBALIST: {
    id: 'ROLE_HERBALIST', name: '百草先生', icon: '🌿', faction: 'good', maxHp: 5,
    skillName: '神農煉丹',
    passive: '專屬煉丹權限：消耗 1 毒蟲＋1 靈草煉製【清心解毒丸】與【神農奇毒丹】'
  },
  ROLE_SHADOW_GUARD: {
    id: 'ROLE_SHADOW_GUARD', name: '影衛', icon: '🥷', faction: 'good', maxHp: 5,
    skillName: '暗影護駕',
    passive: '暗中護衛天子並干擾敵對玩家行動'
  },
  ROLE_MILITIA: {
    id: 'ROLE_MILITIA', name: '民兵', icon: '🛡️', faction: 'good', maxHp: 6,
    skillName: '鄉勇巡哨',
    passive: '開局覺醒【腳力(20s探索)/採藥(雙倍)/辯才(85折)/強健(+1血)】'
  },
  ROLE_FANGSHI: {
    id: 'ROLE_FANGSHI', name: '方士', icon: '☯️', faction: 'evil', maxHp: 6,
    skillName: '玄陰邪咒',
    passive: '開局持有【崑崙陣眼核心】！觀星顯示平和；可施咒造成 1 傷'
  },
  ROLE_ASSASSIN: {
    id: 'ROLE_ASSASSIN', name: '刺客', icon: '🗡️', faction: 'evil', maxHp: 5,
    skillName: '無影連刺',
    passive: '對目標造成 1 傷，連續刺殺同一目標額外 +1 傷'
  },
  ROLE_MECHANIC: {
    id: 'ROLE_MECHANIC', name: '千機魔匠', icon: '⚙️', faction: 'evil', maxHp: 5,
    skillName: '暴雨梨花針',
    passive: '暗器機關對目標造成 2 傷並附加【裂傷】'
  },
  ROLE_POISON_LORD: {
    id: 'ROLE_POISON_LORD', name: '五毒教主', icon: '🦂', faction: 'evil', maxHp: 5,
    skillName: '萬毒噬心',
    passive: '專屬製毒權限：消耗 1 毒蟲＋1 靈草煉製【五毒散】與【神農奇毒丹】'
  },
  ROLE_NIGHTINGALE: {
    id: 'ROLE_NIGHTINGALE', name: '夜鶯', icon: '🐦‍⬛', faction: 'evil', maxHp: 5,
    skillName: '妙手空空',
    passive: '竊取目標 25～40G 銀兩與隨機行囊物品'
  },
  ROLE_HIDDEN_WOLF: {
    id: 'ROLE_HIDDEN_WOLF', name: '隱狼', icon: '🐺', faction: 'evil', maxHp: 6,
    skillName: '攝魂迷霧',
    passive: '欽天監觀星顯示平和；可令目標陷入【心神不寧】'
  }
}

export const MILITIA_TALENTS = [
  '腳力（秘境探索冷卻縮短至 20 秒）',
  '採藥（採集靈草獲得雙倍數量）',
  '辯才（迷陣行商購物享 85 折優惠）',
  '強健（初始體力上限 +1）'
];

export const SITE_STATIONS = [
  { code: 'KUNLUN_EXPLORE', name: '崑崙秘境探索點', sub: '採集靈草毒蟲・搜尋古墓銀兩・遭遇異獸（冷卻30秒）' },
  { code: 'KUNLUN_MERCHANT', name: '迷陣行商據點', sub: '買賣丹藥兵器護甲・裝備道具 70% 回收' },
  { code: 'KUNLUN_PUZZLE_1', name: '東方青龍殘碑', sub: '甲木方位・河圖數理古陣考題' },
  { code: 'KUNLUN_PUZZLE_2', name: '南方朱雀殘碑', sub: '丙火方位・周易重卦古陣考題' },
  { code: 'KUNLUN_PUZZLE_3', name: '西方白虎殘碑', sub: '庚金方位・干支序數古陣考題' },
  { code: 'KUNLUN_PUZZLE_4', name: '北方玄武殘碑', sub: '壬水方位・天干五合古陣考題' },
  { code: 'KUNLUN_ALTAR', name: '八門長生陣・陣眼祭壇', sub: '集齊四象殘碑＋崑崙陣眼核心・輸入 6 位五行真言破陣' }
];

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
  { id: 'dragon_compass', name: '尋龍羅盤', category: 'trinket', atk: 1, def: 0, price: 75, desc: '【隨身道具】攻擊力 +1，指引秘境寶藏方位。' }
];

export const VALID_QR_TOKENS = [
  ...SITE_STATIONS.map(s => s.code),
  ...Object.keys(ROLES),
  ...Array.from({ length: 40 }, (_, i) => `PLAYER_${String(i + 1).padStart(2, '0')}`)
];

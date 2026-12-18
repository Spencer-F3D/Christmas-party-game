import { appState } from './state.js';
import { ALTAR_MANTRA } from './secrets.js';
import {
  ROLES, MILITIA_TALENTS, DRAGON_MASK_ITEM, FOUR_SYMBOL_PUZZLES,
  SHOP_CATALOG, BEAST_TIERS, BEAST_ORDER,
  HUNT_COOLDOWN_SEC, MIN_PLAYERS, MAX_PLAYERS, lookupItemDef
} from './data.js';
import { showToast, openModal, switchExclusiveView, escapeHtml } from './ui.js';
import {
  subscribeToRoom, schedulePlayerStateSync, publishAuthoritativeDeal,
  pushRoomMetaToSync, applyRemoteSeatPatch, damageRemoteSeat,
  isDealAuthoritative, applyRoomDocData, nextRemoteEventTs,
  clearWaitingSeatPresence
} from './sync.js';
import { dealSeats, militiaTalentFor } from './seeded.js';
import { getOrCreatePlayerIdentity, saveSessionSeat, clearSessionSeat, writeRoomToUrl } from './session.js';

// 核心玩法：報到分角、主畫面渲染、探索、行商、殘碑考題、煉藥、破陣，
// 以及 B 版移植過來的戰鬥結算（傷害／技能冷卻／護衛連結／陷阱／討伐異獸／負面狀態）。

// ── 職業統計與發牌 ─────────────────────────────────────────────

export function computeRoleStats(countsObj = appState.roleCounts) {
  let good = 0, evil = 0;
  Object.entries(countsObj).forEach(([roleId, val]) => {
    const n = Math.max(0, parseInt(val, 10) || 0);
    if (ROLES[roleId]?.faction === 'good') good += n;
    else evil += n;
  });
  return { good, evil, total: good + evil };
}

/** 依目前職業配置堆出牌堆（順序固定，洗牌交給呼叫端）。 */
function buildDeckFromCounts() {
  const deck = [];
  Object.keys(appState.roleCounts).sort().forEach(roleId => {
    const n = Math.max(0, parseInt(appState.roleCounts[roleId], 10) || 0);
    for (let i = 0; i < n; i++) deck.push(roleId);
  });
  return deck;
}

/**
 * 本機共識發牌（無主持人時的起手式）。
 *
 * 用「種子」而不是 Math.random：房間號 + 職業配置相同，任何裝置算出的
 * 背號→職業對照表就完全相同。所以就算同步伺服器連不上，全場手機
 * 仍然對得上牌，不會出現同一張背號牌在不同手機代表不同職業的死局。
 * 這份牌沒有戳記（stamp = 0），因此一旦線上出現主持人發的牌（stamp > 0），
 * 就會無條件被覆蓋——本機共識只是備援，不是權威。
 */
export function applyLocalFallbackDeal() {
  const total = computeRoleStats().total;
  if (total < MIN_PLAYERS) {
    appState.seatAssignments = {};
    appState.totalPlayers = Math.max(0, total);
    resetRoundState();
    populateSeatDropdown();
    return;
  }
  const seats = Math.min(MAX_PLAYERS, total);
  const { assignments } = dealSeats(appState.roomId, appState.roleCounts, 0, seats);
  appState.seatAssignments = assignments;
  appState.totalPlayers = seats;
  // V1.4.2：重算座位表＝開新局（問題 A）。
  resetRoundState();
  populateSeatDropdown();
}

/**
 * 主持人發牌：本機產生一份新牌，蓋上時間戳後發布到房間。
 * 全體裝置只採信「戳記更大」的那份，所以就算兩台主持人同時按，
 * 最後也會收斂到同一份（後按的那份）。
 */
export function hasTalent(p, talentId) {
  if (!p || !p.talent) return false;
  if (typeof p.talent === 'object') return p.talent.id === talentId;
  const legacyMap = {
    TALENT_STRONG: '強健',
    TALENT_ELOQUENT: '辯才',
    TALENT_MINER: '腳力',
    TALENT_FARMER: '採藥'
  };
  return String(p.talent).includes(legacyMap[talentId] || talentId);
}

export function talentLabel(p) {
  if (!p || !p.talent) return '';
  return typeof p.talent === 'object' ? (p.talent.short || p.talent.name) : String(p.talent);
}

export function dealRolesAuthoritative() {
  const stats = computeRoleStats();
  if (stats.total < MIN_PLAYERS || stats.total > MAX_PLAYERS) {
    showToast(`⚠️ 總人數需介於 ${MIN_PLAYERS} ～ ${MAX_PLAYERS} 人之間！`);
    return null;
  }

  const deck = buildDeckFromCounts();
  const count = Math.min(MAX_PLAYERS, deck.length);
  const assignments = {};
  const fixed = appState.fixedAssignments || {};

  // 先套用管理員預先指定的固定背號，並從牌池移除對應職業
  for (let i = 1; i <= count; i++) {
    const sc = `PLAYER_${String(i).padStart(2, '0')}`;
    const fixedRole = fixed[sc];
    if (fixedRole && ROLES[fixedRole]) {
      const idx = deck.indexOf(fixedRole);
      if (idx !== -1) {
        assignments[sc] = fixedRole;
        deck.splice(idx, 1);
      }
    }
  }

  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }

  let ptr = 0;
  for (let i = 1; i <= count; i++) {
    const sc = `PLAYER_${String(i).padStart(2, '0')}`;
    if (!assignments[sc]) {
      assignments[sc] = deck[ptr++];
    }
  }

  appState.seatAssignments = assignments;
  appState.totalPlayers = count;
  appState.announcement = '';
  applyRoomDocData({ announcement: '' });
  // V1.4.2：發牌＝開新局，清掉上一局勝負與破陣紀錄（問題 A）。
  resetRoundState();
  populateSeatDropdown();

  publishAuthoritativeDeal(assignments, count);
  syncPlayerRoleWithAssignment(true);
  return { assignments, total: count };
}

/**
 * 收到線上發牌結果時套用。
 * 這是全場唯一的權威來源：戳記比目前大的那份才生效，
 * 因此晚進場的手機與已經在玩的手機會拿到同一份牌。
 */
export function applyRemoteAssignments(assignments, totalPlayers, dealStamp = 0) {
  if (!assignments || typeof assignments !== 'object') return;

  const next = {};
  Object.keys(assignments).forEach(seatCode => {
    const roleId = assignments[seatCode];
    // 只收已知職業，避免舊版／壞資料讓整場顯示成羅民兵。
    if (typeof roleId === 'string' && ROLES[roleId]) next[seatCode] = roleId;
  });
  if (Object.keys(next).length === 0) return;

  // V1.4.2（問題 A）：dealStamp 前進＝主持人開了新局。先記下「是不是新局」，
  // 套用新牌後重置上一局的勝負與破陣紀錄。戳記相同（同局重播／retained 重連）
  // 時不重置——否則同局內達成的勝利會被重複的同一份牌洗掉。
  const isNewRound = !!dealStamp && dealStamp > (appState.dealStamp || 0);

  appState.seatAssignments = next;
  if (typeof totalPlayers === 'number' && totalPlayers > 0) {
    appState.totalPlayers = Math.min(MAX_PLAYERS, totalPlayers);
  }
  if (dealStamp) appState.dealStamp = dealStamp;
  if (isNewRound) resetRoundState();

  populateSeatDropdown();
  syncPlayerRoleWithAssignment(isNewRound);
  // 候陣營地（V1.3.1）：權威牌可能就是此刻抵達的，試著把候陣玩家轉入遊戲。
  tryLeaveWaitingCamp();
}

/** 依職業給出初始行囊（含玄甲軍龍影假面、百草靈草、五毒毒蟲、方士陣眼核心）。 */
function initialInventoryFor(roleId) {
  const inv = [
    { id: 'heal_pill', name: '九轉回春丹', category: 'consumable', price: 38, qty: 1, desc: '【丹藥】立即回復 2 點體力並解除【裂傷】。' }
  ];
  if (roleId === 'ROLE_XUANJIA') {
    inv.push({ ...DRAGON_MASK_ITEM, qty: 1 });
  } else if (roleId === 'ROLE_HERBALIST') {
    inv.push({ id: 'herb', name: '🌿 崑崙靈草', category: 'material', price: 12, qty: 2, desc: '煉藥材料（行商固定回收 12G）。' });
  } else if (roleId === 'ROLE_POISON_LORD') {
    inv.push({ id: 'venom', name: '🦂 異域毒蟲', category: 'material', price: 16, qty: 2, desc: '煉毒／解毒材料（行商固定回收 16G）。' });
  } else if (roleId === 'ROLE_FANGSHI') {
    inv.push({
      id: 'altar_core', name: '🔮 崑崙陣眼核心', category: 'key', price: 0, qty: 1, untradeable: true,
      desc: '破除八門長生陣不可或缺的核心法器！'
    });
  }
  return inv;
}

/**
 * 如果玩家已經報到，而牌被重新發過，就把他的職業換成新的那份。
 * 沒有這一步，先報到的人會一直停在舊職業（或臨時民兵），
 * 主持人發完牌後他的手機看起來像沒反應。
 */
function syncPlayerRoleWithAssignment(forceNewRound = false) {
  const p = appState.player;
  if (!p) return;
  const nextRoleId = appState.seatAssignments[p.seatCode];
  if (!nextRoleId || (!forceNewRound && nextRoleId === p.roleId)) return;

  const role = ROLES[nextRoleId];
  if (!role) return;

  // L13：記住舊職業名。斷線降級期間玩家手上可能拿著「離線種子牌」（或上一場
  // 權威牌）的職業，重連後這裡會被主持人最新的權威牌整份覆蓋——體力、技能、
  // 冷卻全部重置。這是合理降級，但不能默默發生：把「舊→新」明確告訴玩家，
  // 否則他會覺得職業憑空被換掉（例如正準備放技能，技能按鈕卻變了）。
  const oldRole = ROLES[p.roleId];

  p.roleId = role.id;
  let maxHp = role.maxHp;
  let talent = null;
  if (role.id === 'ROLE_MILITIA') {
    talent = militiaTalentFor(p.seatCode, appState.roomId, MILITIA_TALENTS);
    if (talent && talent.id === 'TALENT_STRONG') maxHp += 2;
  }
  p.talent = talent;
  p.maxHp = maxHp;
  p.hp = maxHp;
  p.debuffs = [];
  // 換職業或開新局：技能冷卻與護體金鐘一併歸零，避免舊局狀態帶入新局。
  p.skillCooldownEnd = 0;
  p.emperorUsedCount = 0;
  p.imperialShieldUntil = 0;
  if (forceNewRound) {
    p.gold = 60;
    p.equipment = { weapon: null, armor: null, trinket1: null, trinket2: null };
    p.inventory = initialInventoryFor(role.id);
    p.lastDebuffTickAt = 0;
    p.maskHpBonusApplied = false;
    p.maskBonusHp = 3;
    p.soloTest = false;
    appState.logs = [];
    appState.debuffTickCounter = 0;
  }

  // STATIC-03：清理舊職業專屬物品與龍影假面狀態，並補發新職業起始道具
  if (role.id !== 'ROLE_FANGSHI') {
    p.inventory = (p.inventory || []).filter(it => it.id !== 'altar_core');
  } else if (!p.inventory.some(it => it.id === 'altar_core')) {
    p.inventory.push({
      id: 'altar_core', name: '🔮 崑崙陣眼核心', category: 'key',
      price: 0, qty: 1, untradeable: true, desc: '破除八門長生陣不可或缺的核心法器！'
    });
  }

  if (role.id !== 'ROLE_XUANJIA') {
    p.inventory = (p.inventory || []).filter(it => it.id !== 'ITEM_DRAGON_MASK');
    if (p.equipment) {
      if (p.equipment.trinket1?.id === 'ITEM_DRAGON_MASK') p.equipment.trinket1 = null;
      if (p.equipment.trinket2?.id === 'ITEM_DRAGON_MASK') p.equipment.trinket2 = null;
    }
    p.maskHpBonusApplied = false;
  } else {
    const hasMaskInBag = (p.inventory || []).some(it => it.id === 'ITEM_DRAGON_MASK');
    const hasMaskEq = p.equipment && (p.equipment.trinket1?.id === 'ITEM_DRAGON_MASK' || p.equipment.trinket2?.id === 'ITEM_DRAGON_MASK');
    if (!hasMaskInBag && !hasMaskEq) {
      p.inventory.push({ ...DRAGON_MASK_ITEM, qty: 1 });
    }
  }

  if (role.id === 'ROLE_HERBALIST') {
    const herb = (p.inventory || []).find(it => it.id === 'herb');
    if (!herb) p.inventory.push({ id: 'herb', name: '🌿 崑崙靈草', category: 'material', price: 12, qty: 2, desc: '煉藥材料（行商固定回收 12G）。' });
    else if (herb.qty < 2) herb.qty = 2;
  } else if (role.id === 'ROLE_POISON_LORD') {
    const venom = (p.inventory || []).find(it => it.id === 'venom');
    if (!venom) p.inventory.push({ id: 'venom', name: '🦂 異域毒蟲', category: 'material', price: 16, qty: 2, desc: '煉毒／解毒材料（行商固定回收 16G）。' });
    else if (venom.qty < 2) venom.qty = 2;
  }
  pushLog(`🔄 主持人已重新發牌，你的身分更新為「${role.name}」。`);
  // L13：toast 帶上「舊→新」，讓重連後的強制換身有預警、可追溯，
  // 不再是玩家眼中「憑空換職業」的靜默行為。
  showToast(oldRole
    ? `🔄 已依主持人最新發牌更新你的身分：${oldRole.icon}${oldRole.name} → ${role.icon}${role.name}`
    : `🎴 你的身分已更新：${role.icon} ${role.name}`);
  renderGameView();
  schedulePlayerStateSync(true);
}

// ── 候陣營地（V1.3.1）──────────────────────────────────────────

/**
 * 主持人未發牌時的報到中繼：登記這名玩家到座位表（全場看得到「已報到」），
 * 但不發身分。玩家停在 waitingView；權威牌一到由 tryLeaveWaitingCamp() 轉入遊戲。
 */
function enterWaitingCamp(seatCodeOverride) {
  const seatCode = seatCodeOverride || document.getElementById('lobbySeatSelect')?.value || 'PLAYER_01';
  const rawName = (document.getElementById('lobbyNameInput')?.value || '').trim();
  const seatNum = seatCode.split('_')[1];
  const playerName = rawName || `崑崙行者#${seatNum}`;

  // 先斷掉舊身分：候陣狀態下 player 必須是 null，否則 syncPlayerRoleWithAssignment
  // 會在權威牌抵達時對一個「沒有正式報到過」的殘影做職業替換。
  if (appState.player && appState.player.seatCode !== seatCode) {
    appState.player = null;
  }
  // M9 補強（review-mid #5）的候陣入口對稱檢查：兩台手機在主持人未發牌前
  // 先後登記同一背號時，waiting 檔互不阻擋會導致權威牌到達後兩台互蓋。
  // 與 checkinPlayer 同款判定：90 秒內活動過的 waiting 檔、且名字不同 → 擋。
  const existingWaiting = appState.remotePlayers[seatCode];
  const myIdentity = getOrCreatePlayerIdentity();
  if (existingWaiting && existingWaiting.connectionState === 'disconnected'
      && (existingWaiting.graceUntil || 0) > Date.now()
      && existingWaiting.playerId && existingWaiting.playerId !== myIdentity.playerId) {
    const remSec = Math.max(1, Math.ceil((existingWaiting.graceUntil - Date.now()) / 1000));
    showToast(`⚠️ 此背號玩家斷線重連保留中（剩 ${remSec} 秒），請稍候或換背號`);
    return;
  }
  if (existingWaiting && existingWaiting.waiting && !existingWaiting.roleId
      && existingWaiting.connectionState !== 'kicked'
      && (existingWaiting.lastSeen || 0) > Date.now() - 90 * 1000
      && existingWaiting.name && existingWaiting.name !== playerName
      && existingWaiting.playerId !== myIdentity.playerId) {
    const secsAgo = Math.max(0, Math.round((Date.now() - (existingWaiting.lastSeen || 0)) / 1000));
    showToast(`⚠️ 此背號已有人在候陣營地使用（${secsAgo} 秒前活動），請換背號或找主持人`);
    return;
  }
  appState.playerId = myIdentity.playerId;
  appState.reconnectToken = myIdentity.reconnectToken;
  appState.waitingSeat = { seatCode, seatNum, name: playerName };
  saveSessionSeat({ roomId: appState.roomId, seatCode, name: playerName });
  writeRoomToUrl(appState.roomId);

  const tag = document.getElementById('waitingRoomTag');
  if (tag) tag.textContent = `房間 ${appState.roomId}`;
  const line = document.getElementById('waitingSeatLine');
  if (line) line.textContent = `你已以 #${seatNum} 號（${playerName}）登記報到，身分牌將於主持人發牌後揭曉。`;
  const status = document.getElementById('waitingDealStatus');
  if (status) status.innerHTML = '<span>⏳ 等待主持人發牌…</span>';

  // 把「已報到」即時讓主持人看到：遠端座位表認 lastSeen，認不出職業（還沒有牌）。
  schedulePlayerStateSync(true);

  switchExclusiveView('waitingView');
  showToast('🏯 已登記報到，進入候陣營地等待主持人發牌');
}

/** 已在候陣營地的玩家，每當房間狀態更新時檢查是否該轉入遊戲。 */
export function tryLeaveWaitingCamp() {
  const w = appState.waitingSeat;
  if (!w || appState.activeView !== 'waitingView') return;
  if (!isDealAuthoritative()) return;
  const seatNumInt = parseInt(w.seatNum, 10);
  const maxSeats = typeof appState.totalPlayers === 'number' ? appState.totalPlayers : 0;
  const assignedRole = appState.seatAssignments?.[w.seatCode];
  if (!Number.isInteger(seatNumInt) || seatNumInt < 1 || seatNumInt > maxSeats || !assignedRole || !ROLES[assignedRole]) {
    clearWaitingSeatPresence();
    switchExclusiveView('lobbyView');
    populateSeatDropdown();
    showToast(`⚠️ 本局人數已調整為 ${maxSeats} 人，原背號 #${w.seatNum} 已不在名單內，請重新選擇背號`);
    return;
  }
  // 權威牌已抵達：清掉候陣標記，直接從原報到入口正式領牌進場。
  appState.waitingSeat = null;
  const seatSel = document.getElementById('lobbySeatSelect');
  if (seatSel) seatSel.value = w.seatCode;
  const nameInput = document.getElementById('lobbyNameInput');
  if (nameInput) nameInput.value = w.name;
  checkinPlayer(w.seatCode);
}

export function tryResolvePendingRejoin() {
  const pending = appState.pendingRejoin;
  if (!pending) return false;
  if (appState.player) {
    appState.pendingRejoin = null;
    return true;
  }
  if (pending.roomId && pending.roomId !== appState.roomId) return false;

  const existing = appState.remotePlayers[pending.seatCode];
  // 若已被踢出（超過斷線寬限期）或被別人佔用，清除會話退回大廳
  if (existing && (existing.connectionState === 'kicked'
      || (existing.playerId && existing.playerId !== pending.playerId))) {
    appState.pendingRejoin = null;
    clearSessionSeat();
    switchExclusiveView('lobbyView');
    showToast('⚠️ 斷線超過寬限期或該背號已重新分配，請重新報到');
    return false;
  }

  if (existing && existing.playerId === pending.playerId && existing.reconnectToken === pending.reconnectToken) {
    const seatSel = document.getElementById('lobbySeatSelect');
    if (seatSel) seatSel.value = pending.seatCode;
    const nameInput = document.getElementById('lobbyNameInput');
    if (nameInput) nameInput.value = pending.name;

    if (existing.waiting && !existing.roleId) {
      appState.pendingRejoin = null;
      appState.waitingSeat = {
        seatCode: pending.seatCode,
        seatNum: pending.seatCode.replace('PLAYER_', ''),
        name: pending.name
      };
      const tag = document.getElementById('waitingRoomTag');
      if (tag) tag.textContent = `房間 ${appState.roomId}`;
      const line = document.getElementById('waitingSeatLine');
      if (line) line.textContent = `已自動重連：#${appState.waitingSeat.seatNum} 號（${pending.name}），等待主持人發牌。`;
      switchExclusiveView('waitingView');
      schedulePlayerStateSync(true);
      showToast(`🔄 已自動重連候陣營地（#${appState.waitingSeat.seatNum} 號）`);
      return true;
    }

    if (existing.roleId && isDealAuthoritative()) {
      const roomInp = document.getElementById('lobbyRoomInput');
      if (roomInp) roomInp.value = appState.roomId;
      appState.pendingRejoin = null;
      checkinPlayer(pending.seatCode);
      return true;
    }
  }

  // 探測結束但遠端完全找不到該玩家 shard（且不是正在等代理回應）：退回大廳以免卡死
  if (!appState.roomProbePending && !existing && (Date.now() - (pending.startedAt || 0)) > 2500) {
    appState.pendingRejoin = null;
    clearSessionSeat();
    switchExclusiveView('lobbyView');
    showToast('⚠️ 找不到原房間玩家紀錄，請重新報到');
  }
  return false;
}

/** 候陣營地頁的即時狀態小字（發牌後自動轉場，這裡只負責未轉場前的提示）。 */
export function renderWaitingCampStatus() {
  const status = document.getElementById('waitingDealStatus');
  if (!status || appState.activeView !== 'waitingView') return;
  if (appState.waitingSeat && isDealAuthoritative()) {
    status.innerHTML = '<span>🎴 身分牌已送達，正在轉入遊戲…</span>';
  }
}

export function populateSeatDropdown() {
  const sel = document.getElementById('lobbySeatSelect');
  const capTag = document.getElementById('lobbyCapacityTag');
  const maxSeats = typeof appState.totalPlayers === 'number'
    ? Math.max(0, Math.min(MAX_PLAYERS, appState.totalPlayers))
    : 20;
  if (capTag) {
    capTag.textContent = maxSeats === 0
      ? '本局配置：0 人（待主持人配置）'
      : `本局配置：${maxSeats} 人`;
  }
  if (!sel) return;

  const prevVal = sel.value;
  sel.innerHTML = '';
  if (maxSeats === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = '（目前配置為 0 人，請由主持人配置人數）';
    sel.appendChild(opt);
    return;
  }
  for (let i = 1; i <= maxSeats; i++) {
    const num = String(i).padStart(2, '0');
    const seatCode = `PLAYER_${num}`;
    const occupiedBy = appState.remotePlayers[seatCode]?.name;
    const opt = document.createElement('option');
    opt.value = seatCode;
    opt.textContent = occupiedBy
      ? `#${num} 號背號（已報到：${occupiedBy}）`
      : `#${num} 號背號（${seatCode}・空位）`;
    sel.appendChild(opt);
  }
  if (prevVal && Array.from(sel.options).some(o => o.value === prevVal)) {
    sel.value = prevVal;
  }
}

export function checkinPlayer(seatCodeOverride = null) {
  const roomInput = (document.getElementById('lobbyRoomInput')?.value || 'KL2026').trim().toUpperCase();
  if (roomInput && roomInput !== appState.roomId) {
    subscribeToRoom(roomInput);
  }

  const seatCode = seatCodeOverride || document.getElementById('lobbySeatSelect')?.value || '';
  const rawName = (document.getElementById('lobbyNameInput')?.value || '').trim();
  const seatNumInt = parseInt(String(seatCode).replace('PLAYER_', ''), 10);
  const maxSeats = typeof appState.totalPlayers === 'number' ? appState.totalPlayers : 0;
  if (!seatCode || !Number.isInteger(seatNumInt) || seatNumInt < 1 || seatNumInt > maxSeats) {
    showToast(maxSeats < MIN_PLAYERS
      ? `⚠️ 本局尚未完成人數配置（目前 ${maxSeats} 人，需至少 ${MIN_PLAYERS} 人）`
      : `⚠️ 請選擇有效背號（#01 ～ #${String(maxSeats).padStart(2, '0')}）`);
    return;
  }
  const seatNum = String(seatNumInt).padStart(2, '0');

  if (!rawName) {
    if (seatCodeOverride) {
      const sel = document.getElementById('lobbySeatSelect');
      if (sel && Array.from(sel.options).some(o => o.value === seatCodeOverride)) {
        sel.value = seatCodeOverride;
      }
    }
    showToast('⚠️ 請先輸入你的真實姓名！');
    document.getElementById('lobbyNameInput')?.focus();
    return;
  }

  if (!appState.isAdmin && !isDealAuthoritative()) {
    enterWaitingCamp(seatCodeOverride);
    return;
  }

  const playerName = rawName || `崑崙行者#${seatNum}`;

  if (!appState.player && appState.gameOver && guardGameNotOver()) {
    return;
  }

  // 同分頁已報到玩家從大廳重返遊戲：保留既有血量（含 0 HP 倒地狀態）、裝備與冷卻，不可重置復活。
  if (appState.player && !appState.player.soloTest) {
    if (appState.player.seatCode === seatCode) {
      if (appState.player.name !== playerName) {
        appState.player.name = playerName;
      }
      switchExclusiveView('gameView');
      renderGameView();
      schedulePlayerStateSync(true);
      showToast(`已返回 #${seatNum} 號身分視角`);
      return;
    }
    if (appState.player.hp <= 0) {
      showToast('☠️ 你已倒地，無法更換背號復活，請由太醫或主持人救援');
      return;
    }
  }

  const existingSeat = appState.remotePlayers[seatCode];
  const myIdentity = getOrCreatePlayerIdentity();
  if (existingSeat && existingSeat.connectionState === 'disconnected'
      && (existingSeat.graceUntil || 0) > Date.now()
      && existingSeat.playerId && existingSeat.playerId !== myIdentity.playerId) {
    const remSec = Math.max(1, Math.ceil((existingSeat.graceUntil - Date.now()) / 1000));
    showToast(`⚠️ 此背號玩家斷線重連保留中（剩 ${remSec} 秒），請稍候或換背號`);
    return;
  }
  if (existingSeat && existingSeat.roleId && !existingSeat.soloTest
      && existingSeat.connectionState !== 'kicked'
      && (existingSeat.lastSeen || 0) > Date.now() - 90 * 1000
      && existingSeat.name && existingSeat.name !== playerName
      && existingSeat.playerId !== myIdentity.playerId) {
    const secsAgo = Math.max(0, Math.round((Date.now() - (existingSeat.lastSeen || 0)) / 1000));
    showToast(`⚠️ 此背號已被其他人使用（${secsAgo} 秒前活動），請換背號或找主持人`);
    return;
  }
  if (existingSeat && !existingSeat.roleId && existingSeat.waiting
      && existingSeat.connectionState !== 'kicked'
      && (existingSeat.lastSeen || 0) > Date.now() - 90 * 1000
      && existingSeat.name && existingSeat.name !== playerName
      && existingSeat.playerId !== myIdentity.playerId) {
    const secsAgo = Math.max(0, Math.round((Date.now() - (existingSeat.lastSeen || 0)) / 1000));
    showToast(`⚠️ 此背號已有人在候陣營地使用（${secsAgo} 秒前活動），請換背號或找主持人`);
    return;
  }

  const roleId = appState.seatAssignments[seatCode];
  if (!roleId || !ROLES[roleId]) {
    showToast(`⚠️ 背號 #${seatNum} 尚未分配底牌（請主持人確認配置或重新發牌）`);
    return;
  }
  const role = ROLES[roleId];

  // 同名／同身份重整頁面還原：若遠端同背號同人同局仍有存活／倒地紀錄且未被寬限超時踢出，直接還原狀態。
  const idMatch = !existingSeat?.playerId
    || existingSeat.playerId === myIdentity.playerId
    || existingSeat.name === playerName;
  const tokenMatch = !existingSeat?.reconnectToken
    || existingSeat.reconnectToken === myIdentity.reconnectToken
    || existingSeat.name === playerName;
  const canRestoreFromShard = Boolean(
    existingSeat && existingSeat.roleId === role.id && !existingSeat.soloTest
    && existingSeat.connectionState !== 'kicked'
    && idMatch && tokenMatch
    && existingSeat.name === playerName
    && (!existingSeat.dealStamp || existingSeat.dealStamp === (appState.dealStamp || 0))
    && typeof existingSeat.hp === 'number'
  );

  appState.playerId = myIdentity.playerId;
  appState.reconnectToken = myIdentity.reconnectToken;
  saveSessionSeat({ roomId: appState.roomId, seatCode, name: playerName });
  writeRoomToUrl(appState.roomId);

  if (canRestoreFromShard) {
    const restoreItem = (it) => {
      if (!it || !it.id) return null;
      const baseDef = lookupItemDef(it.id) || {};
      return { ...baseDef, ...it };
    };
    const eq = existingSeat.equipment || {};
    appState.player = {
      seatCode,
      seatNum,
      name: playerName,
      roleId: role.id,
      hp: Math.max(0, Math.min(existingSeat.maxHp || role.maxHp, existingSeat.hp)),
      maxHp: existingSeat.maxHp || role.maxHp,
      gold: typeof existingSeat.gold === 'number' ? existingSeat.gold : 60,
      talent: role.id === 'ROLE_MILITIA' ? militiaTalentFor(seatCode, appState.roomId, MILITIA_TALENTS) : null,
      debuffs: Array.isArray(existingSeat.debuffs) ? existingSeat.debuffs.slice() : [],
      equipment: {
        weapon: restoreItem(eq.weapon),
        armor: restoreItem(eq.armor),
        trinket1: restoreItem(eq.trinket1),
        trinket2: restoreItem(eq.trinket2)
      },
      inventory: Array.isArray(existingSeat.inventory)
        ? existingSeat.inventory.filter(it => (it.qty ?? 1) > 0).map(restoreItem).filter(Boolean)
        : initialInventoryFor(role.id),
      skillCooldownEnd: existingSeat.skillCooldownEnd || 0,
      emperorUsedCount: existingSeat.emperorUsedCount || 0,
      imperialShieldUntil: existingSeat.imperialShieldUntil || 0,
      lastDebuffTickAt: 0,
      maskHpBonusApplied: !!existingSeat.maskHpBonusApplied,
      maskBonusHp: typeof existingSeat.maskBonusHp === 'number' ? existingSeat.maskBonusHp : 3,
      armorHpBonusApplied: !!existingSeat.armorHpBonusApplied,
      armorBonusHp: typeof existingSeat.armorBonusHp === 'number' ? existingSeat.armorBonusHp : 2
    };
    appState.disguiseMode = existingSeat.disguiseMode !== false;
    appState.logs = [];
    appState.debuffTickCounter = 0;
    pushLog(`🔄 已還原 #${seatNum} 號（${playerName}）於房間【${appState.roomId}】的對局狀態。`);
    switchExclusiveView('gameView');
    renderGameView();
    schedulePlayerStateSync(true);
    showToast(`🔄 已還原 #${seatNum} 號對局狀態！`);
    return;
  }

  let maxHp = role.maxHp;
  let talent = null;
  if (role.id === 'ROLE_MILITIA') {
    // 天賦也必須跨裝置一致：用「房間＋背號」當種子，而不是 Math.random，
    // 否則主持人與玩家看到的天賦會不同。
    talent = militiaTalentFor(seatCode, appState.roomId, MILITIA_TALENTS);
    if (talent && talent.id === 'TALENT_STRONG') maxHp += 2;
  }

  appState.player = {
    seatCode,
    seatNum,
    name: playerName,
    roleId: role.id,
    hp: maxHp,
    maxHp,
    gold: 60,
    talent,
    debuffs: [],
    // 四個裝備槽必須存在：renderGameView／行商／行囊都以 Object.values(equipment) 走訪。
    equipment: { weapon: null, armor: null, trinket1: null, trinket2: null },
    inventory: initialInventoryFor(role.id),
    // B 版移植：技能冷卻、天子詔令次數、護體金鐘到期時間。
    skillCooldownEnd: 0,
    emperorUsedCount: 0,
    imperialShieldUntil: 0,
    lastDebuffTickAt: 0,
    maskBonusHp: 3,
    armorBonusHp: 2
  };

  appState.disguiseMode = true;
  appState.logs = [];
  appState.debuffTickCounter = 0;
  pushLog(`你以 #${seatNum} 號（${playerName}）加入房間【${appState.roomId}】，防窺易容已啟動！`);
  switchExclusiveView('gameView');
  renderGameView();
  schedulePlayerStateSync(true);
  showToast(`✅ #${seatNum} 號報到成功並已同步至房間！`);
}

// ── 戰鬥數值（B 版移植） ───────────────────────────────────────

/** 是否戴著龍影假面。 */
export function hasDragonMaskEquipped(playerObj = appState.player) {
  if (!playerObj || !playerObj.equipment) return false;
  return Object.values(playerObj.equipment).some(eq => eq && eq.id === 'ITEM_DRAGON_MASK');
}

/** 基礎職業值 + 裝備加成。 */
export function getCombatStats(playerObj = appState.player) {
  if (!playerObj) return { atk: 1, def: 1 };
  const role = ROLES[playerObj.roleId] || ROLES.ROLE_MILITIA;
  let atk = role.baseAtk || 1;
  let def = role.baseDef || 1;
  Object.values(playerObj.equipment || {}).forEach(eq => {
    if (eq) {
      atk += (eq.atk || 0);
      def += (eq.def || 0);
    }
  });
  return { atk, def };
}

/**
 * 血量上限：戴上龍影假面額外 +3（玄甲軍因此可達 10/10 冒充皇帝）。
 *
 * 注意：+3 是由 onDragonMaskEquipped() 直接寫進 player.maxHp 的（戴上加、卸下扣），
 * 這裡不能再加一次——否則實際上限會變成 +6。本函式只負責「讀出當前上限」，
 * 並在 maxHp 尚未初始化時回退到職業基礎值。
 */
export function effectiveMaxHp(playerObj = appState.player) {
  if (!playerObj) return 6;
  const role = ROLES[playerObj.roleId] || ROLES.ROLE_MILITIA;
  return playerObj.maxHp || role.maxHp || 6;
}

/**
 * 勝負判定。規則（README:188、index.html:44）有兩條：
 *   忠良勝＝五行真言應驗、長生陣破；
 *   邪教勝＝「破陣前」擊殺皇帝。
 * 過去只實作了前者，刺殺皇帝後只印一句「已倒地」就結束，邪教等於沒有勝利條件。
 *
 * 這裡做成冪等：gameOver 一旦寫入就不再改寫，先達成者勝（破陣後才打死皇帝不算邪教勝，
 * 因為 altarBroken 已為 true）。結果同時寫進 roomMeta 隨 retained 房間文件全場同步。
 */
/**
 * 開新局（V1.4.2 修復驗證報告問題 A）：清掉上一局的勝負與破陣紀錄。
 * gameOver／altarBroken 本身是「單向旗標、OR 合併、不回退」——那是為了
 * 同局內的多裝置一致性，不代表可以跨局繼承。過去唯一初值在 state.js，
 * 重新發牌／換房／重整讀 retained 都不會清除，於是舊局的勝負會跟進新局：
 * 皇帝再倒地時 declareVictory 被 `if (appState.gameOver) return` 擋住，
 * 全場再也看不到任何勝利畫面。
 *
 * 重置點：
 *   - 主持人本機發牌（dealRolesAuthoritative／applyLocalFallbackDeal）
 *   - 收到戳記更新的權威牌（applyRemoteAssignments，dealStamp 前進＝新局）
 * 兩條路徑都會把新局的 roomMeta（帶空 gameOver／altarBroken）發布出去，
 * 讓 retained 房間文件的舊局殘留被覆寫。
 */
export function isActiveTargetPlayer(targetData) {
  return Boolean(targetData && targetData.roleId && !targetData.waiting);
}

export function getItemSellPrice(item, playerObj = appState.player) {
  if (!item || item.untradeable || item.id === 'ITEM_DRAGON_MASK' || item.id === 'altar_core') {
    return null;
  }
  const isEloquent = hasTalent(playerObj, 'TALENT_ELOQUENT');
  if (item.id === 'herb') return isEloquent ? 15 : 12;
  if (item.id === 'venom') return isEloquent ? 20 : 16;
  const sellRate = isEloquent ? 0.8 : 0.7;
  return Math.max(5, Math.floor((item.price || 20) * sellRate));
}

export function guardGameNotOver() {
  if (!appState.gameOver) return false;
  const winner = appState.gameOver.faction === 'good' ? '忠良陣營' : '邪教陣營';
  showToast(`🏁 本局已結束（${winner}獲勝），請由主持人重新發牌開新局`);
  return true;
}

export function resetRoundState() {
  appState.gameOver = null;
  appState.altarBroken = false;
  appState.scannedTargetNum = null;
  appState.scannedSiteCode = null;
  appState.pendingSiteEnter = null;
  appState.lastExploreTime = 0;
  appState.lastHerbValleyTime = 0;
  appState.lastBeastTime = 0;
  appState.stelesUnlocked = { 1: false, 2: false, 3: false, 4: false };
  appState.steleHintsFound = { 1: false, 2: false, 3: false, 4: false };
  appState.puzzlesSolved = { 1: false, 2: false, 3: false, 4: false };
  appState.roomMeta = {
    guardLinks: {},
    siteTraps: {},
    deletedTraps: {},
    deletedGuardLinks: {},
    beastHuntLog: [],
    altarBroken: false,
    gameOver: null,
    metaSeq: 0
  };
  const pill = document.getElementById('phasePill');
  if (pill) pill.textContent = appState.bloodMoon ? '🌕 血月決戰期' : '迷陣探索期';
}

export function declareVictory(faction, reason) {
  if (appState.gameOver) return;
  appState.gameOver = { faction, reason, at: Date.now() };
  const title = faction === 'good' ? '🏆 忠良陣營勝利・長生陣破' : '💀 邪教陣營勝利・天子殞命';
  const banner = faction === 'good'
    ? '🏆 長生陣破！忠良陣營勝利——天子與眾忠良成功生還。'
    : '💀 天子殞命！邪教陣營奪取長生陣大權——本局結束。';
  const pill = document.getElementById('phasePill');
  if (pill) pill.textContent = faction === 'good' ? '🏆 忠良獲勝・局終' : '💀 邪教獲勝・局終';
  appState.announcement = banner;
  applyRoomDocData({ announcement: banner });
  pushLog(banner);
  try { pushRoomMetaToSync(); } catch (e) { /* 離線單機局無同步通道，靜默略過 */ }
  renderGameView();
  openModal(title, `
    <p style="font-size:1rem; font-weight:700; color:var(--gold-light);">${banner}</p>
    <p style="font-size:0.86rem; color:var(--text-muted);">${reason}</p>
    <p style="font-size:0.8rem; color:var(--text-muted);">本局已判定結束，請由主持人收牌並宣布結果。</p>
  `);
}

/**
 * 角色倒地結算（V1.4.2 修復驗證報告問題 B）。
 * 過去只有 applyDamage 的結尾有邪教勝利判定，debuff tick、遠端同步採納等
 * 「不走 applyDamage 的扣血路徑」把皇帝扣到 0 時什麼都不會發生——
 * 特別是 V1.4.1 補上 confused 結算後，皇帝帶著心神不寧行動一次就可能
 * 無聲死亡。所有扣血路徑都應呼叫這裡做統一收尾。
 */
function settlePlayerKnockout(p, sourceLabel) {
  if (!p || p.hp > 0) return;
  pushLog('💀 你的體力歸零，已倒地！請尋找太醫或九轉回春丹救援。');
  // 邪教勝利條件（README:188）：破陣前擊殺皇帝。只在「皇帝本人被打倒」
  // 且「陣還沒破」時成立，破陣後皇帝倒下就只是普通倒地。
  if (p.roleId === 'ROLE_EMPEROR' && !appState.altarBroken) {
    declareVictory('evil', `天子在長生陣尚未瓦解前倒下（來源：${sourceLabel}）。`);
  }
}

/**
 * 受傷統一入口。三層防護依序判定：
 *   1. 皇帝的【天威震懾】護體金鐘——完全免疫並消耗掉護鐘。
 *   2. 玄甲軍的【忠魂護駕】護衛連結——由護衛者代扛（護衛者血 > 1 才成立）。
 *   3. 一般結算：傷害 - 防禦，龍影假面承受 ×2。
 * 回傳實際扣在自己身上的傷害值，讓呼叫端可以寫對的日誌。
 */
export async function applyDamage(rawAmount, sourceLabel = '未知傷害') {
  const p = appState.player;
  if (!p) return 0;
  appState.lastDamageOutcome = 'hit';

  // 1) 天子護體金鐘（review-mid #6 對齊：保留 roleId 檢查，遠端版已同步補上）
  if (p.roleId === 'ROLE_EMPEROR' && p.imperialShieldUntil && Date.now() < p.imperialShieldUntil) {
    p.imperialShieldUntil = 0;
    appState.lastDamageOutcome = 'shield';
    pushLog(`👑【天威震懾】護體金鐘發動！完全免疫了來自【${sourceLabel}】的傷害！`);
    renderGameView();
    schedulePlayerStateSync(true);
    return 0;
  }

  // 2) 忠魂護駕（護衛連結掛在 roomMeta，因為它是全場共享的關係）
  const link = appState.roomMeta.guardLinks[p.seatCode];
  if (link && link.expiresAt > Date.now() && link.guardSeat !== p.seatCode) {
    const guard = appState.remotePlayers[link.guardSeat];
    const markGuardDeleted = () => {
      if (!appState.roomMeta.deletedGuardLinks) appState.roomMeta.deletedGuardLinks = {};
      const baseTs = link.createdAt || (link.expiresAt ? link.expiresAt - 300000 : 0);
      appState.roomMeta.deletedGuardLinks[p.seatCode] = Math.max(Date.now(), baseTs + 1);
      delete appState.roomMeta.guardLinks[p.seatCode];
    };
    if (guard && (guard.hp || 0) > 1) {
      const guardDmg = guard.dragonMaskEquipped ? rawAmount * 2 : rawAmount;
      const nextHp = Math.max(0, (guard.hp || 0) - guardDmg);
      applyRemoteSeatPatch(link.guardSeat, {
        hp: nextHp,
        remoteEventTs: nextRemoteEventTs(),
        remoteEventMsg: `🛡️ 你為 #${p.seatNum} 號承受了【${sourceLabel}】傷害 ${guardDmg} 點（-${guardDmg} ❤️，剩 ${nextHp}）！`
      });
      markGuardDeleted();
      pushRoomMetaToSync();
      appState.lastDamageOutcome = 'guarded';
      pushLog(`⚔️【忠魂護駕】#${link.guardNum} 號代你承受了【${sourceLabel}】的 ${guardDmg} 點傷害！`);
      renderGameView();
      schedulePlayerStateSync(true);
      return 0;
    }
    // 護衛者已倒下或不在場：連結失效，回到一般結算。
    markGuardDeleted();
    pushRoomMetaToSync();
  }

  // 3) 一般結算
  const stats = getCombatStats(p);
  let finalDmg = Math.max(1, rawAmount - stats.def);
  const masked = hasDragonMaskEquipped(p);
  if (masked) finalDmg *= 2;

  p.hp = Math.max(0, p.hp - finalDmg);
  pushLog(`受到【${sourceLabel}】傷害 -${finalDmg} ❤️${masked ? '（龍影假面承受 ×2）' : ''}${stats.def ? `（防禦減免 ${Math.min(stats.def, rawAmount - 1)}）` : ''}。`);
  // V1.4.2：倒地收尾抽成共用函式（問題 B），applyDamage／debuff tick／
  // 其他直接扣血路徑走同一套判定。
  settlePlayerKnockout(p, sourceLabel);
  renderGameView();
  schedulePlayerStateSync(true);
  return finalDmg;
}

/**
 * 負面狀態結算。每次行動（施放技能／探索／討伐）走一次。
 * 民兵【強健】每隔一次免除發作，這是 B 版原有的節奏。
 */
export function processActionDebuffTick() {
  const p = appState.player;
  if (!p) return;
  if (!p.debuffs || p.debuffs.length === 0) return;

  appState.debuffTickCounter += 1;
  if (hasTalent(p, 'TALENT_STRONG') && appState.debuffTickCounter % 2 === 1) {
    pushLog('💪【強身】天賦生效，本次負面狀態未發作。');
    return;
  }

  let tickDmg = 0;
  if (p.debuffs.includes('super_poison')) tickDmg += 2;
  if (p.debuffs.includes('poison')) tickDmg += 1;
  if (p.debuffs.includes('bleed')) tickDmg += 1;
  // 【心神不寧】原本只有標籤、沒有任何結算，於是巡城尉的鐵鎖緝拿與方士的邪陣獻祭
  // 都只生效「當下那一下傷害」，之後掛著的 debuff 完全不痛——README 與 data.js
  // 的文案（「心神不寧＋1 傷害」「行動受限」）因此對不上。這裡比照 poison/bleed
  // 給它每次行動 1 點，讓它和另外三種負面狀態走同一條結算路徑。
  if (p.debuffs.includes('confused')) tickDmg += 1;
  if (tickDmg === 0) return;
  if (hasDragonMaskEquipped(p)) tickDmg *= 2;

  p.hp = Math.max(0, p.hp - tickDmg);
  pushLog(`☠️ 負面狀態發作，氣血流失 -${tickDmg} ❤️！`);
  // V1.4.2：debuff 致死也要走倒地結算（問題 B）。這條路徑過去直接扣血、
  // 不經 applyDamage，皇帝被 debuff 磨到 0 時勝利判定完全不觸發。
  settlePlayerKnockout(p, '負面狀態發作');
  renderGameView();
  schedulePlayerStateSync(true);
}

// ── 技能施展（B 版移植） ───────────────────────────────────────

function skillRemainSec(p) {
  const role = ROLES[p.roleId];
  if (!role) return 0;
  const end = p.skillCooldownEnd || 0;
  const remain = end - Date.now();
  return remain > 0 ? Math.ceil(remain / 1000) : 0;
}

export function skillCooldownLabel(p = appState.player) {
  const role = ROLES[p?.roleId];
  if (!role) return '';
  const remain = skillRemainSec(p);
  if (remain > 0) return `冷卻中 ${remain}s`;
  return `可施展（冷卻 ${role.cooldownSec || 120}s）`;
}

/** 玩家面板「施展技能」入口：皇帝開詔令選單，其餘走目標選單。 */
export function openRoleSkillModal() {
  if (guardGameNotOver()) return;
  const p = appState.player;
  if (!p) return;
  const role = ROLES[p.roleId];

  if (p.roleId === 'ROLE_EMPEROR' && (p.emperorUsedCount || 0) >= 2) {
    openModal('👑 天子詔令・已用盡', '<p>本局【天子詔令】已施展 2 次，額度用盡。</p>');
    return;
  }

  const remain = skillRemainSec(p);
  const remainTag = remain > 0
    ? `<span style="color:#fca5a5; font-weight:700;">冷卻中，尚需 ${remain} 秒</span>`
    : '<span style="color:#86efac; font-weight:700;">可施展</span>';

  if (p.roleId === 'ROLE_EMPEROR') {
    openModal('👑【天子詔令】', `
      <p style="font-size:0.86rem; color:var(--text-muted);">${role.passive}</p>
      <p style="font-size:0.84rem;">目前狀態：${remainTag}　剩餘次數：<strong>${2 - (p.emperorUsedCount || 0)}</strong> / 2</p>
      <p style="font-size:0.82rem; color:var(--text-muted);">【虎符徵召】必須先掃描目標忠臣的背號 QR Code，於面對面互動視窗發動；【天威震懾】僅作用於自己，可直接施展。</p>
      <div style="display:flex; flex-direction:column; gap:8px; margin-top:10px;">
        <button type="button" class="btn btn-good" data-action="open-scanner" data-scan-mode="game">📷 掃描目標 QR Code 施展【虎符徵召】</button>
        <button type="button" class="btn btn-gold" data-action="emperor-shield">🛡️ 天威震懾（180s 護體金鐘・免疫下一次攻擊）</button>
      </div>
    `);
    return;
  }

  if (p.roleId === 'ROLE_TRAPSMITH') {
    openModal('⚙️【天羅地網】', `
      <p style="font-size:0.86rem; color:var(--text-muted);">${role.passive}</p>
      <p style="font-size:0.84rem;">目前狀態：${remainTag}</p>
      <p style="font-size:0.82rem; color:var(--text-muted);">請先掃描要埋設陷阱的場地 QR Code（探索點／行商／異獸巢穴／殘碑），再於該站點埋設。</p>
    `);
    return;
  }

  const targetType = role.targetType || 'target';

  // 自我增益類（民兵／百草先生）不需要目標，直接給按鈕，避免玩家誤以為要指定別人。
  if (targetType === 'self') {
    openModal(`⚡【${role.skillName}】`, `
      <p style="font-size:0.86rem; color:var(--text-muted);">${role.passive}</p>
      <p style="font-size:0.84rem;">目前狀態：${remainTag}</p>
      <p style="font-size:0.82rem; color:var(--text-muted);">此技能只作用於自己，無需指定目標。</p>
      <button type="button" class="btn btn-gold btn-block" data-action="execute-skill-manual" data-self="1">
        ⚡ 施展【${role.skillName}】
      </button>
    `);
    return;
  }

  // 太醫可對自己施展，或掃描同伴背號 QR Code 進行面對面治療。
  if (targetType === 'ally_or_self') {
    openModal(`⚡【${role.skillName}】`, `
      <p style="font-size:0.86rem; color:var(--text-muted);">${role.passive}</p>
      <p style="font-size:0.84rem;">目前狀態：${remainTag}</p>
      <p style="font-size:0.82rem; color:var(--text-muted);">可選擇對自己施展，或掃描同伴的背號 QR Code 進行面對面治療。</p>
      <div style="display:flex; flex-direction:column; gap:8px; margin-top:10px;">
        <button type="button" class="btn btn-gold btn-block" data-action="execute-skill-manual" data-self="1">
          🩺 對自己施展【${role.skillName}】
        </button>
        <button type="button" class="btn btn-good btn-block" data-action="open-scanner" data-scan-mode="game">
          📷 掃描同伴 QR Code 進行治療
        </button>
      </div>
    `);
    return;
  }

  openModal(`⚡【${role.skillName}】`, `
    <p style="font-size:0.86rem; color:var(--text-muted);">${role.passive}</p>
    <p style="font-size:0.84rem;">目前狀態：${remainTag}</p>
    <p style="font-size:0.82rem; color:var(--text-muted);">施展對人技能必須先掃描目標玩家的背號 QR Code，於面對面互動視窗發動。</p>
    <button type="button" class="btn btn-gold btn-block" data-action="open-scanner" data-scan-mode="game">
      📷 開啟掃碼器掃描目標 QR Code
    </button>
  `);
}

/**
 * 技能主結算。presetTargetNum 對人技能由掃碼互動視窗傳入，自我增益／太醫自療可傳 null。
 * 冷卻先扣，但若前置條件不成立（例如護駕時自身血量太低）會退回冷卻，
 * 免得玩家平白損失一次冷卻。
 * M1：目標存在性檢查放在扣冷卻「之前」——與其扣了再退回，不如根本不扣，
 * 連 processActionDebuffTick 的負面狀態結算也一併跳過，語意最乾淨。
 */
function grantFangshiRelicIfKilled(res, targetNum) {
  if (!res?.fangshiKilled) return '';
  const p = appState.player;
  if (!p || p.inventory.some(i => i.id === 'relic_jade')) return '';
  addInventoryItem({
    id: 'relic_jade',
    name: '🟢 崑崙古玉',
    category: 'trinket',
    atk: 0,
    def: 1,
    price: 90,
    qty: 1,
    desc: '【隨身道具】擊殺方士掉落的上古玉髓，防禦力 +1。可與陣眼核心互相替代作為破陣線索。'
  });
  pushLog(`🔮 你擊殺了方士（#${targetNum} 號），奪得【崑崙古玉】×1！`);
  return '<p style="color:#86efac; font-weight:700;">🟢 擊殺方士！從其身上奪得【崑崙古玉】×1（已放入行囊，可作為破陣核心線索）！</p>';
}

export async function executeRoleSkill(presetTargetNum = null) {
  if (guardGameNotOver()) return;
  const p = appState.player;
  // L7: 倒地（hp 歸 0）狀態不能施展技能——技能是主動行動，倒地只能等主持人補血或解毒。
  if (!p || p.hp <= 0) {
    showToast('☠️ 你已倒地，需要主持人補血（天恩）或解毒後才能行動');
    return;
  }
  const role = ROLES[p.roleId];
  if (role?.id === 'ROLE_EMPEROR') {
    return executeEmperorDecree('summon', presetTargetNum);
  }

  const remain = skillRemainSec(p);
  // M8 補強（review-mid #4）：易容模式下前置彈窗也不能洩漏技名——
  // 旁人瞄到「【暗影潛行】冷卻中」就等於知道你是刺客。統一用遮蔽包裝。
  const sk = appState.disguiseMode
    ? (s) => s.replace(/【[^】]*】/g, '【？？？】')
    : (s) => s;
  if (remain > 0) {
    openModal(sk('⏳ 技能冷卻中'), sk(`<p>【${role.skillName}】尚需 <strong>${remain} 秒</strong> 才能再次施展。</p>`));
    return;
  }

  const targetType = role.targetType || 'target';
  // 自我增益類沒有目標，直接把座標指向自己。
  const hasTarget = !!presetTargetNum;
  if (!hasTarget && targetType !== 'self' && targetType !== 'ally_or_self') {
    openModal('🎯 尚未指定目標', '<p>請先掃描目標玩家的背號 QR Code，再於面對面互動視窗施展技能。</p>');
    return;
  }

  const targetNum = hasTarget ? String(presetTargetNum).padStart(2, '0') : p.seatNum;
  const targetSc = hasTarget ? `PLAYER_${targetNum}` : p.seatCode;
  // 太醫可以治療自己；自我增益類本來就打自己；其餘帶目標的技能不能對自己施展。
  if (targetSc === p.seatCode && role.id !== 'ROLE_DOCTOR' && targetType !== 'self') {
    openModal('🚫 無效目標', '<p>不能對自己施展需要目標的技能。</p>');
    return;
  }

  const targetRole = ROLES[appState.seatAssignments[targetSc] || 'ROLE_MILITIA'];
  const targetData = appState.remotePlayers[targetSc];

  // 護駕在血量過低時不成立，冷卻不扣。
  if (role.id === 'ROLE_XUANJIA' && p.hp < 2) {
    openModal(sk('⚠️ 氣血不足'), sk('<p>【忠魂護駕】需要自身體力 2 點以上才施展得開。</p>'));
    return;
  }

  // M1：帶目標的技能必須先確認目標真的「已報到上線」。
  // 之前這裡直接扣冷卻就進結算：目標背號根本沒人報到時，
  // damageRemoteSeat / applyRemoteSeatPatch 雖然對空 shard 不會動到血量，
  // 但玩家會白白損失一次冷卻、日誌還寫「結算成功」，過程完全沉默無提示。
  // 檢查放在扣冷卻「之前」，前置不成立就不扣、不結算、不寫日誌。
  // 附帶效果：也不會再有「對不存在的 seat 寫 patch」的殘影入口（M2 的根源）。
  // 範圍限制：targetType 為 target 的技能（含刺客／巡城尉／五毒等傷害技）；
  // ally_or_self 在沒填背號時 targetData 是自己（本機 player 一定存在），不會誤擋。
  if (targetType !== 'self' && !(targetType === 'ally_or_self' && targetSc === p.seatCode) && !isActiveTargetPlayer(targetData)) {
    const reasonText = targetData?.waiting
      ? `#${targetNum} 號玩家仍在候陣營地等待發牌，尚未正式領牌進場`
      : `#${targetNum} 號玩家尚未報到或已不在線`;
    openModal(sk('🌫️ 目標無法鎖定'),
      sk(`<p>${reasonText}，【${role.skillName}】無法鎖定氣息。</p>
       <p style="font-size:0.8rem; color:var(--text-muted);">本次施展未消耗冷卻，請確認目標狀態後再試。</p>`));
    pushLog(`🌫️【${role.skillName}】目標 #${targetNum} 號尚未進場或不在線，技能未施展（冷卻未消耗）。`);
    return;
  }

  p.skillCooldownEnd = Date.now() + (role.cooldownSec || 120) * 1000;
  processActionDebuffTick();
  if (appState.gameOver) return;

  const roleSkillResult = await resolveSkillEffect(role, targetNum, targetSc, targetRole, targetData);
  renderGameView();
  schedulePlayerStateSync(true);
  if (roleSkillResult) {
    if (appState.disguiseMode) {
      const hasCounterBtn = roleSkillResult.body && roleSkillResult.body.includes('data-action="self-counter-damage"');
      const maskedBody = `<p>技能已於暗中施展完畢（防窺模式下隱藏詳情，請於安全處點擊「顯露真身」查閱戰報）。</p>${
        hasCounterBtn
          ? '<button type="button" class="btn btn-dark btn-block" data-action="self-counter-damage" style="margin-top:10px;">結算自身承受的反噬傷害（1 點）</button>'
          : ''
      }`;
      openModal('⚠️ 技能發動（防窺遮罩）', maskedBody);
    } else {
      openModal(roleSkillResult.title, roleSkillResult.body);
    }
  }
}

/** 各職業技能效果本體。回傳 {title, body} 供呼叫端開彈窗。 */
async function resolveSkillEffect(role, targetNum, targetSc, targetRole, targetData) {
  const p = appState.player;

  if (role.id === 'ROLE_XUANJIA') {
    // 忠魂護駕：300s 護衛連結，代扛下一次攻擊或陷阱。
    const deletedTs = appState.roomMeta.deletedGuardLinks?.[targetSc] || 0;
    const createdAt = Math.max(Date.now(), deletedTs + 1);
    appState.roomMeta.guardLinks[targetSc] = {
      guardSeat: p.seatCode,
      guardNum: p.seatNum,
      createdAt,
      expiresAt: createdAt + 300 * 1000
    };
    pushRoomMetaToSync();
    pushLog(`⚔️【忠魂護駕】已對 #${targetNum} 號建立 300s 護衛連結。`);
    return {
      title: '⚔️ 忠魂護駕・連結已成',
      body: `<p>你已在 <strong>#${targetNum} 號玩家</strong> 身前立起魂魄屏障，接下來 300 秒內他受到的<strong>下一次攻擊或陷阱傷害</strong>將由你代扛。</p>
             <p style="font-size:0.8rem; color:var(--text-muted);">自身體力低於 2 點時護駕會失效。</p>`
    };
  }

  if (role.id === 'ROLE_DIVINER') {
    const hasDragonAura = targetRole.id === 'ROLE_EMPEROR'
      || (targetRole.id === 'ROLE_XUANJIA' && targetData?.dragonMaskEquipped);
    const visibleEvil = targetRole.faction === 'evil'
      && targetRole.id !== 'ROLE_HIDDEN_WOLF' && targetRole.id !== 'ROLE_FANGSHI';

    let resultText;
    if (hasDragonAura) {
      resultText = '👑 疑似龍氣纏繞（皇帝／穿戴龍影假面之玄甲軍）';
    } else if (visibleEvil) {
      resultText = '⚠️ 煞氣纏身（逆黨氣息）';
    } else {
      resultText = '✨ 氣息平和（忠良或遮蔽氣息者）';
    }
    pushLog(`欽天監觀星 #${targetNum}：${resultText}`);
    return {
      title: '🔭 星象推演結果',
      body: `<p style="font-size:1rem; font-weight:700; color:var(--gold-light);">#${targetNum} 號玩家：${resultText}</p>
             <p style="font-size:0.8rem; color:var(--text-muted);">【隱狼】與【方士】天生遮蔽氣息，會顯示為平和；戴龍影假面的玄甲軍會顯示「疑似龍氣」以掩護真帝。</p>`
    };
  }

  if (role.id === 'ROLE_DOCTOR') {
    // 回春妙手：+2 血並解裂傷／普通中毒。對自己或隊友都可以。
    if (targetSc === p.seatCode) {
      p.hp = Math.min(p.maxHp, p.hp + 2);
      p.debuffs = p.debuffs.filter(d => d !== 'bleed' && d !== 'poison');
      pushLog('🩺【回春妙手】為自己回復 2 點體力並淨化裂傷／中毒。');
      return { title: '🩺 回春妙手', body: '<p>銀針入穴，氣血回升 <strong>2 點</strong>，裂傷與普通中毒已解。</p>' };
    }
    const prevTarget = appState.remotePlayers[targetSc] || {};
    applyRemoteSeatPatch(targetSc, {
      hp: Math.min(prevTarget.maxHp || 6, (prevTarget.hp || 0) + 2),
      debuffs: (prevTarget.debuffs || []).filter(d => d !== 'bleed' && d !== 'poison'),
      remoteEventTs: nextRemoteEventTs(),
      remoteEventMsg: '🩺 太醫施展【回春妙手】，你的體力 +2 ❤️ 並淨化了裂傷／中毒！'
    });
    pushLog(`🩺 太醫為 #${targetNum} 號施展【回春妙手】（+2 血）。`);
    return {
      title: '🩺 回春妙手・已施展',
      body: `<p>已對 <strong>#${targetNum} 號玩家</strong> 施展【回春妙手】，對方下次開啟畫面時會看到回復通知。</p>
             <p style="font-size:0.8rem; color:var(--text-muted);">現場請由對方點選「體力 +2」自行確認。</p>`
    };
  }

  if (role.id === 'ROLE_WARDEN') {
    const res = damageRemoteSeat(targetSc, 1, '鐵鎖緝拿', {
      debuff: 'confused',
      debuffLabel: '心神不寧',
      attackerNum: p.seatNum
    });
    if (res?.outcome === 'shield') {
      pushLog(`🛡️ 巡城尉對 #${targetNum} 號施展【鐵鎖緝拿】，被對方的【護體金鐘】擋下！`);
      return {
        title: '🛡️ 鐵鎖緝拿・被金鐘擋下',
        body: `<p><strong>#${targetNum} 號玩家</strong> 身上的【護體金鐘】震開了鐵鎖（金鐘已消耗），本次傷害與【心神不寧】均未生效。</p>`
      };
    }
    if (res?.outcome === 'guarded') {
      pushLog(`🛡️ 巡城尉對 #${targetNum} 號施展【鐵鎖緝拿】，由 #${res.guardNum} 號【忠魂護駕】代扛！`);
      return {
        title: '🛡️ 鐵鎖緝拿・忠魂護駕',
        body: `<p><strong>#${targetNum} 號玩家</strong> 身前現出【忠魂護駕】屏障，由 <strong>#${res.guardNum} 號</strong> 代扛本次攻擊（目標未受【心神不寧】）。</p>`
      };
    }
    const relicNote = grantFangshiRelicIfKilled(res, targetNum);
    pushLog(`🛡️ 巡城尉以【鐵鎖緝拿】壓制 #${targetNum} 號（-${res?.dmg ?? 1} 血・心神不寧）。`);
    return {
      title: '🛡️ 鐵鎖緝拿',
      body: `<p>鐵鎖已鎖定 <strong>#${targetNum} 號玩家</strong>，造成 ${res?.dmg ?? 1} 點壓制傷害並施加【心神不寧】。</p>${relicNote}`
    };
  }

  if (role.id === 'ROLE_HERBALIST') {
    // 神農賜福：憑空增生 2 株靈草並回 1 血（不是消耗材料）。
    addInventoryItem({ id: 'herb', name: '🌿 崑崙靈草', category: 'material', price: 12, qty: 2, desc: '煉藥材料（行商固定回收 12G）。' });
    p.hp = Math.min(p.maxHp, p.hp + 1);
    pushLog('🌿【神農賜福】靈草 +2、體力 +1。');
    return {
      title: '🌿 神農賜福',
      body: `<p>藥鋤一揮，靈草自行增生 <strong>+2</strong> 株，體力回復 <strong>1 點</strong>。</p>
             <p style="font-size:0.8rem; color:var(--text-muted);">你仍可開啟丹爐煉製【清心解毒丸】與【神農奇毒丹】。</p>`
    };
  }

  if (role.id === 'ROLE_MILITIA') {
    p.hp = Math.min(p.maxHp, p.hp + 1);
    pushLog('🪖【不屈戰意】氣血回復 1 點。');
    return { title: '🪖 不屈戰意', body: '<p>咬牙撐住，體力回復 <strong>1 點</strong>。</p>' };
  }

  if (role.id === 'ROLE_HIDDEN_WOLF') {
    const res = damageRemoteSeat(targetSc, 3, '孤狼嗜血', { attackerNum: p.seatNum });
    if (res?.outcome === 'shield') {
      pushLog(`🐺【孤狼嗜血】襲擊 #${targetNum} 號被【護體金鐘】震退，未能吸血！`);
      return {
        title: '🐺 孤狼嗜血・被金鐘震退',
        body: `<p><strong>#${targetNum} 號玩家</strong> 身上的【護體金鐘】將你震退（金鐘已消耗），本次未能造成傷害或吸取體力。</p>`
      };
    }
    p.hp = Math.min(p.maxHp, p.hp + 1);
    if (res?.outcome === 'guarded') {
      pushLog(`🐺【孤狼嗜血】襲擊 #${targetNum} 號由 #${res.guardNum} 號代扛，自身吸取 1 點體力。`);
      return {
        title: '🐺 孤狼嗜血・忠魂護駕',
        body: `<p>你撲咬 <strong>#${targetNum} 號玩家</strong>，由護衛 <strong>#${res.guardNum} 號</strong> 代為承受 ${res.guardDmg} 點傷害（自身 +1 ❤️）。</p>`
      };
    }
    const relicNote = grantFangshiRelicIfKilled(res, targetNum);
    pushLog(`🐺【孤狼嗜血】猛襲 #${targetNum} 號（-${res?.dmg ?? 3} 血）並吸取 1 點體力。`);
    return {
      title: '🐺 孤狼嗜血',
      body: `<p>你撕咬 <strong>#${targetNum} 號玩家</strong>（造成 ${res?.dmg ?? 3} 點傷害）並吸取了 1 點體力（自身 +1 ❤️）。</p>${relicNote}`
    };
  }

  if (role.id === 'ROLE_NIGHTINGALE') {
    return executeNightingaleSteal(targetNum, targetSc);
  }

  if (role.id === 'ROLE_FANGSHI' || role.id === 'ROLE_POISON_LORD') {
    const debuff = role.id === 'ROLE_POISON_LORD' ? 'super_poison' : 'confused';
    const debuffLabel = role.id === 'ROLE_POISON_LORD' ? '崑崙奇毒' : '心神不寧';
    const curseDmg = role.id === 'ROLE_POISON_LORD' ? 1 : 2;
    const res = damageRemoteSeat(targetSc, curseDmg, role.skillName, {
      debuff,
      debuffLabel,
      attackerNum: p.seatNum
    });
    if (res?.outcome === 'shield') {
      pushLog(`🔮【${role.skillName}】對 #${targetNum} 號施放失敗，被【護體金鐘】擋下！`);
      return {
        title: `🔮【${role.skillName}】・被金鐘擋下`,
        body: `<p><strong>#${targetNum} 號玩家</strong> 身上的【護體金鐘】擋下了咒力（金鐘已消耗），傷害與【${debuffLabel}】均未生效。</p>`
      };
    }
    if (res?.outcome === 'guarded') {
      pushLog(`🔮【${role.skillName}】對 #${targetNum} 號施放，由 #${res.guardNum} 號【忠魂護駕】代扛！`);
      return {
        title: `🔮【${role.skillName}】・忠魂護駕`,
        body: `<p><strong>#${targetNum} 號玩家</strong> 由護衛 <strong>#${res.guardNum} 號</strong> 代扛了本次咒力傷害（目標未受【${debuffLabel}】）。</p>`
      };
    }
    const relicNote = grantFangshiRelicIfKilled(res, targetNum);
    pushLog(`🔮【${role.skillName}】已對 #${targetNum} 號生效（-${res?.dmg ?? curseDmg} 血・${debuffLabel}）。`);
    return {
      title: `🔮【${role.skillName}】`,
      body: `<p>咒力已附著於 <strong>#${targetNum} 號玩家</strong>：${role.id === 'ROLE_POISON_LORD' ? '身中【崑崙奇毒】，每次行動損血。' : '陷入【心神不寧】，行動受限。'}</p>${relicNote}`
    };
  }

  if (role.id === 'ROLE_ASSASSIN' || role.id === 'ROLE_SHADOW_GUARD') {
    const stats = getCombatStats(p);
    const dmg = stats.atk;
    const res = damageRemoteSeat(targetSc, dmg, role.skillName, { attackerNum: p.seatNum });
    const counterBtnHtml = `<p style="font-size:0.8rem; color:var(--text-muted);">狙擊的反噬由你自己承受：按下按鈕結算 1 點反噬傷害。</p>
             <button type="button" class="btn btn-dark btn-block" data-action="self-counter-damage" style="margin-top:10px;">結算自身承受的反噬傷害（1 點）</button>`;
    if (res?.outcome === 'shield') {
      pushLog(`🗡️【${role.skillName}】襲擊 #${targetNum} 號，被【護體金鐘】完全擋下！`);
      return {
        title: `🗡️【${role.skillName}】・被金鐘擋下`,
        body: `<p><strong>#${targetNum} 號玩家</strong> 身上的【護體金鐘】完全擋下了本次狙擊（金鐘已消耗，未造成傷害）。</p>${counterBtnHtml}`
      };
    }
    if (res?.outcome === 'guarded') {
      pushLog(`🗡️【${role.skillName}】襲擊 #${targetNum} 號，由 #${res.guardNum} 號【忠魂護駕】代扛 ${res.guardDmg} 點傷害！`);
      return {
        title: `🗡️【${role.skillName}】・忠魂護駕`,
        body: `<p>你對 <strong>#${targetNum} 號玩家</strong> 發動狙擊，但被 <strong>#${res.guardNum} 號</strong> 以【忠魂護駕】代扛了 <strong>${res.guardDmg} 點</strong> 傷害！</p>${counterBtnHtml}`
      };
    }
    const relicNote = grantFangshiRelicIfKilled(res, targetNum);
    const actualDmg = res?.dmg ?? dmg;
    pushLog(`🗡️【${role.skillName}】對 #${targetNum} 號造成 ${actualDmg} 點致命傷害。`);
    return {
      title: `🗡️【${role.skillName}】`,
      body: `<p>你對 <strong>#${targetNum} 號玩家</strong> 造成 <strong>${actualDmg} 點</strong> 傷害（已同步到對方畫面）。</p>${relicNote}${counterBtnHtml}`
    };
  }

  pushLog(`你對 #${targetNum} 號玩家發動了【${role.skillName}】！`);
  return {
    title: `⚡ 施展【${role.skillName}】`,
    body: `<p>已對 <strong>#${targetNum} 號玩家</strong> 施展職業專屬技能！</p>`
  };
}

/**
 * 夜啼竊影：先擋護體金鐘，再 50% 偷物品、否則偷 12～22 G。
 * 可交易物品排除龍影假面、陣眼核心與不可交易物。
 */
export function executeNightingaleSteal(targetNum, targetSc = `PLAYER_${String(targetNum).padStart(2, '0')}`) {
  const p = appState.player;
  const target = appState.remotePlayers[targetSc];

  if (target?.roleId === 'ROLE_EMPEROR' && target?.imperialShieldUntil && Date.now() < target.imperialShieldUntil) {
    applyRemoteSeatPatch(targetSc, {
      imperialShieldUntil: 0,
      remoteEventTs: nextRemoteEventTs(),
      remoteEventMsg: `🛡️ 護體金鐘擋下了來自 #${p.seatNum} 號的【夜啼竊影】偷竊！`
    });
    pushLog(`🐦‍⬛ 妙手空空失手：#${targetNum} 號護體金鐘震退了你的手。`);
    return {
      title: '🐦‍⬛ 妙手空空・失手',
      body: `<p>#${targetNum} 號身上的護體金鐘將你震開，護鐘已消耗，你的背號已被對方察覺。</p>`
    };
  }

  const stealItem = Math.random() < 0.5;
  if (stealItem && target && Array.isArray(target.inventory) && target.inventory.length) {
    const candidates = target.inventory.filter(it =>
      it.id !== 'ITEM_DRAGON_MASK' && it.id !== 'altar_core' && it.category !== 'key' && !it.untradeable);
    if (candidates.length) {
      const picked = candidates[Math.floor(Math.random() * candidates.length)];
      addInventoryItem({ ...picked, qty: 1 });
      // H4 修復：偷物品過去只是「複製」——只加進自己行囊、目標 shard 上的物品
      // 原封不動，等於無中生有。比照下方偷金幣路徑，用 applyRemoteSeatPatch
      // 對目標 inventory 扣減 qty（歸零即移除該項），並留訊息告知失主。
      const remain = target.inventory
        .map(it => it.id === picked.id ? { ...it, qty: (it.qty ?? 1) - 1 } : { ...it })
        .filter(it => (it.qty ?? 0) > 0);
      applyRemoteSeatPatch(targetSc, {
        inventory: remain,
        remoteEventTs: nextRemoteEventTs(),
        remoteEventMsg: `🎒 你的【${picked.name}】被夜鶯偷走了！`
      });
      pushLog(`🐦‍⬛ 妙手空空竊得【${picked.name}】！`);
      renderGameView();
      schedulePlayerStateSync(true);
      return {
        title: '🐦‍⬛ 妙手空空・得手',
        body: `<p>你從 <strong>#${targetNum} 號玩家</strong> 行囊中摸走了 <strong>【${picked.name}】×1</strong>！</p>`
      };
    }
  }

  // 目標身上沒錢就偷不到東西：過去 maxSteal 直接吃 target.gold 卻沒設下限，
  // 目標只有 0～11 G 時仍然「得手」（0 G 也跳出「竊得 0 G」的得手彈窗），
  // 與技能描述「12～22 G」不符，也讓夜鶯白白消耗一次 120 秒冷卻。
  const availableGold = target ? (target.gold || 0) : 22;
  if (target && availableGold < 12) {
    // 冷卻退回：與 executeRoleSkill「前置不成立就不該付代價」的既定原則一致。
    p.skillCooldownEnd = 0;
    pushLog(`🐦‍⬛ 妙手空空無功而返：#${targetNum} 號身上只有 ${availableGold} G，不足 12 G（冷卻已退回）。`);
    renderGameView();
    schedulePlayerStateSync(true);
    return {
      title: '🐦‍⬛ 妙手空空・空手而回',
      body: `<p><strong>#${targetNum} 號玩家</strong> 身上只有 <strong>${availableGold} G</strong>，不夠塞牙縫——本次未得手，技能冷卻已退回。</p>`
    };
  }

  const maxSteal = Math.min(22, availableGold);
  const minSteal = Math.min(12, maxSteal);
  const goldGain = minSteal + Math.floor(Math.random() * Math.max(1, maxSteal - minSteal + 1));
  p.gold += goldGain;
  if (target) {
    applyRemoteSeatPatch(targetSc, {
      gold: Math.max(0, (target.gold || 0) - goldGain),
      remoteEventTs: nextRemoteEventTs(),
      remoteEventMsg: `🐦‍⬛ 你遭【夜啼竊影】竊走 ${goldGain} G 銀兩！`
    });
  }
  pushLog(`🐦‍⬛ 妙手空空竊得 ${goldGain} G！`);
  renderGameView();
  schedulePlayerStateSync(true);
  return {
    title: '🐦‍⬛ 妙手空空・得手',
    body: `<p>你從 <strong>#${targetNum} 號玩家</strong> 身上神不知鬼不覺竊得 <strong>${goldGain} G</strong> 銀兩！</p>`
  };
}

/** 皇帝【天子詔令】：虎符徵召（治療）或天威震懾（護體金鐘）。 */
export async function executeEmperorDecree(mode, presetTargetNum = null) {
  if (guardGameNotOver()) return;
  const p = appState.player;
  if (!p || p.roleId !== 'ROLE_EMPEROR') {
    openModal('🚫 權限不足', '<p>僅限【皇帝】可頒布天子詔令。</p>');
    return;
  }
  // 倒地者不能頒詔：與 executeRoleSkill／verifyPuzzleAnswer 的倒地封鎖一致。
  // 過去只有技能入口 openRoleSkillModal 擋了 hp，這裡漏了，倒地皇帝仍可
  // 開金鐘／徵召——倒地只能等主持人天恩救援，這是規則的一致性問題。
  if (p.hp <= 0) {
    openModal('☠️ 無法行動', '<p>你已倒地，需先由太醫【回春妙手】或主持人天恩救援。</p>');
    return;
  }
  if ((p.emperorUsedCount || 0) >= 2) {
    openModal('👑 詔令已用盡', '<p>本局【天子詔令】已施展 2 次。</p>');
    return;
  }
  const remain = skillRemainSec(p);
  if (remain > 0) {
    openModal('⏳ 詔令冷卻中', `<p>尚需 <strong>${remain} 秒</strong> 才能再次頒詔。</p>`);
    return;
  }

  // 護體金鐘（shield）作用在自己身上，不需要目標；只有虎符徵召（summon）
  // 才要求先指定一位玩家背號。過去這裡無條件要求目標，導致皇帝的核心技能
  // 【天威震懾】永遠彈「尚未指定對象」而無法開啟。
  let targetNum = null;
  let targetSc = null;
  let targetData = null;
  if (mode !== 'shield') {
    targetNum = presetTargetNum ? String(presetTargetNum).padStart(2, '0') : null;
    if (!targetNum) {
      openModal('🎯 尚未指定對象', '<p>虎符徵召必須先掃描目標玩家的背號 QR Code。</p>');
      return;
    }
  }
  // review-mid #2 + 複審補修：目標存在檢查必須放在扣詔令次數／扣冷卻之前——
  // 過去順序顛倒（檢查在 :928 扣減之後），掃到未報到背號會白白損失一次詔令
  // 加 180 秒冷卻，還彈出「已保留」的失實文案。僅 summon 模式需要目標；
  // shield 分支在下方不受影響（扣減緊接其後，此時已通過全部檢查）。
  if (mode !== 'shield') {
    targetSc = `PLAYER_${targetNum}`;
    if (targetSc === p.seatCode) {
      openModal('🚫 無效目標', '<p>【虎符徵召】不可對自己施展，請指定其他忠臣背號（或改用天威震懾護體）。</p>');
      return;
    }
    targetData = appState.remotePlayers[targetSc];
    if (!isActiveTargetPlayer(targetData)) {
      const waitMsg = targetData?.waiting
        ? `#${targetNum} 號玩家仍在候陣營地尚未領牌進場`
        : `#${targetNum} 號玩家尚未報到`;
      openModal('🌫️ 目標無法徵召', `<p>${waitMsg}，虎符無人可徵。詔令次數與冷卻已保留。</p>`);
      pushLog(`👑【虎符徵召】#${targetNum} 號尚未進場，詔令未生效（次數與冷卻已保留）。`);
      return;
    }
  }

  p.emperorUsedCount = (p.emperorUsedCount || 0) + 1;
  p.skillCooldownEnd = Date.now() + 180 * 1000;
  processActionDebuffTick();
  if (appState.gameOver) return;

  if (mode === 'shield') {
    p.imperialShieldUntil = Date.now() + 180 * 1000;
    pushLog('👑【天威震懾】護體金鐘開啟 180 秒，免疫下一次攻擊或偷竊。');
    renderGameView();
    schedulePlayerStateSync(true);
    openModal('🛡️ 天威震懾・金鐘護體', `
      <p>龍氣護體，接下來 <strong>180 秒</strong> 內免疫<b>下一次</b>攻擊或偷竊，並會揭露襲擊者背號。</p>
      <p style="font-size:0.8rem; color:var(--text-muted);">剩餘詔令次數：${2 - p.emperorUsedCount} / 2</p>
    `);
    return;
  }

  const targetRole = ROLES[appState.seatAssignments[targetSc] || 'ROLE_MILITIA'];
  const isLoyal = targetRole.faction === 'good';

  if (isLoyal) {
    p.hp = Math.min(p.maxHp, p.hp + 2);
    p.debuffs = [];
    applyRemoteSeatPatch(targetSc, {
      hp: targetData.maxHp ? Math.min(targetData.maxHp, (targetData.hp || 0) + 2) : targetData.hp,
      debuffs: [],
      remoteEventTs: nextRemoteEventTs(),
      remoteEventMsg: '👑 奉天承運！天子頒布【虎符徵召】，你的體力恢復 +2 ❤️ 並淨化所有異常狀態！'
    });
    pushLog(`👑【虎符徵召】#${targetNum} 號忠臣歸位，雙方各回 2 血並淨化異常。`);
    renderGameView();
    schedulePlayerStateSync(true);
    openModal('🤝 虎符徵召・忠臣歸位', `
      <p><strong>#${targetNum} 號玩家</strong> 響應虎符：雙方各回復 <strong>2 點</strong> 體力並淨化異常狀態。</p>
      <p style="font-size:0.8rem; color:var(--text-muted);">剩餘詔令次數：${2 - p.emperorUsedCount} / 2</p>
    `);
    return;
  }

  // 探到逆黨：徵召無效，且會向逆黨發出威懾密報。
  // 這一擊什麼都沒拿到（沒有回血、沒有淨化），依規則不該消耗詔令，
  // 因此把上方已扣的次數與冷卻退還——與「目標未報到」走同一種處理，
  // 否則皇帝掃到逆黨反而比掃到空號更虧（空號免費、逆黨要付一次詔令）。
  p.emperorUsedCount = Math.max(0, (p.emperorUsedCount || 0) - 1);
  p.skillCooldownEnd = 0;
  applyRemoteSeatPatch(targetSc, {
    remoteEventTs: nextRemoteEventTs(),
    remoteEventMsg: '👁️ 密報：你隱約感應到了當今【天子】的試探目光……'
  });
  pushLog(`👑【虎符徵召】#${targetNum} 號未應詔——逆黨身分已暴露，但未取得實際證據。`);
  openModal('👁️ 虎符徵召・無人應詔', `
    <p><strong>#${targetNum} 號玩家</strong> 沒有回應虎符。</p>
    <p style="font-size:0.86rem; color:#fca5a5;">對方不是忠臣，但這一擊也暴露了你正在試探。</p>
    <p style="font-size:0.8rem; color:var(--text-muted);">剩餘詔令次數：${2 - p.emperorUsedCount} / 2</p>
  `);
}

// ── 場地陷阱（千機魔匠） ───────────────────────────────────────

export function plantTrapAtSite(siteCode, siteTitle) {
  if (guardGameNotOver()) return;
  const p = appState.player;
  if (!p || p.roleId !== 'ROLE_TRAPSMITH') {
    openModal('🚫 權限不足', '<p>僅限【千機魔匠】可埋設機關陷阱。</p>');
    return;
  }
  if (p.hp <= 0) {
    showToast('☠️ 你已倒地，需要主持人補血（天恩）或解毒後才能行動');
    return;
  }
  const remain = skillRemainSec(p);
  if (remain > 0) {
    openModal('⏳ 機關冷卻中', `<p>【天羅地網】尚需 <strong>${remain} 秒</strong>。</p>`);
    return;
  }
  // review-high #5（低優先 TOCTOU）：兩名魔匠在同步傳播窗口內同時掃同一站點
  // 都會通過 scanner.js 的入口檢查，這裡寫入前再確認一次，後到者不覆蓋先到者。
  if (appState.roomMeta?.siteTraps?.[siteCode]) {
    openModal('⚠️ 已有機關', `<p>${siteTitle} 已埋有其他魔匠的【天羅地網】，本次未耗費冷卻。</p>`);
    return;
  }
  p.skillCooldownEnd = Date.now() + 90 * 1000;
  processActionDebuffTick();
  if (appState.gameOver) return;
  const deletedTs = appState.roomMeta.deletedTraps?.[siteCode] || 0;
  appState.roomMeta.siteTraps[siteCode] = {
    planterSeat: p.seatCode,
    planterName: p.name,
    siteTitle,
    damage: 2,
    plantedAt: Math.max(Date.now(), deletedTs + 1)
  };
  pushRoomMetaToSync();
  pushLog(`⚙️ 已在【${siteTitle}】埋設機關陷阱（2 點傷害）。`);
  renderGameView();
  schedulePlayerStateSync(true);
  openModal('⚙️【天羅地網】埋設成功', `
    <p>機關已埋伏於 <strong>${siteTitle}</strong>，之後任何非逆黨玩家掃描此站點都會觸發並承受 <strong>2 點</strong> 陷阱傷害。</p>
    <p style="font-size:0.8rem; color:var(--text-muted);">同陣營（邪教）與你自己不會觸發；觸發一次後陷阱即失效。</p>
  `);
}

/** 掃描站點時檢查是否有陷阱；觸發就解除並結算傷害。 */
export async function triggerSiteTrapIfArmed(siteCode, siteTitle) {
  const p = appState.player;
  if (!p) return false;
  const trap = appState.roomMeta.siteTraps[siteCode];
  if (!trap) return false;
  if (trap.planterSeat === p.seatCode) return false;
  const myRole = ROLES[p.roleId];
  if (myRole?.faction === 'evil') return false;

  if (!appState.roomMeta.deletedTraps) appState.roomMeta.deletedTraps = {};
  appState.roomMeta.deletedTraps[siteCode] = Math.max(Date.now(), (trap.plantedAt || 0) + 1);
  delete appState.roomMeta.siteTraps[siteCode];
  pushRoomMetaToSync();
  const dmg = await applyDamage(trap.damage || 2, `${siteTitle}・千機陷阱`);
  if (appState.lastDamageOutcome === 'shield') {
    if (!appState.gameOver) {
      openModal('🛡️ 金鐘護體・陷阱無效', `
        <p>你踏入 <strong>${siteTitle}</strong> 時觸發了預埋的機關，但【護體金鐘】替你完全擋下傷害（金鐘已消耗）！</p>
      `);
    }
    return true;
  }
  if (appState.lastDamageOutcome === 'guarded') {
    if (!appState.gameOver) {
      openModal('⚔️ 忠魂護駕・陷阱代扛', `
        <p>你踏入 <strong>${siteTitle}</strong> 時觸發了預埋的機關，但隊友以【忠魂護駕】替你代扛了本次傷害！</p>
      `);
    }
    return true;
  }
  pushLog(`⚙️ 觸發【${siteTitle}】的機關陷阱，受到 ${dmg} 點傷害！`);
  if (!appState.gameOver) {
    openModal('💥 觸發千機陷阱', `
      <p>你踏入 <strong>${siteTitle}</strong> 時觸發了預埋的機關！</p>
      <p style="color:#fca5a5; font-weight:700;">承受 ${dmg} 點傷害（陷阱基礎 2 點，防禦可減免）。</p>
    `);
  }
  return true;
}

// ── 討伐異獸（B 版移植） ───────────────────────────────────────

export function computeBeastWinRate(myPower, recPower) {
  const diff = myPower - recPower;
  // 平衡公式：戰力恰好達標時約 62% 勝率；低於推薦戰力時下降（最低 12%）；高於推薦戰力最高 88%
  const raw = 0.62 + diff * 0.09;
  return Math.min(0.88, Math.max(0.12, raw));
}

export function openBeastHuntModal() {
  if (guardGameNotOver()) return;
  const p = appState.player;
  if (!p) return;
  const disguised = appState.disguiseMode;
  const stats = getCombatStats(p);
  const power = stats.atk + stats.def;
  const cooldownMs = HUNT_COOLDOWN_SEC * 1000;
  const elapsed = Date.now() - (appState.lastBeastTime || 0);
  const canHunt = elapsed >= cooldownMs;
  const remainSec = canHunt ? 0 : Math.ceil((cooldownMs - elapsed) / 1000);

  const rows = BEAST_ORDER.map(key => {
    const b = BEAST_TIERS[key];
    const winPct = Math.round(computeBeastWinRate(power, b.recPower) * 100);
    const riskColor = winPct >= 65 ? '#86efac' : (winPct >= 40 ? '#fde047' : '#fca5a5');
    const winRateHtml = disguised
      ? '預估勝率：<strong style="color:var(--text-muted);">🙈 易容隱藏</strong>'
      : `預估勝率：<strong style="color:${riskColor};">${winPct}%</strong>`;
    return `
      <div class="item-row">
        <div>
          <div style="font-weight:700; color:var(--gold-light);">${b.icon} ${b.name}</div>
          <div style="font-size:0.74rem; color:var(--text-muted);">${b.desc}</div>
          <div style="font-size:0.72rem; margin-top:3px;">
            ${winRateHtml}（推薦戰力 ${b.recPower}）・賞銀 ${b.rewardGold} G
            ${b.dropHealPill ? '・掉【九轉回春丹】' : ''}${b.dropVenom ? '・掉毒蟲' : ''}${b.dropHerb ? '・掉靈草' : ''}
          </div>
        </div>
        <button type="button" class="btn ${(disguised || winPct >= 50) ? 'btn-evil' : 'btn-dark'} btn-sm"
                data-action="hunt-beast" data-tier="${key}" ${canHunt ? '' : 'disabled'}>
          ${canHunt ? '討伐' : `冷卻 ${remainSec}s`}
        </button>
      </div>
    `;
  }).join('');

  const powerBoxHtml = disguised
    ? '你的戰力：<strong style="color:var(--text-muted);">🙈 防窺易容中（點擊主畫面「顯露真身」檢視真實戰力與勝率）</strong>'
    : `你的戰力：<strong style="color:var(--gold-light);">${stats.atk} 攻 ＋ ${stats.def} 防 ＝ ${power}</strong>`;

  openModal(`🐉 荒野討伐崑崙異獸（冷卻 ${HUNT_COOLDOWN_SEC}s）`, `
    <p style="font-size:0.84rem; color:var(--text-muted);">
      討伐需消耗一次行動（冷卻 ${HUNT_COOLDOWN_SEC} 秒）。採動態勝率結算，苦戰勝出仍可能遭餘波擦傷；<strong>敗北將遭異獸狂暴反噬</strong>${appState.bloodMoon ? '（🌕 血月期間敗北額外 +2 傷）' : ''}。
    </p>
    <div style="background:var(--bg-input); padding:10px; border-radius:8px; margin:10px 0; font-size:0.84rem;">
      ${powerBoxHtml}
    </div>
    ${rows}
  `);
}

export async function huntBeast(tierKey) {
  if (guardGameNotOver()) return;
  const p = appState.player;
  const beast = BEAST_TIERS[tierKey];
  if (!p || p.hp <= 0) {
    showToast('☠️ 你已倒地，需要主持人補血（天恩）或解毒後才能行動');
    return;
  }
  if (!beast) return;

  const cooldownMs = HUNT_COOLDOWN_SEC * 1000;
  const elapsed = Date.now() - (appState.lastBeastTime || 0);
  if (elapsed < cooldownMs) {
    openModal('⏳ 荒野氣息未平', `<p>討伐冷卻中，請調息 <strong>${Math.ceil((cooldownMs - elapsed) / 1000)} 秒</strong>。</p>`);
    return;
  }
  appState.lastBeastTime = Date.now();
  processActionDebuffTick();
  if (appState.gameOver) return;

  const stats = getCombatStats(p);
  const power = stats.atk + stats.def;
  const winRate = computeBeastWinRate(power, beast.recPower);
  const win = Math.random() < winRate;

  if (win) {
    let goldGain = beast.rewardGold;
    if (hasTalent(p, 'TALENT_MINER')) goldGain = Math.round(goldGain * 1.5);
    p.gold += goldGain;
    const drops = [];
    if (beast.dropHerb) {
      const herbQty = hasTalent(p, 'TALENT_FARMER') ? beast.dropHerb * 2 : beast.dropHerb;
      addInventoryItem({ id: 'herb', name: '🌿 崑崙靈草', category: 'material', price: 12, qty: herbQty, desc: '煉藥材料（行商固定回收 12G）。' });
      drops.push(`靈草 ×${herbQty}`);
    }
    if (beast.dropVenom) {
      addInventoryItem({ id: 'venom', name: '🦂 異域毒蟲', category: 'material', price: 16, qty: beast.dropVenom, desc: '煉毒／解毒材料（行商固定回收 16G）。' });
      drops.push(`毒蟲 ×${beast.dropVenom}`);
    }
    if (beast.dropHealPill) {
      addInventoryItem({ id: 'heal_pill', name: '九轉回春丹', category: 'consumable', price: 38, qty: 1, desc: '【丹藥】立即回復 2 點體力並解除【裂傷】。' });
      drops.push('九轉回春丹 ×1');
    }
    let grazeNote = '';
    if (power < beast.recPower + 1 && Math.random() < 0.45) {
      const graze = await applyDamage(beast.grazeDmg || 2, `${beast.name}臨死反撲`);
      grazeNote = `<p style="color:#fca5a5; font-weight:700;">⚠️ 苦戰中遭異獸臨死反撲擦傷，體力 -${graze} ❤️！</p>`;
    }
    appState.roomMeta.beastHuntLog.unshift({ seat: p.seatCode, tier: tierKey, win: true, at: Date.now() });
    if (appState.roomMeta.beastHuntLog.length > 30) appState.roomMeta.beastHuntLog.length = 30;
    pushRoomMetaToSync();
    pushLog(`🐉 討伐【${beast.name}】成功，獲得 ${goldGain} G${drops.length ? ' 與 ' + drops.join('、') : ''}。`);
    renderGameView();
    schedulePlayerStateSync(true);
    if (!appState.gameOver) {
      const rateText = appState.disguiseMode ? '' : `（勝率 ${Math.round(winRate * 100)}%）`;
      openModal(`🏆 討伐大捷・${beast.name}`, `
        <p>你成功斬殺了 <strong>${beast.name}</strong>${rateText}。</p>
        <p style="color:var(--gold-light); font-weight:700;">賞銀 +${goldGain} G${drops.length ? '　掉落：' + drops.join('、') : ''}</p>
        ${grazeNote}
      `);
    }
    return;
  }

  appState.roomMeta.beastHuntLog.unshift({ seat: p.seatCode, tier: tierKey, win: false, at: Date.now() });
  if (appState.roomMeta.beastHuntLog.length > 30) appState.roomMeta.beastHuntLog.length = 30;
  pushRoomMetaToSync();
  const bloodMoonBonus = appState.bloodMoon ? 2 : 0;
  const dmg = await applyDamage(beast.failDamage + bloodMoonBonus, `${beast.name}狂暴猛襲${bloodMoonBonus ? '（血月狂暴）' : ''}`);
  pushLog(`🐉 討伐【${beast.name}】失利，負傷撤退扣除 ${dmg} 點！${bloodMoonBonus ? '（🌕 血月加成 +2）' : ''}`);
  if (!appState.gameOver) {
    const rateText = appState.disguiseMode ? '' : `（勝率 ${Math.round(winRate * 100)}%）`;
    openModal(`💥 討伐失利・${beast.name}`, `
      <p>不敵 <strong>${beast.name}</strong> 的狂暴猛襲${rateText}。</p>
      <p style="color:#fca5a5; font-weight:700;">負傷撤退，體力扣除 ${dmg} 點（進入 ${HUNT_COOLDOWN_SEC} 秒冷卻）。</p>
      <p style="font-size:0.8rem; color:var(--text-muted);">建議先到行商添購神兵寶甲提升戰力。</p>
    `);
  }
}

// ── 主畫面渲染 ─────────────────────────────────────────────────

export function renderGameView() {
  const p = appState.player;
  if (!p) return;
  const role = ROLES[p.roleId];
  const disguised = appState.disguiseMode;
  const stats = getCombatStats(p);

  document.getElementById('hudRoomLabel').textContent = appState.roomId;
  document.getElementById('hudSeatBadge').textContent = `#${p.seatNum}`;
  document.getElementById('hudPlayerName').textContent = p.name;

  const disguiseBtn = document.getElementById('disguiseToggleBtn');
  disguiseBtn.textContent = disguised ? '👁️ 顯露真身' : '🙈 開啟防窺';

  const factionTag = document.getElementById('hudFactionTag');
  if (disguised || role.faction === 'good') {
    factionTag.textContent = '忠良陣營';
    factionTag.className = 'faction-tag faction-good';
  } else {
    factionTag.textContent = '邪教陣營';
    factionTag.className = 'faction-tag faction-evil';
  }

  document.getElementById('hudRoleIcon').textContent = disguised ? '🛡️' : role.icon;
  document.getElementById('hudRoleName').textContent = disguised ? '民兵（防窺易容）' : role.name;
  document.getElementById('hudRolePassive').textContent = disguised
    ? '防窺已啟動：對外隱藏真實職業與血量（點擊右上角「顯露真身」查看）'
    : (p.talent ? `覺醒天賦：${talentLabel(p)}` : role.passive);

  // 防窺狀態一律顯示民兵基準（6/6 ❤️、攻 2 / 防 1 加可見裝備）與隱藏專屬狀態膠囊，避免旁觀者一眼拆穿。
  const visibleStats = (() => {
    if (!disguised) return stats;
    let atk = 2;
    let def = 1;
    Object.values(p.equipment || {}).forEach(eq => {
      if (eq && eq.id !== 'ITEM_DRAGON_MASK') {
        atk += (eq.atk || 0);
        def += (eq.def || 0);
      }
    });
    return { atk, def };
  })();
  document.getElementById('hudHpVal').textContent = disguised ? '6 / 6 ❤️' : `${p.hp} / ${p.maxHp} ❤️`;
  document.getElementById('hudGoldVal').textContent = `${p.gold} G`;
  document.getElementById('hudCombatVal').textContent = `攻 ${visibleStats.atk} / 防 ${visibleStats.def}`;

  const debuffBox = document.getElementById('hudDebuffBox');
  const debuffLabelMap = {
    bleed: '🩸 裂傷（行動損血）',
    poison: '☠️ 普通中毒',
    super_poison: '🕷️ 崑崙奇毒',
    confused: '🌀 心神不寧'
  };
  const pills = [];
  if (!disguised) {
    if (p.debuffs && p.debuffs.length > 0) {
      pills.push(...p.debuffs.map(d => `<span class="debuff-pill">${debuffLabelMap[d] || d}</span>`));
    }
    if (hasDragonMaskEquipped(p)) pills.push('<span class="debuff-pill">🐲 龍影假面（承傷 ×2）</span>');
    if (p.imperialShieldUntil && Date.now() < p.imperialShieldUntil) pills.push('<span class="debuff-pill">🛡️ 護體金鐘</span>');
    const guardLink = appState.roomMeta.guardLinks[p.seatCode];
    if (guardLink && guardLink.expiresAt > Date.now()) pills.push('<span class="debuff-pill">⚔️ 忠魂護駕（有人代扛）</span>');
  }

  debuffBox.innerHTML = disguised
    ? '<span style="font-size:0.75rem; color:var(--text-muted);">🙈 防窺狀態・狀態明細已隱藏</span>'
    : (pills.length === 0
      ? '<span style="font-size:0.75rem; color:var(--text-muted);">氣息平穩・無異常狀態</span>'
      : pills.join(''));

  // 煉藥/製毒爐只有這兩個職業且非防窺易容時才顯示，其餘情況完全隱藏。
  const canCraft = !disguised && (p.roleId === 'ROLE_HERBALIST' || p.roleId === 'ROLE_POISON_LORD');
  const mainActionGrid = document.getElementById('mainActionGrid');
  const craftEntryBtn = document.getElementById('craftEntryBtn');
  if (canCraft) {
    mainActionGrid.style.gridTemplateColumns = '1fr 1fr';
    craftEntryBtn.classList.remove('is-hidden');
    craftEntryBtn.textContent = p.roleId === 'ROLE_HERBALIST' ? '⚗️ 神農煉丹爐' : '☠️ 萬毒煉蠱爐';
  } else {
    mainActionGrid.style.gridTemplateColumns = '1fr 1fr';
    craftEntryBtn.classList.add('is-hidden');
  }

  renderSkillPanel(p, role, disguised);
  renderEquipment(p, disguised);
  renderInventory(p, disguised);
  renderPuzzleProgress();
  renderTrapPanel(p, disguised);

  const logHtml = disguised
    ? '<div class="log-entry" style="color:var(--text-muted);">🙈 防窺易容已啟動，戰報明細已隱藏（點擊「顯露真身」檢視完整紀錄）</div>'
    : appState.logs.map(line => `<div class="log-entry">${escapeHtml(line)}</div>`).join('');
  document.getElementById('eventLogList').innerHTML = logHtml;
}

let skillCooldownTickerId = null;

function stopSkillCooldownTicker() {
  if (skillCooldownTickerId) {
    clearInterval(skillCooldownTickerId);
    skillCooldownTickerId = null;
  }
}

function ensureSkillCooldownTicker() {
  if (skillCooldownTickerId) return;
  skillCooldownTickerId = setInterval(() => {
    const p = appState.player;
    const el = document.querySelector('#roleSkillPanel [data-skill-cd]');
    if (!p || !el || appState.activeView !== 'gameView' || appState.disguiseMode) {
      stopSkillCooldownTicker();
      return;
    }
    const remain = skillRemainSec(p);
    if (remain > 0) {
      el.textContent = `冷卻中 ${remain}s`;
      el.style.color = '#fca5a5';
    } else {
      el.textContent = '可施展';
      el.style.color = '#86efac';
      stopSkillCooldownTicker();
    }
  }, 1000);
}

function renderSkillPanel(p, role, disguised) {
  const panel = document.getElementById('roleSkillPanel');
  if (!panel) return;
  if (disguised) {
    stopSkillCooldownTicker();
    panel.innerHTML = `
      <div style="font-size:0.84rem; color:var(--text-main);">
        <strong style="color:var(--gold-light);">【鄉勇巡哨】</strong>：防窺狀態下隱藏專屬技能詳情，點擊「顯露真身」查看。
      </div>
    `;
    return;
  }

  const remain = skillRemainSec(p);
  const cdTag = remain > 0
    ? `<span data-skill-cd style="color:#fca5a5; font-weight:700;">冷卻中 ${remain}s</span>`
    : '<span data-skill-cd style="color:#86efac; font-weight:700;">可施展</span>';
  const usesTag = (p.roleId === 'ROLE_EMPEROR')
    ? `　剩餘詔令：${2 - (p.emperorUsedCount || 0)} / 2`
    : '';

  panel.innerHTML = `
    <div style="font-size:0.84rem; color:var(--text-main);">
      <strong style="color:var(--gold-light);">【${role.skillName}】</strong>：${role.passive}
    </div>
    <div style="font-size:0.78rem; color:var(--text-muted); margin-top:8px;">
      冷卻 ${role.cooldownSec || 120} 秒　目前：${cdTag}${usesTag}
    </div>
    <button type="button" class="btn btn-gold btn-block btn-sm" data-action="open-role-skill" style="margin-top:10px;">
      ⚡ 施展【${role.skillName}】
    </button>
  `;
  if (remain > 0) ensureSkillCooldownTicker();
  else stopSkillCooldownTicker();
}

function renderEquipment(p, disguised = false) {
  const slotDefs = [
    { key: 'weapon', label: '武器槽' },
    { key: 'armor', label: '防具槽' },
    { key: 'trinket1', label: '隨身道具1' },
    { key: 'trinket2', label: '隨身道具2' }
  ];
  document.getElementById('equipSlotsGrid').innerHTML = slotDefs.map(s => {
    const item = p.equipment[s.key];
    if (!item || (disguised && item.id === 'ITEM_DRAGON_MASK')) {
      return `
        <div class="equip-slot empty" data-action="inspect-equip" data-slot="${s.key}">
          <span class="equip-slot-type">${s.label}</span>
          <span class="equip-slot-name" style="color:var(--text-muted);">未裝備</span>
        </div>
      `;
    }
    return `
      <div class="equip-slot" data-action="inspect-equip" data-slot="${s.key}">
        <span class="equip-slot-type">${s.label}</span>
        <span class="equip-slot-name">${item.name}</span>
      </div>
    `;
  }).join('');
}

function renderInventory(p, disguised) {
  const visibleItems = p.inventory.filter(item => !(disguised && (item.id === 'altar_core' || item.id === 'ITEM_DRAGON_MASK')));
  document.getElementById('bagCountBadge').textContent = `${visibleItems.length} 類物品`;
  const invList = document.getElementById('inventoryList');
  if (visibleItems.length === 0) {
    invList.innerHTML = '<div style="text-align:center; color:var(--text-muted); font-size:0.82rem; padding:12px 0;">行囊空空，快去掃描 SITE_HERB_VALLEY 或 KUNLUN_EXPLORE 探索！</div>';
    return;
  }
  invList.innerHTML = visibleItems.map(item => {
    let btnHtml = '';
    if (item.id === 'poison_vial' || item.id === 'super_poison_pill') {
      btnHtml = `<button type="button" class="btn btn-evil btn-sm" data-action="use-item" data-item-id="${item.id}">施毒</button>`;
    } else if (item.category === 'consumable') {
      btnHtml = `<button type="button" class="btn btn-good btn-sm" data-action="use-item" data-item-id="${item.id}">服用</button>`;
    } else if (['weapon', 'armor', 'trinket'].includes(item.category)) {
      btnHtml = `<button type="button" class="btn btn-gold btn-sm" data-action="equip-item" data-item-id="${item.id}">裝備</button>`;
    }
    return `
      <div class="item-row">
        <div style="cursor:pointer;" data-action="inspect-bag-item" data-item-id="${item.id}">
          <div style="font-weight:700; font-size:0.88rem; color:var(--gold-light);">${item.name} ×${item.qty}</div>
          <div style="font-size:0.75rem; color:var(--text-muted);">${item.desc || ''}</div>
        </div>
        ${btnHtml}
      </div>
    `;
  }).join('');
}

function renderPuzzleProgress() {
  document.getElementById('fourSymbolsGrid').innerHTML = [1, 2, 3, 4].map(idx => {
    const pz = FOUR_SYMBOL_PUZZLES[idx];
    const solved = !!(appState.puzzlesSolved && appState.puzzlesSolved[idx]);
    const unlocked = !!(appState.stelesUnlocked && appState.stelesUnlocked[idx]);
    const hintFound = !!(appState.steleHintsFound && appState.steleHintsFound[idx]);
    let badge = '🔒';
    let subText = hintFound ? '已獲提示碑文・待掃碑解鎖' : '須掃描實體殘碑 QR 解鎖';
    if (solved) {
      badge = '✅';
      subText = `已拓印秘數：【${pz.digit}】`;
    } else if (unlocked) {
      badge = '🔓';
      subText = '已解鎖・點擊參悟古陣考題';
    }
    return `
      <div class="four-cell ${solved ? 'solved' : ''}" style="cursor:pointer;" data-action="open-stele-cell" data-puzzle-idx="${idx}">
        <div style="font-weight:800; font-size:0.84rem; color:${solved ? '#86efac' : 'var(--gold-light)'};">
          ${badge} ${pz.name}
        </div>
        <div style="font-size:0.74rem; color:var(--text-muted); margin-top:3px;">
          ${subText}
        </div>
      </div>
    `;
  }).join('');
}

function renderTrapPanel(p, disguised = false) {
  const box = document.getElementById('trapPanelBox');
  if (!box) return;
  const traps = Object.entries(appState.roomMeta.siteTraps);
  const isTrapMaster = p.roleId === 'ROLE_TRAPSMITH';
  const card = document.getElementById('trapPanelCard');
  if (disguised) {
    if (card) card.classList.add('is-hidden');
    return;
  }
  if (card) card.classList.toggle('is-hidden', !isTrapMaster && traps.length === 0);

  if (traps.length === 0 && !isTrapMaster) {
    box.innerHTML = '<span style="font-size:0.76rem; color:var(--text-muted);">全場尚無已埋設的機關陷阱。</span>';
    return;
  }

  const rows = traps.map(([code, t]) => {
    const mine = t.planterSeat === p.seatCode;
    return `<div style="font-size:0.76rem; padding:3px 0;">
      ${mine ? '⚙️ 你的陷阱' : '⚠️ 敵方機關'}：<strong>${t.siteTitle}</strong>
      <span style="color:var(--text-muted);">（${t.damage} 點傷害${mine ? '・只對敵營生效' : '・掃描即觸發'}）</span>
    </div>`;
  }).join('');

  box.innerHTML = `
    ${rows}
    ${isTrapMaster ? '<div style="font-size:0.74rem; color:var(--gold-light); margin-top:6px;">你是【千機魔匠】：掃描任一場地站點即可在該處埋設陷阱。</div>' : ''}
  `;
}

// ── 日誌與行囊 ─────────────────────────────────────────────────

export function pushLog(msg) {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  appState.logs.unshift(`[${hh}:${mm}] ${msg}`);
  if (appState.logs.length > 25) appState.logs.length = 25;
  if (appState.activeView === 'gameView') renderGameView();
}

export function addInventoryItem(itemObj) {
  const p = appState.player;
  if (!p) return;
  // L6: 夜鶯「妙手空空」等從遠端 shard 傳來的輕量物品只有 id（甚至缺 desc），
  // 直接塞進行囊會出現名稱／描述空白的道具。這裡統一從 data.js 的 SHOP_CATALOG
  // 按 id 補齊 name/desc/category/price 等欄位——一處修復覆蓋所有「來自 shard 的輕量物品」
  // 路徑，不必逐個改動取得物品的來源函式。
  const catalogDef = lookupItemDef(itemObj.id);
  if (catalogDef) {
    itemObj = { ...catalogDef, ...itemObj, name: itemObj.name || catalogDef.name, desc: itemObj.desc || catalogDef.desc };
  }
  const found = p.inventory.find(i => i.id === itemObj.id);
  if (found) {
    found.qty += (itemObj.qty || 1);
  } else {
    p.inventory.push({ ...itemObj, qty: itemObj.qty || 1 });
  }
}

// ── 探索 ───────────────────────────────────────────────────────

export async function handleExploreSite() {
  if (guardGameNotOver()) return;
  const p = appState.player;
  if (!p || p.hp <= 0) {
    showToast('☠️ 你已倒地，需要主持人補血（天恩）或解毒後才能行動');
    return;
  }
  const now = Date.now();
  const cooldownMs = 30000;
  const elapsed = now - appState.lastExploreTime;

  if (elapsed < cooldownMs) {
    const remain = Math.ceil((cooldownMs - elapsed) / 1000);
    openModal('⏳ 秘境氣息未平', `<p>探索冷卻中，請調息 <strong>${remain} 秒</strong> 後再行探索。</p>`);
    return;
  }

  appState.lastExploreTime = now;
  processActionDebuffTick();
  if (appState.gameOver) return;

  const r = Math.random();
  if (r < 0.36) {
    const qty = hasTalent(p, 'TALENT_FARMER') ? 2 : 1;
    addInventoryItem({
      id: 'herb', name: '🌿 崑崙靈草', category: 'material', price: 12, qty,
      desc: '煉藥材料（行商固定回收 12G）。'
    });
    pushLog(`秘境採藥成功！獲得【崑崙靈草】×${qty}。`);
    openModal('🌿 採得崑崙靈草', `<p>你在靈脈石縫中採得 <strong>崑崙靈草 ×${qty}</strong>！</p>`);
  } else if (r < 0.68) {
    addInventoryItem({
      id: 'venom', name: '🦂 異域毒蟲', category: 'material', price: 16, qty: 1,
      desc: '煉毒／解毒材料（行商固定回收 16G）。'
    });
    pushLog('秘境捕獲【異域毒蟲】×1。');
    openModal('🦂 捕獲異域毒蟲', '<p>你小心翼翼裝入竹筒，獲得 <strong>異域毒蟲 ×1</strong>！</p>');
  } else if (r < 0.86) {
    let goldGain = 25 + Math.floor(Math.random() * 21);
    if (hasTalent(p, 'TALENT_MINER')) goldGain = Math.round(goldGain * 1.5);
    p.gold += goldGain;
    pushLog(`在古修洞府尋獲碎銀 ${goldGain} G！`);
    openModal('💰 洞府遺珍', `<p>你打開塵封石匣，獲得 <strong>${goldGain} G</strong> 銀兩！</p>`);
  } else {
    const dmg = await applyDamage(2, '崑崙守護異獸');
    pushLog(`遭遇崑崙守護異獸襲擊，體力 -${dmg}！`);
    if (!appState.gameOver) {
      openModal('🐉 遭遇異獸襲擊', `<p>守護異獸撲擊而來，你受到 <strong>${dmg} 點</strong> 傷害（防禦已減免）。</p>`);
    }
  }
  renderGameView();
  schedulePlayerStateSync(true);
}

export async function handleHerbValleySite() {
  if (guardGameNotOver()) return;
  const p = appState.player;
  if (!p || p.hp <= 0) {
    showToast('☠️ 你已倒地，需要主持人補血（天恩）或解毒後才能行動');
    return;
  }
  const now = Date.now();
  const cooldownMs = 180000;
  const elapsed = now - (appState.lastHerbValleyTime || 0);
  if (elapsed < cooldownMs) {
    const remain = Math.ceil((cooldownMs - elapsed) / 1000);
    openModal('⏳ 秘谷靈氣未復', `<p>神農秘谷採集冷卻中（每人 3 分鐘），請調息 <strong>${remain} 秒</strong> 後再行採集。</p>`);
    return;
  }
  appState.lastHerbValleyTime = now;
  processActionDebuffTick();
  if (appState.gameOver) return;

  const isFarmer = hasTalent(p, 'TALENT_FARMER');
  const herbQty = isFarmer ? 2 : 1;
  addInventoryItem({
    id: 'herb', name: '🌿 崑崙靈草', category: 'material', price: 12, qty: herbQty,
    desc: '煉藥材料（行商固定回收 12G）。'
  });
  let extraMsg = '';
  if (Math.random() < 0.35) {
    addInventoryItem({
      id: 'venom', name: '🦂 異域毒蟲', category: 'material', price: 16, qty: 1,
      desc: '煉毒／解毒材料（行商固定回收 16G）。'
    });
    extraMsg = '，並順手捕獲 <strong>異域毒蟲 ×1</strong>';
  }
  pushLog(`🌿 探索神農秘谷，採得【崑崙靈草】×${herbQty}${extraMsg ? '與【異域毒蟲】×1' : ''}！`);
  renderGameView();
  schedulePlayerStateSync(true);
  openModal('🌿 神農秘谷採集成功', `<p>你採集到了 <strong>崑崙靈草 ×${herbQty}</strong>${extraMsg}！${isFarmer ? '<br/><span style="color:var(--gold-light);">🌿【菜農】天賦生效：雙倍採收！</span>' : ''}</p>`);
}

// ── 行商 ───────────────────────────────────────────────────────

export function openMerchantModal() {
  if (guardGameNotOver()) return;
  const p = appState.player;
  if (!p || p.hp <= 0) {
    showToast('☠️ 你已倒地，需要主持人補血（天恩）或解毒後才能行動');
    return;
  }
  const isEloquent = hasTalent(p, 'TALENT_ELOQUENT');
  const discount = isEloquent ? 0.8 : 1;
  const sellRate = isEloquent ? 0.8 : 0.7;

  const buyListHtml = SHOP_CATALOG.map(item => {
    const finalPrice = Math.round(item.price * discount);
    return `
      <div class="item-row">
        <div>
          <div style="font-weight:700; color:var(--gold-light);">${item.name}（${finalPrice} G）</div>
          <div style="font-size:0.74rem; color:var(--text-muted);">${item.desc}</div>
        </div>
        <button type="button" class="btn btn-gold btn-sm" data-action="buy-shop-item" data-item-id="${item.id}" data-price="${finalPrice}">購買</button>
      </div>
    `;
  }).join('');

  const sellable = p.inventory.filter(i => getItemSellPrice(i, p) !== null);
  const sellListHtml = sellable.length === 0
    ? '<div style="font-size:0.8rem; color:var(--text-muted);">行囊內無可出售物品</div>'
    : sellable.map(item => {
        const sellPrice = getItemSellPrice(item, p);
        return `
          <div class="item-row">
            <div>
              <strong style="font-size:0.85rem;">${item.name} ×${item.qty}</strong>
              <div style="font-size:0.72rem; color:var(--text-muted);">回收價（${Math.round(sellRate * 100)}%）：${sellPrice} G</div>
            </div>
            <button type="button" class="btn btn-dark btn-sm" data-action="sell-bag-item" data-item-id="${item.id}" data-sell-price="${sellPrice}">出售 +${sellPrice}G</button>
          </div>
        `;
      }).join('');

  openModal('🏪 迷陣黑市行商驛站', `
    <div style="margin-bottom:10px; font-weight:700; color:var(--gold-light);">
      隨身銀兩：${p.gold} G ${isEloquent ? '（🗣️ 辯才：購買 8 折／回收 80% 生效中）' : ''}
    </div>
    <div style="font-weight:700; font-size:0.84rem; margin-bottom:6px; color:var(--text-muted);">【購買丹藥與神兵護甲】</div>
    ${buyListHtml}
    <div style="font-weight:700; font-size:0.84rem; margin:12px 0 6px; color:var(--text-muted);">【行商回收（${isEloquent ? '80%' : '70%'}／靈草 ${isEloquent ? 15 : 12}G／毒蟲 ${isEloquent ? 20 : 16}G）】</div>
    ${sellListHtml}
  `);
}

// ── 殘碑考題與提示碑文 ───────────────────────────────────────────

export function unlockSteleByScan(idx) {
  const pz = FOUR_SYMBOL_PUZZLES[idx];
  if (!pz) return;
  if (!appState.stelesUnlocked) appState.stelesUnlocked = { 1: false, 2: false, 3: false, 4: false };
  if (!appState.stelesUnlocked[idx]) {
    appState.stelesUnlocked[idx] = true;
    pushLog(`🔓 親臨掃描【${pz.name}】，殘碑封印已解除，現可參悟碑上古陣謎題！`);
    renderGameView();
  }
  openPuzzleChallengeModal(idx);
}

export function unlockSteleHintByScan(idx) {
  const pz = FOUR_SYMBOL_PUZZLES[idx];
  if (!pz) return;
  if (!appState.steleHintsFound) appState.steleHintsFound = { 1: false, 2: false, 3: false, 4: false };
  appState.steleHintsFound[idx] = true;
  pushLog(`📜 掃描提示碑文，獲得【${pz.name}】破題線索！`);
  renderGameView();
  openModal(`📜 提示碑文・${pz.name}`, `
    <div style="background:rgba(212,175,55,0.1); padding:12px; border-radius:8px; border:1px solid var(--border-gold-strong); font-size:0.88rem; color:var(--gold-light); line-height:1.6;">
      ${pz.hint}
    </div>
    <p style="font-size:0.8rem; color:var(--text-muted); margin-top:10px;">
      線索已收錄，前往掃描 <strong>${pz.name}</strong>（<code>${pz.siteCode}</code>）即可解鎖考題並作答！
    </p>
  `);
}

export function openSteleLockedInfoModal(idx) {
  const pz = FOUR_SYMBOL_PUZZLES[idx];
  if (!pz) return;
  const hintFound = !!(appState.steleHintsFound && appState.steleHintsFound[idx]);
  openModal(`🔒 ${pz.name}（尚未掃描解鎖）`, `
    <p style="font-size:0.88rem; color:#d1d5db; margin-top:0;">
      此殘碑目前仍被古陣霧氣籠罩，<strong>必須親臨場地掃描【${pz.name}】（<code>${pz.siteCode}</code>）</strong> 後方可解鎖題目並作答！
    </p>
    ${hintFound
      ? `<div style="background:var(--bg-input); padding:10px; border-radius:8px; border:1px solid var(--border-gold); font-size:0.82rem; color:var(--gold-light); margin-bottom:12px;">${pz.hint}</div>`
      : '<p style="font-size:0.78rem; color:var(--text-muted);">💡 提示：場地各處亦散落著「提示碑文」QR Code，掃描後可預先獲得破題線索。</p>'
    }
    <button type="button" class="btn btn-gold btn-block" data-action="open-scanner">📷 開啟掃碼器前往掃描殘碑</button>
  `);
}

export function openPuzzleChallengeModal(idx) {
  const pz = FOUR_SYMBOL_PUZZLES[idx];
  if (!pz) return;
  const hintFound = !!(appState.steleHintsFound && appState.steleHintsFound[idx]);
  const hintBlockHtml = hintFound
    ? `<div style="background:rgba(212,175,55,0.1); padding:10px; border-radius:8px; border:1px solid var(--border-gold-strong); font-size:0.8rem; color:var(--gold-light); margin-bottom:10px;">${pz.hint}</div>`
    : '<div style="font-size:0.76rem; color:var(--text-muted); margin-bottom:10px;">（尚未掃描此碑對應的「提示碑文 QR Code」，若覺得題目深奧可先尋找提示碑文）</div>';

  if (appState.puzzlesSolved && appState.puzzlesSolved[idx]) {
    openModal(`🗿 ${pz.name}（已拓印破除）`, `
      <p style="font-size:0.88rem; color:#d1d5db; margin-top:0;">${pz.question}</p>
      ${hintBlockHtml}
      <p style="color:#86efac; font-weight:800;">✅ 碑文金光流轉，你已成功拓印秘數：【<span style="font-size:1.15rem;">${pz.digit}</span>】。</p>
    `);
    return;
  }

  if (!appState.stelesUnlocked || !appState.stelesUnlocked[idx]) {
    openSteleLockedInfoModal(idx);
    return;
  }

  const optionBtnsHtml = Array.isArray(pz.options) && pz.options.length > 0
    ? pz.options.map(opt => `
        <button type="button" class="btn btn-dark btn-block" style="text-align:left; margin-bottom:6px;"
                data-action="submit-puzzle-answer" data-puzzle-idx="${idx}" data-choice="${opt.key}">
          ${opt.label}
        </button>
      `).join('')
    : `
      <div style="margin:12px 0;">
        <label class="field-label" for="puzzleAnswerInput">請輸入破碑答案（答錯將受碑靈反噬扣 1 點體力）</label>
        <input type="text" id="puzzleAnswerInput" placeholder="請輸入答案" />
      </div>
      <button type="button" class="btn btn-gold btn-block" data-action="submit-puzzle-answer" data-puzzle-idx="${idx}">
        拓印殘碑碎片
      </button>
    `;

  openModal(`🗿 參悟【${pz.name}】`, `
    <p style="font-size:0.9rem; color:var(--gold-light); font-weight:700; line-height:1.6; margin-top:0;">${pz.question}</p>
    ${hintBlockHtml}
    <div style="font-size:0.8rem; color:var(--text-muted); margin-bottom:8px;">請選擇正確的古陣真訣（答錯將觸發陣法反噬扣 1 點體力）：</div>
    ${optionBtnsHtml}
  `);
}

export async function verifyPuzzleAnswer(idx, choiceKey = null) {
  if (guardGameNotOver()) return;
  const pz = FOUR_SYMBOL_PUZZLES[idx];
  if (!pz) return;
  const ans = choiceKey !== null && choiceKey !== undefined
    ? String(choiceKey).trim()
    : (document.getElementById('puzzleAnswerInput')?.value || '').trim();

  if (!appState.player || appState.player.hp <= 0) {
    openModal('☠️ 無法行動', '<p>你已倒地，需先由太醫【回春妙手】或主持人天恩救援。</p>');
    return;
  }

  if (pz.answers.includes(ans)) {
    appState.puzzlesSolved[idx] = true;
    pushLog(`成功破解【${pz.name}】，拓印秘數「${pz.digit}」！`);
    try { pushRoomMetaToSync(); } catch (_) {}
    renderGameView();
    openModal('✅ 拓印成功！', `<p>碑文金光大盛，你已成功拓印 <strong>${pz.name}</strong> 秘數：【<strong>${pz.digit}</strong>】！</p>`);
    return;
  }

  const dmg = await applyDamage(1, `${pz.name}碑靈反噬`);
  pushLog(`破解【${pz.name}】答錯，受陣法反噬扣 ${dmg} 點體力！`);
  renderGameView();
  schedulePlayerStateSync(true);
  if (!appState.gameOver) {
    openModal(`❌ 碑靈反噬（體力 -${dmg}）`, `
      <p>答案錯誤，殘碑震出護陣罡氣，扣除了 <strong>${dmg} 點</strong> 體力！</p>
      <p style="color:var(--gold-light); font-size:0.84rem; background:var(--bg-input); padding:10px; border-radius:8px;">${pz.hint}</p>
    `);
  }
}

export function openAltarBreakModal() {
  if (guardGameNotOver()) return;
  const p = appState.player;
  const allFourSolved = [1, 2, 3, 4].every(k => appState.puzzlesSolved[k]);
  const hasCore = p.inventory.some(i => i.id === 'altar_core');
  const hasRelic = p.inventory.some(i => i.id === 'relic_jade');

  openModal('⛩️ 八門長生陣・陣眼祭壇', `
    <div style="background:var(--bg-input); padding:10px; border-radius:8px; font-size:0.84rem; margin-bottom:12px;">
      <div>四象殘碑集齊：${allFourSolved ? '<span style="color:#86efac; font-weight:700;">✅ 已集齊四碑</span>' : '<span style="color:#fca5a5;">❌ 尚未集齊</span>'}</div>
      <div style="margin-top:4px;">崑崙陣眼核心：${hasCore ? '<span style="color:#86efac; font-weight:700;">✅ 已持有核心</span>' : '<span style="color:#fca5a5;">❌ 需擊敗方士奪取</span>'}</div>
      <div style="margin-top:4px;">崑崙古玉（替代線索）：${hasRelic ? '<span style="color:#86efac;">✅ 已持有</span>' : '<span style="color:var(--text-muted);">— 無</span>'}</div>
    </div>
    <div style="margin-bottom:12px;">
      <label class="field-label" for="altarMantraInput">五行真言驗證</label>
      <input type="password" id="altarMantraInput" maxlength="6" placeholder="請輸入 6 位五行真言" />
    </div>
    <button type="button" class="btn btn-gold btn-block" data-action="submit-altar-mantra">
      🔥 啟動五行破陣儀式
    </button>
  `);
}

export function verifyAltarMantra() {
  if (guardGameNotOver()) return;
  const p = appState.player;
  if (!p) return;
  if (p.hp <= 0) {
    openModal('☠️ 無法行動', '<p>你已倒地，需先由太醫【回春妙手】或主持人天恩救援。</p>');
    return;
  }

  // 破陣前置一律在這裡擋，不能只擋在彈窗的顯示層。
  // 否則任何人只要知道真言就能直接破陣，四象殘碑與陣眼核心等於沒有意義。
  const allFourSolved = [1, 2, 3, 4].every(k => appState.puzzlesSolved[k]);
  const hasCore = p.inventory.some(i => i.id === 'altar_core');
  const hasRelic = p.inventory.some(i => i.id === 'relic_jade');
  if (!allFourSolved) {
    openModal('🚫 陣眼沉寂', '<p>四象殘碑尚未集齊，陣眼感應不到五行共鳴。</p>');
    return;
  }
  if (!hasCore && !hasRelic) {
    openModal('🚫 缺少陣眼核心', '<p>需先擊敗方士奪得【崑崙古玉】或持有【崑崙陣眼核心】。</p>');
    return;
  }

  const code = (document.getElementById('altarMantraInput')?.value || '').trim();
  if (code === ALTAR_MANTRA) {
    appState.altarBroken = true;
    pushLog('🎉 6 位五行真言應驗！八門長生陣徹底瓦解，忠良陣營獲得最終勝利！');
    // 忠良勝利條件（README:188）：破陣即勝。declareVictory 會寫入
    // appState.gameOver、把結果與 puzzlesSolved／altarBroken 一起掛上 roomMeta
    // 隨 retained 房間文件全場同步，並彈出勝負視窗。
    // 過去這裡只開一個「長生陣破」的說明彈窗，勝負狀態完全沒有記錄，
    // 於是破陣後照樣可以繼續打、刺殺皇帝也照樣只顯示「已倒地」。
    declareVictory('good', '五行真言應驗，八門長生陣瓦解。');
  } else {
    openModal('⚠️ 真言有誤', '<p>陣眼祭壇毫無動靜，請確認 6 位五行真言後再試。</p>');
  }
}

// ── 煉藥爐 ─────────────────────────────────────────────────────

export function openCraftFurnaceModal() {
  if (guardGameNotOver()) return;
  const p = appState.player;
  if (!p || (p.roleId !== 'ROLE_HERBALIST' && p.roleId !== 'ROLE_POISON_LORD')) {
    openModal('🚫 權限不足', '<p>僅限【百草先生】與【五毒教主】擁有煉藥／製毒技能權限！</p>');
    return;
  }
  if (p.hp <= 0) {
    showToast('☠️ 你已倒地，無法開爐煉製');
    return;
  }

  const herbs = p.inventory.find(i => i.id === 'herb')?.qty || 0;
  const venoms = p.inventory.find(i => i.id === 'venom')?.qty || 0;
  const isHerbalist = p.roleId === 'ROLE_HERBALIST';

  const recipeButtons = isHerbalist
    ? `
      <button type="button" class="btn btn-good" data-action="craft-potion" data-recipe="heal_pill">
        💊 煉製【九轉回春丹】（+2 體力／解裂傷・需 1 靈草）
      </button>
      <button type="button" class="btn btn-good" data-action="craft-potion" data-recipe="detox_pill">
        ✨ 煉製【清心解毒丸】（清除中毒與奇毒・需 1 靈草 + 1 毒蟲）
      </button>
    `
    : `
      <button type="button" class="btn btn-evil" data-action="craft-potion" data-recipe="poison_vial">
        ☠️ 煉製【五毒散】（對目標下毒・需 1 毒蟲）
      </button>
      <button type="button" class="btn btn-evil" data-action="craft-potion" data-recipe="super_poison_pill">
        🕷️ 煉製【劇毒蠱丸】（對目標種下奇毒・需 1 靈草 + 1 毒蟲）
      </button>
    `;

  const recipeNote = isHerbalist
    ? '💊 九轉回春丹：<strong>1 靈草</strong>　✨ 清心解毒丸：<strong>1 靈草 ＋ 1 毒蟲</strong>'
    : '☠️ 五毒散：<strong>1 毒蟲</strong>　🕷️ 劇毒蠱丸：<strong>1 靈草 ＋ 1 毒蟲</strong>';

  openModal(isHerbalist ? '⚗️ 神農煉丹爐（百草先生專屬）' : '☠️ 萬毒煉蠱爐（五毒教主專屬）', `
    <p style="font-size:0.84rem; color:var(--text-muted);">
      當前材料：🌿 崑崙靈草 <strong>${herbs}</strong> 株 ／ 🦂 異域毒蟲 <strong>${venoms}</strong> 隻<br/>
      配方：${recipeNote}
    </p>
    <div style="display:flex; flex-direction:column; gap:8px; margin-top:10px;">
      ${recipeButtons}
    </div>
  `);
}

export function executeCraftPotion(recipe) {
  if (guardGameNotOver()) return;
  const p = appState.player;
  if (!p || (p.roleId !== 'ROLE_HERBALIST' && p.roleId !== 'ROLE_POISON_LORD')) {
    openModal('🚫 權限不足', '<p>僅限【百草先生】與【五毒教主】可執行煉製！</p>');
    return;
  }
  if (p.hp <= 0) {
    showToast('☠️ 你已倒地，無法開爐煉製');
    return;
  }
  if ((recipe === 'poison_vial' || recipe === 'super_poison_pill') && p.roleId !== 'ROLE_POISON_LORD') {
    openModal('🚫 權限不足', '<p>僅限【五毒教主】可煉製劇毒丹藥！</p>');
    return;
  }
  if ((recipe === 'heal_pill' || recipe === 'detox_pill') && p.roleId !== 'ROLE_HERBALIST') {
    openModal('🚫 權限不足', '<p>僅限【百草先生】可煉製療傷解毒丹藥！</p>');
    return;
  }

  const herbItem = p.inventory.find(i => i.id === 'herb');
  const venomItem = p.inventory.find(i => i.id === 'venom');
  const needHerb = (recipe === 'poison_vial') ? 0 : 1;
  const needVenom = (recipe === 'heal_pill') ? 0 : 1;
  const lackHerb = needHerb > 0 && (herbItem?.qty || 0) < needHerb;
  const lackVenom = needVenom > 0 && (venomItem?.qty || 0) < needVenom;
  if (lackHerb || lackVenom) {
    const need = [];
    if (needHerb > 0) need.push(`${needHerb} 株崑崙靈草`);
    if (needVenom > 0) need.push(`${needVenom} 隻異域毒蟲`);
    openModal('⚠️ 材料不足', `<p>此配方需要 <strong>${need.join(' ＋ ')}</strong>，請先前往神農秘谷採集，或向行商購買。</p>`);
    return;
  }

  if (needHerb > 0) herbItem.qty -= needHerb;
  if (needVenom > 0) venomItem.qty -= needVenom;
  p.inventory = p.inventory.filter(i => i.qty > 0);

  if (recipe === 'heal_pill') {
    addInventoryItem({ id: 'heal_pill', name: '九轉回春丹', category: 'consumable', price: 38, qty: 1, desc: '【丹藥】立即回復 2 點體力並解除【裂傷】。' });
    pushLog('百草先生開爐煉丹成功，獲得【九轉回春丹】！');
  } else if (recipe === 'detox_pill') {
    addInventoryItem({ id: 'detox_pill', name: '清心解毒丸', category: 'consumable', price: 20, qty: 1, desc: '【丹藥】清除【普通中毒】與【崑崙奇毒】狀態。' });
    pushLog('百草先生開爐煉丹成功，獲得【清心解毒丸】！');
  } else if (recipe === 'super_poison_pill') {
    addInventoryItem({ id: 'super_poison_pill', name: '🕷️ 劇毒蠱丸', category: 'consumable', price: 36, qty: 1, desc: '劇毒蠱丸，可對目標種下【崑崙奇毒】（每次行動 -2 血）。' });
    pushLog('五毒教主煉蠱成功，獲得【劇毒蠱丸】！');
  } else {
    addInventoryItem({ id: 'poison_vial', name: '☠️ 五毒散', category: 'consumable', price: 24, qty: 1, desc: '劇毒藥粉，可對目標施毒（每次行動 -1 血）。' });
    pushLog('五毒教主煉蠱成功，獲得【五毒散】！');
  }
  renderGameView();
  schedulePlayerStateSync(true);
  openModal('✅ 丹成出爐', '<p>已成功煉製並放入你的隨身行囊！</p>');
}

// ── 裝備龍影假面（血量上限 +3 的套用點） ───────────────────────

function applyHpBonusToggle(playerObj, { active, appliedKey, bonusKey, amount, equipLog, unequipLog }) {
  if (active && !playerObj[appliedKey]) {
    playerObj[appliedKey] = true;
    playerObj.maxHp = (playerObj.maxHp || 6) + amount;
    if (playerObj.hp > 0) {
      const addHp = typeof playerObj[bonusKey] === 'number' ? playerObj[bonusKey] : amount;
      playerObj.hp = Math.min(playerObj.maxHp, playerObj.hp + addHp);
      playerObj[bonusKey] = 0;
    }
    pushLog(equipLog);
  } else if (!active && playerObj[appliedKey]) {
    playerObj[appliedKey] = false;
    playerObj.maxHp = Math.max(1, (playerObj.maxHp || 6) - amount);
    if (playerObj.hp > 0) {
      const prevHp = playerObj.hp;
      const nextHp = Math.max(1, Math.min(playerObj.maxHp, prevHp - amount));
      playerObj[bonusKey] = Math.max(0, prevHp - nextHp);
      playerObj.hp = nextHp;
    } else {
      playerObj[bonusKey] = 0;
    }
    pushLog(unequipLog);
  }
}

export function onDragonMaskEquipped(playerObj = appState.player) {
  if (!playerObj) return;
  applyHpBonusToggle(playerObj, {
    active: hasDragonMaskEquipped(playerObj),
    appliedKey: 'maskHpBonusApplied',
    bonusKey: 'maskBonusHp',
    amount: 3,
    equipLog: '🐲 戴上龍影假面：血量上限 +3（承傷 ×2、觀星顯示疑似龍氣）。',
    unequipLog: '🐲 卸下龍影假面：血量上限恢復。'
  });
  const hasHighArmor = playerObj.equipment?.armor?.id === 'dragon_plate';
  applyHpBonusToggle(playerObj, {
    active: hasHighArmor,
    appliedKey: 'armorHpBonusApplied',
    bonusKey: 'armorBonusHp',
    amount: 2,
    equipLog: '🛡️ 穿戴【高階・玄武鎮岳鎧】：防禦 +3、血量上限 +2。',
    unequipLog: '🛡️ 卸下【高階・玄武鎮岳鎧】：防禦與血量上限恢復。'
  });
}

// ── 面對面掃碼互動彈窗（技能 + 自訂贈銀／贈物） ────────────────

export function openScannedPlayerInteractionModal(targetNumRaw) {
  if (guardGameNotOver()) return;
  const p = appState.player;
  if (!p) return;
  const targetNum = String(targetNumRaw).padStart(2, '0');
  const targetCode = `PLAYER_${targetNum}`;
  if (targetCode === p.seatCode) {
    openModal('🪪 掃描到自己的背號牌', '<p>這是你自己的實體背號 QR Code，請掃描其他玩家的背號牌以進行面對面互動！</p>');
    return;
  }

  const role = ROLES[p.roleId];
  const targetData = appState.remotePlayers[targetCode] || {};
  const targetName = targetData.name || '在場俠士';
  const targetDisguised = targetData.disguiseMode !== false;
  const targetActive = isActiveTargetPlayer(targetData);
  const targetHpStr = targetActive
    ? (targetDisguised ? '6 / 6 ❤️（易容中）' : `${targetData.hp} / ${targetData.maxHp} ❤️`)
    : (targetData.waiting ? '⏳ 候陣營地中（等待主持人發牌）' : '尚未報到或離線');

  const rem = skillRemainSec(p);
  const isEmperorExhausted = role.id === 'ROLE_EMPEROR' && (p.emperorUsedCount || 0) >= 2;
  const nonTargetRole = ['ROLE_HERBALIST', 'ROLE_MILITIA', 'ROLE_TRAPSMITH'].includes(role.id);
  const canCast = !nonTargetRole && rem === 0 && !isEmperorExhausted && p.hp > 0 && targetActive;

  const disguised = appState.disguiseMode;
  let skillLabel = `⚡ 施放【${role.skillName}】`;
  if (disguised) {
    skillLabel = '⚡ 施展職業技能（防窺遮罩）';
  } else {
    if (role.id === 'ROLE_EMPEROR') skillLabel = '📜 頒布【虎符徵召】（忠臣雙回2血）';
    else if (role.id === 'ROLE_XUANJIA') skillLabel = '⚔️ 施展【忠魂護駕】（代其擋傷300s）';
    else if (role.id === 'ROLE_DOCTOR') skillLabel = '🩺 施展【回春妙手】（助其回2血清毒）';
    else if (role.id === 'ROLE_DIVINER') skillLabel = '🔭 施展【星象推演】（觀測陣營氣息）';
    else if (role.id === 'ROLE_NIGHTINGALE') skillLabel = '🐦‍⬛ 施展【夜啼竊影】（隨機盜取財物）';
  }

  const cdLabel = disguised ? `⏳ 技能冷卻中 (${rem}s)` : `⏳ ${role.skillName} 冷卻中 (${rem}s)`;
  const exhaustedLabel = disguised ? '👑 技能次數已用盡' : '👑 天子詔令已用盡 (2/2)';

  const skillHtml = nonTargetRole
    ? `<div style="font-size:0.78rem; color:var(--text-muted);">${disguised ? '防窺狀態下隱藏技能類型（請點擊「顯露真身」查看）。' : `你當前的職業技能【${role.skillName}】非對人目標型技能。`}</div>`
    : `<button type="button" class="btn btn-gold btn-block" ${canCast ? '' : 'disabled'}
              data-action="use-skill-on-target" data-target="${targetCode}">
         ${p.hp <= 0 ? '☠️ 已倒地無法施法' : (!targetActive ? '🌫️ 目標尚未進場，無法鎖定' : (isEmperorExhausted ? exhaustedLabel : (rem > 0 ? cdLabel : skillLabel)))}
       </button>`;

  const poisonItems = p.inventory.filter(i => i.qty > 0 && (i.id === 'poison_vial' || i.id === 'super_poison_pill'));
  const poisonSectionHtml = (poisonItems.length > 0 && targetActive && p.hp > 0)
    ? `<div style="margin-top:8px; display:flex; flex-direction:column; gap:6px;">
         ${poisonItems.map(pi => `<button type="button" class="btn btn-evil btn-sm btn-block" data-action="use-item" data-item-id="${pi.id}" data-from-scanner="1">☠️ 施用【${pi.name}】（持有 ${pi.qty}）</button>`).join('')}
       </div>`
    : '';

  const giftableItems = p.inventory.filter(i => i.qty > 0 && i.id !== 'ITEM_DRAGON_MASK' && i.id !== 'altar_core' && !i.untradeable);
  const itemOpts = giftableItems.length > 0
    ? giftableItems.map(i => `<option value="${i.id}">${i.name}（持有 ${i.qty}）</option>`).join('')
    : '<option value="">行囊無可贈與道具</option>';

  const safeTargetName = escapeHtml(targetName);
  openModal(`🪪 面對面互動：#${targetNum} 號（${safeTargetName}）`, `
    <div style="background:var(--bg-input); padding:10px 12px; border-radius:10px; border:1px solid var(--border-gold); margin-bottom:12px;">
      <div style="font-weight:800; color:var(--gold-light);">#${targetNum} 號 ・ ${safeTargetName}</div>
      <div style="font-size:0.78rem; color:#d1d5db; margin-top:2px;">狀態：${targetHpStr}</div>
    </div>

    <div style="margin-bottom:12px;">
      <div style="font-weight:800; font-size:0.86rem; color:var(--gold-light); margin-bottom:6px;">⚡ 一、施放對人職業技能</div>
      ${skillHtml}
      ${poisonSectionHtml}
    </div>

    <div style="border-top:1px dashed var(--border-gold); padding-top:12px;">
      <div style="font-weight:800; font-size:0.86rem; color:var(--gold-light); margin-bottom:6px;">🎁 二、面對面贈送銀兩或道具</div>
      <div style="display:grid; grid-template-columns: 1fr auto; gap:8px; margin-bottom:8px;">
        <input type="number" id="giftGoldAmountInput" min="1" max="${p.gold}" value="${Math.min(20, p.gold)}" placeholder="輸入贈送銀兩數..." />
        <button type="button" class="btn btn-dark btn-sm" ${p.hp <= 0 || p.gold <= 0 || !targetActive ? 'disabled' : ''} data-action="gift-gold-target" data-target="${targetCode}">💰 贈送銀兩</button>
      </div>
      <div style="display:grid; grid-template-columns: 1fr auto; gap:8px;">
        <select id="giftItemSelect">${itemOpts}</select>
        <button type="button" class="btn btn-good btn-sm" ${p.hp <= 0 || giftableItems.length === 0 || !targetActive ? 'disabled' : ''} data-action="gift-item-target" data-target="${targetCode}">🎒 贈送 1 件</button>
      </div>
    </div>
  `);
}

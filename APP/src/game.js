import { appState } from './state.js';
import { ROLES, MILITIA_TALENTS, FOUR_SYMBOL_PUZZLES, SHOP_CATALOG } from './data.js';
import { showToast, openModal, switchExclusiveView } from './ui.js';
import { subscribeToRoom, schedulePlayerStateSync, publishAuthoritativeDeal } from './sync.js';
import { dealSeats, militiaTalentFor } from './seeded.js';

// 核心玩法：報到分角、主畫面渲染、探索、行商、殘碑考題、煉藥與破陣。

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
 * 背號→職業對照表就完全相同。所以就算同步伺服器連不上，全場 40 支手機
 * 仍然對得上牌，不會出現同一張背號牌在不同手機代表不同職業的死局。
 * 這份牌沒有戳記（stamp = 0），因此一旦線上出現主持人發的牌（stamp > 0），
 * 就會無條件被覆蓋——本機共識只是備援，不是權威。
 */
export function applyLocalFallbackDeal() {
  const { assignments, total } = dealSeats(appState.roomId, appState.roleCounts, 0, 40);
  appState.seatAssignments = assignments;
  appState.totalPlayers = total;
  populateSeatDropdown();
}

/**
 * 主持人發牌：本機產生一份新牌，蓋上時間戳後發布到房間。
 * 全體裝置只採信「戳記更大」的那份，所以就算兩台主持人同時按，
 * 最後也會收斂到同一份（後按的那份）。
 */
export function dealRolesAuthoritative() {
  const stats = computeRoleStats();
  if (stats.total < 6 || stats.total > 40) {
    showToast('⚠️ 總人數需介於 6 ～ 40 人之間！');
    return null;
  }

  const deck = buildDeckFromCounts();
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }

  const count = Math.min(40, deck.length);
  const assignments = {};
  for (let i = 1; i <= count; i++) {
    assignments[`PLAYER_${String(i).padStart(2, '0')}`] = deck[i - 1];
  }

  appState.seatAssignments = assignments;
  appState.totalPlayers = count;
  populateSeatDropdown();

  publishAuthoritativeDeal(assignments, count);
  return { assignments, total: count };
}

/**
 * 收到線上發牌結果時套用。
 * 這是全場唯一的權威來源：戳記比目前大的那份才生效，
 * 因此晚進場的手機（靠 retained 訊息）與已經在玩的手機會拿到同一份牌。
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

  appState.seatAssignments = next;
  if (typeof totalPlayers === 'number' && totalPlayers > 0) {
    appState.totalPlayers = Math.min(40, totalPlayers);
  }
  if (dealStamp) appState.dealStamp = dealStamp;

  populateSeatDropdown();
  syncPlayerRoleWithAssignment();
}

/**
 * 如果玩家已經報到，而牌被重新發過，就把他的職業換成新的那份。
 * 沒有這一步，先報到的人會一直停在舊職業（或臨時民兵），
 * 主持人發完牌後他的手機看起來像沒反應。
 */
function syncPlayerRoleWithAssignment() {
  const p = appState.player;
  if (!p) return;
  const nextRoleId = appState.seatAssignments[p.seatCode];
  if (!nextRoleId || nextRoleId === p.roleId) return;

  const role = ROLES[nextRoleId];
  if (!role) return;

  p.roleId = role.id;
  let maxHp = role.maxHp;
  let talent = null;
  if (role.id === 'ROLE_MILITIA') {
    talent = militiaTalentFor(p.seatCode, appState.roomId, MILITIA_TALENTS);
    if (talent.includes('強健')) maxHp += 1;
  }
  p.talent = talent;
  p.maxHp = maxHp;
  p.hp = maxHp;

  if (role.id === 'ROLE_FANGSHI' && !p.inventory.some(it => it.id === 'altar_core')) {
    p.inventory.push({
      id: 'altar_core',
      name: '🔮 崑崙陣眼核心',
      category: 'key',
      price: 0,
      qty: 1,
      desc: '破除八門長生陣不可或缺的核心法器！'
    });
  }

  pushLog(`🔄 主持人已重新發牌，你的身分更新為「${role.name}」。`);
  showToast(`🎴 你的身分已更新：${role.icon} ${role.name}`);
  renderGameView();
  schedulePlayerStateSync(true);
}

export function populateSeatDropdown() {
  const sel = document.getElementById('lobbySeatSelect');
  const capTag = document.getElementById('lobbyCapacityTag');
  const maxSeats = Math.max(1, Math.min(40, appState.totalPlayers || 40));
  if (capTag) capTag.textContent = `本局配置：${maxSeats} 人`;
  if (!sel) return;

  const prevVal = sel.value;
  sel.innerHTML = '';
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

  const seatCode = seatCodeOverride || document.getElementById('lobbySeatSelect')?.value || 'PLAYER_01';
  const rawName = (document.getElementById('lobbyNameInput')?.value || '').trim();
  const seatNum = seatCode.split('_')[1];

  if (!rawName && !seatCodeOverride) {
    showToast('⚠️ 請先輸入你的真實姓名！');
    document.getElementById('lobbyNameInput')?.focus();
    return;
  }

  const playerName = rawName || `崑崙行者#${seatNum}`;
  const roleId = appState.seatAssignments[seatCode] || 'ROLE_MILITIA';
  const role = ROLES[roleId];

  let maxHp = role.maxHp;
  let talent = null;
  if (role.id === 'ROLE_MILITIA') {
    // 天賦也必須跨裝置一致：用「房間＋背號」當種子，而不是 Math.random，
    // 否則主持人與玩家看到的天賦會不同（強健 +1 血在兩邊顯示不同就是 bug）。
    talent = militiaTalentFor(seatCode, appState.roomId, MILITIA_TALENTS);
    if (talent.includes('強健')) maxHp += 1;
  }

  const initInventory = [
    { id: 'heal_pill', name: '九轉回春丹', category: 'consumable', price: 35, qty: 1, desc: '立即回復 2 點體力並解除【裂傷】。' }
  ];
  if (role.id === 'ROLE_FANGSHI') {
    initInventory.push({
      id: 'altar_core',
      name: '🔮 崑崙陣眼核心',
      category: 'key',
      price: 0,
      qty: 1,
      desc: '破除八門長生陣不可或缺的核心法器！'
    });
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
    inventory: initInventory
  };
  // 掃描器的鏡頭狀態掛在 appState.camera（見 state.js），不屬於玩家物件。

  appState.disguiseMode = true;
  appState.logs = [];
  pushLog(`你以 #${seatNum} 號（${playerName}）加入房間【${appState.roomId}】，防窺易容已啟動！`);
  switchExclusiveView('gameView');
  renderGameView();
  schedulePlayerStateSync(true);
  showToast(`✅ #${seatNum} 號報到成功並已同步至房間！`);
}

export function renderGameView() {
  const p = appState.player;
  if (!p) return;
  const role = ROLES[p.roleId];
  const disguised = appState.disguiseMode;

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
    : (p.talent ? `覺醒天賦：${p.talent}` : role.passive);

  document.getElementById('hudHpVal').textContent = disguised ? '6 / 6 ❤️' : `${p.hp} / ${p.maxHp} ❤️`;
  document.getElementById('hudGoldVal').textContent = `${p.gold} G`;

  let totalAtk = 0, totalDef = 0;
  Object.values(p.equipment).forEach(eq => {
    if (eq) {
      totalAtk += (eq.atk || 0);
      totalDef += (eq.def || 0);
    }
  });
  document.getElementById('hudCombatVal').textContent = `攻+${totalAtk} / 防+${totalDef}`;

  const debuffBox = document.getElementById('hudDebuffBox');
  const debuffLabelMap = {
    bleed: '🩸 裂傷（行動損血）',
    poison: '☠️ 普通中毒',
    super_poison: '🕷️ 崑崙奇毒',
    confused: '🌀 心神不寧'
  };
  if (p.debuffs.length === 0) {
    debuffBox.innerHTML = '<span style="font-size:0.75rem; color:var(--text-muted);">氣息平穩・無異常狀態</span>';
  } else {
    debuffBox.innerHTML = p.debuffs.map(d => `<span class="debuff-pill">${debuffLabelMap[d] || d}</span>`).join('');
  }

  // 僅限【百草先生】與【五毒教主】顯示煉藥/製毒爐，其餘 11 職完全隱藏
  const canCraft = (p.roleId === 'ROLE_HERBALIST' || p.roleId === 'ROLE_POISON_LORD');
  const mainActionGrid = document.getElementById('mainActionGrid');
  const craftEntryBtn = document.getElementById('craftEntryBtn');
  if (canCraft) {
    mainActionGrid.style.gridTemplateColumns = '1fr 1fr';
    craftEntryBtn.classList.remove('is-hidden');
    craftEntryBtn.textContent = p.roleId === 'ROLE_HERBALIST' ? '⚗️ 神農煉丹爐' : '☠️ 萬毒煉蠱爐';
  } else {
    mainActionGrid.style.gridTemplateColumns = '1fr';
    craftEntryBtn.classList.add('is-hidden');
  }

  const roleSkillPanel = document.getElementById('roleSkillPanel');
  if (canCraft) {
    const craftDesc = p.roleId === 'ROLE_HERBALIST'
      ? '你身為【百草先生】，擁有專屬煉丹權限，可消耗「1 毒蟲 ＋ 1 靈草」煉製【清心解毒丸】與【神農奇毒丹】。'
      : '你身為【五毒教主】，擁有專屬製毒權限，可消耗「1 毒蟲 ＋ 1 靈草」煉製【五毒散】與【神農奇毒丹】。';
    roleSkillPanel.innerHTML = `
      <div style="font-size:0.84rem; color:var(--text-main); margin-bottom:10px;">
        <strong style="color:var(--gold-light);">【${role.skillName}】</strong>：${craftDesc}
      </div>
      <button type="button" class="btn btn-gold btn-block btn-sm" data-action="open-craft-modal">
        ${p.roleId === 'ROLE_HERBALIST' ? '⚗️ 開啟神農煉丹爐（1 毒蟲 + 1 靈草）' : '☠️ 開啟萬毒煉蠱爐（1 毒蟲 + 1 靈草）'}
      </button>
    `;
  } else {
    roleSkillPanel.innerHTML = `
      <div style="font-size:0.84rem; color:var(--text-main);">
        <strong style="color:var(--gold-light);">【${disguised ? '鄉勇巡哨' : role.skillName}】</strong>：${disguised ? '防窺狀態下隱藏專屬技能詳情，點擊「顯露真身」查看。' : role.passive}
      </div>
    `;
  }

  const slotDefs = [
    { key: 'weapon', label: '武器槽' },
    { key: 'armor', label: '防具槽' },
    { key: 'trinket1', label: '隨身道具1' },
    { key: 'trinket2', label: '隨身道具2' }
  ];
  document.getElementById('equipSlotsGrid').innerHTML = slotDefs.map(s => {
    const item = p.equipment[s.key];
    if (!item) {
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

  const visibleItems = p.inventory.filter(item => !(disguised && item.id === 'altar_core'));
  document.getElementById('bagCountBadge').textContent = `${visibleItems.length} 類物品`;
  const invList = document.getElementById('inventoryList');
  if (visibleItems.length === 0) {
    invList.innerHTML = '<div style="text-align:center; color:var(--text-muted); font-size:0.82rem; padding:12px 0;">行囊空空，快去掃描 KUNLUN_EXPLORE 探索！</div>';
  } else {
    invList.innerHTML = visibleItems.map(item => {
      let btnHtml = '';
      if (item.category === 'consumable') {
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

  document.getElementById('fourSymbolsGrid').innerHTML = [1, 2, 3, 4].map(idx => {
    const pz = FOUR_SYMBOL_PUZZLES[idx];
    const solved = appState.puzzlesSolved[idx];
    return `
      <div class="four-cell ${solved ? 'solved' : ''}">
        <div style="font-weight:800; font-size:0.84rem; color:${solved ? '#86efac' : 'var(--gold-light)'};">
          ${solved ? '✅' : '🔒'} ${pz.name}
        </div>
        <div style="font-size:0.74rem; color:var(--text-muted); margin-top:3px;">
          ${solved ? `已拓印秘數：【${pz.digit}】` : '尚未破解古陣考題'}
        </div>
      </div>
    `;
  }).join('');

  document.getElementById('eventLogList').innerHTML = appState.logs
    .map(line => `<div class="log-entry">${line}</div>`)
    .join('');
}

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
  const found = p.inventory.find(i => i.id === itemObj.id);
  if (found) {
    found.qty += (itemObj.qty || 1);
  } else {
    p.inventory.push({ ...itemObj, qty: itemObj.qty || 1 });
  }
}

export function handleExploreSite() {
  const p = appState.player;
  const now = Date.now();
  const cooldownMs = (p.talent && p.talent.includes('腳力')) ? 20000 : 30000;
  const elapsed = now - appState.lastExploreTime;

  if (elapsed < cooldownMs) {
    const remain = Math.ceil((cooldownMs - elapsed) / 1000);
    openModal('⏳ 秘境氣息未平', `<p>探索冷卻中，請調息 <strong>${remain} 秒</strong> 後再行探索。</p>`);
    return;
  }

  appState.lastExploreTime = now;
  const r = Math.random();
  if (r < 0.36) {
    const qty = (p.talent && p.talent.includes('採藥')) ? 2 : 1;
    addInventoryItem({
      id: 'herb', name: '🌿 崑崙靈草', category: 'material', price: 15, qty,
      desc: '煉藥材料（行商固定收購價 15G）。'
    });
    pushLog(`秘境採藥成功！獲得【崑崙靈草】×${qty}。`);
    openModal('🌿 採得崑崙靈草', `<p>你在靈脈石縫中採得 <strong>崑崙靈草 ×${qty}</strong>！</p>`);
  } else if (r < 0.68) {
    addInventoryItem({
      id: 'venom', name: '🦂 異域毒蟲', category: 'material', price: 25, qty: 1,
      desc: '煉毒／解毒材料（行商固定收購價 25G）。'
    });
    pushLog('秘境捕獲【異域毒蟲】×1。');
    openModal('🦂 捕獲異域毒蟲', '<p>你小心翼翼裝入竹筒，獲得 <strong>異域毒蟲 ×1</strong>！</p>');
  } else if (r < 0.86) {
    const goldGain = 25 + Math.floor(Math.random() * 21);
    p.gold += goldGain;
    pushLog(`在古修洞府尋獲碎銀 ${goldGain} G！`);
    openModal('💰 洞府遺珍', `<p>你打開塵封石匣，獲得 <strong>${goldGain} G</strong> 銀兩！</p>`);
  } else {
    const baseDmg = 1;
    const dmg = p.roleId === 'ROLE_EMPEROR' ? baseDmg * 2 : baseDmg;
    p.hp = Math.max(0, p.hp - dmg);
    pushLog(`遭遇崑崙守護異獸襲擊，體力 -${dmg}！`);
    openModal('🐉 遭遇異獸襲擊', `<p>守護異獸撲擊而來，你受到 <strong>${dmg} 點</strong> 傷害！</p>`);
  }
  renderGameView();
  schedulePlayerStateSync();
}

export function openMerchantModal() {
  const p = appState.player;
  const discount = (p.talent && p.talent.includes('辯才')) ? 0.85 : 1;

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

  const sellable = p.inventory.filter(i => i.id !== 'altar_core');
  const sellListHtml = sellable.length === 0
    ? '<div style="font-size:0.8rem; color:var(--text-muted);">行囊內無可出售物品</div>'
    : sellable.map(item => {
        let sellPrice = 0;
        if (item.id === 'herb') sellPrice = 15;
        else if (item.id === 'venom') sellPrice = 25;
        else sellPrice = Math.max(5, Math.round((item.price || 20) * 0.7));
        return `
          <div class="item-row">
            <div>
              <strong style="font-size:0.85rem;">${item.name} ×${item.qty}</strong>
              <div style="font-size:0.72rem; color:var(--text-muted);">回收價（70%）：${sellPrice} G</div>
            </div>
            <button type="button" class="btn btn-dark btn-sm" data-action="sell-bag-item" data-item-id="${item.id}" data-sell-price="${sellPrice}">出售 +${sellPrice}G</button>
          </div>
        `;
      }).join('');

  openModal('🏪 迷陣行商據點', `
    <div style="margin-bottom:10px; font-weight:700; color:var(--gold-light);">
      隨身銀兩：${p.gold} G ${discount < 1 ? '（辯才 85 折生效中）' : ''}
    </div>
    <div style="font-weight:700; font-size:0.84rem; margin-bottom:6px; color:var(--text-muted);">【購買丹藥與神兵護甲】</div>
    ${buyListHtml}
    <div style="font-weight:700; font-size:0.84rem; margin:12px 0 6px; color:var(--text-muted);">【行商回收（裝備道具 70%／靈草 15G／毒蟲 25G）】</div>
    ${sellListHtml}
  `);
}

export function openPuzzleChallengeModal(idx) {
  const pz = FOUR_SYMBOL_PUZZLES[idx];
  openModal(`🗿 ${pz.name}・古陣考題`, `
    <p style="font-size:0.88rem; line-height:1.6;">${pz.question}</p>
    <div style="margin:12px 0;">
      <label class="field-label" for="puzzleAnswerInput">請輸入破碑答案（答錯將受碑靈反噬扣 1 點體力）</label>
      <input type="text" id="puzzleAnswerInput" placeholder="請輸入答案" />
    </div>
    <button type="button" class="btn btn-gold btn-block" data-action="submit-puzzle-answer" data-puzzle-idx="${idx}">
      拓印殘碑碎片
    </button>
  `);
}

export function verifyPuzzleAnswer(idx) {
  const p = appState.player;
  const pz = FOUR_SYMBOL_PUZZLES[idx];
  const ans = (document.getElementById('puzzleAnswerInput')?.value || '').trim();

  if (pz.answers.includes(ans)) {
    appState.puzzlesSolved[idx] = true;
    pushLog(`成功破解【${pz.name}】，拓印秘數「${pz.digit}」！`);
    renderGameView();
    openModal('✅ 拓印成功！', `<p>碑文金光大盛，你已成功拓印 <strong>${pz.name}</strong> 秘數：【<strong>${pz.digit}</strong>】！</p>`);
  } else {
    const dmg = p.roleId === 'ROLE_EMPEROR' ? 2 : 1;
    p.hp = Math.max(0, p.hp - dmg);
    pushLog(`破解【${pz.name}】答錯，受陣法反噬扣 ${dmg} 點體力！`);
    renderGameView();
    schedulePlayerStateSync();
    openModal(`❌ 碑靈反噬（體力 -${dmg}）`, `
      <p>答案錯誤，殘碑震出護陣罡氣，扣除了 <strong>${dmg} 點</strong> 體力！</p>
      <p style="color:var(--gold-light); font-size:0.84rem; background:var(--bg-input); padding:10px; border-radius:8px;">${pz.hint}</p>
    `);
  }
}

export function openAltarBreakModal() {
  const p = appState.player;
  const allFourSolved = [1, 2, 3, 4].every(k => appState.puzzlesSolved[k]);
  const hasCore = p.inventory.some(i => i.id === 'altar_core');

  openModal('⛩️ 八門長生陣・陣眼祭壇', `
    <div style="background:var(--bg-input); padding:10px; border-radius:8px; font-size:0.84rem; margin-bottom:12px;">
      <div>四象殘碑集齊：${allFourSolved ? '<span style="color:#86efac; font-weight:700;">✅ 已集齊四碑</span>' : '<span style="color:#fca5a5;">❌ 尚未集齊</span>'}</div>
      <div style="margin-top:4px;">崑崙陣眼核心：${hasCore ? '<span style="color:#86efac; font-weight:700;">✅ 已持有核心</span>' : '<span style="color:#fca5a5;">❌ 需擊敗方士奪取</span>'}</div>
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
  const code = (document.getElementById('altarMantraInput')?.value || '').trim();
  if (code === '168415') {
    pushLog('🎉 6 位五行真言應驗！八門長生陣徹底瓦解，忠良陣營獲得最終勝利！');
    openModal('🏆 長生陣破・天地清明！', `
      <p style="font-size:0.95rem; color:var(--gold-light); font-weight:700;">
        五行真言共鳴八門陣眼，崑崙迷陣應聲瓦解！天子與眾忠良成功生還！
      </p>
    `);
  } else {
    openModal('⚠️ 真言有誤', '<p>陣眼祭壇毫無動靜，請確認 6 位五行真言後再試。</p>');
  }
}

export function openCraftFurnaceModal() {
  const p = appState.player;
  if (!p || (p.roleId !== 'ROLE_HERBALIST' && p.roleId !== 'ROLE_POISON_LORD')) {
    openModal('🚫 權限不足', '<p>僅限【百草先生】與【五毒教主】擁有煉藥／製毒技能權限！</p>');
    return;
  }

  const herbs = p.inventory.find(i => i.id === 'herb')?.qty || 0;
  const venoms = p.inventory.find(i => i.id === 'venom')?.qty || 0;
  const isHerbalist = p.roleId === 'ROLE_HERBALIST';

  const recipeButtons = isHerbalist
    ? `
      <button type="button" class="btn btn-good" data-action="craft-potion" data-recipe="antidote">
        💊 煉製【清心解毒丸】（解除普通中毒）
      </button>
      <button type="button" class="btn btn-good" data-action="craft-potion" data-recipe="super_antidote">
        ✨ 煉製【神農奇毒丹】（徹底清除奇毒）
      </button>
    `
    : `
      <button type="button" class="btn btn-evil" data-action="craft-potion" data-recipe="poison_vial">
        ☠️ 煉製【五毒散】（可對目標下毒）
      </button>
      <button type="button" class="btn btn-good" data-action="craft-potion" data-recipe="super_antidote">
        ✨ 煉製【神農奇毒丹】（徹底清除奇毒）
      </button>
    `;

  openModal(isHerbalist ? '⚗️ 神農煉丹爐（百草先生專屬）' : '☠️ 萬毒煉蠱爐（五毒教主專屬）', `
    <p style="font-size:0.84rem; color:var(--text-muted);">
      當前材料：🌿 崑崙靈草 <strong>${herbs}</strong> 株 ／ 🦂 異域毒蟲 <strong>${venoms}</strong> 隻<br/>
      配方：消耗 <strong>1 毒蟲 ＋ 1 靈草</strong> 進行專屬煉製。
    </p>
    <div style="display:flex; flex-direction:column; gap:8px; margin-top:10px;">
      ${recipeButtons}
    </div>
  `);
}

export function executeCraftPotion(recipe) {
  const p = appState.player;
  if (!p || (p.roleId !== 'ROLE_HERBALIST' && p.roleId !== 'ROLE_POISON_LORD')) {
    openModal('🚫 權限不足', '<p>僅限【百草先生】與【五毒教主】可執行煉製！</p>');
    return;
  }
  if (recipe === 'poison_vial' && p.roleId !== 'ROLE_POISON_LORD') {
    openModal('🚫 權限不足', '<p>僅限【五毒教主】可煉製劇毒【五毒散】！</p>');
    return;
  }
  if (recipe === 'antidote' && p.roleId !== 'ROLE_HERBALIST') {
    openModal('🚫 權限不足', '<p>僅限【百草先生】可煉製【清心解毒丸】！</p>');
    return;
  }

  const herbItem = p.inventory.find(i => i.id === 'herb');
  const venomItem = p.inventory.find(i => i.id === 'venom');
  if (!herbItem || herbItem.qty < 1 || !venomItem || venomItem.qty < 1) {
    openModal('⚠️ 材料不足', '<p>煉製需要 <strong>1 隻異域毒蟲 ＋ 1 株崑崙靈草</strong>，請先前往探索點採集！</p>');
    return;
  }

  herbItem.qty -= 1;
  venomItem.qty -= 1;
  p.inventory = p.inventory.filter(i => i.qty > 0);

  if (recipe === 'antidote') {
    addInventoryItem({ id: 'antidote', name: '清心解毒丸', category: 'consumable', price: 40, qty: 1, desc: '解除【普通中毒】狀態。' });
    pushLog('百草先生開爐煉丹成功，獲得【清心解毒丸】！');
  } else if (recipe === 'super_antidote') {
    addInventoryItem({ id: 'super_antidote', name: '神農奇毒丹', category: 'consumable', price: 65, qty: 1, desc: '徹底清除【崑崙奇毒】。' });
    pushLog('開爐煉製成功，獲得【神農奇毒丹】！');
  } else {
    addInventoryItem({ id: 'poison_vial', name: '☠️ 五毒散', category: 'consumable', price: 45, qty: 1, desc: '劇毒藥粉，可對目標施毒。' });
    pushLog('五毒教主煉蠱成功，獲得【五毒散】！');
  }
  renderGameView();
  schedulePlayerStateSync();
  openModal('✅ 丹成出爐', '<p>已成功煉製並放入你的隨身行囊！</p>');
}

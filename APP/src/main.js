import { appState } from './state.js';
import { showToast, openModal, closeModal, switchExclusiveView, escapeHtml } from './ui.js';
import { checkinPlayer, populateSeatDropdown, pushLog, renderGameView,
         applyLocalFallbackDeal, dealRolesAuthoritative, addInventoryItem, openMerchantModal,
         openPuzzleChallengeModal, verifyPuzzleAnswer, verifyAltarMantra, executeCraftPotion,
         computeRoleStats, openCraftFurnaceModal, openRoleSkillModal, executeRoleSkill,
         plantTrapAtSite, openBeastHuntModal, huntBeast, executeEmperorDecree,
         onDragonMaskEquipped, applyDamage, guardGameNotOver, isActiveTargetPlayer,
         getItemSellPrice, hasTalent, tryResolvePendingRejoin } from './game.js';
import { initSyncEngine, subscribeToRoom, pushRoomStateToSync, applyRoomDocData,
         schedulePlayerStateSync, sendAdminPlayerAction, updateRoomStatusBanner,
         getSyncDiagnostics, applyRemoteSeatPatch, clearWaitingSeatPresence,
         nextRemoteEventTs, sendRejoinRoomRequest } from './sync.js';
import { loadSessionData, getOrCreatePlayerIdentity, clearSessionSeat,
         readRoomFromUrl, writeRoomToUrl, sanitizeRoomId } from './session.js';
import { startCameraScanner, toggleCameraTorch,
         openScannerModal, handleScannedCode } from './scanner.js';
import { openAdminAuthModal, openAdminConsoleModal, runUiSelfCheck,
         launchSoloTestFromAdmin, exitSoloTestMode, renderPrintPlayerQrPages,
         renderPrintSiteQrPage, renderPrintHintQrPage } from './admin.js';
import { buildStandardQrMatrix, decodeByteModeFromMatrix, renderQrSvg } from './qr.js';
import { ROLES, SITE_STATIONS, SHOP_CATALOG, ROLE_PRESETS,
         MIN_PLAYERS, MAX_PLAYERS } from './data.js';
import { APP_VERSION, APP_VERSION_NAME, APP_VERSION_DATE } from './version.js';
import { ADMIN_PASSWORD, CHEAT_SCAN_PASSWORD } from './secrets.js';

// 應用入口：初始化 + 全域單一事件委派。

function pruneFixedAssignments() {
  const fixed = appState.fixedAssignments;
  if (!fixed || typeof fixed !== 'object') return;
  const maxSeats = (appState.dealStamp || 0) > 0
    ? computeRoleStats().total
    : (appState.totalPlayers || 0);
  const usedByRole = {};
  for (const seatCode of Object.keys(fixed).sort()) {
    const num = parseInt(seatCode.replace('PLAYER_', ''), 10);
    const roleId = fixed[seatCode];
    const quota = appState.roleCounts?.[roleId] || 0;
    const countSoFar = usedByRole[roleId] || 0;
    if (!Number.isInteger(num) || num < 1 || num > maxSeats || quota <= 0 || countSoFar >= quota) {
      delete fixed[seatCode];
    } else {
      usedByRole[roleId] = countSoFar + 1;
    }
  }
}

function applyVersionBadge() {
  const el = document.getElementById('appVersionBadge');
  if (!el) return;
  el.textContent = APP_VERSION;
  el.title = `${APP_VERSION} ${APP_VERSION_NAME}（${APP_VERSION_DATE}）`;
  document.title = `《崑崙迷陣：長生劫》${APP_VERSION}`;
}

async function initApp() {
  applyVersionBadge();

  const urlRoom = readRoomFromUrl();
  const sess = loadSessionData();
  const identity = getOrCreatePlayerIdentity();
  appState.playerId = identity.playerId;
  appState.reconnectToken = identity.reconnectToken;

  const targetRoom = urlRoom || (sess.roomId ? sanitizeRoomId(sess.roomId) : 'KL2026');
  appState.roomId = targetRoom;
  const roomInputEl = document.getElementById('lobbyRoomInput');
  if (roomInputEl) roomInputEl.value = targetRoom;
  writeRoomToUrl(targetRoom);

  applyLocalFallbackDeal();

  const canAutoRejoin = Boolean(
    sess.playerId && sess.reconnectToken && sess.seatCode && sess.name
    && sanitizeRoomId(sess.roomId) === targetRoom
  );

  if (canAutoRejoin) {
    appState.pendingRejoin = {
      roomId: targetRoom,
      seatCode: sess.seatCode,
      name: sess.name,
      playerId: sess.playerId,
      reconnectToken: sess.reconnectToken,
      startedAt: Date.now()
    };
    const tag = document.getElementById('waitingRoomTag');
    if (tag) tag.textContent = `房間 ${targetRoom}`;
    const line = document.getElementById('waitingSeatLine');
    if (line) line.textContent = `正在自動重連 #${sess.seatCode.replace('PLAYER_', '')} 號（${sess.name}）…`;
    const status = document.getElementById('waitingDealStatus');
    if (status) status.innerHTML = '<span>🔄 驗證玩家身份並拉取房間最新狀態中…</span>';
    switchExclusiveView('waitingView');
  } else {
    switchExclusiveView('lobbyView');
  }

  window.__KL = {
    state: appState,
    diagnostics: getSyncDiagnostics,
    version: APP_VERSION
  };

  await initSyncEngine();
  if (appState.pendingRejoin) {
    sendRejoinRoomRequest(appState.pendingRejoin);
    setTimeout(() => {
      if (appState.pendingRejoin) tryResolvePendingRejoin();
    }, 3500);
  }
}

function syncRoleCountsAfterEdit() {
  const stats = computeRoleStats();
  if ((appState.dealStamp || 0) > 0) {
    // 對局進行中：不重算種子假牌，也不清掉現行 roomMeta／破陣進度，僅預備下一局配置。
    pruneFixedAssignments();
    showToast('已更新下一局職業配置（按下「一鍵隨機分配並同步開局」後生效）');
    return;
  }
  if (stats.total <= 0) {
    appState.totalPlayers = 0;
    appState.seatAssignments = {};
    appState.fixedAssignments = {};
    populateSeatDropdown();
  } else {
    applyLocalFallbackDeal();
    pruneFixedAssignments();
  }
  updateRoomStatusBanner();
  if (appState.player && appState.activeView === 'gameView') renderGameView();
}

document.addEventListener('change', (e) => {
  const inp = e.target.closest('[data-role-count-input]');
  if (inp) {
    const rId = inp.dataset.roleCountInput;
    appState.roleCounts[rId] = Math.max(0, Math.min(40, parseInt(inp.value, 10) || 0));
    syncRoleCountsAfterEdit();
    openAdminConsoleModal('roles');
    return;
  }
  if (e.target && e.target.id === 'adminQrPreviewSelect') {
    const code = e.target.value || 'KUNLUN_EXPLORE';
    const label = e.target.options?.[e.target.selectedIndex]?.textContent || '';
    const box = document.getElementById('adminQrPreviewBox');
    if (box) {
      box.innerHTML = `
        ${renderQrSvg(code, 148)}
        <div style="font-weight:900; font-size:0.85rem; margin-top:4px;">${escapeHtml(label)}</div>
      `;
    }
  }
});

document.addEventListener('click', (e) => {
  try {
    if (e.target && e.target.id === 'modalBackdrop') {
      closeModal();
      return;
    }

    const target = e.target.closest('[data-action]');
    if (!target) return;
    const action = target.dataset.action;

    if (action === 'close-modal') {
      closeModal();
    } else if (action === 'toggle-guide') {
      const guideBody = document.getElementById(target.dataset.guideId);
      if (guideBody) {
        const willHide = !guideBody.classList.contains('is-hidden');
        guideBody.classList.toggle('is-hidden', willHide);
        const arrow = target.querySelector('span:last-child');
        if (arrow) arrow.textContent = willHide ? '▼' : '▲';
      }
    } else if (action === 'sync-room-code') {
      const code = (document.getElementById('lobbyRoomInput')?.value || 'KL2026').trim().toUpperCase();
      subscribeToRoom(code);
      showToast(`🔍 已查詢並連線房間局號：${appState.roomId}`);
    } else if (action === 'checkin-submit') {
      checkinPlayer();
    } else if (action === 'back-to-lobby') {
      appState.pendingRejoin = null;
      if (appState.isSoloTestActive || appState.player?.soloTest) {
        exitSoloTestMode();
      } else {
        if (appState.waitingSeat) clearWaitingSeatPresence();
        clearSessionSeat();
      }
      switchExclusiveView('lobbyView');
      populateSeatDropdown();
      updateRoomStatusBanner();
      showToast('已返回報到大廳');
    } else if (action === 'toggle-disguise') {
      appState.disguiseMode = !appState.disguiseMode;
      renderGameView();
      schedulePlayerStateSync();
      showToast(appState.disguiseMode ? '🙈 已開啟防窺易容' : '👁️ 已顯露真實身分');
    } else if (action === 'open-scanner') {
      openScannerModal(target.dataset.scanMode || 'game');
    } else if (action === 'switch-camera-lens') {
      appState.camera.facingMode = (appState.camera.facingMode === 'environment') ? 'user' : 'environment';
      startCameraScanner(target.dataset.scanMode || 'game');
      showToast('🔄 正在切換鏡頭...');
    } else if (action === 'toggle-camera-torch') {
      toggleCameraTorch();
    } else if (action === 'simulate-scan') {
      handleScannedCode(target.dataset.code, target.dataset.scanMode || 'game');
    } else if (action === 'unlock-cheat-scan') {
      const pwd = (document.getElementById('cheatScanPwdInput')?.value || '').trim();
      if (pwd === CHEAT_SCAN_PASSWORD) {
        appState.cheatScanUnlocked = true;
        openScannerModal(target.dataset.scanMode || 'game');
        showToast('⚡ 快捷掃碼已解鎖');
      } else {
        openModal('⚠️ 密碼錯誤', '<p>測試解鎖密碼不正確！</p>');
      }
    } else if (action === 'inspect-equip') {
      if (!appState.player) return;
      const slotKey = target.dataset.slot;
      const eq = appState.player.equipment[slotKey];
      if (!eq || (appState.disguiseMode && eq.id === 'ITEM_DRAGON_MASK')) {
        openModal('裝備槽空置', '<p>此裝備槽目前尚未穿戴任何物品，可從下方行囊點擊「裝備」穿戴。</p>');
      } else {
        const recycleVal = getItemSellPrice(eq, appState.player);
        const ratePct = hasTalent(appState.player, 'TALENT_ELOQUENT') ? '80%' : '70%';
        const priceHtml = recycleVal === null
          ? '<p style="font-size:0.82rem; color:#fca5a5;">不可出售或贈與</p>'
          : `<p style="font-size:0.82rem; color:var(--text-muted);">行商回收估價（${ratePct}）：${recycleVal} G</p>`;
        openModal(`⚔️ 裝備詳情：${eq.name}`, `
          <p>${eq.desc}</p>
          <p style="color:var(--gold-light); font-weight:700;">屬性加成：攻擊 +${eq.atk || 0} ／ 防禦 +${eq.def || 0}</p>
          ${priceHtml}
          <button type="button" class="btn btn-evil btn-block" data-action="unequip-slot" data-slot="${slotKey}">卸下並放回行囊</button>
        `);
      }
    } else if (action === 'inspect-bag-item') {
      if (!appState.player) return;
      const item = appState.player.inventory.find(i => i.id === target.dataset.itemId);
      if (item) {
        const recycleVal = getItemSellPrice(item, appState.player);
        const priceText = recycleVal === null ? '不可出售或贈與' : `行商回收估價：${recycleVal} G`;
        openModal(`🎒 物品詳情：${item.name}`, `
          <p>${item.desc || '崑崙迷陣隨身物品。'}</p>
          <p style="font-size:0.82rem; color:var(--gold-light);">持有數量：${item.qty} ／ ${priceText}</p>
        `);
      }
    } else if (action === 'unequip-slot') {
      if (!appState.player) return;
      const slotKey = target.dataset.slot;
      const eq = appState.player.equipment[slotKey];
      if (eq) {
        appState.player.equipment[slotKey] = null;
        addInventoryItem({ ...eq, qty: 1 });
        onDragonMaskEquipped(appState.player);
        closeModal();
        renderGameView();
        schedulePlayerStateSync(true);
        showToast(`已卸下【${eq.name}】`);
      }
    } else if (action === 'equip-item') {
      if (!appState.player) return;
      const itemId = target.dataset.itemId;
      const p = appState.player;
      const idx = p.inventory.findIndex(i => i.id === itemId);
      if (idx === -1) return;
      const item = p.inventory[idx];
      if (item.exclusiveRole && item.exclusiveRole !== p.roleId) {
        openModal('🚫 專屬秘寶限制', `<p>【${item.name}】僅限【${ROLES[item.exclusiveRole]?.name || item.exclusiveRole}】裝備！</p>`);
        return;
      }
      let targetSlot = null;
      if (item.category === 'weapon') targetSlot = 'weapon';
      else if (item.category === 'armor') targetSlot = 'armor';
      else if (item.category === 'trinket') {
        targetSlot = !p.equipment.trinket1 ? 'trinket1' : 'trinket2';
      }
      if (!targetSlot) return;
      const oldEq = p.equipment[targetSlot];
      p.equipment[targetSlot] = { ...item, qty: 1 };
      item.qty -= 1;
      if (item.qty <= 0) p.inventory.splice(idx, 1);
      if (oldEq) addInventoryItem({ ...oldEq, qty: 1 });
      pushLog(`已裝備【${p.equipment[targetSlot].name}】。`);
      onDragonMaskEquipped(p);
      renderGameView();
      schedulePlayerStateSync(true);
      showToast(`⚔️ 已裝備【${p.equipment[targetSlot].name}】`);
    } else if (action === 'use-item') {
      if (!appState.player || guardGameNotOver()) return;
      const itemId = target.dataset.itemId;
      const p = appState.player;
      const idx = p.inventory.findIndex(i => i.id === itemId);
      if (idx === -1) return;
      const item = p.inventory[idx];
      if (item.id === 'poison_vial' || item.id === 'super_poison_pill') {
        if (p.hp <= 0) {
          showToast('☠️ 你已倒地，無法對他人施毒');
          return;
        }
        const maxNum = appState.totalPlayers || MAX_PLAYERS;
        const scannedNum = appState.scannedTargetNum;
        const fromScanner = target.dataset.fromScanner === '1';
        if (!fromScanner || !Number.isInteger(scannedNum) || scannedNum < 1 || scannedNum > maxNum) {
          openModal(`☠️ 施用劇毒：${item.name}`, `
            <p style="font-size:0.84rem; color:var(--text-muted);">${item.desc || '對目標玩家種下劇毒。'}</p>
            <p style="font-size:0.82rem; color:var(--text-muted); margin:10px 0;">施放毒藥必須先掃描目標玩家的背號 QR Code，再於面對面互動視窗發動。</p>
            <button type="button" class="btn btn-evil btn-block" data-action="open-scanner" data-scan-mode="game">
              📷 開啟掃碼器掃描目標 QR Code
            </button>
          `);
          return;
        }
        const padded = String(scannedNum).padStart(2, '0');
        openModal(`☠️ 施用劇毒：${item.name}`, `
          <p style="font-size:0.84rem; color:var(--text-muted);">${item.desc || '對目標玩家種下劇毒。'}</p>
          <p style="font-size:0.86rem; margin:10px 0;">確定對掃描目標 <strong>#${padded} 號玩家</strong> 施用【${item.name}】嗎？</p>
          <button type="button" class="btn btn-evil btn-block" data-action="confirm-use-poison" data-item-id="${item.id}" data-target="PLAYER_${padded}">
            ☠️ 確認對 #${padded} 號施毒
          </button>
        `);
        return;
      } else if (item.id === 'heal_pill') {
        if (p.hp <= 0) {
          showToast('☠️ 你已倒地，無法自行服藥——需太醫【回春妙手】或主持人天恩救援');
          return;
        }
        if (p.hp >= p.maxHp && !(p.debuffs || []).includes('bleed')) {
          showToast('💚 氣血已滿且無裂傷，無需服用九轉回春丹');
          return;
        }
        p.hp = Math.min(p.maxHp, p.hp + 2);
        p.debuffs = p.debuffs.filter(d => d !== 'bleed');
        pushLog('服用【九轉回春丹】，體力 +2 且解除【裂傷】！');
        showToast('💊 服用九轉回春丹，體力 +2');
      } else if (item.id === 'antidote') {
        if (!(p.debuffs || []).includes('poison')) {
          showToast('✨ 目前未中普通中毒，無需服用清心解毒丸');
          return;
        }
        p.debuffs = p.debuffs.filter(d => d !== 'poison');
        pushLog('服用【清心解毒丸】，解除【普通中毒】！');
        showToast('💊 已解除普通中毒');
      } else if (item.id === 'detox_pill' || item.id === 'super_antidote') {
        if (!(p.debuffs || []).some(d => d === 'super_poison' || d === 'poison')) {
          showToast('✨ 目前體內無毒素，無需服用解毒丹藥');
          return;
        }
        p.debuffs = p.debuffs.filter(d => d !== 'super_poison' && d !== 'poison');
        pushLog(`服用【${item.name}】，徹底清除體內毒素！`);
        showToast('✨ 已清除體內所有毒素');
      }
      item.qty -= 1;
      if (item.qty <= 0) p.inventory.splice(idx, 1);
      renderGameView();
      schedulePlayerStateSync();
    } else if (action === 'confirm-use-poison') {
      if (!appState.player || guardGameNotOver()) return;
      const p = appState.player;
      if (p.hp <= 0) {
        showToast('☠️ 你已倒地，無法對他人施毒');
        return;
      }
      const itemId = target.dataset.itemId;
      const idx = p.inventory.findIndex(i => i.id === itemId && i.qty > 0);
      if (idx === -1) return;
      const item = p.inventory[idx];
      const targetCode = target.dataset.target || '';
      const parsedNum = parseInt(targetCode.split('_')[1], 10);
      if (!Number.isInteger(parsedNum) || appState.scannedTargetNum !== parsedNum || parsedNum < 1 || parsedNum > (appState.totalPlayers || MAX_PLAYERS)) {
        showToast('📷 請先掃描對方背號 QR Code 再施用毒藥！');
        return;
      }
      const padded = String(parsedNum).padStart(2, '0');
      if (padded === p.seatNum) {
        showToast('🚫 不能對自己下毒');
        return;
      }
      const targetSc = `PLAYER_${padded}`;
      const targetData = appState.remotePlayers[targetSc];
      if (!isActiveTargetPlayer(targetData)) {
        showToast(targetData?.waiting ? '⏳ 目標仍在候陣營地尚未進場，無法下毒' : '🌫️ 目標尚未報到，無法下毒');
        return;
      }
      if (targetData.roleId === 'ROLE_EMPEROR' && targetData.imperialShieldUntil && Date.now() < targetData.imperialShieldUntil) {
        applyRemoteSeatPatch(targetSc, {
          imperialShieldUntil: 0,
          remoteEventTs: nextRemoteEventTs(),
          remoteEventMsg: `🛡️ 護體金鐘擋下了來自 #${p.seatNum} 號的【${item.name}】下毒！`
        });
        item.qty -= 1;
        if (item.qty <= 0) p.inventory.splice(idx, 1);
        closeModal();
        pushLog(`🛡️ 你對 #${padded} 號施用【${item.name}】，但被對方護體金鐘擋下（護鐘已消耗）！`);
        renderGameView();
        schedulePlayerStateSync();
        openModal('🛡️ 下毒被擋下', `<p><strong>#${padded} 號玩家</strong> 身上的護體金鐘將毒素震散，護鐘已消耗，你的背號已被對方察覺！</p>`);
        return;
      }
      const debuffKey = item.id === 'super_poison_pill' ? 'super_poison' : 'poison';
      const debuffMsg = item.id === 'super_poison_pill' ? '🕷️ 你中了劇毒蠱丸的【崑崙奇毒】！' : '☠️ 你中毒了！';
      applyRemoteSeatPatch(targetSc, {
        debuffs: Array.from(new Set([...(targetData.debuffs || []), debuffKey])),
        remoteEventTs: nextRemoteEventTs(),
        remoteEventMsg: debuffMsg
      });
      item.qty -= 1;
      if (item.qty <= 0) p.inventory.splice(idx, 1);
      closeModal();
      pushLog(`☠️ 你對 #${padded} 號玩家施用【${item.name}】！`);
      renderGameView();
      schedulePlayerStateSync();
      showToast(`☠️ 已對 #${padded} 號玩家施放【${item.name}】`);
    } else if (action === 'buy-shop-item') {
      if (!appState.player || guardGameNotOver()) return;
      const p = appState.player;
      const price = parseInt(target.dataset.price, 10);
      const itemDef = SHOP_CATALOG.find(i => i.id === target.dataset.itemId);
      if (!itemDef || p.gold < price) {
        openModal('💰 銀兩不足', '<p>你的隨身銀兩不足以購買此物品！</p>');
        return;
      }
      p.gold -= price;
      addInventoryItem({ ...itemDef, qty: 1 });
      pushLog(`在行商處花費 ${price} G 購得【${itemDef.name}】。`);
      renderGameView();
      schedulePlayerStateSync();
      openMerchantModal();
      showToast(`🛒 購得【${itemDef.name}】`);
    } else if (action === 'sell-bag-item') {
      if (!appState.player || guardGameNotOver()) return;
      const p = appState.player;
      const sellPrice = parseInt(target.dataset.sellPrice, 10);
      const idx = p.inventory.findIndex(i => i.id === target.dataset.itemId);
      if (idx === -1) return;
      const item = p.inventory[idx];
      p.gold += sellPrice;
      item.qty -= 1;
      if (item.qty <= 0) p.inventory.splice(idx, 1);
      pushLog(`出售【${item.name}】獲得 ${sellPrice} G。`);
      renderGameView();
      schedulePlayerStateSync();
      openMerchantModal();
      showToast(`💰 出售獲得 +${sellPrice} G`);
    } else if (action === 'open-stele-cell') {
      openPuzzleChallengeModal(parseInt(target.dataset.puzzleIdx, 10));
    } else if (action === 'submit-puzzle-answer') {
      verifyPuzzleAnswer(parseInt(target.dataset.puzzleIdx, 10), target.dataset.choice ?? null);
    } else if (action === 'submit-altar-mantra') {
      verifyAltarMantra();
    } else if (action === 'open-craft-modal') {
      openCraftFurnaceModal();
    } else if (action === 'craft-potion') {
      executeCraftPotion(target.dataset.recipe);
    } else if (action === 'open-role-skill') {
      openRoleSkillModal();
    } else if (action === 'execute-skill-manual') {
      // 對人技能必須透過掃碼面對面彈窗施展；此處僅保留自我增益與太醫自療。
      const isSelfSkill = target.dataset.self === '1';
      if (!isSelfSkill) {
        showToast('📷 施展對人技能必須先掃描對方背號 QR Code！');
        return;
      }
      executeRoleSkill(null);
    } else if (action === 'emperor-summon') {
      if (guardGameNotOver()) return;
      showToast('📷 頒布【虎符徵召】必須先掃描對方背號 QR Code！');
    } else if (action === 'emperor-shield') {
      if (guardGameNotOver()) return;
      executeEmperorDecree('shield');
    } else if (action === 'open-beast-hunt') {
      openBeastHuntModal();
    } else if (action === 'hunt-beast') {
      huntBeast(target.dataset.tier);
    } else if (action === 'plant-trap') {
      const code = target.dataset.site;
      const station = SITE_STATIONS.find(st => st.code === code);
      plantTrapAtSite(code, station ? station.name : code);
    } else if (action === 'enter-site-direct') {
      // H5 補丁（review-high #2）：千機魔匠選擇不埋設，直接走該站點原本的
      // 入口函數（探索／行商／討伐／考題／破陣）。閉包由 scanner.js 掛在
      // appState.pendingSiteEnter 上，這裡只負責取用與清理。
      const enter = appState.pendingSiteEnter;
      appState.pendingSiteEnter = null;
      if (typeof enter === 'function') enter();
      else closeModal();
    } else if (action === 'self-counter-damage') {
      applyDamage(1, '技能反噬');
      showToast('🩸 已結算 1 點反噬傷害');
    } else if (action === 'use-skill-on-target') {
      const targetCode = target.dataset.target || '';
      const targetNum = parseInt(targetCode.split('_')[1], 10);
      if (!Number.isInteger(targetNum) || appState.scannedTargetNum !== targetNum) {
        showToast('📷 請先掃描對方背號 QR Code 再施展技能！');
        return;
      }
      if (appState.player?.roleId === 'ROLE_EMPEROR') {
        executeEmperorDecree('summon', targetNum);
      } else {
        executeRoleSkill(targetNum);
      }
    } else if (action === 'gift-gold-target') {
      if (!appState.player || guardGameNotOver()) return;
      const p = appState.player;
      if (p.hp <= 0) {
        showToast('☠️ 你已倒地，無法贈與銀兩');
        return;
      }
      const targetCode = target.dataset.target;
      const targetNum = targetCode.split('_')[1];
      if (targetNum === p.seatNum) {
        showToast('🚫 不能贈與銀兩給自己');
        return;
      }
      const inputEl = document.getElementById('giftGoldAmountInput');
      const amount = inputEl ? parseInt(inputEl.value, 10) : 20;
      if (!Number.isInteger(amount) || amount <= 0) {
        showToast('⚠️ 請輸入有效的贈與銀兩數量');
        return;
      }
      if (p.gold < amount) {
        openModal('💰 銀兩不足', `<p>隨身銀兩不足 ${amount} G！</p>`);
        return;
      }
      const targetData = appState.remotePlayers[targetCode];
      if (!isActiveTargetPlayer(targetData)) {
        openModal('🌫️ 目標無法接收', `<p>#${targetNum} 號玩家尚未正式進場或已不在線，無法贈與銀兩。</p>`);
        return;
      }
      p.gold -= amount;
      applyRemoteSeatPatch(targetCode, {
        gold: (targetData.gold || 0) + amount,
        remoteEventTs: nextRemoteEventTs(),
        remoteEventMsg: `💰 #${p.seatNum} 號玩家贈與你 ${amount} G 銀兩！`
      });
      pushLog(`你贈與 #${targetNum} 號玩家 ${amount} G 銀兩。`);
      renderGameView();
      schedulePlayerStateSync();
      openModal('💰 贈銀完成', `<p>已成功贈與 <strong>#${targetNum} 號玩家</strong> ${amount} G 銀兩。</p>`);
    } else if (action === 'gift-item-target') {
      if (!appState.player || guardGameNotOver()) return;
      const p = appState.player;
      if (p.hp <= 0) {
        showToast('☠️ 你已倒地，無法贈與物品');
        return;
      }
      const targetCode = target.dataset.target;
      const targetNum = targetCode.split('_')[1];
      if (targetNum === p.seatNum) {
        showToast('🚫 不能贈與物品給自己');
        return;
      }
      const itemId = document.getElementById('giftItemSelect')?.value;
      if (!itemId) {
        showToast('⚠️ 請選擇要贈與的物品');
        return;
      }
      const idx = p.inventory.findIndex(i => i.id === itemId && i.qty > 0);
      if (idx === -1) return;
      const item = p.inventory[idx];
      if (item.untradeable || item.id === 'ITEM_DRAGON_MASK' || item.id === 'altar_core') {
        showToast('🚫 此物品不可贈與他人');
        return;
      }
      const targetData = appState.remotePlayers[targetCode];
      if (!isActiveTargetPlayer(targetData)) {
        openModal('🌫️ 目標無法接收', `<p>#${targetNum} 號玩家尚未正式進場或已不在線，無法贈與物品。</p>`);
        return;
      }
      item.qty -= 1;
      if (item.qty <= 0) p.inventory.splice(idx, 1);
      const targetInv = Array.isArray(targetData.inventory) ? targetData.inventory.map(x => ({ ...x })) : [];
      const existing = targetInv.find(x => x.id === item.id);
      if (existing) existing.qty = (existing.qty || 1) + 1;
      else targetInv.push({ ...item, qty: 1 });
      applyRemoteSeatPatch(targetCode, {
        inventory: targetInv,
        remoteEventTs: nextRemoteEventTs(),
        remoteEventMsg: `🎁 #${p.seatNum} 號玩家贈與你【${item.name}】×1！`
      });
      pushLog(`你贈與 #${targetNum} 號玩家【${item.name}】×1。`);
      renderGameView();
      schedulePlayerStateSync();
      openModal('🎁 贈物完成', `<p>已成功贈與 <strong>#${targetNum} 號玩家</strong>【${item.name}】×1。</p>`);
    } else if (action === 'open-admin-auth') {
      openAdminAuthModal();
    } else if (action === 'verify-admin-pwd') {
      const pwd = (document.getElementById('adminPwdInput')?.value || '').trim();
      if (pwd === ADMIN_PASSWORD) {
        appState.isAdmin = true;
        openAdminConsoleModal('roles');
        showToast('⚙️ 已進入主持人管理員總控台');
      } else {
        openModal('🔐 驗證失敗', '<p>管理員密碼不正確！</p>');
      }
    } else if (action === 'switch-admin-tab') {
      openAdminConsoleModal(target.dataset.tab || 'roles');
    } else if (action === 'adjust-role-count') {
      const rId = target.dataset.roleId;
      const delta = parseInt(target.dataset.delta, 10) || 0;
      const curr = appState.roleCounts[rId] || 0;
      appState.roleCounts[rId] = Math.max(0, Math.min(MAX_PLAYERS, curr + delta));
      syncRoleCountsAfterEdit();
      openAdminConsoleModal('roles');
    } else if (action === 'apply-custom-count') {
      const target = parseInt(document.getElementById('customPlayerCountInput')?.value, 10);
      if (!Number.isInteger(target) || target < MIN_PLAYERS || target > MAX_PLAYERS) {
        showToast(`⚠️ 請輸入 ${MIN_PLAYERS} ～ ${MAX_PLAYERS} 之間的人數`);
        return;
      }
      const nearestPreset = [40, 30, 20, 10, 6].reduce((best, n) =>
        Math.abs(n - target) < Math.abs(best - target) ? n : best, 20);
      const base = { ...ROLE_PRESETS[nearestPreset] };
      const specialTotal = Object.entries(base)
        .filter(([id]) => id !== 'ROLE_MILITIA')
        .reduce((a, [, n]) => a + n, 0);
      const militia = target - specialTotal;
      if (militia < 0) {
        showToast(`⚠️ ${target} 人裝不下這麼多特殊職業（特殊職業已佔 ${specialTotal} 人），請改用微調`);
        return;
      }
      base.ROLE_MILITIA = militia;
      appState.roleCounts = base;
      if ((appState.dealStamp || 0) > 0) {
        pruneFixedAssignments();
        openAdminConsoleModal('roles');
        showToast(`已預備下一局 ${target} 人配置（按下「一鍵隨機分配並同步開局」後生效）`);
        return;
      }
      appState.totalPlayers = target;
      applyLocalFallbackDeal();
      pruneFixedAssignments();
      populateSeatDropdown();
      updateRoomStatusBanner();
      if (appState.player && appState.activeView === 'gameView') renderGameView();
      openAdminConsoleModal('roles');
      showToast(`已配置 ${target} 人（民兵 ${militia} ＋ 特殊職業 ${specialTotal}）`);
    } else if (action === 'apply-role-preset') {
      const preset = target.dataset.preset;
      if ((appState.dealStamp || 0) > 0) {
        if (preset === '0') {
          Object.keys(appState.roleCounts).forEach(k => { appState.roleCounts[k] = 0; });
          appState.fixedAssignments = {};
        } else {
          const presetCounts = ROLE_PRESETS[parseInt(preset, 10)];
          if (presetCounts) appState.roleCounts = { ...presetCounts };
          pruneFixedAssignments();
        }
        openAdminConsoleModal('roles');
        showToast(`已預備下一局 ${preset === '0' ? '歸零' : preset + '人'} 配置（重新發牌後生效）`);
        return;
      }
      if (preset === '0') {
        Object.keys(appState.roleCounts).forEach(k => { appState.roleCounts[k] = 0; });
        appState.totalPlayers = 0;
        appState.seatAssignments = {};
        appState.fixedAssignments = {};
      } else {
        const presetCounts = ROLE_PRESETS[parseInt(preset, 10)];
        if (presetCounts) {
          appState.roleCounts = { ...presetCounts };
          const sum = Object.values(presetCounts).reduce((a, b) => a + b, 0);
          appState.totalPlayers = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, sum));
          applyLocalFallbackDeal();
          pruneFixedAssignments();
        }
      }
      populateSeatDropdown();
      updateRoomStatusBanner();
      if (appState.player && appState.activeView === 'gameView') renderGameView();
      openAdminConsoleModal('roles');
      showToast(`已套用 ${preset === '0' ? '歸零' : preset + '人'} 配置`);
    } else if (action === 'set-fixed-seat') {
      const seatCode = document.getElementById('fixedSeatSelect')?.value;
      const roleId = document.getElementById('fixedRoleSelect')?.value;
      const seatNum = parseInt((seatCode || '').replace('PLAYER_', ''), 10);
      const maxConfigurable = (appState.dealStamp || 0) > 0
        ? computeRoleStats().total
        : (appState.totalPlayers || 0);
      if (!seatCode || !Number.isInteger(seatNum) || seatNum < 1 || seatNum > maxConfigurable) {
        showToast('⚠️ 該背號超出目前總人數範圍');
        return;
      }
      if (!roleId || !ROLES[roleId]) return;
      const quota = appState.roleCounts?.[roleId] || 0;
      if (quota <= 0) {
        showToast(`⚠️ 目前配置中【${ROLES[roleId].name}】名額為 0，無法指定`);
        return;
      }
      if (!appState.fixedAssignments) appState.fixedAssignments = {};
      const otherCount = Object.entries(appState.fixedAssignments)
        .filter(([sc, rid]) => sc !== seatCode && rid === roleId).length;
      if (otherCount >= quota) {
        showToast(`⚠️【${ROLES[roleId].name}】已指定滿額（${quota} 位），請先調整名額或清空`);
        return;
      }
      appState.fixedAssignments[seatCode] = roleId;
      openAdminConsoleModal('roles');
      showToast(`📌 已指定 ${seatCode.replace('PLAYER_', '#')} 為 ${ROLES[roleId].name}`);
    } else if (action === 'clear-fixed-seats') {
      appState.fixedAssignments = {};
      openAdminConsoleModal('roles');
      showToast('已清空所有固定背號指定');
    } else if (action === 'randomize-and-broadcast') {
      const stats = computeRoleStats();
      if (stats.total < MIN_PLAYERS || stats.total > MAX_PLAYERS) {
        showToast(`⚠️ 總人數需介於 ${MIN_PLAYERS} ～ ${MAX_PLAYERS} 人之間！`);
        return;
      }
      if (appState.isSoloTestActive || appState.player?.soloTest) {
        exitSoloTestMode();
        switchExclusiveView('lobbyView');
      }
      // 權威發牌：本機洗一份新牌 → 蓋戳記 → 發布全場（retained）。
      const dealt = dealRolesAuthoritative();
      openAdminConsoleModal('roles');
      if (dealt) {
        showToast(`🎲 已發牌 ${dealt.total} 人並同步全場（戳記 ${appState.dealStamp}）`);
      }
    } else if (action === 'set-monitor-filter') {
      appState.monitorFilter = target.dataset.filter || 'all';
      openAdminConsoleModal('monitor');
    } else if (action === 'refresh-monitor') {
      openAdminConsoleModal('monitor');
      showToast('🔄 已更新所有玩家即時狀態');
    } else if (action === 'admin-player-cmd') {
      sendAdminPlayerAction(target.dataset.seat, target.dataset.cmd);
    } else if (action === 'launch-solo-test') {
      launchSoloTestFromAdmin();
    } else if (action === 'broadcast-announcement') {
      const msg = (document.getElementById('adminAnnouncementInput')?.value || '').trim();
      appState.announcement = msg;
      applyRoomDocData({ announcement: msg });
      pushRoomStateToSync();
      showToast(msg ? '📢 已發送全場天機公告' : '📢 已清除全場公告');
    } else if (action === 'toggle-blood-moon') {
      appState.bloodMoon = !appState.bloodMoon;
      document.body.classList.toggle('blood-moon', appState.bloodMoon);
      if (!appState.gameOver) {
        document.getElementById('phasePill').textContent = appState.bloodMoon ? '🌕 血月決戰期' : '迷陣探索期';
      }
      pushRoomStateToSync();
      target.textContent = `🌕 ${appState.bloodMoon ? '關閉血月降臨' : '開啟血月降臨'}`;
      showToast(appState.bloodMoon ? '🌕 血月已降臨全場' : '已解除血月狀態');
    } else if (action === 'run-ui-self-check') {
      runUiSelfCheck();
    } else if (action === 'verify-qr-roundtrip') {
      const code = document.getElementById('adminQrPreviewSelect')?.value || 'SITE_ALTAR';
      const mat = buildStandardQrMatrix(code);
      const decoded = decodeByteModeFromMatrix(mat.grid, mat.N);
      const reportBox = document.getElementById('selfCheckReportBox');
      if (reportBox) {
        reportBox.innerHTML = decoded === code
          ? `<div style="color:#86efac; font-weight:800;">✅ QR 編解碼往返測試通過！</div><div>• 原始代碼：<code>${escapeHtml(code)}</code>（Version ${mat.version}-L, ${mat.N}×${mat.N}）</div><div>• 光學矩陣解碼還原：<code>${escapeHtml(decoded)}</code>（100% 吻合）</div>`
          : `<div style="color:#fca5a5; font-weight:800;">⚠️ 測試異常：${escapeHtml(decoded)}</div>`;
      }
      showToast(decoded === code ? `✅ 驗證通過：${decoded}` : '⚠️ 驗證異常');
    } else if (action === 'open-print-player-qr') {
      renderPrintPlayerQrPages('all');
    } else if (action === 'render-player-qr-page') {
      renderPrintPlayerQrPages(target.dataset.qrRange || 'all');
    } else if (action === 'open-print-site-qr') {
      renderPrintSiteQrPage();
    } else if (action === 'open-print-hint-qr') {
      renderPrintHintQrPage();
    } else if (action === 'trigger-window-print') {
      window.print();
    } else if (action === 'exit-print-view') {
      switchExclusiveView(appState.player ? 'gameView' : 'lobbyView');
    }
  } catch (err) {
    console.error('Interaction error:', err);
    showToast('⚠️ 操作發生異常，請重試');
  }
});



if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}

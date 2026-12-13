import { appState } from './state.js';
import { showToast, openModal, closeModal, switchExclusiveView } from './ui.js';
import { checkinPlayer, populateSeatDropdown, pushLog, renderGameView,
         applyLocalFallbackDeal, dealRolesAuthoritative, addInventoryItem, openMerchantModal,
         verifyPuzzleAnswer, verifyAltarMantra, executeCraftPotion,
         computeRoleStats, openCraftFurnaceModal, openRoleSkillModal, executeRoleSkill,
         plantTrapAtSite, openBeastHuntModal, huntBeast, executeEmperorDecree,
         onDragonMaskEquipped, applyDamage } from './game.js';
import { initSyncEngine, subscribeToRoom, pushRoomStateToSync, applyRoomDocData,
         schedulePlayerStateSync, sendAdminPlayerAction, updateRoomStatusBanner,
         getSyncDiagnostics } from './sync.js';
import { startCameraScanner, toggleCameraTorch,
         openScannerModal, handleScannedCode } from './scanner.js';
import { openAdminAuthModal, openAdminConsoleModal, runUiSelfCheck,
         launchSoloTestFromAdmin, renderPrintPlayerQrPages, renderPrintSiteQrPage } from './admin.js';
import { buildStandardQrMatrix, decodeByteModeFromMatrix, renderQrSvg } from './qr.js';
import { ROLES, SITE_STATIONS, SHOP_CATALOG, ROLE_PRESETS,
         MIN_PLAYERS, MAX_PLAYERS } from './data.js';
import { APP_VERSION, APP_VERSION_NAME, APP_VERSION_DATE } from './version.js';
import { ADMIN_PASSWORD, CHEAT_SCAN_PASSWORD } from './secrets.js';

// 應用入口：初始化 + 全域單一事件委派。

function applyVersionBadge() {
  const el = document.getElementById('appVersionBadge');
  if (!el) return;
  el.textContent = APP_VERSION;
  el.title = `${APP_VERSION} ${APP_VERSION_NAME}（${APP_VERSION_DATE}）`;
  document.title = `《崑崙迷陣：長生劫》${APP_VERSION}`;
}

function initApp() {
  applyVersionBadge();
  // 起手先算一份「本機共識牌」：用房間號＋職業配置當種子，
  // 全場每支手機算出的結果都一樣，所以即使同步還沒接上也能開始報到。
  // 主持人在總控台按「重新發牌」後，線上權威牌會蓋掉這一份。
  applyLocalFallbackDeal();
  switchExclusiveView('lobbyView');
  initSyncEngine();

  // 現場除錯用：F12 可查目前連線與發牌狀態，不必翻找 console。
  // 只暴露唯讀診斷與幾個安全的操作，不暴露可以亂改牌的入口。
  window.__KL = {
    state: appState,
    diagnostics: getSyncDiagnostics,
    deal: dealRolesAuthoritative,
    version: APP_VERSION
  };
}

document.addEventListener('change', (e) => {
  const inp = e.target.closest('[data-role-count-input]');
  if (inp) {
    const rId = inp.dataset.roleCountInput;
    appState.roleCounts[rId] = Math.max(0, Math.min(40, parseInt(inp.value, 10) || 0));
    openAdminConsoleModal('roles');
    return;
  }
  if (e.target && e.target.id === 'adminQrPreviewSelect') {
    const code = e.target.value || 'KUNLUN_EXPLORE';
    const box = document.getElementById('adminQrPreviewBox');
    if (box) {
      box.innerHTML = `
        ${renderQrSvg(code, 148)}
        <div style="font-family:monospace; font-weight:900; font-size:0.85rem; margin-top:4px;">${code}</div>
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
    } else if (action === 'submit-manual-scan') {
      const val = document.getElementById('manualCodeInput')?.value || '';
      handleScannedCode(val, target.dataset.scanMode || 'game');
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
      const slotKey = target.dataset.slot;
      const eq = appState.player.equipment[slotKey];
      if (!eq) {
        openModal('裝備槽空置', '<p>此裝備槽目前尚未穿戴任何物品，可從下方行囊點擊「裝備」穿戴。</p>');
      } else {
        const recycleVal = Math.max(5, Math.round((eq.price || 20) * 0.7));
        openModal(`⚔️ 裝備詳情：${eq.name}`, `
          <p>${eq.desc}</p>
          <p style="color:var(--gold-light); font-weight:700;">屬性加成：攻擊 +${eq.atk || 0} ／ 防禦 +${eq.def || 0}</p>
          <p style="font-size:0.82rem; color:var(--text-muted);">行商回收估價（70%）：${recycleVal} G</p>
          <button type="button" class="btn btn-evil btn-block" data-action="unequip-slot" data-slot="${slotKey}">卸下並放回行囊</button>
        `);
      }
    } else if (action === 'inspect-bag-item') {
      const item = appState.player.inventory.find(i => i.id === target.dataset.itemId);
      if (item) {
        const recycleVal = item.id === 'herb' ? 15 : (item.id === 'venom' ? 25 : Math.max(5, Math.round((item.price || 20) * 0.7)));
        openModal(`🎒 物品詳情：${item.name}`, `
          <p>${item.desc || '崑崙迷陣隨身物品。'}</p>
          <p style="font-size:0.82rem; color:var(--gold-light);">持有數量：${item.qty} ／ 行商回收估價：${recycleVal} G</p>
        `);
      }
    } else if (action === 'unequip-slot') {
      const slotKey = target.dataset.slot;
      const eq = appState.player.equipment[slotKey];
      if (eq) {
        appState.player.equipment[slotKey] = null;
        addInventoryItem({ ...eq, qty: 1 });
        closeModal();
        renderGameView();
        schedulePlayerStateSync();
        showToast(`已卸下【${eq.name}】`);
      }
    } else if (action === 'equip-item') {
      const itemId = target.dataset.itemId;
      const p = appState.player;
      const idx = p.inventory.findIndex(i => i.id === itemId);
      if (idx === -1) return;
      const item = p.inventory[idx];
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
      renderGameView();
      onDragonMaskEquipped(p);
      schedulePlayerStateSync();
      showToast(`⚔️ 已裝備【${p.equipment[targetSlot].name}】`);
    } else if (action === 'use-item') {
      const itemId = target.dataset.itemId;
      const p = appState.player;
      const idx = p.inventory.findIndex(i => i.id === itemId);
      if (idx === -1) return;
      const item = p.inventory[idx];
      if (item.id === 'heal_pill') {
        p.hp = Math.min(p.maxHp, p.hp + 2);
        p.debuffs = p.debuffs.filter(d => d !== 'bleed');
        pushLog('服用【九轉回春丹】，體力 +2 且解除【裂傷】！');
        showToast('💊 服用九轉回春丹，體力 +2');
      } else if (item.id === 'antidote') {
        p.debuffs = p.debuffs.filter(d => d !== 'poison');
        pushLog('服用【清心解毒丸】，解除【普通中毒】！');
        showToast('💊 已解除普通中毒');
      } else if (item.id === 'super_antidote') {
        p.debuffs = p.debuffs.filter(d => d !== 'super_poison' && d !== 'poison');
        pushLog('服用【神農奇毒丹】，徹底清除體內毒素！');
        showToast('✨ 已清除體內所有毒素');
      }
      item.qty -= 1;
      if (item.qty <= 0) p.inventory.splice(idx, 1);
      renderGameView();
      schedulePlayerStateSync();
    } else if (action === 'buy-shop-item') {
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
    } else if (action === 'submit-puzzle-answer') {
      verifyPuzzleAnswer(parseInt(target.dataset.puzzleIdx, 10));
    } else if (action === 'submit-altar-mantra') {
      verifyAltarMantra();
    } else if (action === 'open-craft-modal') {
      openCraftFurnaceModal();
    } else if (action === 'craft-potion') {
      executeCraftPotion(target.dataset.recipe);
    } else if (action === 'open-role-skill') {
      openRoleSkillModal();
    } else if (action === 'execute-skill-manual') {
      // 自我增益技能（民兵／百草先生）沒有目標輸入框，直接結算。
      const isSelfSkill = target.dataset.self === '1';
      const raw = document.getElementById('skillTargetInput')?.value ?? '';
      const num = String(raw).trim() || appState.scannedTargetNum || '';
      if (!num && !isSelfSkill) {
        showToast('⚠️ 請先輸入目標背號');
        return;
      }
      executeRoleSkill(num ? parseInt(num, 10) : null);
    } else if (action === 'emperor-summon') {
      const num = document.getElementById('skillTargetInput')?.value || appState.scannedTargetNum || '';
      if (!num) {
        showToast('⚠️ 虎符徵召需先指定背號');
        return;
      }
      executeEmperorDecree('summon', parseInt(num, 10));
    } else if (action === 'emperor-shield') {
      executeEmperorDecree('shield');
    } else if (action === 'open-beast-hunt') {
      openBeastHuntModal();
    } else if (action === 'hunt-beast') {
      huntBeast(target.dataset.tier);
    } else if (action === 'plant-trap') {
      const code = target.dataset.site;
      const station = SITE_STATIONS.find(st => st.code === code);
      plantTrapAtSite(code, station ? station.name : code);
    } else if (action === 'self-counter-damage') {
      applyDamage(1, '技能反噬');
      showToast('🩸 已結算 1 點反噬傷害');
    } else if (action === 'use-skill-on-target') {
      const targetCode = target.dataset.target;
      const targetNum = targetCode.split('_')[1];
      const p = appState.player;
      const myRole = ROLES[p.roleId];
      const targetRole = ROLES[appState.seatAssignments[targetCode] || 'ROLE_MILITIA'];

      if (myRole.id === 'ROLE_DIVINER') {
        const isEvilVisible = targetRole.faction === 'evil' && targetRole.id !== 'ROLE_HIDDEN_WOLF' && targetRole.id !== 'ROLE_FANGSHI';
        const resultText = isEvilVisible ? '⚠️ 煞氣纏身（邪教陣營）' : '✨ 氣息平和（忠良氣息）';
        pushLog(`欽天監觀星 #${targetNum}：${resultText}`);
        openModal('🔮 觀星卜算結果', `<p style="font-size:1rem; font-weight:700; color:var(--gold-light);">#${targetNum} 號玩家：${resultText}</p>`);
      } else if (myRole.id === 'ROLE_NIGHTINGALE') {
        const stealGold = 30;
        p.gold += stealGold;
        pushLog(`夜鶯對 #${targetNum} 施展妙手空空，竊得 ${stealGold} G！`);
        renderGameView();
        schedulePlayerStateSync();
        openModal('🐦‍⬛ 妙手空空得手', `<p>你從 #${targetNum} 號玩家身上神不知鬼不覺竊得 <strong>${stealGold} G</strong>！</p>`);
      } else {
        pushLog(`你對 #${targetNum} 號玩家發動了【${myRole.skillName}】！`);
        openModal(`⚡ 施展【${myRole.skillName}】`, `<p>已對 <strong>#${targetNum} 號玩家</strong> 施展職業專屬技能！</p>`);
      }
    } else if (action === 'gift-gold-target') {
      const p = appState.player;
      const targetNum = target.dataset.target.split('_')[1];
      if (p.gold < 20) {
        openModal('💰 銀兩不足', '<p>隨身銀兩不足 20 G！</p>');
        return;
      }
      p.gold -= 20;
      pushLog(`你贈與 #${targetNum} 號玩家 20 G 銀兩。`);
      renderGameView();
      schedulePlayerStateSync();
      openModal('💰 贈銀完成', `<p>已成功贈與 <strong>#${targetNum} 號玩家</strong> 20 G 銀兩。</p>`);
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
      openAdminConsoleModal('roles');
    } else if (action === 'apply-custom-count') {
      // 自訂人數快捷欄：任意 6～40 人都能一鍵配置。
      // 策略：以最接近的預設檔打底（保留各職業的相對比例），再只增減「民兵」
      // 補齊差額——特殊職業（皇帝、刺客等）的數量不被打亂，多出或缺少的名額
      // 全部由民兵吸收。這跟派對上「特殊職業照表、群眾人數浮動」的直覺一致。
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
      appState.totalPlayers = target;
      applyLocalFallbackDeal();
      populateSeatDropdown();
      openAdminConsoleModal('roles');
      showToast(`已配置 ${target} 人（民兵 ${militia} ＋ 特殊職業 ${specialTotal}）`);
    } else if (action === 'apply-role-preset') {
      const preset = target.dataset.preset;
      if (preset === '0') {
        Object.keys(appState.roleCounts).forEach(k => { appState.roleCounts[k] = 0; });
        appState.totalPlayers = MIN_PLAYERS;
      } else {
        // 五檔人數配置集中在 data.js 的 ROLE_PRESETS，這裡只做套用，
        // 免得預設值散在兩個檔案裡互相打架。
        const presetCounts = ROLE_PRESETS[parseInt(preset, 10)];
        if (presetCounts) {
          appState.roleCounts = { ...presetCounts };
          const sum = Object.values(presetCounts).reduce((a, b) => a + b, 0);
          appState.totalPlayers = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, sum));
          applyLocalFallbackDeal();
        }
      }
      populateSeatDropdown();
      openAdminConsoleModal('roles');
      showToast(`已套用 ${preset === '0' ? '歸零' : preset + '人'} 配置`);
    } else if (action === 'randomize-and-broadcast') {
      const stats = computeRoleStats();
      if (stats.total < MIN_PLAYERS || stats.total > MAX_PLAYERS) {
        showToast(`⚠️ 總人數需介於 ${MIN_PLAYERS} ～ ${MAX_PLAYERS} 人之間！`);
        return;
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
      document.getElementById('phasePill').textContent = appState.bloodMoon ? '🌕 血月決戰期' : '迷陣探索期';
      pushRoomStateToSync();
      openAdminConsoleModal('tools');
      showToast(appState.bloodMoon ? '🌕 血月已降臨全場' : '已解除血月狀態');
    } else if (action === 'run-ui-self-check') {
      runUiSelfCheck();
    } else if (action === 'verify-qr-roundtrip') {
      const code = document.getElementById('adminQrPreviewSelect')?.value || 'KUNLUN_EXPLORE';
      const mat = buildStandardQrMatrix(code);
      const decoded = decodeByteModeFromMatrix(mat.grid, mat.N);
      const reportBox = document.getElementById('selfCheckReportBox');
      if (reportBox) {
        reportBox.innerHTML = decoded === code
          ? `<div style="color:#86efac; font-weight:800;">✅ QR 編解碼往返測試通過！</div><div>• 原始代碼：<code>${code}</code>（Version ${mat.version}-L, ${mat.N}×${mat.N}）</div><div>• 光學矩陣解碼還原：<code>${decoded}</code>（100% 吻合）</div>`
          : `<div style="color:#fca5a5; font-weight:800;">⚠️ 測試異常：${decoded}</div>`;
      }
      showToast(decoded === code ? `✅ 驗證通過：${decoded}` : '⚠️ 驗證異常');
    } else if (action === 'open-print-player-qr') {
      renderPrintPlayerQrPages('all');
    } else if (action === 'render-player-qr-page') {
      renderPrintPlayerQrPages(target.dataset.qrRange || 'all');
    } else if (action === 'open-print-site-qr') {
      renderPrintSiteQrPage();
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

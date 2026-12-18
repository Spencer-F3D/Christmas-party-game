import { HANDLED_ACTIONS } from './actions.js';
import { appState } from './state.js';
import { ROLES, SITE_STATIONS, HINT_QR_LIST, ROLE_ORDER, MILITIA_TALENTS,
         DRAGON_MASK_ITEM, MIN_PLAYERS, MAX_PLAYERS } from './data.js';
import { showToast, openModal, closeModal, switchExclusiveView, escapeHtml } from './ui.js';
import { renderQrSvg } from './qr.js';
import { computeRoleStats, renderGameView, pushLog } from './game.js';
import { applyRoomDocData } from './sync.js';

// 主持人總控台（角色配置／玩家監控／單人測試／列印自檢）與列印視圖。

export function openAdminAuthModal() {
  if (appState.isAdmin) {
    openAdminConsoleModal();
    return;
  }
  openModal('🔐 主持人管理員總控台驗證', `
    <p style="font-size:0.84rem; color:var(--text-muted);">請輸入管理員密碼以開啟主持人總控台：</p>
    <div style="margin:10px 0;">
      <input type="password" id="adminPwdInput" placeholder="請輸入管理員密碼" />
    </div>
    <button type="button" class="btn btn-gold btn-block" data-action="verify-admin-pwd">進入總控台</button>
  `);
}

export function refreshAdminMonitorIfOpen() {
  const backdrop = document.getElementById('modalBackdrop');
  if (appState.isAdmin && appState.adminModalOpen && backdrop && !backdrop.classList.contains('is-hidden') && appState.adminActiveTab === 'monitor') {
    openAdminConsoleModal('monitor');
  }
}

export function openAdminConsoleModal(tabOverride = null) {
  if (tabOverride) appState.adminActiveTab = tabOverride;
  const activeTab = appState.adminActiveTab || 'roles';
  const stats = computeRoleStats();

  const tabsHtml = `
    <div class="admin-tabs">
      <button type="button" class="admin-tab-btn ${activeTab === 'roles' ? 'active' : ''}" data-action="switch-admin-tab" data-tab="roles">🎭 角色配置</button>
      <button type="button" class="admin-tab-btn ${activeTab === 'monitor' ? 'active' : ''}" data-action="switch-admin-tab" data-tab="monitor">👥 玩家狀態</button>
      <button type="button" class="admin-tab-btn ${activeTab === 'solo' ? 'active' : ''}" data-action="switch-admin-tab" data-tab="solo">🧪 單人測試</button>
      <button type="button" class="admin-tab-btn ${activeTab === 'tools' ? 'active' : ''}" data-action="switch-admin-tab" data-tab="tools">🖨️ 列印/自檢</button>
    </div>
  `;

  let bodySection = '';

  if (activeTab === 'roles') {
    const stepperRows = ROLE_ORDER.map(id => ROLES[id]).filter(Boolean).map(r => {
      const val = appState.roleCounts[r.id] || 0;
      const factionBadge = r.faction === 'good'
        ? '<span style="color:#86efac; font-size:0.72rem;">[忠良]</span>'
        : '<span style="color:#fca5a5; font-size:0.72rem;">[邪教]</span>';
      return `
        <div class="role-stepper-row">
          <div style="font-size:0.84rem; font-weight:700;">
            ${r.icon} ${r.name} ${factionBadge}
          </div>
          <div class="stepper-controls">
            <button type="button" class="stepper-btn" data-action="adjust-role-count" data-role-id="${r.id}" data-delta="-1">−</button>
            <input type="number" min="0" max="${MAX_PLAYERS}" value="${val}" data-role-count-input="${r.id}" style="width:54px; padding:4px; text-align:center; font-weight:800;" />
            <button type="button" class="stepper-btn" data-action="adjust-role-count" data-role-id="${r.id}" data-delta="1">＋</button>
          </div>
        </div>
      `;
    }).join('');

    const totalValid = stats.total >= MIN_PLAYERS && stats.total <= MAX_PLAYERS;
    const hasAssignments = Object.keys(appState.seatAssignments || {}).length > 0;
    const bindingPreview = !hasAssignments
      ? '<div style="grid-column:span 2; font-size:0.78rem; color:var(--text-muted); text-align:center; padding:6px 0;">尚未分配任何底牌（請先配置人數或套用預設）</div>'
      : Array.from({ length: appState.totalPlayers || 0 }, (_, i) => {
          const num = String(i + 1).padStart(2, '0');
          const code = `PLAYER_${num}`;
          const rObj = ROLES[appState.seatAssignments[code]] || ROLES.ROLE_MILITIA;
          return `<div style="font-size:0.76rem; padding:2px 0;">#${num} → <strong>${rObj.icon} ${rObj.name}</strong></div>`;
        }).join('');

    bodySection = `
      <div style="background:var(--bg-input); border:1px solid var(--border-gold); border-radius:10px; padding:10px; margin-bottom:10px; font-size:0.82rem;">
        <div style="display:flex; justify-content:space-between; font-weight:800;">
          <span>房間局號：<code style="color:var(--gold-light);">${escapeHtml(appState.roomId)}</code></span>
          <span style="color:${totalValid ? 'var(--gold-light)' : '#fca5a5'};">${(appState.dealStamp || 0) > 0 ? '下一局配置' : '總人數'}：${stats.total} / ${MAX_PLAYERS} 人</span>
        </div>
        <div style="margin-top:4px; display:flex; gap:12px;">
          <span style="color:#86efac;">忠良陣營：${stats.good} 人</span>
          <span style="color:#fca5a5;">邪教陣營：${stats.evil} 人</span>
        </div>
        ${(appState.dealStamp || 0) > 0 ? `<div style="margin-top:4px; font-size:0.74rem; color:#fde047;">ℹ️ 目前對局進行中（現行 ${appState.totalPlayers} 人），調整人數僅預備於下一局，點擊「一鍵隨機分配並同步開局」後生效。</div>` : ''}
      </div>

      <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:6px; margin-bottom:10px;">
        ${['40', '30', '20', '10', '6'].map(n => `
          <button type="button" class="btn btn-dark btn-xs" data-action="apply-role-preset" data-preset="${n}">${n}人配置</button>
        `).join('')}
        <button type="button" class="btn btn-evil btn-xs" data-action="apply-role-preset" data-preset="0">全部歸零</button>
      </div>

      <div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center; margin-bottom:10px; padding:8px; border:1px dashed var(--border-gold); border-radius:8px;">
        <span style="font-size:0.8rem; color:var(--gold-light); font-weight:700; white-space:nowrap;">🎯 自訂人數</span>
        <input type="number" id="customPlayerCountInput" min="${MIN_PLAYERS}" max="${MAX_PLAYERS}"
               placeholder="${MIN_PLAYERS}~${MAX_PLAYERS}"
               style="width:74px; padding:6px 8px; text-align:center; font-weight:800;" />
        <button type="button" class="btn btn-gold btn-xs" data-action="apply-custom-count" style="white-space:nowrap;">套用</button>
        <span style="flex:1 1 100%; font-size:0.72rem; color:var(--text-muted);">任意人數（${MIN_PLAYERS}～${MAX_PLAYERS}），自動把民兵增減到指定總數</span>
      </div>

      <div class="admin-scroll-list" style="margin-bottom:10px;">
        ${stepperRows}
      </div>

      <div style="background:var(--bg-input); border:1px solid rgba(212,175,55,0.25); border-radius:8px; padding:8px; margin-bottom:10px;">
        <div style="font-size:0.78rem; font-weight:700; color:var(--gold-light); margin-bottom:6px;">📌 預先指定固定背號（選填，未指定者隨機分配）</div>
        <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
          <select id="fixedSeatSelect" style="width:92px; padding:5px 8px; font-size:0.8rem;">
            ${((appState.dealStamp || 0) > 0 ? stats.total : (appState.totalPlayers || 0)) > 0
              ? Array.from({ length: (appState.dealStamp || 0) > 0 ? stats.total : appState.totalPlayers }, (_, i) => {
                  const sc = `PLAYER_${String(i + 1).padStart(2, '0')}`;
                  return `<option value="${sc}">#${String(i + 1).padStart(2, '0')}</option>`;
                }).join('')
              : '<option value="">（尚未配置人數）</option>'}
          </select>
          <select id="fixedRoleSelect" style="flex:1; min-width:120px; padding:5px 8px; font-size:0.8rem;">
            ${ROLE_ORDER.map(id => `<option value="${id}">${ROLES[id].icon} ${ROLES[id].name}</option>`).join('')}
          </select>
          <button type="button" class="btn btn-gold btn-xs" data-action="set-fixed-seat">指定</button>
          <button type="button" class="btn btn-dark btn-xs" data-action="clear-fixed-seats">清空</button>
        </div>
        <div style="font-size:0.72rem; color:var(--text-muted); margin-top:4px;">
          ${Object.keys(appState.fixedAssignments || {}).length === 0
            ? '目前無固定背號指定。'
            : '已指定：' + Object.entries(appState.fixedAssignments).map(([sc, rid]) => `${sc.replace('PLAYER_', '#')}→${ROLES[rid]?.name || rid}`).join('、')}
        </div>
      </div>

      <button type="button" class="btn btn-gold btn-block" data-action="randomize-and-broadcast">
        🎲 一鍵隨機分配至玩家編號並同步開局
      </button>

      <details style="margin-top:10px;">
        <summary style="font-size:0.82rem; font-weight:700; color:var(--gold-light); cursor:pointer;">📋 檢視當前背號底牌分配表${(appState.totalPlayers || 0) > 0 ? `（#01～#${String(appState.totalPlayers).padStart(2, '0')}）` : '（尚未配置人數）'}</summary>
        <div style="margin-top:6px; max-height:140px; overflow-y:auto; display:grid; grid-template-columns:1fr 1fr; gap:4px; background:var(--bg-input); padding:8px; border-radius:8px;">
          ${bindingPreview}
        </div>
      </details>
    `;
  } else if (activeTab === 'monitor') {
    const maxSeats = typeof appState.totalPlayers === 'number'
      ? Math.max(0, Math.min(MAX_PLAYERS, appState.totalPlayers))
      : MAX_PLAYERS;
    const filter = appState.monitorFilter || 'all';
    const cards = [];
    let checkedInCount = 0;

    for (let i = 1; i <= maxSeats; i++) {
      const num = String(i).padStart(2, '0');
      const seatCode = `PLAYER_${num}`;
      const assignedRole = ROLES[appState.seatAssignments[seatCode]] || ROLES.ROLE_MILITIA;
      const rp = appState.remotePlayers[seatCode];
      if (rp) checkedInCount++;

      const isDead = rp && (rp.hp <= 0);
      const hasDebuff = rp && Array.isArray(rp.debuffs) && rp.debuffs.length > 0;

      if (filter === 'checked' && !rp) continue;
      if (filter === 'alive' && (!rp || isDead)) continue;
      if (filter === 'dead' && !isDead) continue;
      if (filter === 'debuff' && !hasDebuff) continue;

      if (!rp) {
        cards.push(`
          <div class="monitor-card" style="opacity:0.68;">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span><strong style="color:var(--gold-light);">#${num}</strong>・尚未報到</span>
              <span style="font-size:0.74rem; color:var(--text-muted);">底牌：${assignedRole.icon} ${assignedRole.name}</span>
            </div>
          </div>
        `);
      } else {
        const actualRole = ROLES[rp.roleId] || assignedRole;
        const onlineSec = Math.max(0, Math.floor((Date.now() - (rp.lastSeen || Date.now())) / 1000));
        let statusDot = onlineSec < 90 ? '🟢 在線' : `🟡 ${onlineSec}s前`;
        if (rp.connectionState === 'kicked') {
          statusDot = '🔴 斷線超時離線';
        } else if (rp.connectionState === 'disconnected') {
          const graceRemain = Math.max(0, Math.ceil(((rp.graceUntil || 0) - Date.now()) / 1000));
          statusDot = graceRemain > 0 ? `🟡 斷線保留中（剩 ${graceRemain}s）` : '🔴 斷線超時';
        }
        cards.push(`
          <div class="monitor-card ${isDead ? 'dead' : ''}">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
              <div>
                <strong style="color:var(--gold-light);">#${num} ${escapeHtml(rp.name)}</strong>
                <span style="margin-left:6px; font-size:0.75rem; color:${actualRole.faction === 'good' ? '#86efac' : '#fca5a5'};">
                  ${actualRole.icon} ${actualRole.name}
                </span>
              </div>
              <span style="font-size:0.72rem; color:var(--text-muted);">${statusDot}</span>
            </div>
            <div style="margin-top:5px; display:flex; flex-wrap:wrap; gap:10px; font-size:0.76rem;">
              <!-- L12：候陣（waiting）玩家的在場宣告只帶背號與名字，沒有 hp/maxHp，
                   原寫法會渲染成「體力：undefined/undefined」。這裡依資料完整度分支：
                   缺體力數值代表還在候陣營地等發牌，顯示「候陣中」而不是假數字。 -->
              <span>${(typeof rp.hp === 'number' && typeof rp.maxHp === 'number')
                ? `❤️ 體力：<strong>${rp.hp}/${rp.maxHp}</strong>`
                : '⏳ 候陣中（等待主持人發牌）'}</span>
              <span>💰 銀兩：<strong>${typeof rp.gold === 'number' ? rp.gold + 'G' : '—'}</strong></span>
              <span>⚔️ 裝備：<strong>${rp.equipCount || 0}件</strong></span>
              <span>${rp.disguiseMode ? '🙈 易容中' : '👁️ 已顯身'}</span>
            </div>
            ${hasDebuff ? `<div style="margin-top:4px; color:#fca5a5; font-size:0.74rem;">⚠️ 異常狀態：${rp.debuffs.join(', ')}</div>` : ''}
            <div style="margin-top:8px; display:flex; gap:6px;">
              <button type="button" class="btn btn-good btn-xs" data-action="admin-player-cmd" data-seat="${seatCode}" data-cmd="HEAL">💚 補血+1</button>
              <button type="button" class="btn btn-dark btn-xs" data-action="admin-player-cmd" data-seat="${seatCode}" data-cmd="DETOX">✨ 解毒</button>
              <button type="button" class="btn btn-evil btn-xs" data-action="admin-player-cmd" data-seat="${seatCode}" data-cmd="RESET">🔄 重置報到</button>
            </div>
          </div>
        `);
      }
    }

    bodySection = `
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; font-size:0.8rem;">
        <span>已報到：<strong>${checkedInCount}</strong> / ${maxSeats} 人</span>
        <button type="button" class="btn btn-dark btn-xs" data-action="refresh-monitor">🔄 重新整理</button>
      </div>
      <div style="display:flex; gap:4px; flex-wrap:wrap; margin-bottom:10px;">
        <button type="button" class="btn ${filter === 'all' ? 'btn-gold' : 'btn-dark'} btn-xs" data-action="set-monitor-filter" data-filter="all">全部 (${maxSeats})</button>
        <button type="button" class="btn ${filter === 'checked' ? 'btn-gold' : 'btn-dark'} btn-xs" data-action="set-monitor-filter" data-filter="checked">已報到 (${checkedInCount})</button>
        <button type="button" class="btn ${filter === 'alive' ? 'btn-gold' : 'btn-dark'} btn-xs" data-action="set-monitor-filter" data-filter="alive">存活</button>
        <button type="button" class="btn ${filter === 'dead' ? 'btn-gold' : 'btn-dark'} btn-xs" data-action="set-monitor-filter" data-filter="dead">重傷陣亡</button>
        <button type="button" class="btn ${filter === 'debuff' ? 'btn-gold' : 'btn-dark'} btn-xs" data-action="set-monitor-filter" data-filter="debuff">中毒異常</button>
      </div>
      <div class="admin-scroll-list">
        ${cards.length > 0 ? cards.join('') : '<div style="text-align:center; color:var(--text-muted); padding:20px 0;">目前無符合篩選條件的玩家</div>'}
      </div>
    `;
  } else if (activeTab === 'solo') {
    const roleOpts = Object.values(ROLES).map(r => `<option value="${r.id}">${r.icon} ${r.name}（${r.faction === 'good' ? '忠良' : '邪教'}）</option>`).join('');
    bodySection = `
      <div style="background:var(--bg-input); border:1px solid var(--border-gold); border-radius:10px; padding:12px; margin-bottom:12px;">
        <div style="font-weight:800; color:var(--gold-light); margin-bottom:6px;">🧪 主持人專屬單人全資源測試與快速切角</div>
        <p style="font-size:0.8rem; color:var(--text-muted); margin:0 0 10px;">
          一般玩家介面已完全隱藏此入口。啟動後將自動載入 500G 銀兩、全套神兵護甲、靈草毒蟲與核心法器，並可隨時切換任意職業視角。
        </p>
        <div style="margin-bottom:10px;">
          <label class="field-label" for="soloTestRoleSelect">選擇要體驗測試或快速切換的職業角色</label>
          <select id="soloTestRoleSelect">${roleOpts}</select>
        </div>
        <button type="button" class="btn btn-gold btn-block" data-action="launch-solo-test">
          🚀 啟動單人測試視角（滿資源／切換職業）
        </button>
      </div>

      <div style="background:var(--bg-input); border:1px solid rgba(212,175,55,0.25); border-radius:10px; padding:12px;">
        <label class="field-label" for="adminAnnouncementInput">📢 發送全場天機公告</label>
        <div style="display:flex; gap:8px;">
          <input type="text" id="adminAnnouncementInput" value="${escapeHtml(appState.announcement || '')}" placeholder="輸入公告內容（留空可清除）" style="flex:1; min-width:0;" />
          <button type="button" class="btn btn-gold btn-sm" data-action="broadcast-announcement" style="white-space:nowrap; flex-shrink:0;">發送</button>
        </div>
      </div>
    `;
  } else if (activeTab === 'tools') {
    const previewOptions = [
      ...SITE_STATIONS.map(s => `<option value="${s.code}">${s.name}</option>`),
      ...HINT_QR_LIST.map(h => `<option value="${h.code}">${h.title}</option>`),
      ...Array.from({ length: 40 }, (_, i) => {
        const num = String(i + 1).padStart(2, '0');
        return `<option value="PLAYER_${num}">#${num} 號玩家背號</option>`;
      })
    ].join('');

    bodySection = `
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:12px;">
        <button type="button" class="btn btn-gold btn-sm" data-action="open-print-player-qr">🖨️ 40人背號QR分頁列印</button>
        <button type="button" class="btn btn-gold btn-sm" data-action="open-print-site-qr">🖨️ 9場地站點海報列印</button>
        <button type="button" class="btn btn-gold btn-sm" data-action="open-print-hint-qr">🖨️ 4張提示碑文海報列印</button>
        <button type="button" class="btn btn-evil btn-sm" data-action="toggle-blood-moon">
          🌕 ${appState.bloodMoon ? '關閉血月降臨' : '開啟血月降臨'}
        </button>
        <button type="button" class="btn btn-good btn-sm" style="grid-column:span 2;" data-action="run-ui-self-check">
          🩺 執行全介面按鈕自檢
        </button>
      </div>

      <div style="background:var(--bg-input); border:1px solid var(--border-gold); border-radius:10px; padding:10px; margin-bottom:10px;">
        <div style="font-weight:800; font-size:0.84rem; color:var(--gold-light); margin-bottom:6px;">🔍 標準 QR 碼預覽與一鍵模擬掃描驗證</div>
        <div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:8px;">
          <select id="adminQrPreviewSelect" style="flex:1; min-width:140px; padding:7px 10px; font-size:0.82rem;">
            ${previewOptions}
          </select>
          <button type="button" class="btn btn-gold btn-sm" data-action="verify-qr-roundtrip" style="white-space:nowrap; flex-shrink:0;">🧪 一鍵模擬掃描驗證</button>
        </div>
        <div id="adminQrPreviewBox" style="text-align:center; background:#ffffff; color:#0f172a; padding:10px; border-radius:8px;">
          ${renderQrSvg('SITE_ALTAR', 148)}
          <div style="font-weight:900; font-size:0.85rem; margin-top:4px;">崑崙八門總祭壇</div>
        </div>
      </div>

      <div id="selfCheckReportBox" style="background:var(--bg-input); border:1px solid rgba(212,175,55,0.22); border-radius:8px; padding:10px; font-size:0.78rem; color:var(--text-muted);">
        點擊「🩺 執行全介面按鈕自檢」可自動驗證所有按鈕與事件處理器是否正常就緒。
      </div>
    `;
  }

  openModal('⚙️ 主持人管理員總控台', `${tabsHtml}${bodySection}`, { isAdminConsole: true });
}

export function runUiSelfCheck() {
  const allActionEls = Array.from(document.querySelectorAll('[data-action]'));
  // 清單不在此處手抄：單一來源是 src/actions.js，由 check_actions.py 對照 main.js 驗證。
  const handledActions = new Set(HANDLED_ACTIONS);

  const unmapped = [];
  allActionEls.forEach(el => {
    const act = el.dataset.action;
    if (!handledActions.has(act)) unmapped.push(act);
  });

  const reportBox = document.getElementById('selfCheckReportBox');
  if (reportBox) {
    // 結論必須由 unmapped 決定：過去標題無條件寫「✅ 通過」，即使掃到
    // 未綁定的 data-action 也只在一行小字裡顯示「異常按鈕數：1 個」，
    // 主持人看到大大的綠字就以為沒事——自檢等於失去意義。
    const passed = unmapped.length === 0;
    const headline = passed
      ? '✅ 全介面按鈕與事件委派自檢通過！'
      : `❌ 自檢失敗：${unmapped.length} 個按鈕沒有對應的處理器`;
    const unmappedList = passed ? '' : `
      <div style="color:#fca5a5; margin-top:4px; font-family:monospace; word-break:break-all;">
        未綁定動作：${Array.from(new Set(unmapped)).map(a => `data-action="${a}"`).join('、')}
      </div>`;
    reportBox.innerHTML = `
      <div style="color:${passed ? '#86efac' : '#fca5a5'}; font-weight:800; margin-bottom:4px;">${headline}</div>
      <div>• 目前 DOM 掃描互動按鈕總數：<strong>${allActionEls.length} 個</strong></div>
      <div>• 已註冊標準動作處理器：<strong>${handledActions.size} 項</strong></div>
      <div>• 未綁定異常按鈕數：<strong style="color:${passed ? 'inherit' : '#fca5a5'};">${unmapped.length} 個</strong></div>
      ${unmappedList}
      <div>• QR Code 編碼標準：<strong>ISO/IEC 18004 V2-L (25×25) / V3-L (29×29) + Reed-Solomon ECC + 4x Quiet Zone</strong></div>
      <div>• 雙軌掃描引擎：<strong>原生 BarcodeDetector ＋ 純 JS Finder 1:1:3:1:1 透視矩陣解碼器</strong></div>
      <div>• 同步引擎狀態：<strong>${describeSyncMode()}</strong></div>
    `;
  }
  showToast(unmapped.length === 0
    ? '🩺 全介面按鈕自檢全部通過！'
    : `⚠️ 自檢發現 ${unmapped.length} 個未綁定按鈕，詳見報告`);
}

/**
 * 把 syncMode 轉成人話。
 * 這裡原本只判斷 'firebase'，但傳輸層換成 MQTT 之後 syncMode 是 'mqtt'，
 * 於是即使雲端連得好好的，自檢頁仍會顯示「本機多機同步」——
 * 現場看到這行會直接誤判成連線壞了，所以改成列出所有實際模式。
 */
function describeSyncMode() {
  switch (appState.syncMode) {
    case 'mqtt':
      return `MQTT 雲端多人連線${appState.syncBroker ? `（${appState.syncBroker}）` : ''}`;
    case 'firebase':
      return 'Firebase 雲端分片同步';
    case 'local':
      return 'BroadcastChannel 本機多視窗同步（未連上代理）';
    default:
      return `未知模式：${appState.syncMode}`;
  }
}

export function exitSoloTestMode() {
  const snap = appState._preSoloSnapshot;
  appState.isSoloTestActive = false;
  appState.player = null;
  appState._preSoloSnapshot = null;
  if (snap) {
    appState.puzzlesSolved = snap.puzzlesSolved;
    appState.stelesUnlocked = snap.stelesUnlocked;
    appState.steleHintsFound = snap.steleHintsFound;
    appState.roomMeta = snap.roomMeta;
    appState.gameOver = snap.gameOver;
    appState.altarBroken = snap.altarBroken;
    appState.announcement = snap.announcement;
    applyRoomDocData({ announcement: snap.announcement });
  }
  const pill = document.getElementById('phasePill');
  if (pill) {
    pill.textContent = appState.gameOver
      ? (appState.gameOver.faction === 'good' ? '🏆 忠良獲勝・局終' : '💀 邪教獲勝・局終')
      : (appState.bloodMoon ? '🌕 血月決戰期' : '迷陣探索期');
  }
}

export function launchSoloTestFromAdmin() {
  // 單人測試全程於本機隔離（isSoloIsolated 攔截一切對外同步），
  // 首次進入前先快照保存正式房間狀態，退出時完整還原，絕不污染正式局。
  if (!appState.isSoloTestActive) {
    appState._preSoloSnapshot = {
      puzzlesSolved: { ...(appState.puzzlesSolved || { 1: false, 2: false, 3: false, 4: false }) },
      stelesUnlocked: { ...(appState.stelesUnlocked || { 1: false, 2: false, 3: false, 4: false }) },
      steleHintsFound: { ...(appState.steleHintsFound || { 1: false, 2: false, 3: false, 4: false }) },
      roomMeta: JSON.parse(JSON.stringify(appState.roomMeta || { guardLinks: {}, siteTraps: {}, deletedTraps: {}, deletedGuardLinks: {}, beastHuntLog: [] })),
      gameOver: appState.gameOver ? { ...appState.gameOver } : null,
      altarBroken: !!appState.altarBroken,
      announcement: appState.announcement || ''
    };
  }

  const chosenRoleId = document.getElementById('soloTestRoleSelect')?.value || 'ROLE_HERBALIST';
  const role = ROLES[chosenRoleId] || ROLES.ROLE_HERBALIST;

  const soloMaxHp = role.id === 'ROLE_MILITIA' ? role.maxHp + 2 : role.maxHp;
  const soloInv = [
    { id: 'heal_pill', name: '九轉回春丹', category: 'consumable', price: 38, qty: 2, desc: '【丹藥】立即回復 2 點體力並解除【裂傷】。' },
    { id: 'herb', name: '🌿 崑崙靈草', category: 'material', price: 12, qty: 3, desc: '煉藥材料（行商固定回收 12G）。' },
    { id: 'venom', name: '🦂 異域毒蟲', category: 'material', price: 16, qty: 3, desc: '煉毒／解毒材料（行商固定回收 16G）。' },
    { id: 'altar_core', name: '🔮 崑崙陣眼核心', category: 'key', price: 0, qty: 1, untradeable: true, desc: '破陣核心法器！' }
  ];
  if (role.id === 'ROLE_XUANJIA') {
    soloInv.push({ ...DRAGON_MASK_ITEM, qty: 1 });
  }

  appState.player = {
    seatCode: 'PLAYER_01',
    seatNum: '01',
    name: '總控測試官',
    soloTest: true,
    roleId: role.id,
    hp: soloMaxHp,
    maxHp: soloMaxHp,
    gold: 500,
    talent: role.id === 'ROLE_MILITIA' ? MILITIA_TALENTS[0] : null,
    debuffs: [],
    skillCooldownEnd: 0,
    emperorUsedCount: 0,
    imperialShieldUntil: 0,
    maskBonusHp: 3,
    armorBonusHp: 2,
    equipment: {
      weapon: { id: 'xuantie_blade', name: '中階・玄鐵重鋒刀', category: 'weapon', atk: 2, def: 0, price: 42, desc: '【中階武器】攻擊力 +2' },
      armor: { id: 'gold_mail', name: '中階・金絲軟蝟甲', category: 'armor', atk: 0, def: 2, price: 45, desc: '【中階防具】防禦力 +2' },
      trinket1: { id: 'jade_talisman', name: '崑崙護心玉', category: 'trinket', atk: 0, def: 1, price: 32, desc: '【隨身道具】防禦力 +1' },
      trinket2: null
    },
    inventory: soloInv
  };

  appState.gameOver = null;
  appState.altarBroken = false;
  appState.puzzlesSolved = { 1: false, 2: false, 3: false, 4: false };
  appState.stelesUnlocked = { 1: false, 2: false, 3: false, 4: false };
  appState.steleHintsFound = { 1: false, 2: false, 3: false, 4: false };
  appState.roomMeta = { guardLinks: {}, siteTraps: {}, deletedTraps: {}, deletedGuardLinks: {}, beastHuntLog: [], altarBroken: false, gameOver: null, metaSeq: 0 };
  appState.announcement = '';
  applyRoomDocData({ announcement: '' });
  const pill = document.getElementById('phasePill');
  if (pill) pill.textContent = appState.bloodMoon ? '🌕 血月決戰期' : '迷陣探索期';

  appState.isSoloTestActive = true;
  appState.scannedTargetNum = null;
  appState.scannedSiteCode = null;
  appState.lastExploreTime = 0;
  appState.lastHerbValleyTime = 0;
  appState.lastBeastTime = 0;
  appState.disguiseMode = false;
  appState.logs = [];
  pushLog(`🧪 主持人啟動單人測試／切角模式（角色：【${role.name}】，本機隔離不影響正式局）。`);
  closeModal();
  switchExclusiveView('gameView');
  renderGameView();
  showToast(`🧪 已切換至【${role.name}】單人測試視角（已隔離）`);
}

export function renderPrintPlayerQrPages(rangeOverride = null) {
  if (rangeOverride) appState.playerQrRange = rangeOverride;
  const range = appState.playerQrRange || 'all';
  const container = document.getElementById('printPlayerQrContent');

  let seatNumbers = [];
  if (range === '1-20') {
    for (let i = 1; i <= 20; i++) seatNumbers.push(i);
  } else if (range === '21-40') {
    for (let i = 21; i <= 40; i++) seatNumbers.push(i);
  } else {
    for (let i = 1; i <= 40; i++) seatNumbers.push(i);
  }

  let html = '';
  for (let idx = 0; idx < seatNumbers.length; idx += 20) {
    const chunk = seatNumbers.slice(idx, idx + 20);
    const hasNextPage = (idx + 20) < seatNumbers.length;
    html += `<div class="player-qr-sheet ${hasNextPage ? 'page-break-after' : ''}">`;
    for (const i of chunk) {
      const num = String(i).padStart(2, '0');
      const code = `PLAYER_${num}`;
      html += `
        <div class="player-qr-cell">
          <div style="font-size:0.7rem; font-weight:700; color:#475569;">崑崙迷陣：長生劫</div>
          <div style="font-size:1.35rem; font-weight:900; line-height:1.1; margin:2px 0;">#${num}</div>
          <div class="qr-matrix-box">${renderQrSvg(code, 104)}</div>
        </div>
      `;
    }
    html += '</div>';
  }
  container.innerHTML = html;
  closeModal();
  switchExclusiveView('printPlayerQrView');
}

export function renderPrintSiteQrPage() {
  const titleEl = document.getElementById('printSiteQrTitle');
  const subEl = document.getElementById('printSiteQrSubtitle');
  if (titleEl) titleEl.textContent = '🖨️ 9 個實境場地站點標準 QR 碼雙欄海報列印頁';
  if (subEl) subEl.textContent = 'ISO/IEC 18004 標準 QR 碼・包含陣眼祭壇、四象殘碑（1～4）、黑市行商、神農秘谷、秘境探索與異獸巢穴';
  const container = document.getElementById('printSiteQrContent');
  container.innerHTML = SITE_STATIONS.map(s => `
    <div class="site-qr-card">
      <div>
        <div style="font-size:0.72rem; font-weight:700; color:#92400e;">《崑崙迷陣：長生劫》實境場地站點</div>
        <div style="font-size:1.25rem; font-weight:900; margin:4px 0;">${s.name}</div>
      </div>
      <div class="qr-matrix-box">${renderQrSvg(s.code, 152)}</div>
      <div>
        <div style="font-size:0.76rem; color:#475569; margin-top:4px;">${s.sub}</div>
      </div>
    </div>
  `).join('');
  closeModal();
  switchExclusiveView('printSiteQrView');
}

export function renderPrintHintQrPage() {
  const titleEl = document.getElementById('printSiteQrTitle');
  const subEl = document.getElementById('printSiteQrSubtitle');
  if (titleEl) titleEl.textContent = '🖨️ 4 張四象殘碑提示碑文標準 QR 碼海報列印頁';
  if (subEl) subEl.textContent = 'ISO/IEC 18004 標準 QR 碼・張貼於場地各處供玩家掃碼取得破題線索';
  const container = document.getElementById('printSiteQrContent');
  container.innerHTML = HINT_QR_LIST.map(h => `
    <div class="site-qr-card">
      <div>
        <div style="font-size:0.72rem; font-weight:700; color:#92400e;">《崑崙迷陣：長生劫》線索提示碑文</div>
        <div style="font-size:1.25rem; font-weight:900; margin:4px 0;">${h.title}</div>
      </div>
      <div class="qr-matrix-box">${renderQrSvg(h.code, 152)}</div>
      <div>
        <div style="font-size:0.76rem; color:#475569; margin-top:4px;">${h.sub}</div>
      </div>
    </div>
  `).join('');
  closeModal();
  switchExclusiveView('printSiteQrView');
}

import { appState } from './state.js';
import { ROLES } from './data.js';
import { showToast, switchExclusiveView } from './ui.js';
import { renderGameView, pushLog, populateSeatDropdown } from './game.js';
import { refreshAdminMonitorIfOpen } from './admin.js';

// 同步引擎：Firebase Firestore 雲端為主，BroadcastChannel 本機多視窗為降級備援。

// ── 模組級連線狀態 ──────────────────────────────────────────────
// 這些是同步引擎的單例控制代碼，整份應用只允許存在一組。
const rawAppId = typeof __app_id !== 'undefined' ? __app_id : 'kunlun-maze-default';
const appId = String(rawAppId).replace(/[^a-zA-Z0-9_-]/g, '_');

let fbDb = null;
let fbAuth = null;
let fbUser = null;
let roomUnsub = null;
let playersUnsub = null;
let localChannel = null;
let heartbeatInterval = null;
let playerSyncDebounceTimer = null;

export function getAppId() {
  return appId;
}

function updateSyncIndicator(mode, label) {
  const badge = document.getElementById('syncModeBadge');
  const textEl = document.getElementById('syncModeText');
  if (badge) {
    badge.classList.toggle('local', mode !== 'firebase');
  }
  if (textEl) {
    textEl.textContent = label;
  }
}

export async function initSyncEngine() {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      localChannel = new BroadcastChannel('kunlun_maze_sync_bus_v2');
      localChannel.onmessage = (ev) => {
        if (!ev.data) return;
        if (ev.data.type === 'ROOM_UPDATE' && ev.data.roomCode === appState.roomId) {
          applyRoomDocData(ev.data.payload);
        } else if (ev.data.type === 'PLAYER_UPDATE' && ev.data.roomCode === appState.roomId) {
          appState.remotePlayers[ev.data.seatCode] = ev.data.payload;
          handleRemotePlayerUpdate(ev.data.seatCode, ev.data.payload);
        } else if (ev.data.type === 'PLAYER_RESET' && ev.data.roomCode === appState.roomId) {
          delete appState.remotePlayers[ev.data.seatCode];
          if (appState.player && appState.player.seatCode === ev.data.seatCode) {
            appState.player = null;
            switchExclusiveView('lobbyView');
            showToast('⚠️ 主持人已重置你的背號報到狀態');
          }
          updateRoomStatusBanner();
          populateSeatDropdown();
          refreshAdminMonitorIfOpen();
        }
      };
    }

    if (typeof __firebase_config !== 'undefined' && __firebase_config) {
      const cfg = typeof __firebase_config === 'string' ? JSON.parse(__firebase_config) : __firebase_config;
      const app = initializeApp(cfg);
      fbAuth = getAuth(app);
      fbDb = getFirestore(app);

      if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
        await signInWithCustomToken(fbAuth, __initial_auth_token);
      } else {
        await signInAnonymously(fbAuth);
      }
      fbUser = fbAuth.currentUser;
      appState.syncMode = 'firebase';
      updateSyncIndicator('firebase', '☁️ 雲端40人即時同步');
    } else {
      appState.syncMode = 'local';
      updateSyncIndicator('local', '📡 本機多視窗同步');
    }
  } catch (err) {
    console.warn('Sync engine fallback:', err);
    appState.syncMode = 'local';
    updateSyncIndicator('local', '📡 離線多機備援');
  }

  subscribeToRoom(appState.roomId);

  if (heartbeatInterval) clearInterval(heartbeatInterval);
  heartbeatInterval = setInterval(() => {
    if (appState.player && appState.activeView === 'gameView') {
      schedulePlayerStateSync(true);
    }
  }, 25000);
}

export function subscribeToRoom(roomCode) {
  const cleanRoom = (roomCode || 'KL2026').trim().toUpperCase();
  appState.roomId = cleanRoom;
  appState.remotePlayers = {};
  appState.roomExistsRemote = false;

  if (roomUnsub) { try { roomUnsub(); } catch (_) {} roomUnsub = null; }
  if (playersUnsub) { try { playersUnsub(); } catch (_) {} playersUnsub = null; }

  if (appState.syncMode === 'firebase' && fbDb && fbUser) {
    const roomRef = doc(fbDb, 'artifacts', appId, 'public', 'data', 'kunlun_rooms', cleanRoom);
    roomUnsub = onSnapshot(roomRef, (snap) => {
      if (snap.exists()) {
        appState.roomExistsRemote = true;
        applyRoomDocData(snap.data());
      } else {
        appState.roomExistsRemote = false;
        updateRoomStatusBanner();
      }
    }, (err) => console.warn('Room listener error:', err));

    const playersCol = collection(fbDb, 'artifacts', appId, 'public', 'data', 'kunlun_rooms', cleanRoom, 'players');
    playersUnsub = onSnapshot(playersCol, (snap) => {
      const updatedMap = {};
      snap.forEach(d => {
        updatedMap[d.id] = d.data();
      });
      appState.remotePlayers = updatedMap;
      if (appState.player && updatedMap[appState.player.seatCode]) {
        handleRemotePlayerUpdate(appState.player.seatCode, updatedMap[appState.player.seatCode]);
      }
      updateRoomStatusBanner();
      populateSeatDropdown();
      refreshAdminMonitorIfOpen();
    }, (err) => console.warn('Players listener error:', err));
  } else {
    updateRoomStatusBanner();
    populateSeatDropdown();
  }
}

export function updateRoomStatusBanner() {
  const box = document.getElementById('roomStatusSummary');
  if (!box) return;
  const checkedCount = Object.keys(appState.remotePlayers).length;
  const cap = appState.totalPlayers || 40;
  const roomTag = appState.roomExistsRemote ? '（主持人已開局）' : '（自由入陣中）';
  box.innerHTML = `
    <span>房間：<strong style="color:var(--gold-light);">${appState.roomId}</strong> <span style="font-size:0.72rem;">${roomTag}</span></span>
    <span>已報到：<strong style="color:#86efac;">${checkedCount} / ${cap}</strong> 人</span>
  `;
}

export function applyRoomDocData(data) {
  if (!data) return;
  if (data.roleCounts) appState.roleCounts = { ...appState.roleCounts, ...data.roleCounts };
  if (data.assignments && Object.keys(data.assignments).length > 0) {
    appState.seatAssignments = { ...data.assignments };
  }
  if (typeof data.totalPlayers === 'number') {
    appState.totalPlayers = data.totalPlayers;
  }
  if (typeof data.bloodMoon === 'boolean') {
    appState.bloodMoon = data.bloodMoon;
    document.body.classList.toggle('blood-moon', appState.bloodMoon);
    const pill = document.getElementById('phasePill');
    if (pill) pill.textContent = appState.bloodMoon ? '🌕 血月決戰期' : '迷陣探索期';
  }
  if (data.announcement !== undefined) {
    appState.announcement = data.announcement;
    const lobbyBox = document.getElementById('roomBroadcastBox');
    const lobbyText = document.getElementById('roomBroadcastText');
    const gameBox = document.getElementById('gameBroadcastBox');
    const gameText = document.getElementById('gameBroadcastText');
    if (data.announcement) {
      if (lobbyBox && lobbyText) { lobbyBox.classList.remove('is-hidden'); lobbyText.textContent = data.announcement; }
      if (gameBox && gameText) { gameBox.classList.remove('is-hidden'); gameText.textContent = data.announcement; }
    } else {
      if (lobbyBox) lobbyBox.classList.add('is-hidden');
      if (gameBox) gameBox.classList.add('is-hidden');
    }
  }
  updateRoomStatusBanner();
  populateSeatDropdown();
  if (appState.activeView === 'gameView' && appState.player) {
    renderGameView();
  }
  refreshAdminMonitorIfOpen();
}

export function handleRemotePlayerUpdate(seatCode, remoteData) {
  if (!remoteData) return;
  if (appState.player && appState.player.seatCode === seatCode) {
    if (remoteData.adminCommandId && remoteData.adminCommandId !== appState.lastHandledAdminCmd) {
      appState.lastHandledAdminCmd = remoteData.adminCommandId;
      if (remoteData.adminCommandType === 'HEAL') {
        appState.player.hp = Math.min(appState.player.maxHp, appState.player.hp + 1);
        pushLog('✨ 主持人施展天恩，為你回復 1 點體力！');
        showToast('✨ 主持人為你補血 +1');
        renderGameView();
      } else if (remoteData.adminCommandType === 'DETOX') {
        appState.player.debuffs = [];
        pushLog('✨ 主持人施展淨化，已清除你身上的所有異常狀態！');
        showToast('✨ 主持人已為你解毒');
        renderGameView();
      } else if (remoteData.adminCommandType === 'RESET') {
        appState.player = null;
        switchExclusiveView('lobbyView');
        showToast('⚠️ 主持人已重置你的背號報到狀態');
        return;
      }
    }
  }
  updateRoomStatusBanner();
  populateSeatDropdown();
  refreshAdminMonitorIfOpen();
}

export async function pushRoomStateToSync() {
  const payload = {
    roomCode: appState.roomId,
    totalPlayers: appState.totalPlayers,
    roleCounts: appState.roleCounts,
    assignments: appState.seatAssignments,
    bloodMoon: appState.bloodMoon,
    announcement: appState.announcement || '',
    updatedAt: Date.now()
  };
  appState.roomExistsRemote = true;
  updateRoomStatusBanner();

  if (localChannel) {
    localChannel.postMessage({ type: 'ROOM_UPDATE', roomCode: appState.roomId, payload });
  }

  if (appState.syncMode === 'firebase' && fbDb && fbUser) {
    try {
      const roomRef = doc(fbDb, 'artifacts', appId, 'public', 'data', 'kunlun_rooms', appState.roomId);
      await setDoc(roomRef, payload, { merge: true });
    } catch (err) {
      console.warn('Room write failed:', err);
    }
  }
}

export function schedulePlayerStateSync(immediate = false) {
  if (!appState.player) return;
  if (playerSyncDebounceTimer) clearTimeout(playerSyncDebounceTimer);
  const execute = async () => {
    const p = appState.player;
    if (!p) return;
    const equipCount = Object.values(p.equipment).filter(Boolean).length;
    const docPayload = {
      seatCode: p.seatCode,
      seatNum: p.seatNum,
      name: p.name,
      roleId: p.roleId,
      faction: ROLES[p.roleId]?.faction || 'good',
      hp: p.hp,
      maxHp: p.maxHp,
      gold: p.gold,
      equipCount,
      debuffs: p.debuffs,
      disguiseMode: appState.disguiseMode,
      lastSeen: Date.now()
    };
    appState.remotePlayers[p.seatCode] = { ...(appState.remotePlayers[p.seatCode] || {}), ...docPayload };
    updateRoomStatusBanner();

    if (localChannel) {
      localChannel.postMessage({ type: 'PLAYER_UPDATE', roomCode: appState.roomId, seatCode: p.seatCode, payload: docPayload });
    }

    if (appState.syncMode === 'firebase' && fbDb && fbUser) {
      try {
        const pRef = doc(fbDb, 'artifacts', appId, 'public', 'data', 'kunlun_rooms', appState.roomId, 'players', p.seatCode);
        await setDoc(pRef, docPayload, { merge: true });
      } catch (err) {
        console.warn('Player shard write failed:', err);
      }
    }
  };

  if (immediate) {
    execute();
  } else {
    playerSyncDebounceTimer = setTimeout(execute, 350);
  }
}

export async function sendAdminPlayerAction(seatCode, cmdType) {
  const cmdId = `${cmdType}_${Date.now()}`;
  const existing = appState.remotePlayers[seatCode];
  if (!existing && cmdType !== 'RESET') {
    showToast('⚠️ 該背號尚未有玩家報到');
    return;
  }

  if (cmdType === 'RESET') {
    delete appState.remotePlayers[seatCode];
    if (appState.player && appState.player.seatCode === seatCode) {
      appState.player = null;
    }
    if (localChannel) {
      localChannel.postMessage({ type: 'PLAYER_RESET', roomCode: appState.roomId, seatCode });
    }
    if (appState.syncMode === 'firebase' && fbDb && fbUser) {
      try {
        const pRef = doc(fbDb, 'artifacts', appId, 'public', 'data', 'kunlun_rooms', appState.roomId, 'players', seatCode);
        await deleteDoc(pRef);
      } catch (err) {
        console.warn('Delete player doc error:', err);
      }
    }
    updateRoomStatusBanner();
    populateSeatDropdown();
    showToast(`🔄 已重置 ${seatCode} 報到狀態`);
    refreshAdminMonitorIfOpen();
    return;
  }

  const nextHp = cmdType === 'HEAL' ? Math.min(existing.maxHp || 6, (existing.hp || 0) + 1) : existing.hp;
  const nextDebuffs = cmdType === 'DETOX' ? [] : (existing.debuffs || []);
  const patch = {
    ...existing,
    hp: nextHp,
    debuffs: nextDebuffs,
    adminCommandId: cmdId,
    adminCommandType: cmdType,
    lastSeen: Date.now()
  };
  appState.remotePlayers[seatCode] = patch;

  if (appState.player && appState.player.seatCode === seatCode) {
    handleRemotePlayerUpdate(seatCode, patch);
  }
  if (localChannel) {
    localChannel.postMessage({ type: 'PLAYER_UPDATE', roomCode: appState.roomId, seatCode, payload: patch });
  }
  if (appState.syncMode === 'firebase' && fbDb && fbUser) {
    try {
      const pRef = doc(fbDb, 'artifacts', appId, 'public', 'data', 'kunlun_rooms', appState.roomId, 'players', seatCode);
      await updateDoc(pRef, {
        hp: nextHp,
        debuffs: nextDebuffs,
        adminCommandId: cmdId,
        adminCommandType: cmdType
      });
    } catch (err) {
      console.warn('Admin update player failed:', err);
    }
  }
  showToast(cmdType === 'HEAL' ? `💚 已為 ${seatCode} 補血 +1` : `✨ 已為 ${seatCode} 解毒`);
  refreshAdminMonitorIfOpen();
}

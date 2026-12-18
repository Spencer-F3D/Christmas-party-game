import { appState } from './state.js';
import { ROLES, lookupItemDef } from './data.js';
import { showToast, switchExclusiveView, escapeHtml } from './ui.js';
import { renderGameView, pushLog, populateSeatDropdown,
         applyRemoteAssignments, applyLocalFallbackDeal, tryLeaveWaitingCamp,
         getCombatStats, declareVictory, resetRoundState, tryResolvePendingRejoin } from './game.js';
import { refreshAdminMonitorIfOpen } from './admin.js';
import { MqttLite, topicMatches } from './mqttlite.js';
import { getOrCreatePlayerIdentity, clearSessionSeat, writeRoomToUrl } from './session.js';

// 同步引擎：MQTT over WebSocket（公共代理）＋ BroadcastChannel 本機備援。
//
// 為什麼選 MQTT 而不是 Firebase：
// 這個遊戲只需要「一間房、40 個小 JSON、低延遲」，不需要帳號、資料庫規則或
// 伺服器端邏輯。MQTT 公共代理零設定、免註冊，玩家打開網頁就能連；
// 而 Firebase 要先建專案、開 Firestore、寫規則，對「明天就要辦活動」是障礙。
//
// 房間狀態用「retain」發布：代理會替每個主題保留最後一則訊息，
// 後進場的手機一訂閱就立刻拿到現狀，不需要自己做請求／回應握手。

// 代理的選擇不是任意的，而是一個實測結論（2026-12-13）：
//
// 這個設計靠 retained 訊息讓後進場的手機立刻拿到現狀。實測發現
// broker.emqx.io **完全不投遞 retained 訊息**——用 mqtt.js（第三方參考實作，
// 排除自己封包寫錯的可能）連測三次，監聽端都收不到任何東西；同一支測試腳本
// 對 broker.hivemq.com 則立刻收到。也就是說：只要連上 EMQX，後進場者就永遠
// 拿不到牌，而同一台電腦的多個分頁因為有 BroadcastChannel 會互相補狀態，
// 把這個問題完全遮住——只有「真的拿另一支手機開網頁」才會看到。
//
// 因此 HiveMQ 放第一位。EMQX 只當備援，而且一旦退到它，還原現狀就必須靠
// 下方的 _requestRoomStateSnapshot() 握手，不能指望 retained。
//
// 驗證方式（任何人接手都可重跑）：見 README §2.5。
const DEFAULT_BROKERS = [
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://broker.emqx.io:8084/mqtt'
];

const TOPIC_ROOT = 'kunlun-maze/v2';

// 房間文件（含發牌結果）的保存期限。超過就當作上一場的殘留資料丟掉。
// 一場派對不會連續玩 6 小時，這個值足夠寬鬆，但足以擋掉隔天的舊牌。
const STALE_ROOM_MS = 6 * 60 * 60 * 1000;
export const DISCONNECT_GRACE_MS = 25000;

let client = null;
let localChannel = null;
let heartbeatInterval = null;
let playerSyncDebounceTimer = null;
let reconnectTimer = null;
let reconnectAttempt = 0;
let currentRoom = '';
let disconnectListenerAttached = false;
const graceTimers = new Map();
let connecting = false;
let brokersTried = 0;

// 每個分頁都要有唯一 clientId，否則同 ID 上線會被代理互踢。
const CLIENT_ID = `kl_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;

// 發牌戳記：值越大代表越新的發牌結果。全體裝置只認最大的那一個，
// 因此就算兩支手機同時發牌，最後也會收斂到同一份。
let bestDealStamp = 0;

let lastIssuedEventTs = 0;
const handledRemoteEventIds = new Set();

export function nextRemoteEventTs() {
  const now = Date.now();
  lastIssuedEventTs = now > lastIssuedEventTs ? now : lastIssuedEventTs + 1;
  return lastIssuedEventTs;
}

function recordHandledEventId(ts) {
  handledRemoteEventIds.add(ts);
  if (handledRemoteEventIds.size > 100) {
    const oldest = handledRemoteEventIds.values().next().value;
    handledRemoteEventIds.delete(oldest);
  }
  appState.lastHandledRemoteEventTs = ts;
}

export function sanitizeRoomCode(raw) {
  const cleaned = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  return cleaned || 'KL2026';
}

export function getAppId() {
  return 'mqtt';
}

/**
 * V1.3.0「等待開局」判定：本場是否已經出現權威牌。
 *
 * 三種來源都算「已開局」：
 *   1. 本機發過牌（appState.dealStamp > 0，主持人按過發牌）
 *   2. 線上收到過帶戳記的房間文件（bestDealStamp > 0）
 *   3. 房間文件確認存在且帶著已發牌戳記（applyRoomDocData 已消化）
 *
 * 純離線單機局（broker 全斷、從未收到任何房間文件）不算——那種局面
 * 種子牌就是唯一共識，擋門只會把玩家鎖在大廳。
 */
export function isDealAuthoritative() {
  if (appState.dealStamp > 0 || bestDealStamp > 0) return true;
  // 房間文件在線上存在：applyRoomDocData 已檢查過戳記，roomExistsRemote
  // 且 bestDealStamp === 0 就是「房間開了但還沒發牌」的中間狀態 → 未開局。
  if (appState.syncMode === 'mqtt' && appState.roomExistsRemote) return false;
  // MQTT 已連上但房間探測還沒完成（retained 最長 2+1.2 秒才回來）：
  // 這不是離線單機局，不能放行——否則玩家在探測窗口內報到會繞過候陣營地
  // 直接領到種子牌（手機網路慢，這個窗口特別容易踩中）。呼叫端收到 false
  // 且探測未完成時，應稍候重判而不是立刻放行。
  if (appState.syncMode === 'mqtt' && appState.roomProbePending) return false;
  // 離線或狀態未知：放行（單機測試、本機多視窗、代理暫時連不上）。
  return true;
}

/**
 * 探測窗口結束：房間文件確認存在或確定不存在後呼叫。
 * 確定不存在時由本機建立房間文件（ensureRoomDocPublished 的尾段）。
 */
export function settleRoomProbe(exists) {
  appState.roomProbePending = false;
  if (exists) appState.roomExistsRemote = true;
  tryResolvePendingRejoin();
}

export function getRoomTopics(roomCode = currentRoom) {
  const r = sanitizeRoomCode(roomCode);
  return {
    room: `${TOPIC_ROOT}/${r}/room`,
    // 握手用的請求頻道。不帶 retain、也不依賴 retain：後進場者發一則請求，
    // 任何手上已有房間狀態的頁面就重播一次現狀。這是 retained 失效時的保底。
    request: `${TOPIC_ROOT}/${r}/req`,
    playersWildcard: `${TOPIC_ROOT}/${r}/players/+`,
    playerPrefix: `${TOPIC_ROOT}/${r}/players/`
  };
}

function updateSyncIndicator(mode, label) {
  const badge = document.getElementById('syncModeBadge');
  const textEl = document.getElementById('syncModeText');
  if (badge) badge.classList.toggle('local', mode !== 'mqtt');
  if (textEl) textEl.textContent = label;
}

function setSyncState(mode, label, detail) {
  appState.syncMode = mode;
  updateSyncIndicator(mode, label);
  if (detail !== undefined) appState.syncDetail = detail;
}

// ── 初始化 ─────────────────────────────────────────────────────

export async function initSyncEngine() {
  initLocalChannel();

  const ok = await connectBroker();
  if (ok) {
    setSyncState('mqtt', '☁️ 雲端多人連線', currentBrokerLabel());
  } else {
    setSyncState('local', '📡 本機多視窗（連線失敗）', '');
    appState.roomProbePending = false; // 本機模式沒有探測這回事，直接放行
    showToast('⚠️ 無法連上同步伺服器，目前為本機模式');
  }

  subscribeToRoom(appState.roomId);

  if (heartbeatInterval) clearInterval(heartbeatInterval);
  heartbeatInterval = setInterval(() => {
    if (appState.player || appState.waitingSeat) {
      schedulePlayerStateSync(true);
    }
  }, 20000);

  if (!disconnectListenerAttached && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    disconnectListenerAttached = true;
    window.addEventListener('pagehide', () => {
      publishDisconnectGraceState();
    });
  }
}

export function cancelGraceTimer(seatCode) {
  const timer = graceTimers.get(seatCode);
  if (timer) {
    clearTimeout(timer);
    graceTimers.delete(seatCode);
  }
}

function expireGraceForSeat(seatCode) {
  graceTimers.delete(seatCode);
  const existing = appState.remotePlayers[seatCode];
  if (!existing || existing.connectionState !== 'disconnected') return;
  if (existing.waiting && !existing.roleId) {
    delete appState.remotePlayers[seatCode];
  } else {
    appState.remotePlayers[seatCode] = {
      ...existing,
      connectionState: 'kicked',
      reconnectToken: '',
      graceUntil: 0
    };
  }
  updateRoomStatusBanner();
  populateSeatDropdown();
  refreshAdminMonitorIfOpen();
}

export function startGraceTimer(seatCode, graceUntil) {
  cancelGraceTimer(seatCode);
  const delay = Math.max(500, (graceUntil || (Date.now() + DISCONNECT_GRACE_MS)) - Date.now());
  const timer = setTimeout(() => expireGraceForSeat(seatCode), delay);
  graceTimers.set(seatCode, timer);
}

export function publishDisconnectGraceState() {
  if (isSoloIsolated()) return;
  const now = Date.now();
  const graceUntil = now + DISCONNECT_GRACE_MS;
  const identity = getOrCreatePlayerIdentity();
  if (appState.player) {
    const p = appState.player;
    const payload = {
      ...(appState.remotePlayers[p.seatCode] || {}),
      seatCode: p.seatCode,
      seatNum: p.seatNum,
      name: p.name,
      roleId: p.roleId,
      hp: p.hp,
      maxHp: p.maxHp,
      gold: p.gold,
      playerId: appState.playerId || identity.playerId,
      reconnectToken: appState.reconnectToken || identity.reconnectToken,
      connectionState: 'disconnected',
      disconnectedAt: now,
      graceUntil,
      lastSeen: now
    };
    if (localChannel) {
      localChannel.postMessage({ type: 'PLAYER_UPDATE', roomCode: appState.roomId, seatCode: p.seatCode, payload });
    }
    if (client) {
      client.publish(getRoomTopics().playerPrefix + p.seatCode, JSON.stringify(payload), { retain: true });
    }
  } else if (appState.waitingSeat) {
    const w = appState.waitingSeat;
    const payload = {
      seatCode: w.seatCode,
      seatNum: w.seatNum,
      name: w.name,
      waiting: true,
      playerId: appState.playerId || identity.playerId,
      reconnectToken: appState.reconnectToken || identity.reconnectToken,
      connectionState: 'disconnected',
      disconnectedAt: now,
      graceUntil,
      lastSeen: now
    };
    if (localChannel) {
      localChannel.postMessage({ type: 'PLAYER_UPDATE', roomCode: appState.roomId, seatCode: w.seatCode, payload });
    }
    if (client) {
      client.publish(getRoomTopics().playerPrefix + w.seatCode, JSON.stringify(payload), { retain: true });
    }
  }
}

function currentBrokerLabel() {
  const url = appState.syncBroker || DEFAULT_BROKERS[0];
  if (url.includes('emqx')) return '☁️ 雲端多人連線（EMQX）';
  if (url.includes('hivemq')) return '☁️ 雲端多人連線（HiveMQ）';
  return '☁️ 雲端多人連線';
}

async function connectBroker() {
  if (connecting) return !!client;
  connecting = true;
  try {
    // 依序嘗試：任何一個代理可用就夠了。
    const order = DEFAULT_BROKERS.slice(brokersTried % DEFAULT_BROKERS.length)
      .concat(DEFAULT_BROKERS.slice(0, brokersTried % DEFAULT_BROKERS.length));

    for (const url of order) {
      try {
        const c = new MqttLite({ url, clientId: CLIENT_ID });
        await c.connect();
        client = c;
        appState.syncBroker = url;
        brokersTried = 0;
        reconnectAttempt = 0;

        c.onPublish((topic, payload) => {
          if (payload === '' || payload == null) {
            handleEmptyPayload(topic);
            return;
          }
          try { handleIncoming(topic, JSON.parse(payload)); } catch (_) {}
        });
        c.onClose(() => {
          if (c !== client) return;
          client = null;
          setSyncState('local', '📡 連線中斷・重連中', '');
          // 斷線重連期間會再次走過探測窗口（重連成功後 ensureRoomDocPublished
          // 會重新跑），先重新掛起旗標，避免重連窗口內的報到被誤當離線局放行。
          appState.roomProbePending = true;
          scheduleReconnect();
        });
        return true;
      } catch (err) {
        console.warn('Broker failed:', url, err?.message);
        brokersTried++;
      }
    }
    return false;
  } finally {
    connecting = false;
  }
}

function scheduleReconnect() {
  if (reconnectTimer) return;
  // 指數退避，上限 15 秒——現場網路恢復後不該讓玩家等太久。
  const delay = Math.min(15000, 1000 * Math.pow(1.6, reconnectAttempt++));
  reconnectTimer = setTimeout(async () => {
    reconnectTimer = null;
    const ok = await connectBroker();
    if (ok) {
      setSyncState('mqtt', currentBrokerLabel(), appState.syncBroker);
      await resubscribeAll();
      // 重連後立刻補送自己的狀態，避免主持人畫面停在舊資料。
      if (appState.player) schedulePlayerStateSync(true);
      // 斷線期間可能漏掉發牌。重連後主動要一份現狀，
      // 而不是假設 retained 會把期間的變化補上（它不會——retain 只保存最後一則）。
      requestRoomStateSnapshot();
      // 重連後重跑探測窗口：retained 房間文件最長 2+1.2 秒內回來會自行 settle；
      // 若沒回來，ensureRoomDocPublished 的尾段會 settle 並由本機建立房間文件。
      ensureRoomDocPublished();
      showToast('✅ 已重新連上同步伺服器');
    } else {
      scheduleReconnect();
    }
  }, delay);
}

async function resubscribeAll() {
  if (!client) return;
  const t = getRoomTopics();
  try {
    await client.subscribe(t.room);
    await client.subscribe(t.request);
    await client.subscribe(t.playersWildcard);
  } catch (err) {
    console.warn('Resubscribe failed:', err);
  }
}

// ── 現狀還原握手 ────────────────────────────────────────────────
//
// 原本完全依賴 retained 訊息。實測證明那條路在某些代理上不存在（見上方
// DEFAULT_BROKERS 的說明），所以補一層顯式握手：
//   新進場者 → 發布一則 SNAPSHOT_REQUEST → 任何有狀態的頁面回應 SNAPSHOT。
//
// 回應者不是主持人，而是「任何手上已有一份帶戳記的牌」的頁面 —— 這樣即使
// 主持人先離線、只留玩家還開著，後進場者仍能補到同一份牌。
//
// 刻意做得保守：回應前打散 0~300ms，避免全場 40 台同時回應造成風暴；
// 收到後仍走 applyRoomDocData 的戳記比較，所以重複回應是無害的。

const SNAPSHOT_REPLY_MIN_GAP_MS = 400;
let lastSnapshotReplyAt = 0;

export function sendRejoinRoomRequest(pending) {
  if (!pending) return;
  const reqMsg = {
    type: 'REJOIN_ROOM',
    roomCode: sanitizeRoomCode(pending.roomId || appState.roomId),
    seatCode: pending.seatCode,
    playerId: pending.playerId,
    reconnectToken: pending.reconnectToken,
    clientId: CLIENT_ID,
    at: Date.now()
  };
  if (localChannel) {
    localChannel.postMessage(reqMsg);
  }
  if (client) {
    client.publish(getRoomTopics().request, JSON.stringify(reqMsg));
  }
  requestRoomStateSnapshot();
}

function requestRoomStateSnapshot() {
  if (!client) return;
  const t = getRoomTopics();
  client.publish(t.request, JSON.stringify({
    type: 'SNAPSHOT_REQUEST',
    roomCode: appState.roomId,
    clientId: CLIENT_ID,
    at: Date.now()
  }));
}

function handleSnapshotRequest(msg) {
  if (!msg) return;
  if (msg.clientId === CLIENT_ID) return;
  if (msg.type === 'REJOIN_ROOM') {
    const existing = appState.remotePlayers[msg.seatCode];
    if (existing && existing.playerId === msg.playerId && existing.reconnectToken === msg.reconnectToken
        && existing.connectionState !== 'kicked') {
      cancelGraceTimer(msg.seatCode);
      if (existing.connectionState === 'disconnected') {
        appState.remotePlayers[msg.seatCode] = {
          ...existing,
          connectionState: 'online',
          disconnectedAt: 0,
          graceUntil: 0,
          lastSeen: Date.now()
        };
        refreshAdminMonitorIfOpen();
      }
      if (client) {
        const t = getRoomTopics();
        client.publish(t.playerPrefix + msg.seatCode, JSON.stringify(appState.remotePlayers[msg.seatCode]), { retain: false });
      }
    }
    // 同時也走下方快照回應邏輯把房間檔案拉給重連玩家
  } else if (msg.type !== 'SNAPSHOT_REQUEST') {
    return;
  }
  // 沒有牌可提供的頁面不必回應（例如剛開頁、還什麼都不知道）。
  const stamp = bestDealStamp || appState.dealStamp || 0;
  if (stamp === 0 && !appState.player) return;
  // 全場同時回應會把代理灌爆，所以每台裝置最多每 400ms 回應一次。
  const now = Date.now();
  if (now - lastSnapshotReplyAt < SNAPSHOT_REPLY_MIN_GAP_MS) return;
  lastSnapshotReplyAt = now + Math.floor(Math.random() * 300);

  const t = getRoomTopics();
  client.publish(t.room, JSON.stringify({
    roomCode: appState.roomId,
    totalPlayers: appState.totalPlayers,
    roleCounts: appState.roleCounts,
    assignments: stamp > 0 ? appState.seatAssignments : undefined,
    dealStamp: stamp,
    bloodMoon: appState.bloodMoon,
    announcement: appState.announcement || '',
    roomMeta: snapshotRoomMeta(),
    updatedAt: Date.now(),
    seq: roomPublishSeq,
    replyTo: msg.clientId
  }), { retain: false });
}

function initLocalChannel() {
  if (typeof BroadcastChannel === 'undefined' || localChannel) return;
  localChannel = new BroadcastChannel('kunlun_maze_sync_bus_v3');
  localChannel.onmessage = (ev) => {
    if (!ev.data || ev.data.roomCode !== appState.roomId) return;
    const d = ev.data;
    if (d.type === 'ROOM_UPDATE') applyRoomDocData(d.payload);
    else if (d.type === 'REJOIN_ROOM') {
      handleSnapshotRequest(d);
    } else if (d.type === 'PLAYER_UPDATE') {
      if (d.payload?.connectionState === 'disconnected' && d.payload?.graceUntil > Date.now()) {
        startGraceTimer(d.seatCode, d.payload.graceUntil);
      } else if (d.payload?.connectionState === 'online') {
        cancelGraceTimer(d.seatCode);
      }
      appState.remotePlayers[d.seatCode] = d.payload;
      handleRemotePlayerUpdate(d.seatCode, d.payload);
    } else if (d.type === 'PLAYER_RESET') {
      cancelGraceTimer(d.seatCode);
      delete appState.remotePlayers[d.seatCode];
      if (appState.player && appState.player.seatCode === d.seatCode) {
        clearSessionSeat();
        appState.player = null;
        appState.waitingSeat = null;
        switchExclusiveView('lobbyView');
        showToast('⚠️ 主持人已重置你的背號報到狀態');
      } else if (appState.waitingSeat && appState.waitingSeat.seatCode === d.seatCode) {
        clearSessionSeat();
        appState.waitingSeat = null;
        switchExclusiveView('lobbyView');
        showToast('⚠️ 主持人已重置你的背號報到狀態');
      }
      updateRoomStatusBanner();
      populateSeatDropdown();
      refreshAdminMonitorIfOpen();
    } else if (d.type === 'PLAYER_LEAVE_WAITING') {
      const existing = appState.remotePlayers[d.seatCode];
      if (existing && existing.waiting && !existing.roleId) {
        delete appState.remotePlayers[d.seatCode];
        updateRoomStatusBanner();
        populateSeatDropdown();
        refreshAdminMonitorIfOpen();
      }
    }
  };
}

// ── 訂閱房間 ────────────────────────────────────────────────────

export async function subscribeToRoom(roomCode) {
  const cleanRoom = sanitizeRoomCode(roomCode);
  const roomInputEl = document.getElementById('lobbyRoomInput');
  if (roomInputEl && roomInputEl.value.trim().toUpperCase() !== cleanRoom) {
    roomInputEl.value = cleanRoom;
  }
  const roomChanged = cleanRoom !== currentRoom;
  appState.roomId = cleanRoom;
  currentRoom = cleanRoom;
  writeRoomToUrl(cleanRoom);

  if (roomChanged) {
    handledRemoteEventIds.clear();
    // 換房等於換一場遊戲。所有「這一場才成立」的東西都必須清掉，
    // 否則新房間會沿用舊房間的牌與戳記：玩家一進新局就自帶舊身分，
    // 而且 pushRoomStateToSync() 會把舊牌當成新房間的權威牌發出去，
    // 污染整場。這裡的每一行都是在拆掉這種跨房間的污染路徑。
    appState.remotePlayers = {};
    appState.roomExistsRemote = false;
    // 新房間的探測必須重新掛起：舊房間的探測結論（存在／不存在）對新房間
    // 一概無效。缺了這行，玩家「查詢新房間 → 立刻報到」時 pending 已是
    // false，isDealAuthoritative() 會誤判成離線單機局而放行種子牌，
    // 繞過候陣營地——正是 V1.3.5 要修的那個競態的殘餘入口。
    appState.roomProbePending = true;
    bestDealStamp = 0;
    appState.dealStamp = 0;
    appState.seatAssignments = {};
    appState.fixedAssignments = {};
    appState.isSoloTestActive = false;
    appState.bloodMoon = false;
    appState.announcement = '';
    applyRoomDocData({ announcement: '', bloodMoon: false });
    // V1.4.2（問題 A）：勝負與破陣紀錄只屬於舊房間那一局，換房必須一併清掉。
    // 隨後的 applyLocalFallbackDeal() 也會再呼叫 resetRoundState()，這裡先清
    // 是因為下面 roomMeta 合併／發布的流程在發牌前就可能把 roomMeta 推出去。
    resetRoundState();

    // 身分屬於舊房間。留著他會讓新房間出現一個「沒有對應牌」的玩家，
    // 所以直接請他回大廳重報到——這比默默給他一個假身分誠實。
    if (appState.player) {
      appState.player = null;
      appState.logs = [];
      switchExclusiveView('lobbyView');
    }
    appState.waitingSeat = null;

    // 依新房間號重新算一份種子牌（seed 含 roomId，所以牌一定不同），
    // 讓大家在新房間能立刻報到。
    applyLocalFallbackDeal();
  }

  updateRoomStatusBanner();
  populateSeatDropdown();

  if (client) {
    await resubscribeAll();
    // 換房時主動送一次自己的狀態，讓主持人立刻看得到。
    if (appState.player) schedulePlayerStateSync(true);
  }

  // 訂閱後等 2 秒：若代理上沒有任何房間訊息，就由本機建立一份。
  // 這就是「誰先開網頁誰當莊」的來源——不需要指定主持人先開，
  // 也不需要誰手動按「建立房間」。
  ensureRoomDocPublished();
}

let roomWaitTimer = null;

function ensureRoomDocPublished() {
  // 新房間若 2 秒內沒有任何房間文件，就由本機建立一份，
  // 讓「誰先開誰當莊」自然成立，不必指定主持人先開。
  if (roomWaitTimer) clearTimeout(roomWaitTimer);
  roomWaitTimer = setTimeout(() => {
    // retained 房間文件若已抵達，handleIncoming 已 settle 探測，這裡直接收尾。
    if (appState.roomExistsRemote) { settleRoomProbe(true); return; }
    // 先問一輪再自己建：retained 在某些代理上不會送達（見 DEFAULT_BROKERS），
    // 若不問就自己發，就會出現「明明有人在玩、卻被當成新房間」而蓋掉戳記。
    requestRoomStateSnapshot();
    setTimeout(() => {
      if (!appState.roomExistsRemote) pushRoomStateToSync();
      // 探測結束：不論線上有沒有房間文件，探測窗口關閉。
      settleRoomProbe(appState.roomExistsRemote);
    }, 1200);
  }, 2000);
}

function handleEmptyPayload(topic) {
  const t = getRoomTopics();
  if (!topic || !topic.startsWith(t.playerPrefix)) return;
  const seatCode = topic.slice(t.playerPrefix.length);
  if (!seatCode || seatCode.includes('/')) return;
  if (appState.remotePlayers[seatCode]) {
    delete appState.remotePlayers[seatCode];
    updateRoomStatusBanner();
    populateSeatDropdown();
    refreshAdminMonitorIfOpen();
  }
}

function handleIncoming(topic, msg) {
  if (!msg) return;
  const t = getRoomTopics();

  if (topicMatches(t.request, topic)) {
    handleSnapshotRequest(msg);
    return;
  }

  if (topicMatches(t.room, topic)) {
    // M5：stale 房間文件（上一場派對留下的 retained）抵達時，不可以把探測
    // settle 掉。之前這裡無條件「文件抵達＝探測完成」，接著 applyRoomDocData
    // 判 stale 把 roomExistsRemote 打回 false——探測卻已經結束，形成一個
    // 「房間文件其實存在、探測結論卻是不存在」的 3.2 秒窗口；
    // isDealAuthoritative() 在這個窗口內會誤判成離線單機局而放行種子牌，
    // 玩家繞過候陣營地直接領到本機牌（V1.3.5 競態的殘餘入口）。
    // 修法（方案 b）：stale 文件照樣交給 applyRoomDocData（它會更新橫幅並
    // 把 roomExistsRemote 打回 false），但「不」標記 roomExistsRemote、
    // 「不」settle 探測——讓 ensureRoomDocPublished 的既有窗口流程收尾：
    // 2 秒後發 SNAPSHOT_REQUEST，再 1.2 秒後仍無有效文件時由本機
    // pushRoomStateToSync() 覆蓋 stale retained（該路徑在本機無戳記時
    // assignments: undefined，不會把種子牌污染成權威牌），最後才 settle。
    const isStaleRoomDoc = msg.updatedAt && Date.now() - msg.updatedAt > STALE_ROOM_MS;
    if (isStaleRoomDoc) {
      applyRoomDocData(msg);
      return;
    }
    appState.roomExistsRemote = true;
    appState.roomProbePending = false; // 房間文件抵達 = 探測完成
    applyRoomDocData(msg);
    return;
  }

  if (topic.startsWith(t.playerPrefix)) {
    const seatCode = topic.slice(t.playerPrefix.length);
    if (!seatCode || seatCode.includes('/')) return;
    // 同樣要擋掉上一場派對留下的 retained 玩家檔：否則新一場一開頁，
    // 座位表就顯示「已報到：張三」，但張三今天根本沒來。
    if (msg.lastSeen && Date.now() - msg.lastSeen > STALE_ROOM_MS) return;
    if (msg.connectionState === 'disconnected' && msg.graceUntil > Date.now()) {
      startGraceTimer(seatCode, msg.graceUntil);
    } else if (msg.connectionState === 'online') {
      cancelGraceTimer(seatCode);
    }
    appState.remotePlayers[seatCode] = msg;
    handleRemotePlayerUpdate(seatCode, msg);
  }
}

// ── 畫面狀態 ───────────────────────────────────────────────────

export function updateRoomStatusBanner() {
  const box = document.getElementById('roomStatusSummary');
  if (!box) return;
  const checkedCount = Object.keys(appState.remotePlayers).length;
  const cap = typeof appState.totalPlayers === 'number' ? appState.totalPlayers : 40;
  // 「房間文件存在」不等於「已開局」：任何一個頁面開著就會把房間文件發出去，
  // 所以剛部署完、還沒有人發牌時，第一位訪客也會看到「已開局」——那是錯的。
  // 真正代表開局的只有一個東西：主持人發過牌（戳記 > 0）。
  // 中間狀態（房間有了、牌還沒發）值得分開顯示，因為那正是主持人該按發牌的時機。
  const dealt = appState.dealStamp > 0 || bestDealStamp > 0;
  let roomTag;
  if (dealt) {
    roomTag = '（已開局）';
  } else if (appState.roomExistsRemote) {
    roomTag = '（等待主持人發牌）';
  } else {
    roomTag = '（自由入陣中）';
  }
  const waitHint = (!dealt && !appState.isAdmin)
    ? `<span style="font-size:0.72rem;color:#fbbf24;">⏳ 尚未發牌：可先登記進入候陣營地，發牌後自動入座</span>`
    : '';
  box.innerHTML = `
    <span>房間：<strong style="color:var(--gold-light);">${escapeHtml(appState.roomId)}</strong> <span style="font-size:0.72rem;">${roomTag}</span></span>
    <span>已報到：<strong style="color:#86efac;">${checkedCount} / ${cap}</strong> 人</span>
    ${waitHint}
  `;
}

export function applyRoomDocData(data) {
  if (!data) return;

  // 公共代理會把上週派對的房間文件一直保留在同一個主題上。
  // 如果照單全收，新一場的玩家一開頁就會拿到上一場的舊牌，
  // 主持人還沒發牌，全場已經有一個「別人家的皇帝」。
  // 因此超過保存期限的房間文件一律視為過期：忽略內容，並由本機覆蓋掉。
  if (data.updatedAt && Date.now() - data.updatedAt > STALE_ROOM_MS) {
    appState.roomExistsRemote = false;
    // M5：stale 文件代表這個房間主題上躺著上一場的 retained 殘留。
    // 除了打回「房間不存在」，還要把探測重新掛起：結論現在是「無效」，
    // 需要等 ensureRoomDocPublished 的窗口流程重跑、由本機發布一份
    // 新鮮房間文件覆蓋 stale retained 之後才算數。缺這行時，handleIncoming
    // 已 settle 的探測＋false 的 roomExistsRemote 會在 3.2 秒內讓
    // isDealAuthoritative() 誤判離線局而放行種子牌。
    // （handleIncoming 針對 MQTT 路徑已改為「stale 不 settle」，這裡是
    //  BroadcastChannel 路徑與其他入口共用的保險。）
    appState.roomProbePending = true;
    // review-mid #3：stale 文件可能「晚到」——探測窗口（2s+1.2s）已經跑完
    // 才姍姍來遲。這時光掛起 pending 沒有任何流程會再跑 ensureRoomDocPublished，
    // pending 就永久掛著 → isDealAuthoritative() 對 mqtt 永遠 false →
    // 玩家卡在候陣營地直到重連。補上：掛起的同時重啟探測收尾流程，
    // 讓本機發布新鮮房間文件覆蓋 stale retained 並 settle。
    ensureRoomDocPublished();
    updateRoomStatusBanner();
    return;
  }

  // 線上發牌：只採用戳記更大的那一份，確保所有裝置收斂到同一份牌。
  if (data.assignments && typeof data.dealStamp === 'number' && data.dealStamp > bestDealStamp) {
    bestDealStamp = data.dealStamp;
    applyRemoteAssignments(data.assignments, data.totalPlayers, data.dealStamp);
  } else if (data.assignments && bestDealStamp === 0) {
    applyRemoteAssignments(data.assignments, data.totalPlayers, 0);
  }

  if (data.roleCounts) appState.roleCounts = { ...appState.roleCounts, ...data.roleCounts };
  if (typeof data.totalPlayers === 'number' && !data.assignments) {
    appState.totalPlayers = data.totalPlayers;
  }
  if (typeof data.bloodMoon === 'boolean') {
    appState.bloodMoon = data.bloodMoon;
    document.body.classList.toggle('blood-moon', appState.bloodMoon);
    const pill = document.getElementById('phasePill');
    if (pill) {
      pill.textContent = appState.gameOver
        ? (appState.gameOver.faction === 'good' ? '🏆 忠良獲勝・局終' : '💀 邪教獲勝・局終')
        : (appState.bloodMoon ? '🌕 血月決戰期' : '迷陣探索期');
    }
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
  // 場地共享狀態：護衛連結、陷阱、討伐紀錄。
  // M4：metaSeq 是「整體新舊」的粗略序號，但各裝置讀寫都是獨立 +1，
  // 兩台裝置 metaSeq 相等時整包覆蓋會把對方剛寫的 key 靜默沖掉。
  // 改為 per-key 合併，鍵的歸屬本來就是清楚的：
  //   - guardLinks：以「被保護者 seatCode」為 key，連結由護衛本人建立／解除；
  //   - siteTraps：以 siteCode 為 key，陷阱由埋設者本人建立、觸發者解除；
  //   兩者每個 key 實際上只有一個玩家寫，合併策略＝「兩側聯集，同 key
  //   比內部時間戳（或 expiresAt）取較新」，不會有任何一側被整包蓋掉。
  //   - beastHuntLog：全場共寫的陣列，合併＝按時間戳去重排序後取最新 30 筆。
  // metaSeq 保留原語義（單調遞增，作為整體新舊的粗判），不再當成覆蓋許可。
  // V1.4.2（問題 A）：勝負旗標與破陣進度都只屬於「這一局」。文件戳記比
  // 目前這局舊（上一局的 retained 殘留晚到）時不得採納——新局剛被
  // dealStamp 重置掉的舊勝負，會被晚到的舊文件重新灌回來。戳記缺號
  // （舊版 meta-only 推播、離線局）照舊採納，維持原行為。
  const roundFresh = !data.dealStamp || (data.dealStamp || 0) >= (appState.dealStamp || 0);
  if (data.roomMeta && typeof data.roomMeta === 'object') {
    if ((data.roomMeta.metaSeq || 0) >= (appState.roomMeta.metaSeq || 0)) {
      const merged = mergeRoomMetaPerKey(appState.roomMeta, data.roomMeta);
      appState.roomMeta = merged;
      if (!roundFresh) {
        // 舊局文件：本機的（可能剛重置的）勝負狀態優先，不讓殘留回填。
        appState.roomMeta.altarBroken = appState.altarBroken;
        appState.roomMeta.gameOver = appState.gameOver || null;
      }
    }
  }
  // L8：破陣進度還原到 appState。放在 metaSeq 門檻「之外」是刻意的：
  // puzzlesSolved 是「只能從 false 變 true」的單向旗標，OR 合併冪等且無回退風險，
  // 就算本機 metaSeq 較高（離線期間本地推過 roomMeta）也不該錯過遠端的破陣紀錄。
  if (roundFresh && data.roomMeta && data.roomMeta.puzzlesSolved && typeof data.roomMeta.puzzlesSolved === 'object') {
    for (const k of [1, 2, 3, 4]) {
      appState.puzzlesSolved[k] = Boolean(appState.puzzlesSolved[k]) || Boolean(data.roomMeta.puzzlesSolved[k]);
    }
  }
  // 勝負結果同樣放在 metaSeq 門檻之外：它是單向旗標，OR 合併冪等，
  // 本機 metaSeq 較高（離線期間本地推過 roomMeta）時也不該錯過全場結果。
  // 過去這兩個欄位根本沒有上線，於是只有達成勝利的那台裝置知道結束了。
  if (roundFresh && data.roomMeta) {
    if (data.roomMeta.altarBroken) appState.altarBroken = true;
    if (data.roomMeta.gameOver && !appState.gameOver) {
      appState.gameOver = data.roomMeta.gameOver;
      const go = appState.gameOver;
      const pill = document.getElementById('phasePill');
      if (pill) pill.textContent = go.faction === 'good' ? '🏆 忠良獲勝・局終' : '💀 邪教獲勝・局終';
      const banner = go.faction === 'good'
        ? '🏆 長生陣破！忠良陣營勝利——天子與眾忠良成功生還。'
        : '💀 天子殞命！邪教陣營奪取長生陣大權——本局結束。';
      pushLog(banner);
      showToast(banner);
    }
  }

  updateRoomStatusBanner();
  populateSeatDropdown();
  // 候陣營地（V1.3.1）：房間文件更新可能帶來權威牌，試著轉入遊戲。
  tryLeaveWaitingCamp();
  tryResolvePendingRejoin();
  if (appState.activeView === 'gameView' && appState.player) renderGameView();
  refreshAdminMonitorIfOpen();
}

/**
 * M4：roomMeta 的 per-key 合併。
 *
 * guardLinks / siteTraps 是以 seatCode / siteCode 為 key 的物件，
 * 每個 key 只由「建立它的那個玩家」寫（護衛建立連結、魔匠埋陷阱）；
 * 其他玩家只會「刪除」該 key（觸發陷阱／解除連結）。合併規則：
 *   - 遠端嚴格較新（metaSeq 更大）：以遠端為基準聯集本地——遠端快照裡
 *     「沒有」的 key 視為已被遠端刪除，跟著消失（否則觸發過的陷阱會在
 *     其他裝置上復活、重複扣血）；遠端帶來的新 key 照收。
 *   - metaSeq 相等（各裝置獨立 +1 的必然碰撞）：兩側聯集、互不覆蓋，
 *     同 key 衝突時比內部時間戳（expiresAt / plantedAt）取較晚者；
 *     都缺時間戳時本地優先——本地剛寫入的那筆是使用者剛做的動作。
 *   - beastHuntLog：全場共寫陣列，合併＝按 seat+tier+at 指紋去重，
 *     依時間戳新→舊排序後取最新 30 筆。
 * metaSeq 保留原語義（單調遞增，作為整體新舊的粗判），不再當成覆蓋許可。
 */
function isSoloIsolated() {
  return Boolean(appState.isSoloTestActive || appState.player?.soloTest);
}

function mergeRoomMetaPerKey(local, remote) {
  const mergeDeletes = (ld = {}, rd = {}) => {
    const out = { ...ld };
    for (const [k, ts] of Object.entries(rd || {})) {
      if (typeof ts === 'number' && ts > (out[k] || 0)) out[k] = ts;
    }
    return out;
  };
  const deletedTraps = mergeDeletes(local.deletedTraps, remote.deletedTraps);
  const deletedGuardLinks = mergeDeletes(local.deletedGuardLinks, remote.deletedGuardLinks);

  const trapTs = (v) => (v ? (v.plantedAt || 0) : 0);
  const guardTs = (v) => (v ? (v.createdAt || (v.expiresAt ? v.expiresAt - 300000 : 0)) : 0);

  // LWW-Element-Set：兩側聯集合併後，剪除所有時間戳 <= tombstone 的已刪除鍵，
  // 確保即使兩端 metaSeq 相同（併發修改）也不會復活已觸發或已解除的項目。
  const mergeWithTombstone = (l = {}, r = {}, deletedMap = {}, getTs) => {
    const out = {};
    const keys = new Set([...Object.keys(l || {}), ...Object.keys(r || {})]);
    for (const key of keys) {
      const lv = l?.[key];
      const rv = r?.[key];
      let chosen = null;
      if (lv && rv) chosen = getTs(rv) > getTs(lv) ? rv : lv;
      else chosen = lv || rv;
      if (!chosen) continue;
      if (getTs(chosen) <= (deletedMap[key] || 0)) continue;
      out[key] = chosen;
    }
    return out;
  };

  // beastHuntLog：兩側都是「最新在前」的陣列。合併＝聯集去重（以
  // seat+tier+at 為同一筆的指紋）→ 按時間戳新→舊排序 → 截 30 筆。
  const dedupeLog = (a = [], b = []) => {
    const seen = new Set();
    const merged = [];
    for (const e of [...a, ...b]) {
      if (!e) continue;
      const fp = `${e.seat}|${e.tier}|${e.at}`;
      if (seen.has(fp)) continue;
      seen.add(fp);
      merged.push(e);
    }
    merged.sort((x, y) => (y.at || 0) - (x.at || 0));
    return merged.slice(0, 30);
  };
  return {
    guardLinks: mergeWithTombstone(local.guardLinks, remote.guardLinks, deletedGuardLinks, guardTs),
    siteTraps: mergeWithTombstone(local.siteTraps, remote.siteTraps, deletedTraps, trapTs),
    deletedTraps,
    deletedGuardLinks,
    beastHuntLog: dedupeLog(local.beastHuntLog, remote.beastHuntLog),
    // 勝負結果是單向旗標，只做 OR 合併：先達成者勝，後到的重複結果不會翻盤。
    altarBroken: !!local.altarBroken || !!remote.altarBroken,
    gameOver: local.gameOver || remote.gameOver || null,
    metaSeq: Math.max(local.metaSeq || 0, remote.metaSeq || 0)
  };
}

/**
 * 房間共享狀態的純量快照（附遞增序號，供接收端判斷新舊）。
 * L8：把四象殘碑的破陣進度（puzzlesSolved）一併帶上線——
 * 這是「這個房間」的全場共識（任一玩家破碑全場都算數），
 * 原本只存在記憶體，頁面重整就歸零，玩家得重掃殘碑重答題；
 * 掛上 roomMeta 後隨 retained 房間文件走，重整可還原。
 */
function snapshotRoomMeta() {
  return {
    guardLinks: appState.roomMeta.guardLinks || {},
    siteTraps: appState.roomMeta.siteTraps || {},
    deletedTraps: appState.roomMeta.deletedTraps || {},
    deletedGuardLinks: appState.roomMeta.deletedGuardLinks || {},
    beastHuntLog: (appState.roomMeta.beastHuntLog || []).slice(0, 30),
    puzzlesSolved: appState.puzzlesSolved || { 1: false, 2: false, 3: false, 4: false },
    altarBroken: !!appState.altarBroken,
    gameOver: appState.gameOver || null,
    metaSeq: appState.roomMeta.metaSeq || 0
  };
}

function sanitizeRoomMeta() {
  appState.roomMeta.metaSeq = (appState.roomMeta.metaSeq || 0) + 1;
  return snapshotRoomMeta();
}

/**
 * 只發布房間共享狀態（不重發牌）。
 * 陷阱與護衛連結是「這個房間」的事，改動時必須立刻讓全場看到。
 */
export async function pushRoomMetaToSync() {
  if (isSoloIsolated()) return;
  const meta = sanitizeRoomMeta();
  const stamp = bestDealStamp || appState.dealStamp || 0;
  const payload = {
    roomCode: appState.roomId,
    totalPlayers: appState.totalPlayers,
    roleCounts: appState.roleCounts,
    assignments: stamp > 0 ? appState.seatAssignments : undefined,
    dealStamp: stamp,
    bloodMoon: appState.bloodMoon,
    announcement: appState.announcement || '',
    roomMeta: meta,
    updatedAt: Date.now(),
    seq: ++roomPublishSeq
  };
  if (localChannel) {
    localChannel.postMessage({ type: 'ROOM_UPDATE', roomCode: appState.roomId, payload });
  }
  if (client) {
    client.publish(getRoomTopics().room, JSON.stringify(payload), { retain: true });
  }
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
        appState.waitingSeat = null;
        switchExclusiveView('lobbyView');
        showToast('⚠️ 主持人已重置你的背號報到狀態');
        return;
      }
    }
  } else if (appState.waitingSeat && appState.waitingSeat.seatCode === seatCode) {
    if (remoteData.adminCommandId && remoteData.adminCommandId !== appState.lastHandledAdminCmd) {
      appState.lastHandledAdminCmd = remoteData.adminCommandId;
      if (remoteData.adminCommandType === 'RESET') {
        appState.waitingSeat = null;
        delete appState.remotePlayers[seatCode];
        switchExclusiveView('lobbyView');
        showToast('⚠️ 主持人已重置你的背號報到狀態');
        updateRoomStatusBanner();
        populateSeatDropdown();
        refreshAdminMonitorIfOpen();
        return;
      }
    }
  }
  // 別人對我施展技能時，會在 shard 上留下 remoteEventMsg。
  // 這裡只認「沒處理過的」時間戳，避免每次收到 retained 都重播一次彈窗。
  //
  // 【回滾 race 修復（review #1）】過去這裡只顯示訊息、不採納數值——守方裝置
  // 本地的 hp/gold/inventory/debuffs 不變，≤20 秒後自己的心跳（schedulePlayerStateSync）
  // 會用本地舊值「全量覆蓋」shard，把攻方剛寫入的遠端傷害／下毒／偷金／偷物
  // 全部回滾（偷物甚至等於物品複製）。因此收到帶新 remoteEventTs 的 shard 時，
  // 必須把數值一併採納進本地 player，再交給下一次心跳重新發布。
  // 安全性：自己裝置的心跳 payload 不帶 remoteEventTs，不會誤觸發採納；
  // 同一個時間戳只採納一次（retained 重連重播也不會重複套用）。
  if (appState.player && seatCode === appState.player.seatCode
      && remoteData.remoteEventTs
      && !handledRemoteEventIds.has(remoteData.remoteEventTs)) {
    recordHandledEventId(remoteData.remoteEventTs);
    const p = appState.player;
    let adopted = false;
    if (typeof remoteData.hp === 'number' && remoteData.hp !== p.hp) {
      p.hp = Math.max(0, Math.min(p.maxHp || 6, remoteData.hp));
      adopted = true;
      // 邪教勝利（遠端路徑）：別人把我打死時，勝利判定只會發生在守方裝置上
      // ——攻擊者的 damageRemoteSeat 只改 shard，不會跑我的 applyDamage。
      // 因此在採納 hp 歸零的這一刻補上判定，否則皇帝被刺殺後只有攻擊者
      // 那邊「看起來」贏了，皇帝手機上什麼事都沒發生。
      if (p.hp <= 0 && p.roleId === 'ROLE_EMPEROR' && !appState.altarBroken) {
        declareVictory('evil', '天子在長生陣尚未瓦解前倒下（遠端技能擊殺）。');
      }
    }
    if (typeof remoteData.gold === 'number' && remoteData.gold !== p.gold) {
      p.gold = remoteData.gold;
      adopted = true;
    }
    if (Array.isArray(remoteData.debuffs)
        && JSON.stringify(remoteData.debuffs) !== JSON.stringify(p.debuffs || [])) {
      p.debuffs = remoteData.debuffs.slice();
      adopted = true;
    }
    // 行囊以 shard 為準（夜鶯偷走物品後，shard 是唯一已被扣減的事實），
    // 但保留本地既有或靜態目錄中的 atk/def/desc/exclusiveRole/untradeable 欄位。
    if (Array.isArray(remoteData.inventory)) {
      const digest = (arr) => (arr || []).map(x => `${x.id}:${x.qty ?? 0}`).join('|');
      if (digest(remoteData.inventory) !== digest(p.inventory)) {
        const localById = new Map((p.inventory || []).map(it => [it.id, it]));
        p.inventory = remoteData.inventory
          .filter(it => (it.qty ?? 1) > 0)
          .map(it => {
            const baseDef = lookupItemDef(it.id) || {};
            const localItem = localById.get(it.id) || {};
            return { ...baseDef, ...localItem, ...it };
          });
        adopted = true;
      }
    }
    if (typeof remoteData.maskBonusHp === 'number' && remoteData.maskBonusHp !== p.maskBonusHp) {
      p.maskBonusHp = remoteData.maskBonusHp;
      adopted = true;
    }
    // 護體金鐘被消耗／續期時同步（damageRemoteSeat 會在擋下攻擊後清零）。
    if (remoteData.imperialShieldUntil !== undefined
        && remoteData.imperialShieldUntil !== p.imperialShieldUntil) {
      p.imperialShieldUntil = remoteData.imperialShieldUntil;
      adopted = true;
    }
    // 龍影假面的「+3 已套用」旗標必須跟著血量上限一起採納，否則另一台裝置
    // 重新載入後會出現「戴著假面但上限沒 +3」或「卸下時再扣 3 點」的不一致。
    if (remoteData.maskHpBonusApplied !== undefined
        && remoteData.maskHpBonusApplied !== p.maskHpBonusApplied) {
      p.maskHpBonusApplied = remoteData.maskHpBonusApplied;
      adopted = true;
    }
    if (typeof remoteData.armorBonusHp === 'number' && remoteData.armorBonusHp !== p.armorBonusHp) {
      p.armorBonusHp = remoteData.armorBonusHp;
      adopted = true;
    }
    if (remoteData.armorHpBonusApplied !== undefined
        && remoteData.armorHpBonusApplied !== p.armorHpBonusApplied) {
      p.armorHpBonusApplied = remoteData.armorHpBonusApplied;
      adopted = true;
    }
    if (typeof remoteData.maxHp === 'number' && remoteData.maxHp > 0 && remoteData.maxHp !== p.maxHp) {
      p.maxHp = remoteData.maxHp;
      p.hp = Math.min(p.hp, p.maxHp);
      adopted = true;
    }
    if (remoteData.remoteEventMsg) {
      pushLog(remoteData.remoteEventMsg);
      showToast(remoteData.remoteEventMsg);
    }
    if (adopted) {
      // 立刻把採納後的本地值重新發布，壓掉 shard 上殘留的舊數值窗口。
      renderGameView();
      schedulePlayerStateSync(true);
    }
  }

  updateRoomStatusBanner();
  populateSeatDropdown();
  refreshAdminMonitorIfOpen();
  tryResolvePendingRejoin();
}

// ── 發布 ──────────────────────────────────────────────────────

let roomPublishSeq = 0;

export async function pushRoomStateToSync() {
  // 只有「真正的發牌」才附帶 assignments。本機共識牌（種子牌）不該被當成
  // 權威結果傳出去，否則它會蓋掉別台手機上主持人剛發好的牌。
  const stamp = bestDealStamp || appState.dealStamp || 0;
  const payload = {
    roomCode: appState.roomId,
    totalPlayers: appState.totalPlayers,
    roleCounts: appState.roleCounts,
    assignments: stamp > 0 ? appState.seatAssignments : undefined,
    dealStamp: stamp,
    bloodMoon: appState.bloodMoon,
    announcement: appState.announcement || '',
    roomMeta: sanitizeRoomMeta(),
    updatedAt: Date.now(),
    seq: roomPublishSeq
  };
  appState.roomExistsRemote = true;
  updateRoomStatusBanner();

  if (localChannel) {
    localChannel.postMessage({ type: 'ROOM_UPDATE', roomCode: appState.roomId, payload });
  }
  if (client) {
    client.publish(getRoomTopics().room, JSON.stringify(payload), { retain: true });
  }
}

/**
 * 發布一份「權威牌」，蓋上新戳記。
 *
 * 戳記用毫秒時間再加序號，確保同一毫秒內連按兩次也會遞增；
 * 全體裝置只接受更大的戳記，所以最後一次發牌必然勝出。
 * retain = true 讓後進場的手機一連上就拿到這份牌，
 * 不必等主持人再按一次。
 */
export async function publishAuthoritativeDeal(assignments, totalPlayers) {
  roomPublishSeq++;
  // L2: 戳記 = 毫秒時間 × 1000 + 序號。同一毫秒連按兩次靠序號遞增，
  // 但時鐘回撥（NTP 校時、裝置睡眠喚醒）仍可能算出 ≤ bestDealStamp 的值；
  // 全場只接受更大的戳記，撞值或回撥會讓這次發牌被所有裝置忽略。
  // 所以這裡遞增重算直到嚴格大於上一份戳記（最多兜底 1000 次，實務上第一次就會跳出）。
  let stamp = Date.now() * 1000 + (roomPublishSeq % 1000);
  let bump = 0;
  while (stamp <= bestDealStamp && bump < 1000) {
    bump++;
    stamp = Date.now() * 1000 + ((roomPublishSeq + bump) % 1000);
  }
  // 兜底閉環：時鐘大幅回撥（>1 秒）時 1000 次 bump 仍追不回，接收端只要求
  // 嚴格遞增——直接 +1 保證這次發牌永遠有效，bestDealStamp 永不倒退。
  if (stamp <= bestDealStamp) stamp = bestDealStamp + 1;
  bestDealStamp = stamp;
  appState.dealStamp = stamp;

  const payload = {
    roomCode: appState.roomId,
    totalPlayers,
    roleCounts: appState.roleCounts,
    assignments,
    dealStamp: stamp,
    bloodMoon: appState.bloodMoon,
    announcement: appState.announcement || '',
    roomMeta: sanitizeRoomMeta(),
    updatedAt: Date.now(),
    seq: roomPublishSeq
  };
  appState.roomExistsRemote = true;
  updateRoomStatusBanner();

  if (localChannel) {
    localChannel.postMessage({ type: 'ROOM_UPDATE', roomCode: appState.roomId, payload });
  }
  if (client) {
    client.publish(getRoomTopics().room, JSON.stringify(payload), { retain: true });
  }
  return stamp;
}

/** 候陣玩家（V1.3.1）的在場宣告：只報背號與名字，不帶職業／血量。 */
function publishWaitingPlayerPresence() {
  const w = appState.waitingSeat;
  if (!w) return;
  const identity = getOrCreatePlayerIdentity();
  const docPayload = {
    seatCode: w.seatCode,
    seatNum: w.seatNum,
    name: w.name,
    waiting: true,
    playerId: appState.playerId || identity.playerId,
    reconnectToken: appState.reconnectToken || identity.reconnectToken,
    connectionState: 'online',
    disconnectedAt: 0,
    graceUntil: 0,
    lastSeen: Date.now()
  };
  appState.remotePlayers[w.seatCode] = {
    ...(appState.remotePlayers[w.seatCode] || {}),
    ...docPayload
  };
  updateRoomStatusBanner();

  if (localChannel) {
    localChannel.postMessage({ type: 'PLAYER_UPDATE', roomCode: appState.roomId, seatCode: w.seatCode, payload: docPayload });
  }
  if (client) {
    client.publish(getRoomTopics().playerPrefix + w.seatCode, JSON.stringify(docPayload), { retain: true });
  }
}

export function clearWaitingSeatPresence() {
  const w = appState.waitingSeat;
  if (!w) return;
  const seatCode = w.seatCode;
  appState.waitingSeat = null;
  const existing = appState.remotePlayers[seatCode];
  if (existing && existing.waiting && !existing.roleId) {
    delete appState.remotePlayers[seatCode];
  }
  if (localChannel) {
    localChannel.postMessage({ type: 'PLAYER_LEAVE_WAITING', roomCode: appState.roomId, seatCode });
  }
  if (client) {
    client.publish(getRoomTopics().playerPrefix + seatCode, '', { retain: true });
  }
  updateRoomStatusBanner();
  populateSeatDropdown();
  refreshAdminMonitorIfOpen();
  tryResolvePendingRejoin();
}

export function schedulePlayerStateSync(immediate = false) {
  if (isSoloIsolated()) return;
  // 候陣營地（V1.3.1）：還沒領到身分的玩家也要讓主持人看得到「已報到」。
  // 送一份不帶職業／血量的輕量檔，遠端座位表只會顯示名字。
  if (!appState.player && appState.waitingSeat) {
    publishWaitingPlayerPresence();
    return;
  }
  if (!appState.player) return;
  if (playerSyncDebounceTimer) clearTimeout(playerSyncDebounceTimer);
  const execute = () => {
    const p = appState.player;
    if (!p) return;
    const equipCount = Object.values(p.equipment).filter(Boolean).length;
    const identity = getOrCreatePlayerIdentity();
    // 這些欄位是 B 版移植後新增的：其他裝置要靠它們判斷龍影假面、
    // 護體金鐘、技能冷卻與可否被偷東西，所以必須一起送上線。
    const docPayload = {
      seatCode: p.seatCode,
      seatNum: p.seatNum,
      name: p.name,
      roleId: p.roleId,
      playerId: appState.playerId || identity.playerId,
      reconnectToken: appState.reconnectToken || identity.reconnectToken,
      connectionState: 'online',
      disconnectedAt: 0,
      graceUntil: 0,
      faction: ROLES[p.roleId]?.faction || 'good',
      hp: p.hp,
      maxHp: p.maxHp,
      // 防禦值必須上線，遠端傷害才能算出與本地一致的結果。過去 shard 沒有這個
      // 欄位，damageRemoteSeat 只能「不扣防禦」硬算，於是同一發攻擊在攻擊者畫面
      // 與守方畫面上數字不同（本地 applyDamage 是 max(1, raw - def)）。
      def: getCombatStats(p).def,
      gold: p.gold,
      equipCount,
      dealStamp: appState.dealStamp || 0,
      debuffs: p.debuffs,
      disguiseMode: appState.disguiseMode,
      soloTest: !!p.soloTest,
      equipment: ['weapon', 'armor', 'trinket1', 'trinket2'].reduce((acc, k) => {
        const eq = p.equipment?.[k];
        if (eq && eq.id) {
          const entry = { id: eq.id, name: eq.name, category: eq.category, price: eq.price || 0, qty: 1 };
          if (typeof eq.atk === 'number') entry.atk = eq.atk;
          if (typeof eq.def === 'number') entry.def = eq.def;
          if (eq.desc) entry.desc = eq.desc;
          if (eq.exclusiveRole) entry.exclusiveRole = eq.exclusiveRole;
          if (eq.untradeable) entry.untradeable = true;
          acc[k] = entry;
        } else {
          acc[k] = null;
        }
        return acc;
      }, {}),
      dragonMaskEquipped: Object.values(p.equipment || {}).some(eq => eq && eq.id === 'ITEM_DRAGON_MASK'),
      // 龍影假面會把 maxHp 實體 +3（見 game.js onDragonMaskEquipped），但心跳過去
      // 只送 dragonMaskEquipped 旗標、不送「+3 是否已套用」，於是換裝置或重新載入後
      // 旗標是 true、maxHp 卻是基礎值，補血上限少 3 點，卸下時又會被再扣一次 3 點。
      maskHpBonusApplied: !!p.maskHpBonusApplied,
      maskBonusHp: typeof p.maskBonusHp === 'number' ? p.maskBonusHp : 3,
      armorHpBonusApplied: !!p.armorHpBonusApplied,
      armorBonusHp: typeof p.armorBonusHp === 'number' ? p.armorBonusHp : 2,
      skillCooldownEnd: p.skillCooldownEnd || 0,
      emperorUsedCount: p.emperorUsedCount || 0,
      imperialShieldUntil: p.imperialShieldUntil || 0,
      // 行囊保留必要屬性（atk/def/desc 等），避免跨玩家同步時洗掉未裝備神兵數值。
      inventory: (p.inventory || [])
        .filter(it => it.qty > 0)
        .map(it => {
          const entry = { id: it.id, name: it.name, category: it.category, price: it.price || 0, qty: it.qty };
          if (typeof it.atk === 'number') entry.atk = it.atk;
          if (typeof it.def === 'number') entry.def = it.def;
          if (it.desc) entry.desc = it.desc;
          if (it.exclusiveRole) entry.exclusiveRole = it.exclusiveRole;
          if (it.untradeable) entry.untradeable = true;
          return entry;
        }),
      lastSeen: Date.now()
    };
    const prevSelf = appState.remotePlayers[p.seatCode] || {};
    appState.remotePlayers[p.seatCode] = {
      ...prevSelf,
      ...docPayload,
      // 別人塞給我的事件訊息不能被自己的同步洗掉（例如被下毒、被治療的通知）。
      remoteEventTs: prevSelf.remoteEventTs,
      remoteEventMsg: prevSelf.remoteEventMsg
    };
    updateRoomStatusBanner();

    if (localChannel) {
      localChannel.postMessage({ type: 'PLAYER_UPDATE', roomCode: appState.roomId, seatCode: p.seatCode, payload: docPayload });
    }
    if (client) {
      client.publish(getRoomTopics().playerPrefix + p.seatCode, JSON.stringify(docPayload), { retain: true });
    }
  };

  if (immediate) execute();
  else playerSyncDebounceTimer = setTimeout(execute, 300);
}

export async function sendAdminPlayerAction(seatCode, cmdType) {
  const cmdId = `${cmdType}_${Date.now()}`;
  const existing = appState.remotePlayers[seatCode];
  if (!existing && cmdType !== 'RESET') {
    showToast('⚠️ 該背號尚未有玩家報到');
    return;
  }
  const t = getRoomTopics();

  if (cmdType === 'RESET') {
    delete appState.remotePlayers[seatCode];
    if (appState.player && appState.player.seatCode === seatCode) {
      appState.player = null;
      appState.waitingSeat = null;
      appState.isSoloTestActive = false;
      switchExclusiveView('lobbyView');
    } else if (appState.waitingSeat && appState.waitingSeat.seatCode === seatCode) {
      appState.waitingSeat = null;
      switchExclusiveView('lobbyView');
    }
    if (localChannel) localChannel.postMessage({ type: 'PLAYER_RESET', roomCode: appState.roomId, seatCode });
    if (client) {
      // MQTT 沒有「刪除 retained」的語意可以跨裝置保證清除（空訊息即是清除）。
      // H3 修復：過去只發空 retained 訊息，玩家裝置 JSON.parse('') 會拋例外被
      // 吞掉，等於收不到 RESET 指令、人永遠不會被彈回大廳（自動復原失效）。
      // 正確時序：先發帶 adminCommandId + adminCommandType:'RESET' 的正式訊息
      // （retain:true），讓 handleRemotePlayerUpdate 接手把該玩家彈回大廳；
      // 之後再發空訊息清掉 retained shard，讓其他裝置的座位表不再出現該背號。
      // 順序不能顛倒——空訊息若先發會覆蓋指令訊息，玩家又收不到。
      const patch = {
        ...existing,
        adminCommandId: cmdId,
        adminCommandType: 'RESET',
        lastSeen: Date.now()
      };
      client.publish(t.playerPrefix + seatCode, JSON.stringify(patch), { retain: true });
      client.publish(t.playerPrefix + seatCode, '', { retain: true });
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
  // 複審補修 #1：admin patch 若殘留守方尚未處理的舊 remoteEventTs（攻擊事件剛
  // 落地、守方還沒收到時主持人補血），守方的 adminCommand 分支會先補血、接著
  // 採納 block 又用 shard 舊 hp/debuffs 把剛補的血／剛解的毒蓋回去（toast 說補了
  // 實際沒補）。展開後清掉殘留時間戳與訊息，讓 admin 動作走自己的分支、不觸發採納。
  delete patch.remoteEventTs;
  patch.remoteEventMsg = '';
  appState.remotePlayers[seatCode] = patch;

  if (appState.player && appState.player.seatCode === seatCode) {
    handleRemotePlayerUpdate(seatCode, patch);
  }
  if (localChannel) {
    localChannel.postMessage({ type: 'PLAYER_UPDATE', roomCode: appState.roomId, seatCode, payload: patch });
  }
  if (client) {
    client.publish(t.playerPrefix + seatCode, JSON.stringify(patch), { retain: true });
  }
  showToast(cmdType === 'HEAL' ? `💚 已為 ${seatCode} 補血 +1` : `✨ 已為 ${seatCode} 解毒`);
  refreshAdminMonitorIfOpen();
}

/**
 * 對「別的背號」下傷害／狀態補丁。
 *
 * 為什麼需要這一支：技能是即時生效的（刺客狙擊、巡城尉緝拿、五毒下毒），
 * 不能只丟一則「請現場裁決」的訊息就了事——那樣主持人得手動去補，
 * 而且對方手機上的血量不會自己動。這裡直接把補丁寫進該背號的 shard 並
 * 用 retained 發布，對方裝置收到後會自己套用（見 handleRemotePlayerUpdate）。
 *
 * 回傳套用後的 shard，方便呼叫端寫日誌。
 */
export function applyRemoteSeatPatch(seatCode, patch = {}) {
  if (!seatCode) return null;
  const prev = appState.remotePlayers[seatCode];
  // M2：對「從未報到」的背號拒絕寫入，避免製造永久殘影玩家。
  // 之前 prev 為空時用 {} 繼續，會憑空生出一個只有 patch 欄位的 shard 並以
  // retained 發布——該背號根本沒人報到，卻永遠出現在座位表上（殘影），
  // 而且這個殘影沒有 lastSeen，連 STALE_ROOM_MS 的過期過濾都攔不住它。
  // 保守處理：一律拒絕（不信任 patch 自帶 name 的自稱），要出現新玩家
  // 只能走報到路徑（schedulePlayerStateSync 由本人發布自己的 shard）。
  // M1 修復後，傷害／patch 路徑在進入這裡前就已擋掉未報到目標，
  // 此檢查是第二道保險，防其他呼叫端（如太醫治療、皇帝徵召）誤打空 seat。
  if (!prev) return null;
  const next = { ...prev, ...patch };
  appState.remotePlayers[seatCode] = next;

  if (appState.player && appState.player.seatCode === seatCode) {
    handleRemotePlayerUpdate(seatCode, next);
  }
  if (!isSoloIsolated()) {
    if (localChannel) {
      localChannel.postMessage({ type: 'PLAYER_UPDATE', roomCode: appState.roomId, seatCode, payload: next });
    }
    if (client) {
      client.publish(getRoomTopics().playerPrefix + seatCode, JSON.stringify(next), { retain: true });
    }
  }
  refreshAdminMonitorIfOpen();
  return next;
}

/**
 * 對其他背號結算傷害。防禦值不在 shard 上，因此只認龍影假面的 ×2。
 *
 * M3：遠端技能傷害過去完全繞過守方三層防護（本地版 applyDamage 的鏡像路徑）。
 * 這裡補上前兩層，保持與本地版判定一致：
 *   (a) 皇帝護體金鐘——完全免疫，並回 remoteEventMsg 告知守方；
 *   (b) 忠魂護駕——roomMeta.guardLinks 有指向此 seat 的有效連結時，
 *       傷害轉嫁給護衛（用 applyRemoteSeatPatch 扣護衛血量）。
 * 注意：本地版 applyDamage（game.js）由另一 agent 修改中，此處只動 sync.js
 * 側，邏輯對齊其「金鐘 → 護駕 → 一般結算」的三層順序。
 */
export function damageRemoteSeat(seatCode, rawAmount, sourceLabel = '技能傷害', options = {}) {
  const prev = appState.remotePlayers[seatCode];
  if (!prev) return null;
  const { debuff = null, debuffLabel = '', attackerNum = null } = options;

  // (a) 皇帝護體金鐘：免疫此次攻擊（含傷害與附帶負面狀態），並揭露襲擊者背號。
  if (prev.imperialShieldUntil && Date.now() < prev.imperialShieldUntil
      && prev.roleId === 'ROLE_EMPEROR') {
    const attackerInfo = attackerNum ? `（襲擊者：#${attackerNum} 號）` : '';
    const shard = applyRemoteSeatPatch(seatCode, {
      imperialShieldUntil: 0,
      remoteEventTs: nextRemoteEventTs(),
      remoteEventMsg: `🛡️ 護體金鐘擋下了來自【${sourceLabel}】的攻擊${attackerInfo}！`
    });
    return { outcome: 'shield', dmg: 0, shard };
  }

  // (b) 忠魂護駕：guardLinks 以被保護者的 seatCode 為 key，連結未過期且
  //     護衛不是自己時，由護衛代扛（本地版同款判定）。
  const link = appState.roomMeta?.guardLinks?.[seatCode];
  if (link && link.expiresAt > Date.now() && link.guardSeat !== seatCode) {
    const guard = appState.remotePlayers[link.guardSeat];
    const markGuardDeleted = () => {
      if (!appState.roomMeta) return;
      if (!appState.roomMeta.deletedGuardLinks) appState.roomMeta.deletedGuardLinks = {};
      const baseTs = link.createdAt || (link.expiresAt ? link.expiresAt - 300000 : 0);
      appState.roomMeta.deletedGuardLinks[seatCode] = Math.max(Date.now(), baseTs + 1);
      if (appState.roomMeta.guardLinks) delete appState.roomMeta.guardLinks[seatCode];
    };
    if (guard && (guard.hp || 0) > 1) {
      const guardDmg = guard.dragonMaskEquipped ? rawAmount * 2 : rawAmount;
      applyRemoteSeatPatch(link.guardSeat, {
        hp: Math.max(0, (guard.hp || 0) - guardDmg),
        lastDamageAt: Date.now(),
        remoteEventTs: nextRemoteEventTs(),
        remoteEventMsg: `⚔️【忠魂護駕】觸發！你替 ${seatCode.replace('PLAYER_', '#')} 號擋下了【${sourceLabel}】傷害（-${guardDmg} ❤️）！`
      });
      markGuardDeleted();
      pushRoomMetaToSync();
      const shard = applyRemoteSeatPatch(seatCode, {
        remoteEventTs: nextRemoteEventTs(),
        remoteEventMsg: `⚔️ 你受到【${sourceLabel}】攻擊，但【忠魂護駕】已由隊友代扛傷害！`
      });
      return { outcome: 'guarded', dmg: 0, guardSeat: link.guardSeat, guardNum: link.guardNum, guardDmg, shard };
    }
    markGuardDeleted();
    pushRoomMetaToSync();
  }

  // (c) 一般結算：合併 hp 與附帶 debuff 為單一原子補丁，避免雙重 remoteEventTs 碰撞或戰報重複。
  const def = Number(prev.def) || 0;
  const baseDmg = Math.max(1, rawAmount - def);
  const dmg = prev.dragonMaskEquipped ? baseDmg * 2 : baseDmg;
  const nextHp = Math.max(0, (prev.hp || 0) - dmg);
  const patch = {
    hp: nextHp,
    lastDamageAt: Date.now(),
    remoteEventTs: nextRemoteEventTs(),
    remoteEventMsg: `⚔️ 你受到【${sourceLabel}】攻擊，體力 -${dmg} ❤️（剩 ${nextHp} / ${prev.maxHp || 6}）${debuffLabel ? `，並陷入【${debuffLabel}】` : ''}`
  };
  if (debuff) {
    patch.debuffs = Array.from(new Set([...(prev.debuffs || []), debuff]));
  }
  const fangshiKilled = (prev.roleId === 'ROLE_FANGSHI' && (prev.hp || 0) > 0 && nextHp === 0);
  const shard = applyRemoteSeatPatch(seatCode, patch);
  return { outcome: 'hit', dmg, fangshiKilled, shard };
}

export function getSyncDiagnostics() {
  return {
    mode: appState.syncMode,
    broker: appState.syncBroker || null,
    connected: !!client,
    room: currentRoom,
    remotePlayers: Object.keys(appState.remotePlayers).length,
    dealStamp: bestDealStamp,
    clientId: CLIENT_ID,
    brokersTried
  };
}

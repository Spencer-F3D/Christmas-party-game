import { appState } from './state.js';
import { ROLES } from './data.js';
import { showToast, switchExclusiveView } from './ui.js';
import { renderGameView, pushLog, populateSeatDropdown,
         applyRemoteAssignments, applyLocalFallbackDeal, tryLeaveWaitingCamp } from './game.js';
import { refreshAdminMonitorIfOpen } from './admin.js';
import { MqttLite, topicMatches } from './mqttlite.js';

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

let client = null;
let localChannel = null;
let heartbeatInterval = null;
let playerSyncDebounceTimer = null;
let reconnectTimer = null;
let reconnectAttempt = 0;
let currentRoom = '';
let connecting = false;
let brokersTried = 0;

// 每個分頁都要有唯一 clientId，否則同 ID 上線會被代理互踢。
const CLIENT_ID = `kl_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;

// 發牌戳記：值越大代表越新的發牌結果。全體裝置只認最大的那一個，
// 因此就算兩支手機同時發牌，最後也會收斂到同一份。
let bestDealStamp = 0;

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
}

export function getRoomTopics(roomCode = currentRoom) {
  const r = String(roomCode || '').toUpperCase();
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
    if (appState.player && appState.activeView === 'gameView') {
      schedulePlayerStateSync(true);
    }
  }, 20000);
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
  // 自己發出的請求會經由代理回送到自己，不必回應。
  if (!msg || msg.type !== 'SNAPSHOT_REQUEST') return;
  if (msg.clientId === CLIENT_ID) return;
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
    updatedAt: Date.now(),
    seq: roomPublishSeq,
    replyTo: msg.clientId
  }), { retain: true });
}

function initLocalChannel() {
  if (typeof BroadcastChannel === 'undefined' || localChannel) return;
  localChannel = new BroadcastChannel('kunlun_maze_sync_bus_v3');
  localChannel.onmessage = (ev) => {
    if (!ev.data || ev.data.roomCode !== appState.roomId) return;
    const d = ev.data;
    if (d.type === 'ROOM_UPDATE') applyRoomDocData(d.payload);
    else if (d.type === 'PLAYER_UPDATE') {
      appState.remotePlayers[d.seatCode] = d.payload;
      handleRemotePlayerUpdate(d.seatCode, d.payload);
    } else if (d.type === 'PLAYER_RESET') {
      delete appState.remotePlayers[d.seatCode];
      if (appState.player && appState.player.seatCode === d.seatCode) {
        appState.player = null;
        appState.waitingSeat = null;
        switchExclusiveView('lobbyView');
        showToast('⚠️ 主持人已重置你的背號報到狀態');
      } else if (appState.waitingSeat && appState.waitingSeat.seatCode === d.seatCode) {
        appState.waitingSeat = null;
        switchExclusiveView('lobbyView');
        showToast('⚠️ 主持人已重置你的背號報到狀態');
      }
      updateRoomStatusBanner();
      populateSeatDropdown();
      refreshAdminMonitorIfOpen();
    }
  };
}

// ── 訂閱房間 ────────────────────────────────────────────────────

export async function subscribeToRoom(roomCode) {
  const cleanRoom = String(roomCode || 'KL2026').trim().toUpperCase();
  const roomChanged = cleanRoom !== currentRoom;
  appState.roomId = cleanRoom;
  currentRoom = cleanRoom;

  if (roomChanged) {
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
    appState.announcement = '';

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

function handleIncoming(topic, msg) {
  if (!msg) return;
  const t = getRoomTopics();

  if (topicMatches(t.request, topic)) {
    handleSnapshotRequest(msg);
    return;
  }

  if (topicMatches(t.room, topic)) {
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
    appState.remotePlayers[seatCode] = msg;
    handleRemotePlayerUpdate(seatCode, msg);
  }
}

// ── 畫面狀態 ───────────────────────────────────────────────────

export function updateRoomStatusBanner() {
  const box = document.getElementById('roomStatusSummary');
  if (!box) return;
  const checkedCount = Object.keys(appState.remotePlayers).length;
  const cap = appState.totalPlayers || 40;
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
    ? `<span style="font-size:0.72rem;color:#fbbf24;">⏳ 主持人發牌後才能報到入座</span>`
    : '';
  box.innerHTML = `
    <span>房間：<strong style="color:var(--gold-light);">${appState.roomId}</strong> <span style="font-size:0.72rem;">${roomTag}</span></span>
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
  // 場地共享狀態：護衛連結、陷阱、討伐紀錄。
  // 只收「比本機既有紀錄更新」的版本，避免兩個分頁互相來回覆蓋。
  if (data.roomMeta && typeof data.roomMeta === 'object') {
    if ((data.roomMeta.metaSeq || 0) >= (appState.roomMeta.metaSeq || 0)) {
      appState.roomMeta = {
        guardLinks: data.roomMeta.guardLinks || {},
        siteTraps: data.roomMeta.siteTraps || {},
        beastHuntLog: data.roomMeta.beastHuntLog || [],
        metaSeq: data.roomMeta.metaSeq || 0
      };
    }
  }

  updateRoomStatusBanner();
  populateSeatDropdown();
  // 候陣營地（V1.3.1）：房間文件更新可能帶來權威牌，試著轉入遊戲。
  tryLeaveWaitingCamp();
  if (appState.activeView === 'gameView' && appState.player) renderGameView();
  refreshAdminMonitorIfOpen();
}

/** 房間共享狀態的純量快照（附遞增序號，供接收端判斷新舊）。 */
function sanitizeRoomMeta() {
  appState.roomMeta.metaSeq = (appState.roomMeta.metaSeq || 0) + 1;
  return {
    guardLinks: appState.roomMeta.guardLinks || {},
    siteTraps: appState.roomMeta.siteTraps || {},
    beastHuntLog: (appState.roomMeta.beastHuntLog || []).slice(0, 30),
    metaSeq: appState.roomMeta.metaSeq
  };
}

/**
 * 只發布房間共享狀態（不重發牌）。
 * 陷阱與護衛連結是「這個房間」的事，改動時必須立刻讓全場看到。
 */
export async function pushRoomMetaToSync() {
  const meta = sanitizeRoomMeta();
  const payload = {
    roomCode: appState.roomId,
    totalPlayers: appState.totalPlayers,
    roleCounts: appState.roleCounts,
    assignments: undefined,
    dealStamp: bestDealStamp || appState.dealStamp || 0,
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
  }
  // 別人對我施展技能時，會在 shard 上留下 remoteEventMsg。
  // 這裡只認「沒處理過的」時間戳，避免每次收到 retained 都重播一次彈窗。
  if (appState.player && seatCode === appState.player.seatCode
      && remoteData.remoteEventMsg && remoteData.remoteEventTs
      && remoteData.remoteEventTs !== appState.lastHandledRemoteEventTs) {
    appState.lastHandledRemoteEventTs = remoteData.remoteEventTs;
    pushLog(remoteData.remoteEventMsg);
    showToast(remoteData.remoteEventMsg);
  }

  updateRoomStatusBanner();
  populateSeatDropdown();
  refreshAdminMonitorIfOpen();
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
  const stamp = Date.now() * 1000 + (roomPublishSeq % 1000);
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
  const docPayload = {
    seatCode: w.seatCode,
    seatNum: w.seatNum,
    name: w.name,
    waiting: true,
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

export function schedulePlayerStateSync(immediate = false) {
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
    // 這些欄位是 B 版移植後新增的：其他裝置要靠它們判斷龍影假面、
    // 護體金鐘、技能冷卻與可否被偷東西，所以必須一起送上線。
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
      dragonMaskEquipped: Object.values(p.equipment || {}).some(eq => eq && eq.id === 'ITEM_DRAGON_MASK'),
      skillCooldownEnd: p.skillCooldownEnd || 0,
      emperorUsedCount: p.emperorUsedCount || 0,
      imperialShieldUntil: p.imperialShieldUntil || 0,
      // 行囊只送可交易的輕量描述，讓夜啼鳥有東西可偷。
      inventory: (p.inventory || [])
        .filter(it => it.qty > 0)
        .map(it => ({ id: it.id, name: it.name, category: it.category, price: it.price || 0, qty: it.qty })),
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
    } else if (appState.waitingSeat && appState.waitingSeat.seatCode === seatCode) {
      appState.waitingSeat = null;
    }
    if (localChannel) localChannel.postMessage({ type: 'PLAYER_RESET', roomCode: appState.roomId, seatCode });
    if (client) {
      // MQTT 沒有「刪除 retained」的語意可以跨裝置保證清除（空訊息即是清除），
      // 因此送一則空內容的 retained 訊息把該背號抹掉，再送 RESET 指令。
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
  const prev = appState.remotePlayers[seatCode] || {};
  const next = { ...prev, ...patch };
  appState.remotePlayers[seatCode] = next;

  if (appState.player && appState.player.seatCode === seatCode) {
    handleRemotePlayerUpdate(seatCode, next);
  }
  if (localChannel) {
    localChannel.postMessage({ type: 'PLAYER_UPDATE', roomCode: appState.roomId, seatCode, payload: next });
  }
  if (client) {
    client.publish(getRoomTopics().playerPrefix + seatCode, JSON.stringify(next), { retain: true });
  }
  refreshAdminMonitorIfOpen();
  return next;
}

/** 對其他背號結算傷害。防禦值不在 shard 上，因此只認龍影假面的 ×2。 */
export function damageRemoteSeat(seatCode, rawAmount, sourceLabel = '技能傷害') {
  const prev = appState.remotePlayers[seatCode];
  if (!prev) return null;
  const mult = prev.dragonMaskEquipped ? 2 : 1;
  const dmg = Math.max(1, Math.round(rawAmount * mult));
  const nextHp = Math.max(0, (prev.hp || 0) - dmg);
  return applyRemoteSeatPatch(seatCode, {
    hp: nextHp,
    lastDamageAt: Date.now(),
    remoteEventTs: Date.now(),
    remoteEventMsg: `⚔️ 你受到【${sourceLabel}】攻擊，體力 -${dmg} ❤️（剩 ${nextHp} / ${prev.maxHp || 6}）`
  });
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

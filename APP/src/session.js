// 分頁獨立會話記憶：使用 sessionStorage（不與其他分頁互蓋）搭配 URL ?room= 參數。
// 固定 playerId 使用 crypto.randomUUID()，不依賴每次連線重發的 MQTT CLIENT_ID。

const SESSION_KEY = 'kunlun_maze_session_v1';

function safeSessionStorage() {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch (_) {
    return null;
  }
}

export function generateUuid() {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch (_) {}
  return 'kl-' + 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

export function sanitizeRoomId(raw) {
  const cleaned = String(raw || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  return cleaned || 'KL2026';
}

export function readRoomFromUrl() {
  try {
    if (typeof window === 'undefined' || !window.location) return '';
    const params = new URLSearchParams(window.location.search || '');
    const room = params.get('room');
    return room ? sanitizeRoomId(room) : '';
  } catch (_) {
    return '';
  }
}

export function writeRoomToUrl(roomId) {
  try {
    if (typeof window === 'undefined' || !window.history || !window.location) return;
    if (window.location.protocol === 'file:') return;
    const url = new URL(window.location.href);
    const normalized = sanitizeRoomId(roomId);
    if (url.searchParams.get('room') === normalized) return;
    url.searchParams.set('room', normalized);
    window.history.replaceState(null, '', url.toString());
  } catch (_) {}
}

export function loadSessionData() {
  const store = safeSessionStorage();
  if (!store) return { playerId: generateUuid(), reconnectToken: '' };
  try {
    const raw = store.getItem(SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        if (!parsed.playerId) parsed.playerId = generateUuid();
        return parsed;
      }
    }
  } catch (_) {}
  const fresh = { playerId: generateUuid(), reconnectToken: '' };
  try { store.setItem(SESSION_KEY, JSON.stringify(fresh)); } catch (_) {}
  return fresh;
}

export function getOrCreatePlayerIdentity() {
  const data = loadSessionData();
  let changed = false;
  if (!data.playerId) {
    data.playerId = generateUuid();
    changed = true;
  }
  if (!data.reconnectToken) {
    data.reconnectToken = generateUuid();
    changed = true;
  }
  if (changed) saveSessionData(data);
  return { playerId: data.playerId, reconnectToken: data.reconnectToken };
}

export function saveSessionData(patch) {
  const store = safeSessionStorage();
  const prev = loadSessionData();
  const next = { ...prev, ...patch, updatedAt: Date.now() };
  if (!next.playerId) next.playerId = generateUuid();
  if (store) {
    try { store.setItem(SESSION_KEY, JSON.stringify(next)); } catch (_) {}
  }
  return next;
}

export function saveSessionSeat({ roomId, seatCode, name }) {
  const identity = getOrCreatePlayerIdentity();
  return saveSessionData({
    playerId: identity.playerId,
    reconnectToken: identity.reconnectToken,
    roomId: sanitizeRoomId(roomId),
    seatCode: String(seatCode || ''),
    name: String(name || '')
  });
}

export function clearSessionSeat() {
  const prev = loadSessionData();
  const next = {
    playerId: prev.playerId || generateUuid(),
    reconnectToken: '',
    roomId: prev.roomId || '',
    seatCode: '',
    name: '',
    updatedAt: Date.now()
  };
  const store = safeSessionStorage();
  if (store) {
    try { store.setItem(SESSION_KEY, JSON.stringify(next)); } catch (_) {}
  }
  return next;
}

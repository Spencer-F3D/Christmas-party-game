// 決定性（deterministic）分角。
//
// 為什麼不能用 Math.random() 直接分角：
// 40 支手機各自開頁，各自 shuffle，就會得到 40 份不同的「背號→職業」對照表。
// 換句話說，同一張背號牌在每支手機上代表不同職業，遊戲在邏輯上根本無法成立。
//
// 解法：把「洗牌」變成「由種子決定的洗牌」。只要 seed 相同，任何裝置算出的
// 結果都完全一致——不需要任何協調、不需要搶先發布、也不會因斷線而不同步。
// seed 由「房間局號 + 職業配置 + 發牌序號」推導，三者有任何變動就重新發牌，
// 而這三者都隨房間文件同步。

/** FNV-1a 32-bit：把字串壓成穩定種子。 */
export function hashSeed(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32：小而夠用的 PRNG，同一 seed 必定產生同一序列。 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 職業配置的正規化簽章。
 *  用排序後的 key 讓 {A:1,B:2} 與 {B:2,A:1} 得到相同簽章，
 *  避免因為物件鍵序不同而在不同裝置算出不同種子。 */
export function roleCountsSignature(roleCounts) {
  return Object.keys(roleCounts)
    .sort()
    .map(k => `${k}:${Math.max(0, parseInt(roleCounts[k], 10) || 0)}`)
    .join(',');
}

/** 由房間狀態推導發牌種子。 */
export function dealSeed(roomId, roleCounts, dealNonce = 0) {
  return hashSeed(`${String(roomId).toUpperCase()}|${roleCountsSignature(roleCounts)}|${dealNonce}`);
}

/**
 * 依種子把職業牌堆發到背號上。
 * 回傳 { assignments, total }：assignments 是 PLAYER_XX → roleId。
 */
export function dealSeats(roomId, roleCounts, dealNonce = 0, maxPlayers = 40) {
  const deck = [];
  Object.keys(roleCounts).sort().forEach(roleId => {
    const n = Math.max(0, parseInt(roleCounts[roleId], 10) || 0);
    for (let i = 0; i < n; i++) deck.push(roleId);
  });

  const rng = mulberry32(dealSeed(roomId, roleCounts, dealNonce));

  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }

  const total = Math.min(maxPlayers, deck.length);
  const assignments = {};
  for (let i = 1; i <= total; i++) {
    assignments[`PLAYER_${String(i).padStart(2, '0')}`] = deck[i - 1];
  }
  return { assignments, total };
}

/** 由同一 seed 決定民兵天賦，讓天賦也跨裝置一致。 */
export function militiaTalentFor(seatCode, roomId, talents) {
  const rng = mulberry32(hashSeed(`${roomId}|talent|${seatCode}`));
  return talents[Math.floor(rng() * talents.length)];
}

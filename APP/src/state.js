// 全域唯一狀態物件。所有畫面皆由此渲染，不另存分散狀態。

export const appState = {
  activeView: 'lobbyView',
  roomId: 'KL2026',
  roomExistsRemote: false,
  syncMode: 'local',
  syncDetail: '',
  syncBroker: '',
  // 線上發牌的戳記。全體裝置只採信比目前更大的戳記，
  // 因此主持人重發牌時，舊牌自然被新牌取代。
  dealStamp: 0,
  announcement: '',
  totalPlayers: 20,
  // 房間探測旗標：MQTT 已連上但尚未確定線上有沒有房間文件的過渡期（retained
  // 訊息最長 2+1.2 秒才回來）。這段期間報到的玩家不能當作「離線單機局」放行，
  // 否則會繞過候陣營地直接領牌——見 sync.js isDealAuthoritative()。
  roomProbePending: true,
  playerQrRange: 'all',
  isAdmin: false,
  isSoloTestActive: false,
  _preSoloSnapshot: null,
  adminActiveTab: 'roles',
  adminModalOpen: false,
  monitorFilter: 'all',
  cheatScanUnlocked: false,
  bloodMoon: false,
  disguiseMode: true,
  // 20 人精簡配置為預設：小型派對最常見，主持人可在總控台改成 6～40 任一檔。
  roleCounts: {
    ROLE_EMPEROR: 1, ROLE_XUANJIA: 2, ROLE_DOCTOR: 1, ROLE_DIVINER: 1,
    ROLE_WARDEN: 1, ROLE_HERBALIST: 1, ROLE_SHADOW_GUARD: 1, ROLE_MILITIA: 5,
    ROLE_FANGSHI: 1, ROLE_ASSASSIN: 2, ROLE_POISON_LORD: 1, ROLE_HIDDEN_WOLF: 1,
    ROLE_NIGHTINGALE: 1, ROLE_TRAPSMITH: 1
  },
  seatAssignments: {},
  fixedAssignments: {},
  remotePlayers: {},
  // 候陣營地（V1.3.1）：玩家已登記報到但主持人尚未發牌時的暫存身分。
  // 權威牌抵達後清空，正式轉入 checkinPlayer。
  waitingSeat: null,
  playerId: '',
  reconnectToken: '',
  pendingRejoin: null,
  lastHandledAdminCmd: null,
  lastHandledRemoteEventTs: 0,
  player: null,
  // 最近一次掃到的玩家背號／場地代碼：技能面板與陷阱入口都靠它預填目標。
  scannedTargetNum: null,
  scannedSiteCode: null,
  pendingSiteEnter: null,
  lastExploreTime: 0,
  lastHerbValleyTime: 0,
  lastBeastTime: 0,
  stelesUnlocked: { 1: false, 2: false, 3: false, 4: false },
  steleHintsFound: { 1: false, 2: false, 3: false, 4: false },
  puzzlesSolved: { 1: false, 2: false, 3: false, 4: false },
  // 勝負判定（V1.4.1）。README 與 index.html 都寫明兩條勝利條件：
  // 忠良＝破陣（五行真言應驗）；邪教＝破陣前擊殺皇帝。
  // 過去只實作了前者，刺殺皇帝後畫面只印一句「已倒地」就沒事了。
  // gameOver 一旦寫入就不再改寫（先達成者勝），altarBroken 用來區分
  // 「破陣前」與「破陣後」——破陣後才打死皇帝不算邪教勝。
  altarBroken: false,
  gameOver: null,
  lastDamageOutcome: null,
  logs: [],
  toastTimer: null,
  // 場地共享狀態（主持人／全場同步）：護衛連結、陷阱、異獸討伐紀錄。
  // 與玩家自身狀態分開，因為這些是「這個房間」的事，不是「這個人」的事。
  roomMeta: {
    guardLinks: {},
    siteTraps: {},
    deletedTraps: {},
    deletedGuardLinks: {},
    beastHuntLog: []
  },
  debuffTickCounter: 0,
  camera: {
    stream: null,
    rafId: null,
    facingMode: 'environment',
    active: false,
    scanMode: 'game'
  }
}

// 全域唯一狀態物件。所有畫面皆由此渲染，不另存分散狀態。

export const appState = {
  activeView: 'lobbyView',
  roomId: 'KL2026',
  roomExistsRemote: false,
  syncMode: 'local',
  announcement: '',
  totalPlayers: 40,
  playerQrRange: 'all',
  isAdmin: false,
  adminActiveTab: 'roles',
  monitorFilter: 'all',
  cheatScanUnlocked: false,
  bloodMoon: false,
  disguiseMode: true,
  roleCounts: {
    ROLE_EMPEROR: 1,
    ROLE_XUANJIA: 3,
    ROLE_DOCTOR: 2,
    ROLE_DIVINER: 2,
    ROLE_HERBALIST: 2,
    ROLE_SHADOW_GUARD: 2,
    ROLE_MILITIA: 16,
    ROLE_FANGSHI: 1,
    ROLE_ASSASSIN: 3,
    ROLE_MECHANIC: 2,
    ROLE_POISON_LORD: 2,
    ROLE_NIGHTINGALE: 2,
    ROLE_HIDDEN_WOLF: 2
  },
  seatAssignments: {},
  remotePlayers: {},
  lastHandledAdminCmd: null,
  player: null,
  lastExploreTime: 0,
  puzzlesSolved: { 1: false, 2: false, 3: false, 4: false },
  logs: [],
  toastTimer: null,
  camera: {
    stream: null,
    rafId: null,
    facingMode: 'environment',
    active: false,
    scanMode: 'game'
  }
}

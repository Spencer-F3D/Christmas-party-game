import { appState } from './state.js';
import { stopCameraScanner } from './scanner.js';

// 通用 UI：提示條、獨佔視圖切換、單一焦點彈窗。

export function showToast(msg) {
  const el = document.getElementById('toastBanner');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('is-hidden');
  if (appState.toastTimer) clearTimeout(appState.toastTimer);
  appState.toastTimer = setTimeout(() => {
    el.classList.add('is-hidden');
  }, 2500);
}

export function switchExclusiveView(viewId) {
  const allViews = ['lobbyView', 'waitingView', 'gameView', 'printPlayerQrView', 'printSiteQrView'];
  allViews.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('is-hidden', id !== viewId);
  });
  const isPrint = (viewId === 'printPlayerQrView' || viewId === 'printSiteQrView');
  document.getElementById('topHeader').classList.toggle('is-hidden', isPrint);
  appState.activeView = viewId;
  window.scrollTo(0, 0);
}

export function openModal(title, bodyHtml, options = {}) {
  appState.adminModalOpen = Boolean(options?.isAdminConsole);
  document.getElementById('modalTitle').textContent = title;
  document.getElementById('modalBody').innerHTML = bodyHtml;
  document.getElementById('modalBackdrop').classList.remove('is-hidden');
}

export function closeModal() {
  stopCameraScanner();
  appState.adminModalOpen = false;
  appState.scannedTargetNum = null;
  document.getElementById('modalBackdrop').classList.add('is-hidden');
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\x27/g, '&#39;');
}

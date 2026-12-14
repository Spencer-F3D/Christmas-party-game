import { appState } from './state.js';
import { SITE_STATIONS, VALID_QR_TOKENS, ROLES, MAX_PLAYERS } from './data.js';
import { showToast, openModal, closeModal } from './ui.js';
import { decodeByteModeFromMatrix, getTokenPatterns } from './qr.js';
import { checkinPlayer, handleExploreSite, openMerchantModal,
         openPuzzleChallengeModal, openAltarBreakModal,
         triggerSiteTrapIfArmed, openBeastHuntModal } from './game.js';

// 雙軌掃描：原生 BarcodeDetector 優先，否則走純 JS 尋像框透視解碼。

export function stopCameraScanner() {
  appState.camera.active = false;
  appState.camera.torchOn = false;
  if (appState.camera.rafId) {
    cancelAnimationFrame(appState.camera.rafId);
    appState.camera.rafId = null;
  }
  if (appState.camera.stream) {
    appState.camera.stream.getTracks().forEach(track => {
      try { track.stop(); } catch (_) {}
    });
    appState.camera.stream = null;
  }
}

export async function toggleCameraTorch() {
  if (!appState.camera.stream) {
    showToast('⚠️ 請先開啟相機鏡頭');
    return;
  }
  const track = appState.camera.stream.getVideoTracks()[0];
  if (!track || !track.getCapabilities) {
    showToast('⚠️ 此裝置不支援手電筒補光');
    return;
  }
  const caps = track.getCapabilities();
  if (!caps.torch) {
    showToast('⚠️ 當前鏡頭不支援手電筒補光');
    return;
  }
  try {
    appState.camera.torchOn = !appState.camera.torchOn;
    await track.applyConstraints({ advanced: [{ torch: appState.camera.torchOn }] });
    showToast(appState.camera.torchOn ? '🔦 已開啟手電筒補光' : '🔦 已關閉手電筒');
  } catch (_) {
    showToast('⚠️ 無法切換手電筒狀態');
  }
}

/**
 * 模板比對：在候選令牌中挑最像的一個，同時回報「亞軍」的分數。
 *
 * 為什麼需要亞軍：這 62 個令牌的 QR 圖樣彼此極為接近——實測最相近的一對
 * （PLAYER_01 / PLAYER_19，同為 25×25）相似度高達 0.949，也就是說「猜錯人」
 * 的分數幾乎和「猜對人」一樣高。單看絕對門檻（舊值 0.76／0.8）等於只要畫面
 * 不是全黑就配得上，髒污或斜角取樣偏一格就會回報鄰近背號。
 * 因此改為要求「絕對夠高」且「明顯領先第二名」，寧可回 null 讓使用者重掃。
 */
function pickBestToken(sampled, N) {
  const patterns = getTokenPatterns();
  let bestToken = null;
  let bestScore = 0;
  let secondScore = 0;
  for (const pat of patterns) {
    if (pat.N !== N) continue;
    let match = 0;
    for (let k = 0; k < N * N; k++) {
      if (sampled[k] === pat.grid[k]) match++;
    }
    const ratio = match / (N * N);
    if (ratio > bestScore) {
      secondScore = bestScore;
      bestScore = ratio;
      bestToken = pat.token;
    } else if (ratio > secondScore) {
      secondScore = ratio;
    }
  }
  return { token: bestToken, score: bestScore, second: secondScore };
}

// 絕對門檻 0.90（舊 0.76／0.8 太低）＋ 領先亞軍 0.02。0.02 大於單一模組
// 的權重（1/625 ≈ 0.0016）約 12 倍，足以吃掉雜訊抖動，又不會把真實辨識擋掉。
const TEMPLATE_MIN_SCORE = 0.90;
const TEMPLATE_MIN_MARGIN = 0.02;

function findFinderCentersInBinary(bin, size) {
  const candidates = [];
  const checkRatio = (c0, c1, c2, c3, c4) => {
    const total = c0 + c1 + c2 + c3 + c4;
    if (total < 7) return false;
    const unit = total / 7;
    const maxVar = unit * 0.55;
    return Math.abs(c0 - unit) < maxVar &&
           Math.abs(c1 - unit) < maxVar &&
           Math.abs(c2 - 3 * unit) < maxVar * 1.5 &&
           Math.abs(c3 - unit) < maxVar &&
           Math.abs(c4 - unit) < maxVar;
  };

  const verifyVertical = (cx, cy, estUnit) => {
    const rStart = Math.max(0, Math.floor(cy - estUnit * 5));
    const rEnd = Math.min(size - 1, Math.ceil(cy + estUnit * 5));
    const counts = [0, 0, 0, 0, 0];
    let state = 0;
    let centerY = cy;
    for (let y = rStart; y <= rEnd; y++) {
      const val = bin[y * size + cx];
      if (state === 0) {
        if (val === 1) counts[0]++;
        else if (counts[0] > 0) { state = 1; counts[1] = 1; }
      } else if (state === 1) {
        if (val === 0) counts[1]++;
        else { state = 2; counts[2] = 1; }
      } else if (state === 2) {
        if (val === 1) counts[2]++;
        else {
          centerY = y - counts[2] / 2;
          state = 3;
          counts[3] = 1;
        }
      } else if (state === 3) {
        if (val === 0) counts[3]++;
        else { state = 4; counts[4] = 1; }
      } else if (state === 4) {
        if (val === 1) counts[4]++;
        else break;
      }
    }
    if (checkRatio(counts[0], counts[1], counts[2], counts[3], counts[4])) {
      return { x: cx, y: centerY, unit: (counts[0] + counts[1] + counts[2] + counts[3] + counts[4]) / 7 };
    }
    return null;
  };

  for (let y = 4; y < size - 4; y += 2) {
    const counts = [0, 0, 0, 0, 0];
    let state = 0;
    for (let x = 0; x < size; x++) {
      const val = bin[y * size + x];
      if (val === 1) {
        if (state === 1 || state === 3) state++;
        counts[state]++;
      } else {
        if (state === 0 || state === 2) {
          state++;
          counts[state]++;
        } else if (state === 4) {
          if (checkRatio(counts[0], counts[1], counts[2], counts[3], counts[4])) {
            const total = counts[0] + counts[1] + counts[2] + counts[3] + counts[4];
            const cx = Math.round(x - counts[4] - counts[3] - counts[2] / 2);
            const vHit = verifyVertical(cx, y, total / 7);
            if (vHit) {
              const existing = candidates.find(pt => Math.hypot(pt.x - vHit.x, pt.y - vHit.y) < vHit.unit * 2.5);
              if (existing) {
                existing.x = (existing.x + vHit.x) / 2;
                existing.y = (existing.y + vHit.y) / 2;
                existing.unit = (existing.unit + vHit.unit) / 2;
                existing.hits++;
              } else {
                candidates.push({ x: vHit.x, y: vHit.y, unit: vHit.unit, hits: 1 });
              }
            }
          }
          counts[0] = counts[2];
          counts[1] = counts[3];
          counts[2] = counts[4];
          counts[3] = 1;
          counts[4] = 0;
          state = 3;
        } else {
          counts[state]++;
        }
      }
    }
  }
  return candidates.sort((a, b) => b.hits - a.hits);
}

function decodeOpticalMatrixFromCanvas(ctx, size, statusCallback = null) {
  const imgData = ctx.getImageData(0, 0, size, size).data;
  const gray = new Uint8Array(size * size);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    gray[i] = (imgData[p] * 77 + imgData[p + 1] * 150 + imgData[p + 2] * 29) >> 8;
  }

  // Adaptive local thresholding using integral image (block size 32)
  const integral = new Uint32Array((size + 1) * (size + 1));
  for (let y = 0; y < size; y++) {
    let rowSum = 0;
    for (let x = 0; x < size; x++) {
      rowSum += gray[y * size + x];
      integral[(y + 1) * (size + 1) + (x + 1)] = integral[y * (size + 1) + (x + 1)] + rowSum;
    }
  }

  const bin = new Uint8Array(size * size);
  const halfBlock = 16;
  for (let y = 0; y < size; y++) {
    const y1 = Math.max(0, y - halfBlock);
    const y2 = Math.min(size - 1, y + halfBlock);
    for (let x = 0; x < size; x++) {
      const x1 = Math.max(0, x - halfBlock);
      const x2 = Math.min(size - 1, x + halfBlock);
      const area = (x2 - x1 + 1) * (y2 - y1 + 1);
      const sum = integral[(y2 + 1) * (size + 1) + (x2 + 1)]
                - integral[y1 * (size + 1) + (x2 + 1)]
                - integral[(y2 + 1) * (size + 1) + x1]
                + integral[y1 * (size + 1) + x1];
      const mean = sum / area;
      bin[y * size + x] = gray[y * size + x] < (mean * 0.88) ? 1 : 0;
    }
  }

  const centers = findFinderCentersInBinary(bin, size);
  if (centers.length >= 3) {
    if (statusCallback) statusCallback('🎯 已鎖定 QR 定位尋像框，正在解析編碼...');
    const top3 = centers.slice(0, 3);
    // Identify Top-Left (largest angle / opposite to hypotenuse)
    let d01 = Math.hypot(top3[0].x - top3[1].x, top3[0].y - top3[1].y);
    let d12 = Math.hypot(top3[1].x - top3[2].x, top3[1].y - top3[2].y);
    let d02 = Math.hypot(top3[0].x - top3[2].x, top3[0].y - top3[2].y);
    let tl, pA, pB;
    if (d12 >= d01 && d12 >= d02) { tl = top3[0]; pA = top3[1]; pB = top3[2]; }
    else if (d02 >= d01 && d02 >= d12) { tl = top3[1]; pA = top3[0]; pB = top3[2]; }
    else { tl = top3[2]; pA = top3[0]; pB = top3[1]; }

    // Cross product determines Top-Right vs Bottom-Left
    const cross = (pA.x - tl.x) * (pB.y - tl.y) - (pA.y - tl.y) * (pB.x - tl.x);
    const tr = cross > 0 ? pA : pB;
    const bl = cross > 0 ? pB : pA;

    const avgUnit = (tl.unit + tr.unit + bl.unit) / 3;
    const distSpan = (Math.hypot(tr.x - tl.x, tr.y - tl.y) + Math.hypot(bl.x - tl.x, bl.y - tl.y)) / 2;
    const estModules = Math.round(distSpan / avgUnit) + 7;
    const N = Math.abs(estModules - 29) < Math.abs(estModules - 25) ? 29 : 25;
    const span = N - 7; // 18 for V2, 22 for V3

    const ux = (tr.x - tl.x) / span;
    const uy = (tr.y - tl.y) / span;
    const vx = (bl.x - tl.x) / span;
    const vy = (bl.y - tl.y) / span;

    const sampled = new Uint8Array(N * N);
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const px = Math.round(tl.x + (c - 3) * ux + (r - 3) * vx);
        const py = Math.round(tl.y + (c - 3) * uy + (r - 3) * vy);
        if (px >= 0 && px < size && py >= 0 && py < size) {
          sampled[r * N + c] = bin[py * size + px];
        }
      }
    }

    // Direct ISO Byte Mode decoding
    const directText = decodeByteModeFromMatrix(sampled, N);
    if (directText && VALID_QR_TOKENS.includes(directText)) {
      return directText;
    }

    // Template correlation fallback for high-noise frames
    const best = pickBestToken(sampled, N);
    if (best.token && best.score >= TEMPLATE_MIN_SCORE
        && best.score - best.second >= TEMPLATE_MIN_MARGIN) return best.token;
  }

  // Bounding box fallback when finder patterns are partially blurred
  const windows = [
    [Math.floor(size * 0.12), Math.floor(size * 0.12), Math.floor(size * 0.76), Math.floor(size * 0.76)],
    [Math.floor(size * 0.22), Math.floor(size * 0.22), Math.floor(size * 0.56), Math.floor(size * 0.56)]
  ];
  for (const [wx, wy, ww, wh] of windows) {
    let top = wy + wh, bottom = wy, left = wx + ww, right = wx, darkCount = 0;
    for (let y = wy; y < wy + wh; y++) {
      for (let x = wx; x < wx + ww; x++) {
        if (bin[y * size + x] === 1) {
          darkCount++;
          if (y < top) top = y;
          if (y > bottom) bottom = y;
          if (x < left) left = x;
          if (x > right) right = x;
        }
      }
    }
    const boxW = right - left + 1;
    const boxH = bottom - top + 1;
    if (boxW < 45 || boxH < 45 || Math.abs(boxW - boxH) > Math.max(boxW, boxH) * 0.28) continue;
    if (darkCount < boxW * boxH * 0.2 || darkCount > boxW * boxH * 0.8) continue;

    for (const N of [25, 29]) {
      const sampled = new Uint8Array(N * N);
      for (let r = 0; r < N; r++) {
        const sy = Math.min(size - 1, Math.floor(top + ((r + 0.5) / N) * boxH));
        for (let c = 0; c < N; c++) {
          const sx = Math.min(size - 1, Math.floor(left + ((c + 0.5) / N) * boxW));
          sampled[r * N + c] = bin[sy * size + sx];
        }
      }
      if (!sampled[3 * N + 3] || !sampled[3 * N + (N - 4)] || !sampled[(N - 4) * N + 3]) continue;
      const decoded = decodeByteModeFromMatrix(sampled, N);
      if (decoded && VALID_QR_TOKENS.includes(decoded)) return decoded;
      const best = pickBestToken(sampled, N);
      if (best.token && best.score >= TEMPLATE_MIN_SCORE
          && best.score - best.second >= TEMPLATE_MIN_MARGIN) return best.token;
    }
  }
  return null;
}

export async function decodeQrFromImageFile(file, scanMode = 'game') {
  const statusEl = document.getElementById('qrCameraStatus');
  if (!file) return;
  if (statusEl) statusEl.textContent = '🖼️ 正在解析選取的 QR 碼相片...';

  try {
    const imgUrl = URL.createObjectURL(file);
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = imgUrl;
    });

    const canvas = document.createElement('canvas');
    const targetSize = 480;
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, targetSize, targetSize);
    URL.revokeObjectURL(imgUrl);

    let detected = null;
    if ('BarcodeDetector' in window) {
      try {
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        const res = await detector.detect(canvas);
        if (res && res.length > 0 && res[0].rawValue) {
          detected = res[0].rawValue.trim();
        }
      } catch (_) {}
    }

    if (!detected) {
      detected = decodeOpticalMatrixFromCanvas(ctx, targetSize, (msg) => {
        if (statusEl) statusEl.textContent = msg;
      });
    }

    if (detected) {
      if (statusEl) statusEl.textContent = `✅ 相片辨識成功：${detected}`;
      stopCameraScanner();
      handleScannedCode(detected, scanMode);
    } else if (statusEl) {
      statusEl.textContent = '⚠️ 相片中未辨識到有效 QR 碼，請對準方框重拍或使用下方手動輸入';
    }
  } catch (_) {
    if (statusEl) statusEl.textContent = '⚠️ 無法讀取圖片檔案，請改用下方手動輸入代碼';
  }
}

export async function startCameraScanner(scanMode = 'game') {
  stopCameraScanner();
  appState.camera.scanMode = scanMode;

  const videoEl = document.getElementById('qrCameraVideo');
  const statusEl = document.getElementById('qrCameraStatus');
  if (!videoEl || !statusEl) return;

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    statusEl.textContent = '⚠️ 此環境不支援即時鏡頭，請使用「📸 拍照 / 選取相片掃碼」或下方手動輸入';
    return;
  }

  try {
    statusEl.textContent = '正在啟動後置鏡頭...';
    // getUserMedia 可能永遠不 resolve（權限彈窗被系統吞掉、相機被其他 App 佔用、
    // iOS 設定拒絕等）。沒有逾時保護的話，使用者會停在「正在啟動…」卡死。
    // 8 秒內拿不到串流就視為失敗，轉入拍照／手動輸入的 fallback 路徑。
    const withTimeout = (promise, ms = 8000) => Promise.race([
      promise,
      new Promise((_, rej) => setTimeout(() => rej(new Error('CAMERA_TIMEOUT')), ms))
    ]);
    let stream = null;
    // L3: 逾時是靠 Promise.race 輸掉，但輸掉後原本的 getUserMedia promise 仍會在稍後
    // resolve（例如使用者這時才點了允許），那個沒人持有的 stream 就成了洩漏——
    // 相機指示燈會一直亮著。做法：race 前先在原 promise 上掛 then，
    // resolve 時檢查 raceLost flag：已逾時就直接把 tracks 停掉，未逾時才正式使用。
    let raceLost = false;
    const claimStream = (promise) => {
      promise.then(s => {
        if (raceLost) {
          s.getTracks().forEach(t => t.stop());
        } else {
          stream = s;
        }
      }).catch(() => {});
      return withTimeout(promise);
    };
    try {
      await claimStream(navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: appState.camera.facingMode },
          width: { ideal: 1280 },
          height: { ideal: 720 }
        },
        audio: false
      }));
    } catch (_) {
      // 第一次逾時／失敗就認定 race 已輸：之後晚到的首選串流一律直接停掉。
      raceLost = true;
      // fallback 不能再走 claimStream——它會在同樣的 raceLost 旗標下把
      // fallback 串流也停掉（審查發現：raceLost 只該管第一次的晚到串流）。
      // fallback 直接 await：它 resolve 後串流就是要用的那一個。
      stream = await withTimeout(navigator.mediaDevices.getUserMedia({ video: true, audio: false }));
    }

    appState.camera.stream = stream;
    appState.camera.active = true;
    videoEl.srcObject = stream;
    await videoEl.play();

    let detector = null;
    if ('BarcodeDetector' in window) {
      try {
        detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      } catch (_) {
        detector = null;
      }
    }

    const baseStatusMsg = detector
      ? '📷 鏡頭對準中（雙軌硬體加速 + 光學矩陣掃描），請將 QR 碼置於框內'
      : '📷 鏡頭對準中（純 JS ISO 標準光學矩陣掃描），請將 QR 碼置於框內';
    statusEl.textContent = baseStatusMsg;

    const offCanvas = document.createElement('canvas');
    const scanSize = 320;
    offCanvas.width = scanSize;
    offCanvas.height = scanSize;
    const offCtx = offCanvas.getContext('2d', { willReadFrequently: true });
    let lastFrameCheck = 0;

    const scanLoop = async (ts) => {
      if (!appState.camera.active) return;

      if (ts - lastFrameCheck >= 140 && videoEl.readyState >= 2) {
        lastFrameCheck = ts;
        let detectedText = null;

        if (detector) {
          try {
            const barcodes = await detector.detect(videoEl);
            if (barcodes && barcodes.length > 0 && barcodes[0].rawValue) {
              detectedText = barcodes[0].rawValue.trim();
            }
          } catch (_) {}
        }

        if (!detectedText && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
          const vw = videoEl.videoWidth;
          const vh = videoEl.videoHeight;
          const crop = Math.floor(Math.min(vw, vh) * 0.78);
          const sx = Math.floor((vw - crop) / 2);
          const sy = Math.floor((vh - crop) / 2);
          offCtx.drawImage(videoEl, sx, sy, crop, crop, 0, 0, scanSize, scanSize);
          detectedText = decodeOpticalMatrixFromCanvas(offCtx, scanSize, (msg) => {
            if (statusEl && appState.camera.active) statusEl.textContent = msg;
          });
        }

        if (detectedText) {
          if (statusEl) statusEl.textContent = `✅ 已成功辨識：${detectedText}`;
          stopCameraScanner();
          handleScannedCode(detectedText, appState.camera.scanMode);
          return;
        }
      }

      appState.camera.rafId = requestAnimationFrame(scanLoop);
    };

    appState.camera.rafId = requestAnimationFrame(scanLoop);
  } catch (err) {
    const reason = err && err.message === 'CAMERA_TIMEOUT'
      ? '相機啟動逾時（權限未回應或相機被占用）'
      : '鏡頭受環境權限限制未啟動';
    statusEl.textContent = `⚠️ ${reason}，請點擊「📸 拍照 / 選取相片掃碼」或下方手動輸入`;
  }
}


/** 依本場人數動態判定合法背號：6～40 人都能玩，不必改程式。 */
function playerSeatNumber(code) {
  const m = /^PLAYER_(\d{1,2})$/.exec(code || '');
  if (!m) return null;
  const n = parseInt(m[1], 10);
  const max = appState.totalPlayers || MAX_PLAYERS;
  if (!Number.isInteger(n) || n < 1 || n > max) return null;
  return n;
}

export function openScannerModal(scanMode = 'game') {
  const cheatHtml = appState.cheatScanUnlocked
    ? `
      <div style="margin-top:12px; padding-top:10px; border-top:1px dashed var(--border-gold);">
        <div style="font-size:0.78rem; color:#fca5a5; font-weight:700; margin-bottom:6px;">⚡ 實景快捷掃碼面板（已解鎖）</div>
        <div style="display:flex; flex-wrap:wrap; gap:6px;">
          ${SITE_STATIONS.map(s => `<button type="button" class="btn btn-dark btn-sm" data-action="simulate-scan" data-code="${s.code}" data-scan-mode="${scanMode}">${s.name}</button>`).join('')}
          <button type="button" class="btn btn-good btn-sm" data-action="simulate-scan" data-code="PLAYER_02" data-scan-mode="${scanMode}">掃描 #02 玩家</button>
        </div>
      </div>
    `
    : `
      <div style="margin-top:12px; padding-top:10px; border-top:1px dashed rgba(212,175,55,0.2);">
        <div style="display:flex; gap:6px;">
          <input type="password" id="cheatScanPwdInput" placeholder="請輸入測試解鎖密碼" style="padding:7px 10px; font-size:0.82rem;" />
          <button type="button" class="btn btn-dark btn-sm" data-action="unlock-cheat-scan" data-scan-mode="${scanMode}">解鎖測試</button>
        </div>
      </div>
    `;

  openModal('📷 掃描現場 QR Code / 輸入代碼', `
    <div class="camera-viewport">
      <video id="qrCameraVideo" playsinline muted autoplay></video>
      <div class="camera-reticle">
        <div class="camera-scanline"></div>
      </div>
    </div>
    <div id="qrCameraStatus" class="camera-status-bar">準備啟動鏡頭...</div>

    <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:6px; margin-bottom:12px;">
      <button type="button" class="btn btn-dark btn-sm" data-action="switch-camera-lens" data-scan-mode="${scanMode}">
        🔄 切換鏡頭
      </button>
      <button type="button" class="btn btn-dark btn-sm" data-action="toggle-camera-torch">
        🔦 補光燈
      </button>
      <label class="btn btn-good btn-sm" style="margin:0; cursor:pointer;">
        📸 拍照/選圖
        <input type="file" id="qrImageFileInput" accept="image/*" capture="environment" style="display:none;" />
      </label>
    </div>

    <p style="font-size:0.8rem; color:var(--text-muted); margin-bottom:6px;">
      亦可手動輸入場地代碼（如 <code>KUNLUN_EXPLORE</code>、<code>KUNLUN_MERCHANT</code>、<code>KUNLUN_PUZZLE_1</code>～<code>4</code>、<code>KUNLUN_ALTAR</code>）或玩家背號（<code>PLAYER_01</code>～<code>40</code>）：
    </p>
    <div style="display:flex; gap:8px; margin:8px 0;">
      <input type="text" id="manualCodeInput" placeholder="請輸入現場代碼或背號" style="text-transform:uppercase;" />
      <button type="button" class="btn btn-gold" data-action="submit-manual-scan" data-scan-mode="${scanMode}">確認</button>
    </div>
    ${cheatHtml}
  `);

  const fileInput = document.getElementById('qrImageFileInput');
  if (fileInput) {
    fileInput.addEventListener('change', (ev) => {
      const file = ev.target.files && ev.target.files[0];
      if (file) decodeQrFromImageFile(file, scanMode);
    });
  }

  setTimeout(() => startCameraScanner(scanMode), 50);
}

// L5: 改成 async，讓陷阱流程可以先 await 完再開站點彈窗；呼叫端（掃碼事件）本來就不依賴同步回傳值。
export async function handleScannedCode(rawCode, scanMode = 'game') {
  stopCameraScanner();
  const code = (rawCode || '').trim().toUpperCase();
  if (!code) {
    showToast('⚠️ 請輸入或掃描有效代碼');
    return;
  }

  if (scanMode === 'checkin') {
    const seatNum = playerSeatNumber(code);
    if (seatNum) {
      closeModal();
      checkinPlayer(`PLAYER_${String(seatNum).padStart(2, '0')}`);
    } else {
      openModal('⚠️ 報到無效', `<p>報到請掃描本場有效的玩家背號 QR 碼（<code>PLAYER_01</code> ～ <code>PLAYER_${String(appState.totalPlayers || MAX_PLAYERS).padStart(2, '0')}</code>）。</p>`);
    }
    return;
  }

  // 場地站點：先判定是否踩到千機魔匠的陷阱，再走原本的站點流程。
  const station = SITE_STATIONS.find(st => st.code === code);
  if (station) {
    appState.scannedSiteCode = code;
    // L5: triggerSiteTrapIfArmed 是 async（內部 await applyDamage 後才開陷阱彈窗），
    // 之前沒 await，站點彈窗（探索／行商／考題等）會立刻蓋掉還沒彈出來的陷阱彈窗，
    // 玩家根本不知道自己踩了陷阱。等陷阱流程（含傷害結算與彈窗）走完再開站點彈窗。
    const trapped = await triggerSiteTrapIfArmed(code, station.name);
    // H5 補丁（review-high #3）：trapped=true 時 trap 流程已開出陷阱傷害彈窗，
    // 若不 return 會落到下面 L595 的站點分支，openModal 是單一容器、後開蓋前開，
    // 陷阱彈窗會被站點彈窗立刻覆蓋（L5 修復目標半失效）——踩中陷阱就終止。
    if (trapped) return;
    // H5 修復：全站沒有任何入口會生成 data-action="plant-trap"，千機魔匠的
    // 【天羅地網】根本埋不出去（main.js 的 plant-trap 分支是死代碼）。在此補上
    // 入口：千機魔匠掃到站點碼時先開「埋設陷阱」確認彈窗，按下後走 plant-trap
    // 分支呼叫 plantTrapAtSite（冷卻 90s 已在該函數內處理）。每站點同時只允許
    // 一個陷阱（siteTraps 以站點碼為 key、單陷阱結構，被觸發即清除），已有陷阱
    // 時不顯示入口，避免覆蓋他人預埋的機關。
    if (appState.player && appState.player.roleId === 'ROLE_TRAPSMITH'
        && !appState.roomMeta?.siteTraps?.[code]) {
      // H5 補丁（review-high #2）：千機魔匠同時是正常玩家，掃站點也可能要
      // 探索／行商／破陣。埋設彈窗提供「不埋設，直接進入站點」按鈕，
      // 按下後走該站點原本的入口函數，而不是被 early return 擋死。
      const enterDirect = () => {
        switch (code) {
          case 'KUNLUN_EXPLORE': return handleExploreSite();
          case 'KUNLUN_MERCHANT': return openMerchantModal();
          case 'KUNLUN_BEAST': return openBeastHuntModal();
          case 'KUNLUN_ALTAR': return openAltarBreakModal();
          default: {
            const pz = /^KUNLUN_PUZZLE_([1-4])$/.exec(code);
            if (pz) return openPuzzleChallengeModal(parseInt(pz[1], 10));
            closeModal();
          }
        }
      };
      // 按鈕接線：openModal 的按鈕由 main.js 的全域 click 委派派發，
      // 閉包無法直接放進 data-action，因此掛在 appState 上由 enter-site-direct 分支取用。
      appState.pendingSiteEnter = enterDirect;
      openModal('⚙️ 千機魔匠・埋設機關', `
        <p>你已抵達 <strong>${station.name}</strong>。要在此站點埋設【天羅地網】機關陷阱嗎？</p>
        <p style="font-size:0.8rem; color:var(--text-muted);">埋設後進入 90 秒冷卻；非逆黨玩家掃描此站點將觸發並承受 2 點傷害，觸發一次後陷阱即失效。每個站點同時只能存在一個陷阱。</p>
        <div style="display:flex; flex-direction:column; gap:8px; margin-top:10px;">
          <button type="button" class="btn btn-gold" data-action="plant-trap" data-site="${code}">
            ⚙️ 在 ${station.name} 埋設陷阱
          </button>
          <button type="button" class="btn btn-dark" data-action="enter-site-direct">🚪 不埋設，直接進入站點</button>
          <button type="button" class="btn btn-dark" data-action="close-modal">取消</button>
        </div>
      `);
      return;
    }
  }

  if (code === 'KUNLUN_EXPLORE') return handleExploreSite();
  if (code === 'KUNLUN_MERCHANT') return openMerchantModal();
  if (code === 'KUNLUN_BEAST') return openBeastHuntModal();
  if (code === 'KUNLUN_PUZZLE_1') return openPuzzleChallengeModal(1);
  if (code === 'KUNLUN_PUZZLE_2') return openPuzzleChallengeModal(2);
  if (code === 'KUNLUN_PUZZLE_3') return openPuzzleChallengeModal(3);
  if (code === 'KUNLUN_PUZZLE_4') return openPuzzleChallengeModal(4);
  if (code === 'KUNLUN_ALTAR') return openAltarBreakModal();

  const targetNumRaw = playerSeatNumber(code);
  if (targetNumRaw) {
    const targetNum = String(targetNumRaw).padStart(2, '0');
    appState.scannedTargetNum = targetNumRaw;
    const myRole = ROLES[appState.player.roleId];
    openModal(`🎯 鎖定目標：#${targetNum} 號玩家`, `
      <p style="font-size:0.86rem;">你已掃描 <strong>#${targetNum} 號玩家（${code}）</strong>，請選擇互動方式：</p>
      <div style="display:flex; flex-direction:column; gap:8px; margin-top:10px;">
        <button type="button" class="btn btn-gold" data-action="use-skill-on-target" data-target="${code}">
          ⚡ 施展職業技能【${myRole.skillName}】
        </button>
        <button type="button" class="btn btn-dark" data-action="gift-gold-target" data-target="${code}">
          💰 贈與 #${targetNum} 號玩家 20 G 銀兩
        </button>
      </div>
      <p style="font-size:0.78rem; color:var(--text-muted); margin-top:10px;">
        已鎖定目標 #${targetNum}，之後在技能面板直接按「施展」即可套用這個背號。
      </p>
    `);
    return;
  }

  openModal('❓ 未知代碼', `<p>無法識別的迷陣代碼：<code>${code}</code></p>`);
}

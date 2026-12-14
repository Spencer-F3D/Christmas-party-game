import { VALID_QR_TOKENS } from './data.js';

// 自製 ISO/IEC 18004 QR 編碼器（V2-L / V3-L）與位元組模式解碼器。

const QR_GF_EXP = new Uint8Array(512);

const QR_GF_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    QR_GF_EXP[i] = x;
    QR_GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) QR_GF_EXP[i] = QR_GF_EXP[i - 255];
})();

function qrGfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return QR_GF_EXP[QR_GF_LOG[a] + QR_GF_LOG[b]];
}

function qrComputeRs(dataBytes, ecLen) {
  let poly = [1];
  for (let i = 0; i < ecLen; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = QR_GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= qrGfMul(poly[j], factor);
    }
    poly = next;
  }
  const res = new Uint8Array(ecLen);
  for (let i = 0; i < dataBytes.length; i++) {
    const coef = dataBytes[i] ^ res[0];
    for (let j = 0; j < ecLen - 1; j++) res[j] = res[j + 1];
    res[ecLen - 1] = 0;
    if (coef !== 0) {
      for (let j = 0; j < ecLen; j++) {
        res[j] ^= qrGfMul(poly[j + 1], coef);
      }
    }
  }
  return res;
}

const _qrCache = new Map();

// 令牌圖樣快取（getTokenPatterns 首次呼叫時才建）。
let _cachedTokenPatterns = null;

export function buildStandardQrMatrix(text) {
  if (_qrCache.has(text)) return _qrCache.get(text);

  const rawBytes = Array.from(new TextEncoder().encode(text));
  // Version 2-L: 34 data codewords (max 32 byte payload), Version 3-L: 55 data codewords (max 53 byte payload)
  const useV3 = rawBytes.length > 32;
  const version = useV3 ? 3 : 2;
  const size = 17 + version * 4; // V2 -> 25, V3 -> 29
  const dataCap = useV3 ? 55 : 34;
  const ecLen = useV3 ? 15 : 10;

  const bytes = rawBytes.slice(0, dataCap - 2);
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };

  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);
  pushBits(0, Math.min(4, dataCap * 8 - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);

  const dataBytes = new Uint8Array(dataCap);
  for (let i = 0; i < bits.length / 8; i++) {
    let v = 0;
    for (let b = 0; b < 8; b++) v = (v << 1) | bits[i * 8 + b];
    dataBytes[i] = v;
  }
  const pads = [0xec, 0x11];
  for (let i = bits.length / 8, p = 0; i < dataCap; i++, p ^= 1) {
    dataBytes[i] = pads[p];
  }

  const ecBytes = qrComputeRs(dataBytes, ecLen);
  const allCodewords = new Uint8Array(dataCap + ecLen);
  allCodewords.set(dataBytes, 0);
  allCodewords.set(ecBytes, dataCap);

  const grid = new Uint8Array(size * size);
  const isFunc = new Uint8Array(size * size);

  const setMod = (r, c, val, func = true) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      grid[r * size + c] = val ? 1 : 0;
      if (func) isFunc[r * size + c] = 1;
    }
  };

  // Finder Patterns (7x7) + 1-module white Separator
  const drawFinder = (r0, c0) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const in7 = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const dark = in7 && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        setMod(r0 + r, c0 + c, dark, true);
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Alignment Pattern (5x5): V2 at (18,18), V3 at (22,22)
  const alignCenter = size - 7;
  for (let r = -2; r <= 2; r++) {
    for (let c = -2; c <= 2; c++) {
      const dark = Math.abs(r) === 2 || Math.abs(c) === 2 || (r === 0 && c === 0);
      setMod(alignCenter + r, alignCenter + c, dark, true);
    }
  }

  // Timing Patterns (row 6 and col 6)
  for (let i = 8; i < size - 8; i++) {
    setMod(6, i, i % 2 === 0, true);
    setMod(i, 6, i % 2 === 0, true);
  }

  // Reserve Format Info & Dark Module (4*version + 9, 8)
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setMod(8, i, 0, true);
      setMod(i, 8, 0, true);
    }
  }
  for (let i = 0; i < 8; i++) {
    setMod(8, size - 1 - i, 0, true);
    if (i < 7) setMod(size - 1 - i, 8, 0, true);
  }
  setMod(4 * version + 9, 8, 1, true);

  // Standard Zig-Zag Data Placement + Mask Pattern 0: (r + c) % 2 === 0
  let bitPtr = 0;
  const totalBits = allCodewords.length * 8;
  let up = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      const r = up ? (size - 1 - vert) : vert;
      for (let dx = 0; dx < 2; dx++) {
        const c = right - dx;
        if (isFunc[r * size + c]) continue;
        let bit = 0;
        if (bitPtr < totalBits) {
          const byteVal = allCodewords[bitPtr >> 3];
          bit = (byteVal >>> (7 - (bitPtr & 7))) & 1;
          bitPtr++;
        }
        const masked = ((r + c) % 2 === 0) ? (bit ^ 1) : bit;
        grid[r * size + c] = masked;
      }
    }
    up = !up;
  }

  // Format info for ECC Level L (01) + Mask 0 (000) -> 15-bit BCH: 0x77c4 (111011111000100)
  const fmt = 0x77c4;
  for (let i = 0; i < 6; i++) setMod(8, i, (fmt >>> (14 - i)) & 1, true);
  setMod(8, 7, (fmt >>> 8) & 1, true);
  setMod(8, 8, (fmt >>> 7) & 1, true);
  setMod(7, 8, (fmt >>> 6) & 1, true);
  for (let i = 0; i < 6; i++) setMod(5 - i, 8, (fmt >>> (5 - i)) & 1, true);

  for (let i = 0; i < 8; i++) setMod(8, size - 1 - i, (fmt >>> i) & 1, true);
  for (let i = 0; i < 7; i++) setMod(size - 7 + i, 8, (fmt >>> (14 - i)) & 1, true);

  const result = { N: size, version, grid, isFunc };
  _qrCache.set(text, result);
  return result;
}

export function renderQrSvg(text, sizePx = 136) {
  const { N, grid } = buildStandardQrMatrix(text);
  const q = 4; // Standard 4-module Quiet Zone
  const fullN = N + q * 2;
  let rects = '';
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      if (grid[r * N + c] === 1) {
        rects += `<rect x="${c + q}" y="${r + q}" width="1" height="1" fill="#000000"/>`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${sizePx}" height="${sizePx}" viewBox="0 0 ${fullN} ${fullN}" shape-rendering="crispEdges"><rect width="${fullN}" height="${fullN}" fill="#ffffff"/>${rects}</svg>`;
}

export function decodeByteModeFromMatrix(grid, N) {
  const version = (N - 17) / 4;
  if (version !== 2 && version !== 3) return null;

  // Read 15-bit format info around top-left finder
  const fmtCoords = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]
  ];
  let fmtRead = 0;
  for (const [r, c] of fmtCoords) {
    fmtRead = (fmtRead << 1) | (grid[r * N + c] & 1);
  }
  const unmaskedFmt = fmtRead ^ 0x5412;
  const maskId = (unmaskedFmt >>> 10) & 0x07;

  const isFunc = new Uint8Array(N * N);
  for (let r = 0; r <= 8; r++) {
    for (let c = 0; c <= 8; c++) isFunc[r * N + c] = 1;
  }
  for (let r = 0; r <= 8; r++) {
    for (let c = N - 8; c < N; c++) isFunc[r * N + c] = 1;
  }
  for (let r = N - 8; r < N; r++) {
    for (let c = 0; c <= 8; c++) isFunc[r * N + c] = 1;
  }
  for (let i = 0; i < N; i++) {
    isFunc[6 * N + i] = 1;
    isFunc[i * N + 6] = 1;
  }
  const ac = N - 7;
  for (let r = ac - 2; r <= ac + 2; r++) {
    for (let c = ac - 2; c <= ac + 2; c++) isFunc[r * N + c] = 1;
  }

  const maskCond = (r, c) => {
    switch (maskId) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2 + (r * c) % 3) === 0;
      case 6: return (((r * c) % 2 + (r * c) % 3) % 2) === 0;
      case 7: return (((r + c) % 2 + (r * c) % 3) % 2) === 0;
      default: return (r + c) % 2 === 0;
    }
  };

  const bits = [];
  let up = true;
  for (let right = N - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < N; vert++) {
      const r = up ? (N - 1 - vert) : vert;
      for (let dx = 0; dx < 2; dx++) {
        const c = right - dx;
        if (isFunc[r * N + c]) continue;
        const rawBit = grid[r * N + c] & 1;
        bits.push(maskCond(r, c) ? (rawBit ^ 1) : rawBit);
      }
    }
    up = !up;
  }

  if (bits.length < 16) return null;
  const readBits = (offset, len) => {
    let v = 0;
    for (let i = 0; i < len; i++) v = (v << 1) | (bits[offset + i] || 0);
    return v;
  };
  const mode = readBits(0, 4);
  if (mode !== 0b0100) return null;
  const charLen = readBits(4, 8);
  // 長度上限必須跟編碼器一致：buildStandardQrMatrix 在 V3-L 最多寫入 53 位元組
  // （dataCap 55 − 模式 4bit − 長度 8bit），但解碼器過去硬性拒收 >50 與空字串，
  // 於是 51～53 位元組的碼「可編不可解」。這裡放寬到 53，空字串則只解出空值
  // 交給呼叫端以 VALID_QR_TOKENS 過濾（不再在解碼層丟棄合法資料）。
  if (charLen < 0 || charLen > 53 || 12 + charLen * 8 > bits.length) return null;
  const outBytes = new Uint8Array(charLen);
  for (let i = 0; i < charLen; i++) {
    outBytes[i] = readBits(12 + i * 8, 8);
  }
  try {
    return new TextDecoder().decode(outBytes).trim();
  } catch (_) {
    return null;
  }
}

export function getTokenPatterns() {
  if (_cachedTokenPatterns) return _cachedTokenPatterns;
  _cachedTokenPatterns = VALID_QR_TOKENS.map(token => {
    const mat = buildStandardQrMatrix(token);
    return { token, N: mat.N, grid: mat.grid };
  });
  return _cachedTokenPatterns;
}

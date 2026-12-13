#!/usr/bin/env python3
"""Generate PNGs of every QR token using the game's own encoder (via node),
so an independent decoder (OpenCV) can verify them.

This is the check the original file never had: the hand-rolled encoder is
only self-consistent with the hand-rolled decoder, so a bug could survive.
"""
import json
import subprocess
import sys
from pathlib import Path

root = Path(sys.argv[1])
outdir = Path(sys.argv[2])
outdir.mkdir(parents=True, exist_ok=True)

# Tokens the game must be able to print.
tokens = ["KUNLUN_EXPLORE", "KUNLUN_MERCHANT", "KUNLUN_BEAST", "KUNLUN_ALTAR",
          "KUNLUN_PUZZLE_1", "KUNLUN_PUZZLE_2", "KUNLUN_PUZZLE_3", "KUNLUN_PUZZLE_4",
          "PLAYER_01", "PLAYER_07", "PLAYER_40", "ROLE_EMPEROR", "ROLE_HIDDEN_WOLF"]

script = r"""
import { buildStandardQrMatrix } from '%s';
const tokens = %s;
const out = {};
for (const t of tokens) {
  const m = buildStandardQrMatrix(t);
  out[t] = { N: m.N, version: m.version, grid: Array.from(m.grid) };
}
console.log(JSON.stringify(out));
""" % ((root / "src" / "qr.js").resolve().as_uri(), json.dumps(tokens))

res = subprocess.run(["node", "--input-type=module", "-e", script],
                     capture_output=True, text=True)
if res.returncode != 0:
    print("NODE STDERR:", res.stderr[:3000])
    sys.exit(1)

data = json.loads(res.stdout)
try:
    import cv2
    import numpy as np
except ImportError:
    print("opencv missing")
    sys.exit(1)

det = cv2.QRCodeDetector()
ok = fail = 0
for token, m in data.items():
    N, grid = m["N"], m["grid"]
    scale, quiet = 8, 4
    size = (N + quiet * 2) * scale
    img = np.full((size, size), 255, dtype=np.uint8)
    for r in range(N):
        for c in range(N):
            if grid[r * N + c]:
                y, x = (r + quiet) * scale, (c + quiet) * scale
                img[y:y + scale, x:x + scale] = 0
    val, pts, _ = det.detectAndDecode(img)
    status = "OK  " if val == token else "FAIL"
    if val == token:
        ok += 1
    else:
        fail += 1
    print(f"{status} v{m['version']} {N}x{N}  expect={token!r:20} got={val!r}")
    cv2.imwrite(str(outdir / f"{token}.png"), img)

print(f"\n{ok} ok / {fail} failed")
sys.exit(0 if fail == 0 else 2)

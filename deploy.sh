#!/usr/bin/env bash
# -*- coding: utf-8 -*-
# 一鍵部署上線：本地檢查 → commit → push → 等 GitHub Pages 部署完成 → 驗證線上版
#
#     ./deploy.sh                # 互動詢問 commit 訊息
#     ./deploy.sh "訊息"         # 直接帶 commit 訊息
#     ./deploy.sh --tag V1.3.0 "訊息"   # 同時打 tag（發新版本時用）
#     ./deploy.sh --skip-checks "訊息"  # 跳過本地檢查（不建議）
#
# 部署成功後網站：https://spencer-f3d.github.io/Christmas-party-game/

set -euo pipefail

REPO_OWNER="Spencer-F3D"
REPO_NAME="Christmas-party-game"
SITE_URL="https://${REPO_OWNER}.github.io/${REPO_NAME}/"
VERSION_FILE="APP/src/version.js"

# ── 顏色 ──────────────────────────────────────────────
G='\033[0;32m'; Y='\033[1;33m'; R='\033[0;31m'; B='\033[1;36m'; N='\033[0m'
step()  { echo -e "${B}▸${N} $*"; }
ok()    { echo -e "${G}✓${N} $*"; }
warn()  { echo -e "${Y}!${N} $*"; }
fail()  { echo -e "${R}✗ $*${N}"; exit 1; }

SKIP_CHECKS=0; TAG=""; MSG=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --skip-checks) SKIP_CHECKS=1; shift ;;
    --tag) TAG="$2"; shift 2 ;;
    *) MSG="$1"; shift ;;
  esac
done

cd "$(dirname "$0")"

# ── 0. 前置檢查 ────────────────────────────────────────
step "前置檢查"
command -v git   >/dev/null || fail "找不到 git"
command -v gh    >/dev/null || fail "找不到 gh（GitHub CLI）—— 裝好後執行 gh auth login"
gh auth status >/dev/null 2>&1 || fail "GitHub 未登入 —— 執行 gh auth login"
git remote get-url origin >/dev/null 2>&1 || fail "沒有設定 origin remote"
ok "git / gh / origin 就緒"

# ── 1. 有東西可以部署嗎 ────────────────────────────────
if [[ -z "$(git status --porcelain)" ]]; then
  warn "工作區乾淨，沒有要部署的變更。"
  read -rp "仍要推送一次（觸發重新部署）嗎？[y/N] " yn
  [[ "$yn" =~ ^[Yy]$ ]] || exit 0
  MSG="${MSG:-重新部署（無程式變更）}"
fi

# ── 2. 本地檢查 ────────────────────────────────────────
if [[ "$SKIP_CHECKS" != "1" ]]; then
  step "跑本地檢查（check_all.py + check-imports.mjs）"
  python dev/tools/check_all.py >/dev/null 2>&1 \
    || { python dev/tools/check_all.py; fail "本地檢查失敗 —— 先修好再部署（或用 --skip-checks 強行跳過）"; }
  node dev/tools/check-imports.mjs >/dev/null 2>&1 \
    || { node dev/tools/check-imports.mjs; fail "import 檢查失敗"; }
  ok "全部檢查通過"
else
  warn "已跳過本地檢查（--skip-checks）"
fi

# ── 3. 版本顯示 + commit 訊息 ──────────────────────────
VERSION=$(grep -oP "APP_VERSION = '\K[^']+" "$VERSION_FILE" || echo "未知")
echo ""
echo -e "  ${B}目前版本：${N}${VERSION}"
if [[ -n "$TAG" ]]; then echo -e "  ${B}將打標籤：${N}${TAG}"; fi
echo ""
if [[ -z "$MSG" ]]; then
  if [[ -t 0 ]]; then
    read -rp "commit 訊息（Enter = 部署 ${VERSION}）: " MSG
  fi
  MSG="${MSG:-部署 ${VERSION}}"
fi

# ── 4. commit + push ───────────────────────────────────
step "commit: ${MSG}"
git add -A
git commit -q -m "$MSG" && ok "已 commit" || warn "沒有新 commit（可能全是空白變更）"

if [[ -n "$TAG" ]]; then
  git tag -f "$TAG" 2>/dev/null || git tag "$TAG"
  ok "已打標籤 ${TAG}"
fi

step "推送到 GitHub"
# 注意：`git push … | grep … || true` 會把 push 的失敗一起吞掉——grep 找不到關鍵字
# 就回 1，`|| true` 把它抹平，於是「推送失敗」照樣印出「已推送」。
# 改成先取 push 的退出碼（PIPESTATUS[0]），失敗就 fail；輸出仍然過濾過再顯示。
if [[ -n "$TAG" ]]; then
  set +e
  git push origin HEAD "refs/tags/${TAG}" 2>&1 | grep -E "main|tag|error"
  PUSH_RC=${PIPESTATUS[0]}
  set -e
else
  set +e
  git push origin HEAD 2>&1 | grep -E "main|error"
  PUSH_RC=${PIPESTATUS[0]}
  set -e
fi
[[ "$PUSH_RC" == "0" ]] || fail "推送失敗（git push 退出碼 ${PUSH_RC}）—— 檢查網路與 gh auth login 狀態"
ok "已推送"

# ── 5. 等 Pages 部署 ───────────────────────────────────
step "等待 GitHub Actions 部署（最多 180 秒）"
sleep 5
DEPLOYED=0
for i in $(seq 1 36); do
  STATUS=$(gh run list --repo "${REPO_OWNER}/${REPO_NAME}" --limit 1 \
             --json status,conclusion,headBranch \
             --jq '.[0] | "\(.status)/\(.conclusion)"' 2>/dev/null || echo "?/?")
  case "$STATUS" in
    completed/success) DEPLOYED=1; break ;;
    completed/*)       fail "部署失敗（${STATUS}）—— 到 https://github.com/${REPO_OWNER}/${REPO_NAME}/actions 看詳情" ;;
    */*)               printf "." ; sleep 5 ;;
  esac
done
[[ "$DEPLOYED" == "1" ]] && ok "" || fail "等了 180 秒還沒部署完成 —— 可能是網路慢，稍後自己開 ${SITE_URL} 確認"

# ── 6. 驗證線上版 ──────────────────────────────────────
step "驗證線上版"
sleep 3
LIVE_CODE=$(curl -sL -o /dev/null -w "%{http_code}" "$SITE_URL")
[[ "$LIVE_CODE" == "200" ]] || fail "網站回應 ${LIVE_CODE}（期待 200）"
LIVE_VER=$(curl -sL "${SITE_URL}src/version.js" | grep -oP "APP_VERSION = '\K[^']+" || echo "未知")
ok "線上版號：${LIVE_VER}"
echo ""
echo -e "${G}🚀 部署完成！${N}"
echo -e "  ${B}網址：${N}${SITE_URL}"
echo -e "  ${B}版本：${N}${LIVE_VER}"
echo -e "  ${B}提示：${N}瀏覽器可能快取舊版 —— 玩家手機若看不到新版，請重新整理頁面。"

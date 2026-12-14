# 崑崙迷陣・上線網站（雙擊 ②上線網站.bat 執行）
# Windows 10/11 全新電腦零安裝。
param()

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
. (Join-Path $root 'deploy_lib.ps1')

Write-Host ""
Write-Host "══════════════════════════════════════════════════" -ForegroundColor Cyan
Write-Host "  崑崙迷陣・上線網站"                                 -ForegroundColor Cyan
Write-Host "  線上網址：https://spencer-f3d.github.io/Christmas-party-game/"
Write-Host "══════════════════════════════════════════════════" -ForegroundColor Cyan
Write-Host ""

if (-not (Ensure-Git)) { Read-Host '按 Enter 結束'; exit 1 }
if (-not (Ensure-Auth)) { Read-Host '按 Enter 結束'; exit 1 }

$msg = Read-Host '請輸入這次上線的說明（直接按 Enter 也可以）'
if (-not $msg) { $msg = '更新上線' }

Write-Host ""
try {
    $ok = Invoke-Deploy -RepoRoot $root -Message $msg -CommitUser 'Spencer-F3D' -CommitEmail 'kanhf28@gmail.com'
    if ($ok) {
        Write-Host ""
        Write-Host "✅ 已上線！瀏覽器可能會快取舊版，看不到新內容時請重新整理頁面。" -ForegroundColor Green
    } else {
        Write-Host ""
        Write-Host "⚠️ 已推送，但 180 秒內沒等到 GitHub 部署完成（不是失敗，是還在跑）。" -ForegroundColor Yellow
        Write-Host "    稍等 1-2 分鐘後開網站確認；一直沒更新就到 Actions 頁看狀況。"
    }
} catch {
    Write-Host ""
    Write-Host "[!] 失敗：$($_.Exception.Message)" -ForegroundColor Red
    Write-Host "    請把上面的訊息截圖給懂技術的人看。"
}
Read-Host '按 Enter 結束'

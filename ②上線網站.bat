@echo off
chcp 65001 >nul
title 崑崙迷陣・上線網站
cd /d "%~dp0"
echo.
echo  即將把目前內容部署上線（會自動跑檢查、commit、push）。
echo  線上網址：https://spencer-f3d.github.io/Christmas-party-game/
echo.
set /p MSG=請輸入這次上線的說明（直接按 Enter 也可以）: 
if "%MSG%"=="" set MSG=更新上線
echo.
bash deploy.sh "%MSG%"
if errorlevel 1 (
  echo.
  echo [!] 部署失敗，請把上面的訊息截圖給懂技術的人看。
  pause
) else (
  echo.
  echo ✅ 已上線！瀏覽器可能會快取舊版，看不到新內容時請重新整理頁面。
  timeout /t 5 >nul
)

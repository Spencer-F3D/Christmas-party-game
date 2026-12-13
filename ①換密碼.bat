@echo off
chcp 65001 >nul
title 崑崙迷陣・密碼管理
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "password_gui.ps1"
if errorlevel 1 (
  echo.
  echo [!] 視窗開啟失敗，請截圖給懂技術的人看。
  pause
)

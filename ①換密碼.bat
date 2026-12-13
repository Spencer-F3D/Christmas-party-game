@echo off
chcp 65001 >nul
title 崑崙迷陣・密碼管理
cd /d "%~dp0"
python password_gui.py
if errorlevel 1 (
  echo.
  echo [!] 開啟失敗：可能這台電腦沒有安裝 Python。
  echo     請找懂技術的人安裝 Python 之後再試一次。
  pause
)

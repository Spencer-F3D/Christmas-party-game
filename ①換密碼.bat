@echo off
chcp 65001 >nul
title 崑崙迷陣・密碼管理
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "password_gui.ps1"
if errorlevel 1 pause

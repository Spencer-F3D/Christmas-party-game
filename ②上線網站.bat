@echo off
chcp 65001 >nul
title 崑崙迷陣・上線網站
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "deploy_cli.ps1"

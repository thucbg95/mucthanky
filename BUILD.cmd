@echo off
setlocal
cd /d "%~dp0"
title Build Muc Than Ky
where npm.cmd >nul 2>nul
if errorlevel 1 (
  echo Khong tim thay Node.js/npm. Hay cai Node.js truoc.
  if /i not "%~1"=="/nopause" pause
  exit /b 1
)
call npm.cmd run build
set "buildResult=%errorlevel%"
echo.
if "%buildResult%"=="0" (
  echo DA BUILD XONG. Website nam ngay trong thu muc nay.
  echo Kiem tra index.html, assets, phim, truyen roi commit va push Git.
) else (
  echo BUILD BI LOI. Chua nen dua ban nay len website.
)
if /i not "%~1"=="/nopause" pause
exit /b %buildResult%

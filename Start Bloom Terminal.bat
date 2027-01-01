@echo off
title Bloom Terminal 2.0
cd /d "%~dp0"
if not exist "tools\serve.mjs" (
  echo.
  echo The other files are missing. Right-click the downloaded .zip file, choose
  echo "Extract All", then open this file again from the new folder.
  echo.
  pause
  exit /b 1
)
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo Bloom Terminal needs Node.js, which is free. Its page opens now.
  echo Download the Windows installer, run it, then open this file again.
  echo.
  start "" "https://nodejs.org/en/download"
  pause
  exit /b 1
)
echo.
echo Bloom Terminal is starting. Keep this window open while you use it.
echo Close this window to stop it.
echo.
echo If Windows asks about Node.js and networks, choose "Private networks" to
echo use it on your phone, or "Cancel" to use it only on this computer.
echo.
node tools\serve.mjs --home --open
echo.
pause

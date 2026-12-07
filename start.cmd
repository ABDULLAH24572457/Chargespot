@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Please install Node.js 24 or newer.
  pause
  exit /b 1
)
echo Open http://127.0.0.1:3000 in your browser.
node server/index.js
pause

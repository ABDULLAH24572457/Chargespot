@echo off
setlocal
cd /d "%~dp0"

if "%HOST%"=="" set "HOST=127.0.0.1"
if "%PORT%"=="" set "PORT=3000"
set "URL=http://%HOST%:%PORT%"

where node >nul 2>nul
if errorlevel 1 (
  echo Please install Node.js 24 or newer.
  pause
  exit /b 1
)

powershell -NoProfile -Command "try { $c = New-Object Net.Sockets.TcpClient('%HOST%', %PORT%); $c.Close(); exit 0 } catch { exit 1 }" >nul 2>nul
if %errorlevel%==0 (
  echo ChargeSpot is already running at %URL%. Opening browser...
  start "" "%URL%"
  exit /b 0
)

echo Starting ChargeSpot at %URL%...
echo Keep this window open while using the app. Close it to stop the server.
start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for ($i=0; $i -lt 40; $i++) { try { $c = New-Object Net.Sockets.TcpClient('%HOST%', %PORT%); $c.Close(); Start-Process '%URL%'; break } catch { Start-Sleep -Milliseconds 250 } }"
node server/index.js
pause

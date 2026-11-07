@echo off
rem Double-click this file to run PearlSkino BD on your own computer.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install it from https://nodejs.org then double-click this file again.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Installing packages, first time only...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo npm install failed. Check your internet and try again.
    pause
    exit /b 1
  )
)
echo.
echo Shop:  http://localhost:5173
echo Admin: http://localhost:5173/admin   user: owner   password: 62316231
echo Press Ctrl+C to stop.
echo.
start "" http://localhost:5173
call npm run local
pause

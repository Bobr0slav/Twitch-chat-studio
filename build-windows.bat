@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Twitch Chat Studio - Automatic Windows build

set "TOOLS_DIR=%CD%\tools"
set "NODE_DIR=%TOOLS_DIR%\node-v22.12.0-win-x64"
set "NODE_ZIP=%TOOLS_DIR%\node-v22.12.0-win-x64.zip"
set "NODE_URL=https://nodejs.org/dist/v22.12.0/node-v22.12.0-win-x64.zip"

if not exist "%TOOLS_DIR%" mkdir "%TOOLS_DIR%"

where node >nul 2>nul
if not errorlevel 1 (
  set "NODE_CMD=node"
  set "NPM_CMD=npm"
  goto CHECK_NODE
)

if exist "%NODE_DIR%\node.exe" (
  set "NODE_CMD=%NODE_DIR%\node.exe"
  set "NPM_CMD=%NODE_DIR%\npm.cmd"
  goto CHECK_NODE
)

echo [1/4] Node.js is missing. Downloading a portable copy...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ProgressPreference='SilentlyContinue'; Invoke-WebRequest -Uri '%NODE_URL%' -OutFile '%NODE_ZIP%'"
if errorlevel 1 (
  echo Could not download Node.js. Check your internet connection.
  pause
  exit /b 1
)

echo Extracting Node.js...
powershell -NoProfile -ExecutionPolicy Bypass -Command "Expand-Archive -LiteralPath '%NODE_ZIP%' -DestinationPath '%TOOLS_DIR%' -Force"
if errorlevel 1 (
  echo Could not extract Node.js.
  pause
  exit /b 1
)
del "%NODE_ZIP%" >nul 2>nul
set "NODE_CMD=%NODE_DIR%\node.exe"
set "NPM_CMD=%NODE_DIR%\npm.cmd"

:CHECK_NODE
"%NODE_CMD%" --version
if errorlevel 1 (
  echo Node.js could not be started.
  pause
  exit /b 1
)

echo.
echo [2/4] Installing project dependencies...
call "%NPM_CMD%" install
if errorlevel 1 (
  echo Dependency installation failed.
  pause
  exit /b 1
)

echo.
echo [3/4] Packaging the app and its runtime dependencies...
call "%NPM_CMD%" run dist
if errorlevel 1 (
  echo Installer build failed.
  pause
  exit /b 1
)

echo.
echo [4/4] Done!
echo Installer output: %CD%\release\
echo The end user does NOT need Node.js or npm.
echo.
pause

@echo off
setlocal
pushd "%~dp0" || exit /b 1
where node.exe >nul 2>&1 && where npm.cmd >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 22.19 or later with npm, then run start.cmd again.
  pause
  popd
  exit /b 1
)
call npm.cmd start
set "result=%errorlevel%"
if not "%result%"=="0" pause
popd
exit /b %result%

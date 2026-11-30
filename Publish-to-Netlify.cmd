@echo off
setlocal
pushd "%~dp0" || exit /b 1
if not exist "client\index.html" goto :incomplete
if not exist "netlify\functions\ranked.mjs" goto :incomplete
where npx.cmd >nul 2>nul || goto :neednode

echo This publishes the Track Rush update to your existing Netlify project.
echo Sign in to the account that owns Track Rush. The first run will download Netlify CLI.
call npx.cmd --yes --package=netlify-cli netlify login
if errorlevel 1 goto :failed
if not exist ".netlify\state.json" (
  echo Select your existing Track Rush project when Netlify asks.
  call npx.cmd --yes --package=netlify-cli netlify link
  if errorlevel 1 goto :failed
)
call npx.cmd --yes --package=netlify-cli netlify deploy --prod --no-build --dir client --functions netlify/functions --open
if errorlevel 1 goto :failed
echo Netlify published the update. Open Garage or Track Editor to try it.
popd
pause
exit /b 0

:neednode
echo Install Node.js LTS from https://nodejs.org/ then run this file again.
goto :failed

:incomplete
echo Extract the entire ZIP into one folder, then run this file there.

:failed
popd
pause
exit /b 1

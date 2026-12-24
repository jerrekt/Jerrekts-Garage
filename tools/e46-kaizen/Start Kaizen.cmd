@echo off
rem Starts the Kaizen bridge and opens the page. Close this window to stop.
rem Add --sim to try it with a made-up car: "Start Kaizen.cmd" --sim
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Get it from nodejs.org, then run this again. & pause & exit /b 1)
if not exist bridge\node_modules\.installed (
  echo First run: installing the engine. This needs the internet once.
  pushd bridge
  call npm ci --no-fund --no-audit || (popd & echo Install failed. Check the internet connection and run this again. & pause & exit /b 1)
  echo ok> node_modules\.installed
  popd
)
node bridge\bridge.js --open %*
pause

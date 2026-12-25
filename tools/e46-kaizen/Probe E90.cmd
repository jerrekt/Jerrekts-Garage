@echo off
rem Cable test for the E90. Read-only: it only asks each control unit "who are you?".
rem Ignition on, engine off, cable plugged in (D-CAN mode), then double-click this.
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Get it from nodejs.org, then run this again. & pause & exit /b 1)
if not exist bridge\node_modules\serialport (
  echo The engine is not installed yet. Run "Jerrekt's Tuning.cmd" once first. It installs it. Then run this again.
  pause
  exit /b 1
)
node bridge\probe.js --list
echo.
rem COM11 is the BimmerGeeks cable on this laptop (button OUT for the E90). The black cable is COM4.
set PORT=COM11
set /p PORT=Which COM port is the cable on? Press Enter for COM11 (BimmerGeeks), or type COM4 (black cable): 
set PORT=%PORT:"=%
echo.
node bridge\probe.js --port "%PORT%" --all
echo.
pause

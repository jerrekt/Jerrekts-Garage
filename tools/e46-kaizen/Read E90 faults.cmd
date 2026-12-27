@echo off
rem Reads the stored fault codes of the E90. Read-only: it cannot clear or change anything. Needs no BMW files.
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
rem COM4 is the black cable, the first one the E90 answered on (2026-12-27). COM11 is the BimmerGeeks cable (button OUT).
set PORT=COM4
set /p PORT=Which COM port is the cable on? Press Enter for COM4 (black cable), or type COM11 (BimmerGeeks): 
set PORT=%PORT:"=%
echo.
node bridge\faults.js --port "%PORT%" && (echo. & node bridge\send.js)
echo.
pause

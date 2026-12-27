@echo off
rem Shows the newest fault read and, after you say Y, puts it in the garage. Does not touch the car.
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Get it from nodejs.org, then run this again. & pause & exit /b 1)
where git >nul 2>nul || (echo Git is not installed, so the scan cannot be sent from here. & pause & exit /b 1)
node bridge\send.js
echo.
pause

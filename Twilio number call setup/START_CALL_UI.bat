@echo off
setlocal
cd /d "%~dp0"
title Twilio Call Desk Launcher

echo Starting Twilio Call Desk...
echo.
echo This will open the local web app and your browser.
echo Keep the app window open while making calls.
echo.

REM -- Create virtual environment if it doesn't exist yet --
if not exist "%~dp0venv\Scripts\python.exe" (
    echo Creating virtual environment...
    python -m venv venv
)

REM -- Install / sync dependencies into the venv --
echo Checking dependencies...
"%~dp0venv\Scripts\python.exe" -m pip install -q -r requirements.txt

REM -- Launch app using venv Python --
start "Twilio Call Desk app" powershell -NoExit -ExecutionPolicy Bypass -Command "Set-Location -LiteralPath '%~dp0'; & '.\venv\Scripts\python.exe' app.py"
timeout /t 3 /nobreak >nul

start "" "http://127.0.0.1:5000"
echo.
echo Opened http://127.0.0.1:5000
echo You can close this launcher window.
pause

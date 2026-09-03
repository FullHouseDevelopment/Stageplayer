@echo off
setlocal
cd /d "%~dp0"

where py >nul 2>&1
if %errorlevel%==0 (
  set "LAUNCH=py -3"
) else (
  where python >nul 2>&1
  if %errorlevel%==0 (
    set "LAUNCH=python"
  ) else (
    echo Python ist nicht installiert oder nicht im PATH.
    pause
    exit /b 1
  )
)

echo Stageplay: http://127.0.0.1:8765/
start "" "http://127.0.0.1:8765/"
%LAUNCH% scripts\serve.py
if errorlevel 1 pause

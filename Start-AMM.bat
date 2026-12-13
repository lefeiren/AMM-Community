@echo off
cd /d "%~dp0"
where py >nul 2>&1
if errorlevel 1 (
  python -B -m local_market
) else (
  py -3 -B -m local_market
)
if errorlevel 1 pause

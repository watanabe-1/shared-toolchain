@echo off
setlocal

cd /d "%~dp0"

taskkill /F /T /IM node.exe >nul 2>&1

git switch main
if errorlevel 1 goto :error

git pull
if errorlevel 1 goto :error

echo.
echo Done.
pause
exit /b 0

:error
echo.
echo ERROR: Command failed.
pause
exit /b 1
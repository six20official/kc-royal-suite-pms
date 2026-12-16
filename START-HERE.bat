@echo off
cd /d "%~dp0"
if not exist index.html (
  echo index.html not found. Right-click the zip, choose Extract All, then run this again.
  pause
  exit /b 1
)
echo Starting K and C PMS. Keep this window open.
call npx --yes http-server@14.1.1 . -p 8080 -c-1 -o /index.html
pause

@echo off
echo Starting Ci vocabulary tool...
cd /d "%~dp0"
start http://localhost:8000
python -m http.server 8000
pause

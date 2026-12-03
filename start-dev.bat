@echo off
cd /d "%~dp0"
node scripts\check-ports.js || (pause & exit /b 1)
start "Ayyappa API :5004" cmd /k "cd /d %~dp0server && npm run dev"
start "Ayyappa Website :5177" cmd /k "cd /d %~dp0user && npm run dev"
start "Ayyappa Admin :5178" cmd /k "cd /d %~dp0admin && npm run dev"
timeout /t 5 >nul
start http://localhost:5177
start http://localhost:5178/admin

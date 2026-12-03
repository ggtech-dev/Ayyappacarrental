@echo off
rem Builds both sites and serves everything from the API on port 5004:
rem   website  http://localhost:5004
rem   admin    http://admin.localhost:5004/admin
cd /d "%~dp0user"
call npm run build || (pause & exit /b 1)
cd /d "%~dp0admin"
call npm run build || (pause & exit /b 1)
cd /d "%~dp0server"
set NODE_ENV=production
node ..\scripts\check-ports.js server || (pause & exit /b 1)
start http://localhost:5004
start http://admin.localhost:5004/admin
node src\server.js

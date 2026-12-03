@echo off
setlocal
echo ==== Ayyappa Car Rental - one-time setup ====
cd /d "%~dp0server"
call npm install || goto :err
if not exist .env (
  copy .env.example .env >nul
  echo Created server\.env - set PGPASSWORD and JWT_ACCESS_SECRET in it, then run this again.
  goto :end
)
node ..\scripts\check-ports.js || goto :err
call npm run migrate || goto :err
echo.
echo ---- Create the admin account ----
call npm run create-admin || goto :err
echo.
set /p SEED=Load demo cars, photos and prices? (Y/N): 
if /i "%SEED%"=="Y" call npm run seed:demo
cd /d "%~dp0user"
if not exist .env copy .env.example .env >nul
call npm install || goto :err
cd /d "%~dp0admin"
if not exist .env copy .env.example .env >nul
call npm install || goto :err
echo.
echo ==== Setup complete. Run start-dev.bat ====
goto :end
:err
echo.
echo Setup stopped because of the error above.
:end
pause

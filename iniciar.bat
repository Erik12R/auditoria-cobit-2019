@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

rem Node portable disponible en este equipo (si existe, se usa primero).
set "NODE_DIR=%TEMP%\opencode\node22"
if exist "%NODE_DIR%\node.exe" set "PATH=%NODE_DIR%;%PATH%"

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] No se encontro Node.js.
  echo Instale Node 18 o superior desde https://nodejs.org y vuelva a intentar.
  pause
  exit /b 1
)

if not exist ".env" (
  copy ".env.example" ".env" >nul
  echo Configure SUPABASE_URL y una clave publica de Supabase en el archivo .env.
  start "" notepad ".env"
  pause
)

if not exist "node_modules" (
  echo Instalando dependencias, espere...
  call npm ci --omit=dev
  if errorlevel 1 ( pause & exit /b 1 )
)

echo.
echo ============================================================
echo  AUDITORIA COBIT 2019
echo  Abra en el navegador:  http://localhost:3000
echo  Detenga el servidor con Ctrl+C
echo ============================================================
echo.

start "" powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 4; Start-Process 'http://localhost:3000/'"
call npm start

echo.
echo El servidor se detuvo.
pause

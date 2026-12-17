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
)

findstr /I /R /C:"^DATABASE_URL=.*CAMBIA_ESTA_CLAVE" ".env" >nul
if not errorlevel 1 (
  echo.
  echo ============================================================
  echo  CONFIGURACION INICIAL
  echo.
  echo  En el Bloc de notas reemplace CAMBIA_ESTA_CLAVE por la
  echo  contrasena real del usuario postgres de PostgreSQL.
  echo  Guarde con Ctrl+S y cierre el Bloc de notas.
  echo ============================================================
  echo.
  start "" notepad ".env"
  echo.
  echo Cuando haya guardado y cerrado el Bloc de notas, pulse una tecla...
  pause >nul
  findstr /I /R /C:"^DATABASE_URL=.*CAMBIA_ESTA_CLAVE" ".env" >nul
  if not errorlevel 1 (
    echo.
    echo [ERROR] No se reemplazo la contrasena en el archivo .env.
    echo Vuelva a ejecutar este archivo cuando la haya guardado.
    pause
    exit /b 1
  )
)

if not exist "node_modules" (
  echo Instalando dependencias, espere...
  call npm install
  if errorlevel 1 ( pause & exit /b 1 )
)

echo.
echo Preparando la base de datos PostgreSQL...
node scripts\preparar-base.js
if errorlevel 1 (
  echo.
  echo [ERROR] No se pudo preparar la base de datos.
  echo Revise el mensaje anterior y corrija el archivo .env.
  pause
  exit /b 1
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

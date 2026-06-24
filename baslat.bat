@echo off
chcp 65001 > nul
echo.
echo  ====================================
echo   CRM Sistemi Baslatiliyor...
echo  ====================================
echo.
cd /d "%~dp0"

node --version >nul 2>&1
if errorlevel 1 (
    echo  HATA: Node.js bulunamadi!
    echo  Lutfen nodejs.org adresinden Node.js indirin ve kurun.
    pause
    exit
)

if not exist "node_modules" (
    echo  Gerekli paketler yukleniyor, lutfen bekleyin...
    npm install
    echo.
)

echo  Panel: http://localhost:3000
echo  Kapatmak icin bu pencereyi kapatin.
echo.
start "" "http://localhost:3000"
node server.js
pause

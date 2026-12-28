@echo off
chcp 65001 >nul
title LapManager Server - Khoi dong tu dong (Node.js)

REM Chuyen ve dung thu muc chua file .bat nay
cd /d "%~dp0"

echo ========================================================
echo   LAPMANAGER - KHOI DONG HE THONG QUAN LY PHONG TIN
echo ========================================================
echo Thu muc du an: %CD%
echo.

REM 1. Dam bao PATH luon co Node.js (phong truong hop may moi chua nhan PATH)
if exist "C:\Program Files\nodejs\npm.cmd" (
    set "PATH=C:\Program Files\nodejs;%PATH%"
)
if exist "C:\Program Files (x86)\nodejs\npm.cmd" (
    set "PATH=C:\Program Files (x86)\nodejs;%PATH%"
)

REM 2. Kiem tra Node.js va npm da co chua
where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [LOI] Khong tim thay Node.js tren may nay!
    echo Hay cai dat Node.js LTS tai https://nodejs.org roi chay lai file nay.
    pause
    exit /b 1
)

where npm >nul 2>nul
if %errorlevel% neq 0 (
    echo [LOI] Khong tim thay npm tren may nay!
    pause
    exit /b 1
)

echo [OK] Phien ban Node.js:
node -v
echo.

REM 3. Kiem tra file package.json
if not exist "package.json" (
    echo [LOI] Khong tim thay package.json trong thu muc nay!
    echo Hay dat file .bat nay vao thu muc goc cua du an LapManager.
    pause
    exit /b 1
)

REM 4. Tu dong cai node_modules neu la may moi chua cai
if not exist "node_modules" (
    echo [1/2] Phat hien chua co node_modules. Dang chay "npm install"...
    call npm install
    if %errorlevel% neq 0 (
        echo [LOI] npm install that bai. Kiem tra ket noi mang roi thu lai.
        pause
        exit /b 1
    )
)

REM 5. Dam bao goi tsx da co de chay start:lan
if not exist "node_modules\.bin\tsx.cmd" (
    echo [Bo sung] Chua thay goi tsx. Dang cai dat "npm install -D tsx"...
    call npm install -D tsx
    if %errorlevel% neq 0 (
        echo [LOI] Khong cai duoc tsx.
        pause
        exit /b 1
    )
)

REM 6. Khoi chay may chu LapManager (Web 3000 + LAN Bridge 8765)
echo [2/2] Dang khoi dong LapManager (npm run start:lan)...
echo Mo trinh duyet tai: http://localhost:3000
echo Nhan Ctrl + C neu muon dung may chu.
echo --------------------------------------------------------
call npm run start:lan

echo.
echo [THONG BAO] Tien trinh may chu da dung.
pause
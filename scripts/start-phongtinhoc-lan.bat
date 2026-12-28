@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0\.."

echo ============================================================
echo   Khoi dong PhongTinHoc Server + LAN Bridge (Cong 3000/8765)
echo ============================================================
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-phongtinhoc-lan.ps1"
if errorlevel 1 (
  echo.
  echo [LOI] Khong the khoi dong he thong. Nhan phim bat ky de thoat.
  pause >nul
)

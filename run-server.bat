@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

set "LOG_FILE=%~dp0lan-bridge.log"
set "LAN_BRIDGE_HOST=0.0.0.0"
set "LAN_BRIDGE_PORT=8765"
set "LAN_BRIDGE_PATH=/ws"
set "LAN_BRIDGE_HEARTBEAT_MS=2000"
set "LAN_BRIDGE_TIMEOUT_MS=6000"
set "LAN_BRIDGE_HEARTBEAT_ACK=on_request"
set "LAN_BEACON_ENABLED=true"
set "LAN_BEACON_PORT=8766"

if not exist "%LOG_FILE%" (
  type nul > "%LOG_FILE%"
)

echo ====================================================================
echo   LapManager PhongTinHoc Server + LAN-Bridge (ws://0.0.0.0:8765/ws)
echo   UDP Beacon: 8766 ^| Log file: %LOG_FILE%
echo   Heartbeat: 2000ms ^| Timeout: 6000ms ^| Auth: OFF
echo ====================================================================
echo.

REM Mo cua so rieng theo doi lan-bridge.log (khong tu dong dong)
start "LapManager LAN-Bridge Log" powershell -NoProfile -NoExit -Command "Get-Content -LiteralPath '%LOG_FILE%' -Wait -Tail 60"

REM Chay Firewall check (neu co quyen Admin) + Giao dien (3000) + LAN-Bridge (8765), ghi log dong thoi ra lan-bridge.log
powershell -NoProfile -ExecutionPolicy Bypass -Command "& '%~dp0scripts\start-phongtinhoc-lan.ps1' *>&1 | Tee-Object -FilePath '%LOG_FILE%' -Append"

echo.
echo [THONG BAO] Tien trinh may chu da dung. Xem chi tiet trong lan-bridge.log.
echo Nhan phim bat ky de dong cua so...
pause >nul

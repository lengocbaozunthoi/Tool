param(
  [switch]$Split
)

$ErrorActionPreference = 'Stop'
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot '..')
Set-Location $RepoRoot

$Port = 8765
if ($env:LAN_BRIDGE_PORT) {
  $Port = [int]$env:LAN_BRIDGE_PORT
}

$BeaconPort = 8766
if ($env:LAN_BEACON_PORT) {
  $BeaconPort = [int]$env:LAN_BEACON_PORT
}

if (-not $env:LAN_BRIDGE_HOST) { $env:LAN_BRIDGE_HOST = '0.0.0.0' }
if (-not $env:LAN_BRIDGE_PORT) { $env:LAN_BRIDGE_PORT = "$Port" }
if (-not $env:LAN_BRIDGE_PATH) { $env:LAN_BRIDGE_PATH = '/ws' }
if (-not $env:LAN_BRIDGE_HEARTBEAT_MS) { $env:LAN_BRIDGE_HEARTBEAT_MS = '2000' }
if (-not $env:LAN_BRIDGE_TIMEOUT_MS) { $env:LAN_BRIDGE_TIMEOUT_MS = '6000' }
if (-not $env:LAN_BEACON_PORT) { $env:LAN_BEACON_PORT = "$BeaconPort" }
Remove-Item Env:LAN_BRIDGE_TOKEN -ErrorAction SilentlyContinue

$RuleName = "PhongTinHoc LAN Bridge TCP $Port"

$IsAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator
)

if ($IsAdmin) {
  $ExistingRule = netsh advfirewall firewall show rule name="$RuleName" 2>$null | Out-String
  if ($ExistingRule -notmatch [regex]::Escape($RuleName)) {
    Write-Host "[Firewall] Dang tao rule Inbound TCP $Port (profile Private)..." -ForegroundColor Cyan
    netsh advfirewall firewall add rule name="$RuleName" dir=in action=allow protocol=TCP localport=$Port profile=Private enable=yes | Out-Null
    Write-Host "[Firewall] Da tao rule '$RuleName'." -ForegroundColor Green
  } else {
    Write-Host "[Firewall] Rule '$RuleName' da ton tai." -ForegroundColor Green
  }
} else {
  Write-Host '[Firewall] Khong co quyen Admin - tiep tuc khoi dong. Neu may con khong ket noi duoc, hay chay lai bang Run as Administrator.' -ForegroundColor Yellow
}

$ExistingListeners = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
if ($ExistingListeners) {
  $OwningPid = ($ExistingListeners | Select-Object -First 1 -ExpandProperty OwningProcess)
  $OwningProc = Get-Process -Id $OwningPid -ErrorAction SilentlyContinue
  $ProcName = if ($OwningProc) { $OwningProc.ProcessName } else { 'unknown' }
  Write-Host "[Launcher] CANH BAO: Cong $Port da co tien trinh '$ProcName' (PID=$OwningPid) dang lang nghe!" -ForegroundColor Red
  Write-Host "[Launcher] Dung khoi dong de tranh chay chong 2 tien trinh LAN-Bridge gay rot ket noi (10054)." -ForegroundColor Yellow
  Write-Host "[Launcher] Hay tat tien trinh cu truoc (vi du: taskkill /PID $OwningPid /F) roi chay lai." -ForegroundColor Yellow
  exit 1
}

$WsUrl = "ws://$($env:LAN_BRIDGE_HOST):$($env:LAN_BRIDGE_PORT)$($env:LAN_BRIDGE_PATH)"
Write-Host "[Launcher] Endpoint: $WsUrl | UDP Beacon: $($env:LAN_BEACON_PORT) | heartbeat=$($env:LAN_BRIDGE_HEARTBEAT_MS)ms | timeout=$($env:LAN_BRIDGE_TIMEOUT_MS)ms | auth=OFF" -ForegroundColor Cyan

if ($Split) {
  Write-Host "[Launcher] Che do tach tien trinh: mo dev:ui (3000) o cua so rieng + chay lan-bridge ($Port / $BeaconPort)..." -ForegroundColor Cyan
  Start-Process -FilePath 'powershell' -WorkingDirectory "$RepoRoot" -ArgumentList @('-NoProfile', '-NoExit', '-Command', 'npm run dev:ui')
  npm run lan-bridge
} else {
  $PkgPath = Join-Path $RepoRoot 'package.json'
  $HasStartLan = $false
  if (Test-Path $PkgPath) {
    try {
      $Pkg = Get-Content -LiteralPath $PkgPath -Raw | ConvertFrom-Json
      if ($Pkg.scripts -and $Pkg.scripts.PSObject.Properties.Name -contains 'start:lan') {
        $HasStartLan = $true
      }
    } catch {
      $HasStartLan = $false
    }
  }

  Write-Host "[Launcher] Khoi dong Giao dien Quan ly (3000) + LAN Bridge ($Port) + UDP Beacon ($BeaconPort)..." -ForegroundColor Cyan
  if ($HasStartLan) {
    npm run start:lan
  } elseif (Test-Path (Join-Path $RepoRoot 'src\network-connector\server\startUnifiedServer.ts')) {
    Write-Host "[Launcher] Canh bao: package.json thieu script 'start:lan' - tu dong chay truc tiep startUnifiedServer.ts..." -ForegroundColor Yellow
    npx tsx src/network-connector/server/startUnifiedServer.ts
  } else {
    Write-Host "[Launcher] Canh bao: khong tim thay 'start:lan' hay startUnifiedServer.ts - chuyen sang che do tach tien trinh (dev:ui + lan-bridge)..." -ForegroundColor Yellow
    Start-Process -FilePath 'powershell' -WorkingDirectory "$RepoRoot" -ArgumentList @('-NoProfile', '-NoExit', '-Command', 'npm run dev:ui')
    npm run lan-bridge
  }
}

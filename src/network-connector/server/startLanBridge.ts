/// <reference types="node" />
import 'dotenv/config';
import { LanBridgeServer } from './lanBridgeServer';
import { ensureWindowsFirewallRule } from './windowsFirewall';

function readPositiveInt(envValue: string | undefined, fallback: number): number {
  const num = Number(envValue);
  return Number.isFinite(num) && num > 0 ? Math.floor(num) : fallback;
}

function readLegacyWsPaths(envValue: string | undefined): string[] {
  if (envValue === undefined) {
    // Tương thích ngược mặc định với máy con cũ gọi /ws/agent (luôn in log cảnh báo)
    return ['/ws/agent'];
  }
  const trimmed = envValue.trim();
  if (!trimmed || trimmed.toLowerCase() === 'none' || trimmed.toLowerCase() === 'off') {
    return [];
  }
  return trimmed
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function readHeartbeatAckMode(envValue: string | undefined): 'on_request' | 'always' | 'off' {
  const normalized = envValue?.trim().toLowerCase();
  if (normalized === 'always' || normalized === 'off' || normalized === 'on_request') {
    return normalized;
  }
  return 'on_request';
}

const wsPort = readPositiveInt(process.env.LAN_BRIDGE_PORT, 8765);
const wsPath = process.env.LAN_BRIDGE_PATH?.trim() || '/ws';
const legacyWsPaths = readLegacyWsPaths(process.env.LAN_BRIDGE_LEGACY_PATHS);
const heartbeatAckMode = readHeartbeatAckMode(process.env.LAN_BRIDGE_HEARTBEAT_ACK);
const enableBeacon = process.env.LAN_BEACON_ENABLED !== 'false';
const beaconPort = readPositiveInt(process.env.LAN_BEACON_PORT, 8766);
const serverName = process.env.LAN_SERVER_NAME?.trim() || 'phongtinhoc';
const roomName = process.env.LAN_ROOM_NAME?.trim() || serverName;
const roomCode = process.env.LAN_ROOM_CODE?.trim() || 'PTH01';

const server = new LanBridgeServer({
  host: process.env.LAN_BRIDGE_HOST?.trim() || '0.0.0.0',
  port: wsPort,
  wsPath,
  legacyWsPaths,
  heartbeatIntervalMs: readPositiveInt(process.env.LAN_BRIDGE_HEARTBEAT_MS, 2000),
  offlineTimeoutMs: readPositiveInt(process.env.LAN_BRIDGE_TIMEOUT_MS, 6000),
  heartbeatAckMode,
  maxPayloadBytes: Math.max(
    10 * 1024 * 1024,
    readPositiveInt(process.env.LAN_BRIDGE_MAX_PAYLOAD_BYTES, 16 * 1024 * 1024)
  ),
  authToken: process.env.LAN_BRIDGE_TOKEN?.trim() || undefined,
  enableBeacon,
  beaconPort,
  beaconIntervalMs: readPositiveInt(process.env.LAN_BEACON_INTERVAL_MS, 2000),
  serverName,
  roomName,
  roomCode,
  advertiseHost: process.env.LAN_BEACON_ADVERTISE_HOST?.trim() || undefined,
  logToConsole: true,
});

async function shutdown(signal: string): Promise<void> {
  console.info(`[LAN-Bridge] Nhận tín hiệu ${signal}, đang dừng máy chủ...`);
  await server.stop();
  process.exit(0);
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});

async function main(): Promise<void> {
  const fwTcp = await ensureWindowsFirewallRule(wsPort, undefined, 'TCP');
  server.setFirewallStatus(fwTcp);
  console.info(`[LAN-Firewall] ${fwTcp.message}`);
  if (fwTcp.status === 'needs_admin') {
    console.info(`[LAN-Firewall] Chạy lệnh với quyền Admin: ${fwTcp.manualCommand}`);
  }
  if (enableBeacon) {
    const fwUdp = await ensureWindowsFirewallRule(beaconPort, undefined, 'UDP');
    console.info(`[LAN-Firewall] ${fwUdp.message}`);
    if (fwUdp.status === 'needs_admin') {
      console.info(`[LAN-Firewall] Chạy lệnh với quyền Admin: ${fwUdp.manualCommand}`);
    }
  }
  await server.start();
}

main().catch((err) => {
  console.error('[LAN-Bridge] Không thể khởi động WebSocket Server:', err);
  process.exit(1);
});

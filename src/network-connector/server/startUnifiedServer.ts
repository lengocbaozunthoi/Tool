/// <reference types="node" />
import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { LanBridgeServer } from './lanBridgeServer';
import {
  DownlinkMessageType,
  isDownlinkMessageType,
  isPlainObject,
  isStudentAgentUiMode,
  normalizeDisplaySyncPayload,
} from '../lan-bridge';
import { ensureWindowsFirewallRule } from './windowsFirewall';

function readPositiveInt(envValue: string | undefined, fallback: number): number {
  const num = Number(envValue);
  return Number.isFinite(num) && num > 0 ? Math.floor(num) : fallback;
}

function readLegacyWsPaths(envValue: string | undefined): string[] {
  if (envValue === undefined) return ['/ws/agent'];
  const trimmed = envValue.trim();
  if (!trimmed || trimmed.toLowerCase() === 'none' || trimmed.toLowerCase() === 'off') {
    return [];
  }
  return trimmed
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

const uiPort = readPositiveInt(process.env.PORT, 3000);
const uiHost = process.env.HOST?.trim() || '0.0.0.0';
const wsPort = readPositiveInt(process.env.LAN_BRIDGE_PORT, 8765);
const wsHost = process.env.LAN_BRIDGE_HOST?.trim() || '0.0.0.0';
const wsPath = process.env.LAN_BRIDGE_PATH?.trim() || '/ws';
const legacyWsPaths = readLegacyWsPaths(process.env.LAN_BRIDGE_LEGACY_PATHS);
const heartbeatMs = readPositiveInt(process.env.LAN_BRIDGE_HEARTBEAT_MS, 2000);
const timeoutMs = readPositiveInt(process.env.LAN_BRIDGE_TIMEOUT_MS, 6000);
const beaconPort = readPositiveInt(process.env.LAN_BEACON_PORT, 8766);
const beaconIntervalMs = readPositiveInt(process.env.LAN_BEACON_INTERVAL_MS, 2000);
const serverName = process.env.LAN_SERVER_NAME?.trim() || 'phongtinhoc';
const roomName = process.env.LAN_ROOM_NAME?.trim() || serverName;
const roomCode = process.env.LAN_ROOM_CODE?.trim() || 'PTH01';
function readHeartbeatAckMode(envValue: string | undefined): 'on_request' | 'always' | 'off' {
  const normalized = envValue?.trim().toLowerCase();
  if (normalized === 'always' || normalized === 'off' || normalized === 'on_request') {
    return normalized;
  }
  return 'on_request';
}

const enableBeacon = process.env.LAN_BEACON_ENABLED !== 'false';
const heartbeatAckMode = readHeartbeatAckMode(process.env.LAN_BRIDGE_HEARTBEAT_ACK);
const authToken = process.env.LAN_BRIDGE_TOKEN?.trim() || undefined;

/**
 * Trình khởi chạy thống nhất (Unified Launcher) vận hành LAN ít thao tác nhất:
 * 1. Kiểm tra / tạo rule Windows Firewall inbound TCP 8765 & UDP 8766 (profile Private) nếu có quyền Admin.
 * 2. Bật LAN WebSocket Bridge (`ws://0.0.0.0:8765/ws`, heartbeat=2000ms, timeout=6000ms).
 * 3. Bật UDP LAN Beacon phát định kỳ qua mọi card LAN/Wi-Fi `{ service: "phongtinhoc", serverName, roomName, roomCode, wsPort: 8765, ip }`.
 * 4. Bật Giao diện Quản lý (cổng 3000) cùng route nội bộ `/api/lan-bridge/*` và `/health`.
 */
async function main(): Promise<void> {
  const fw = await ensureWindowsFirewallRule(wsPort, undefined, 'TCP');
  console.info(`[LAN-Firewall] ${fw.message}`);
  if (fw.status === 'needs_admin') {
    console.info(`[LAN-Firewall] Gợi ý (chạy PowerShell/CMD với quyền Admin): ${fw.manualCommand}`);
  }
  if (enableBeacon) {
    const fwUdp = await ensureWindowsFirewallRule(beaconPort, undefined, 'UDP');
    console.info(`[LAN-Firewall] ${fwUdp.message}`);
    if (fwUdp.status === 'needs_admin') {
      console.info(`[LAN-Firewall] Gợi ý (chạy PowerShell/CMD với quyền Admin): ${fwUdp.manualCommand}`);
    }
  }

  const bridge = new LanBridgeServer({
    host: wsHost,
    port: wsPort,
    wsPath,
    legacyWsPaths,
    heartbeatIntervalMs: heartbeatMs,
    offlineTimeoutMs: timeoutMs,
    heartbeatAckMode,
    maxPayloadBytes: Math.max(
      10 * 1024 * 1024,
      readPositiveInt(process.env.LAN_BRIDGE_MAX_PAYLOAD_BYTES, 16 * 1024 * 1024)
    ),
    authToken,
    enableBeacon,
    beaconPort,
    beaconIntervalMs,
    serverName,
    roomName,
    roomCode,
    advertiseHost: process.env.LAN_BEACON_ADVERTISE_HOST?.trim() || undefined,
    firewallStatus: fw,
    logToConsole: true,
  });

  await bridge.start();

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '128kb' }));

  // Endpoint kiểm tra & điều khiển trực tiếp cùng nguồn (same-origin) từ giao diện cổng 3000
  app.get('/health', (_req: Request, res: Response) => {
    const snap = bridge.getStatusSnapshot();
    res.json({
      ok: true,
      running: snap.running,
      onlineCount: snap.onlineCount,
      hiddenCount: snap.hiddenCount,
      beaconActive: Boolean(snap.beacon?.active),
      beaconHost: snap.beacon?.host ?? null,
      packetsIn: snap.counters.packetsIn,
      packetsOut: snap.counters.packetsOut,
    });
  });

  app.get('/api/lan-bridge/status', (_req: Request, res: Response) => {
    res.json(bridge.getStatusSnapshot());
  });

  app.get('/api/lan-bridge/events', (req: Request, res: Response) => {
    bridge.attachSseStream(req, res);
  });

  app.post('/api/lan-bridge/send', (req: Request, res: Response) => {
    const body = isPlainObject(req.body) ? req.body : {};
    const type = typeof body.type === 'string' ? body.type.trim() : '';
    if (!isDownlinkMessageType(type as DownlinkMessageType) || type === 'heartbeat.ack') {
      res.status(400).json({
        ok: false,
        error: 'UNSUPPORTED_DOWNLINK_TYPE',
        message: 'Chỉ chấp nhận: display.sync, seat.self_selection_requested, seat.self_selection_closed, game.force_stop, game.leaderboard_final, command.dispatch, help.resolved.',
      });
      return;
    }
    const rawPayload = isPlainObject(body.payload) ? body.payload : {};
    const targets = Array.isArray(body.targetMachineIds)
      ? body.targetMachineIds.filter((v): v is string => typeof v === 'string')
      : undefined;
    const sessionObj = isPlainObject(body.session) ? body.session : {};
    const result = bridge.dispatchDownlink({
      type: type as DownlinkMessageType,
      payload: rawPayload,
      targetMachineIds: targets,
      correlationId: typeof body.correlationId === 'string' ? body.correlationId : undefined,
      requestId: typeof body.requestId === 'string' ? body.requestId : undefined,
      session: {
        sessionId: typeof sessionObj.sessionId === 'string' ? sessionObj.sessionId : undefined,
        campusId: typeof sessionObj.campusId === 'string' ? sessionObj.campusId : undefined,
        classId: typeof sessionObj.classId === 'string' ? sessionObj.classId : undefined,
      },
    });
    res.json({ ok: true, ...result });
  });

  app.post('/api/lan-bridge/ui-mode', (req: Request, res: Response) => {
    const body = isPlainObject(req.body) ? req.body : {};
    if (!isStudentAgentUiMode(body.uiMode)) {
      res.status(400).json({
        ok: false,
        error: 'INVALID_UI_MODE',
        message: 'uiMode phải là "top_bar", "corner_widget" hoặc "hidden".',
      });
      return;
    }
    const targets = Array.isArray(body.targetMachineIds)
      ? body.targetMachineIds.filter((v): v is string => typeof v === 'string')
      : undefined;
    const payload = normalizeDisplaySyncPayload({
      uiMode: body.uiMode,
      lockState: body.lockState ?? 'unlocked',
      noticeText: body.noticeText ?? '',
      unreadFilesCount: body.unreadFilesCount ?? 0,
    });
    const sentCount = bridge.sendDisplaySync(payload, targets);
    res.json({ ok: true, uiMode: payload.uiMode, sentCount });
  });

  app.post('/api/lan-bridge/recall-hidden', (req: Request, res: Response) => {
    const body = isPlainObject(req.body) ? req.body : {};
    const requestedMode = isStudentAgentUiMode(body.uiMode) ? body.uiMode : 'top_bar';
    const noticeText = typeof body.noticeText === 'string' ? body.noticeText : '';
    const result = bridge.recallHiddenClients(requestedMode, noticeText);
    res.json({ ok: true, uiMode: requestedMode === 'hidden' ? 'top_bar' : requestedMode, ...result });
  });

  app.post('/api/lan-bridge/beacon-config', (req: Request, res: Response) => {
    const body = isPlainObject(req.body) ? req.body : {};
    const beaconStatus = bridge.updateBeaconConfig({
      serverName: typeof body.serverName === 'string' ? body.serverName : undefined,
      roomName: typeof body.roomName === 'string' ? body.roomName : undefined,
      roomCode: typeof body.roomCode === 'string' ? body.roomCode : undefined,
    });
    res.json({ ok: true, beacon: beaconStatus });
  });

  app.post('/api/lan-bridge/active-context', (req: Request, res: Response) => {
    const body = isPlainObject(req.body) ? req.body : {};
    bridge.setActiveContext({
      campusId: typeof body.campusId === 'string' ? body.campusId : undefined,
      classId: typeof body.classId === 'string' ? body.classId : undefined,
      className: typeof body.className === 'string' ? body.className : undefined,
      sessionId: typeof body.sessionId === 'string' ? body.sessionId : undefined,
    });
    res.json({ ok: true });
  });

  app.post('/api/lan-bridge/session-campus', (req: Request, res: Response) => {
    const body = isPlainObject(req.body) ? req.body : {};
    if (typeof body.clientId !== 'string' || typeof body.campusId !== 'string') {
      res.status(400).json({ ok: false, error: 'INVALID_CLIENT_OR_CAMPUS' });
      return;
    }
    const updated = bridge.reassignClientCampus(
      body.clientId,
      body.campusId,
      typeof body.classId === 'string' ? body.classId : undefined
    );
    res.json({ ok: true, updated: Boolean(updated), session: updated });
  });

  const distDir = path.resolve(process.cwd(), 'dist');
  const useStaticDist = process.env.NODE_ENV === 'production' && fs.existsSync(path.join(distDir, 'index.html'));

  let viteServer: Awaited<ReturnType<typeof createViteServer>> | null = null;

  if (useStaticDist) {
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/).*/, (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    viteServer = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(viteServer.middlewares);
  }

  const httpServer = http.createServer(app);
  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(uiPort, uiHost, () => {
      httpServer.removeListener('error', reject);
      resolve();
    });
  });

  const beacon = bridge.getBeaconStatus();
  const advertiseIp = beacon?.host ?? '127.0.0.1';
  console.info('================================================================');
  console.info(` LapManager PhongTinHoc Unified LAN Launcher (${useStaticDist ? 'Production' : 'Dev'})`);
  console.info(` • Giao diện Quản lý : http://${advertiseIp}:${uiPort} (localhost:${uiPort})`);
  console.info(` • WebSocket Bridge  : ws://${wsHost}:${wsPort}${wsPath} → LAN ws://${advertiseIp}:${wsPort}${wsPath}`);
  console.info(
    ` • UDP LAN Beacon    : ${beacon?.active ? `ON · udp/${beaconPort} → "${beacon.serverName}" (${beacon.roomCode})` : 'OFF'}`
  );
  console.info(` • Windows Firewall  : ${fw.status} — ${fw.message}`);
  console.info('================================================================');

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.info(`\n[Unified-LAN] Nhận tín hiệu ${signal}, đang dừng đồng bộ...`);
    if (viteServer) {
      await viteServer.close();
    }
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    await bridge.stop();
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

main().catch((err) => {
  console.error('[Unified-LAN] Khởi chạy thất bại:', err);
  process.exit(1);
});

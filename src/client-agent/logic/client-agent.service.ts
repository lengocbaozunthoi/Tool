import { ENVELOPE_SCHEMA_VERSION, ModuleEnvelope } from '../../core/types';
import {
  CleanupResultRecord,
  DEFAULT_LOCK_MESSAGE,
  QuickControlAction,
  QuickLaunchEntry,
} from '../../class-management/logic/contracts';
import {
  ClientConnectionConfig,
  ClientInboxMessage,
  DiscoveryMode,
  IndependentClientNodeState,
  ServerBeacon,
  TransportType,
} from '../../network-connector/logic/contracts';
import { transportChannel } from '../../network-connector/logic/transport-channel';

type Listener = () => void;

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'https://olm.vn';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function createInitialClientNode(params: {
  clientId: string;
  machineId: string;
  machineCode: string;
  localIp: string;
  subnet: string;
  transport: TransportType;
  studentName: string;
  seatIndex: number;
  activeApp: string;
}): IndependentClientNodeState {
  const now = new Date().toISOString();
  return {
    config: {
      clientId: params.clientId,
      machineId: params.machineId,
      machineCode: params.machineCode,
      localIp: params.localIp,
      subnet: params.subnet,
      transport: params.transport,
      targetServerName: 'phongtinhoc',
      port: 8765,
      discoveryMode: 'broadcast + subnet_scan + manual_ip',
      manualServerIp: '192.168.10.1',
    },
    connectionStatus: 'reconnecting',
    connectedServerName: null,
    connectedServerIp: null,
    discoveredBeacon: null,
    rttMs:
      params.transport === 'LAN'
        ? 4
        : params.transport === 'Wi-Fi'
        ? 16
        : 28,
    missedHeartbeats: 0,
    reconnectAttempts: 0,
    nextRetryInMs: 0,
    linkDown: false,
    runtime: {
      machineId: params.machineId,
      screenLocked: false,
      lockMessage: DEFAULT_LOCK_MESSAGE,
      blackScreen: false,
      inputLocked: false,
      internetBlocked: false,
      lanConnected: false,
      muted: false,
      volumeLevel: 75,
      previousVolume: 75,
      openApps: [params.activeApp],
      launchedItems: [],
      lastSyncedAt: now,
    },
    syncedSession: {
      campusName: 'Cơ sở Chính',
      className: 'Chưa chọn lớp',
      seatIndex: params.seatIndex,
      studentName: params.studentName,
      receivedFiles: [],
    },
    inboxMessages: [],
  };
}

/**
 * Trình quản lý các tiến trình Máy con (`client-agent`) chạy độc lập.
 * - Mỗi máy con tự giữ `ClientConnectionConfig` (tên máy con, tên máy chủ đích `phongtinhoc`,
 *   cổng `8765`, IP/Host dự phòng, kiểu đường truyền `'LAN' | 'Wi-Fi' | 'Khác router'`).
 * - Tuyệt đối không dùng chung state nội bộ của Máy chủ; mọi giao tiếp qua `transportChannel`.
 * - Không nạp sẵn máy con/học sinh mẫu giả lập; máy con sẽ được kết nối thật hoặc thêm mới từ Phòng kiểm thử.
 */
class ClientAgentManager {
  private clients: IndependentClientNodeState[] = [];
  private listeners = new Set<Listener>();
  private unsubscribers = new Map<string, () => void>();
  private seqCounter = 1;

  constructor() {
    transportChannel.onBeacon((beacon) => {
      this.handleBeaconReceived(beacon);
    });
  }

  private mountClient(client: IndependentClientNodeState): void {
    this.clients = [...this.clients, client];
    transportChannel.registerClientNic({
      clientId: client.config.clientId,
      machineCode: client.config.machineCode,
      ip: client.config.localIp,
      subnet: client.config.subnet,
      transport: client.config.transport,
      linkDown: client.linkDown,
    });

    const unsub = transportChannel.registerClientHandler(
      client.config.clientId,
      (envelope, meta) => {
        this.handleIncomingServerEnvelope(client.config.clientId, envelope, meta);
      }
    );
    this.unsubscribers.set(client.config.clientId, unsub);
  }

  getClients(): IndependentClientNodeState[] {
    return this.clients;
  }

  getClient(clientId: string): IndependentClientNodeState | undefined {
    return this.clients.find((c) => c.config.clientId === clientId);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    this.listeners.forEach((l) => l());
  }

  private updateClient(
    clientId: string,
    updater: (prev: IndependentClientNodeState) => IndependentClientNodeState
  ): void {
    this.clients = this.clients.map((c) =>
      c.config.clientId === clientId ? updater(c) : c
    );
    const updated = this.getClient(clientId);
    if (updated) {
      transportChannel.registerClientNic({
        clientId: updated.config.clientId,
        machineCode: updated.config.machineCode,
        ip: updated.config.localIp,
        subnet: updated.config.subnet,
        transport: updated.config.transport,
        linkDown: updated.linkDown,
      });
    }
    this.notify();
  }

  addVirtualClient(transport: TransportType): IndependentClientNodeState {
    const num = this.seqCounter++;
    const padded = num < 10 ? `0${num}` : `${num}`;
    const machineCode = `MAY-${padded}`;
    const clientId = `cli_may${padded}`;
    const localIp =
      transport === 'Khác router'
        ? `172.16.20.${10 + num}`
        : transport === 'Wi-Fi'
        ? `192.168.10.${40 + num}`
        : `192.168.10.${10 + num}`;
    const subnet =
      transport === 'Khác router' ? '172.16.20.0/24' : '192.168.10.0/24';

    const newClient = createInitialClientNode({
      clientId,
      machineId: `may_${padded}`,
      machineCode,
      localIp,
      subnet,
      transport,
      studentName: `Học sinh ${padded}`,
      seatIndex: ((num - 1) % 5) + 1,
      activeApp: 'Scratch 3.0',
    });

    this.mountClient(newClient);
    transportChannel.appendLog(
      'info',
      'client-agent',
      `Đã khởi tạo máy con ${machineCode} (${transport} · ${localIp}).`
    );
    this.sendHelloOrHeartbeat(clientId, 'HELLO');
    this.notify();
    return newClient;
  }

  removeVirtualClient(clientId: string): void {
    const target = this.getClient(clientId);
    if (!target || this.clients.length <= 1) return;
    const unsub = this.unsubscribers.get(clientId);
    if (unsub) unsub();
    this.unsubscribers.delete(clientId);
    transportChannel.unregisterClientNic(clientId);
    this.clients = this.clients.filter((c) => c.config.clientId !== clientId);
    transportChannel.appendLog(
      'warn',
      'client-agent',
      `Đã gỡ máy con ${target.config.machineCode} khỏi phòng kiểm thử.`
    );
    this.notify();
  }

  updateClientConfig(
    clientId: string,
    patch: Partial<ClientConnectionConfig>
  ): void {
    const prev = this.getClient(clientId);
    if (!prev) return;
    const nextConfig: ClientConnectionConfig = {
      ...prev.config,
      ...patch,
      machineCode:
        (patch.machineCode ?? prev.config.machineCode).trim() ||
        prev.config.machineCode,
      targetServerName:
        (patch.targetServerName ?? prev.config.targetServerName).trim() ||
        'phongtinhoc',
      port: Number(patch.port ?? prev.config.port) || 8765,
      manualServerIp:
        (patch.manualServerIp ?? prev.config.manualServerIp).trim() ||
        '192.168.10.1',
    };

    this.updateClient(clientId, (c) => ({
      ...c,
      config: nextConfig,
      connectionStatus: 'reconnecting',
      missedHeartbeats: 0,
    }));

    transportChannel.appendLog(
      'info',
      'client-agent',
      `${nextConfig.machineCode} cập nhật cấu hình kết nối → "${nextConfig.targetServerName}:${nextConfig.port}" (${nextConfig.transport}).`
    );
    this.sendHelloOrHeartbeat(clientId, 'RECONNECT');
  }

  syncSessionDisplay(
    clientId: string,
    patch: { className?: string; studentName?: string; seatIndex?: number }
  ): void {
    this.updateClient(clientId, (c) => ({
      ...c,
      syncedSession: {
        ...c.syncedSession,
        ...patch,
        lastDataSyncAt: new Date().toISOString(),
      },
    }));
  }

  applyDefaultServerTargetToAll(params: {
    targetServerName: string;
    port: number;
    discoveryMode: DiscoveryMode;
    manualServerIp: string;
  }): void {
    this.clients.forEach((c) => {
      this.updateClientConfig(c.config.clientId, {
        targetServerName: params.targetServerName,
        port: params.port,
        discoveryMode: params.discoveryMode,
        manualServerIp: params.manualServerIp,
      });
    });
  }

  toggleClientLink(clientId: string, linkDown?: boolean): void {
    const client = this.getClient(clientId);
    if (!client) return;
    const nextDown = linkDown ?? !client.linkDown;
    this.updateClient(clientId, (c) => ({
      ...c,
      linkDown: nextDown,
      connectionStatus: nextDown ? 'disconnected' : 'reconnecting',
      connectedServerName: nextDown ? null : c.connectedServerName,
      lastDisconnectReason: nextDown
        ? 'Cáp mạng / Wi-Fi trên máy con bị ngắt'
        : undefined,
      runtime: {
        ...c.runtime,
        lanConnected: !nextDown,
      },
    }));

    transportChannel.appendLog(
      nextDown ? 'error' : 'info',
      'client-agent',
      nextDown
        ? `${client.config.machineCode} bị ngắt kết nối mạng cục bộ (${client.config.transport}).`
        : `${client.config.machineCode} đã khôi phục kết nối — gửi gói RECONNECT tới máy chủ...`
    );

    if (!nextDown) {
      this.sendHelloOrHeartbeat(clientId, 'RECONNECT');
    }
  }

  /** Máy con chủ động gửi phản hồi kiểm thử ngược lên Máy chủ */
  sendFeedbackToServer(
    clientId: string,
    message = 'Em đã nhận thông báo từ Máy chủ'
  ): void {
    const client = this.getClient(clientId);
    if (!client) return;
    const now = new Date().toISOString();
    const cleanText = message.trim() || 'Phản hồi kiểm thử từ máy con';

    const envelope: ModuleEnvelope = {
      envelopeId: makeId('env'),
      correlationId: makeId('cor'),
      schemaVersion: ENVELOPE_SCHEMA_VERSION,
      channel: 'telemetry',
      fromModule: 'client-agent',
      toModule: 'server-node',
      eventOrCommand: 'CLIENT_FEEDBACK_MSG',
      targetMachineIds: [client.config.machineId],
      timestamp: now,
      payload: {
        clientId: client.config.clientId,
        machineCode: client.config.machineCode,
        text: cleanText,
        detail: cleanText,
      },
    };

    const res = transportChannel.sendClientToServer({
      lane: 'control',
      packetType: 'PING/MSG',
      fromClientId: client.config.clientId,
      fromMachineCode: client.config.machineCode,
      targetServerName: client.config.targetServerName,
      targetPort: client.config.port,
      targetManualIp: client.config.manualServerIp,
      discoveryMode: client.config.discoveryMode,
      summary: `Phản hồi(${client.config.machineCode}): "${cleanText}"`,
      envelope,
    });

    if (!res.delivered) {
      transportChannel.appendLog(
        'error',
        'client-agent',
        `${client.config.machineCode} không gửi được phản hồi: ${res.dropReason}`
      );
    } else {
      transportChannel.appendLog(
        'info',
        'client-agent',
        `${client.config.machineCode} đã gửi phản hồi kiểm thử lên Máy chủ (${res.rttMs}ms).`
      );
    }
  }

  private handleBeaconReceived(beacon: ServerBeacon): void {
    this.clients.forEach((client) => {
      if (client.linkDown) return;

      const nameMatches =
        beacon.serverName.toLowerCase() ===
        client.config.targetServerName.toLowerCase();
      const manualIpMatches =
        client.config.discoveryMode.includes('manual_ip') &&
        client.config.manualServerIp === beacon.serverIp;
      const portMatches = beacon.port === client.config.port;

      if ((nameMatches || manualIpMatches) && portMatches) {
        this.updateClient(client.config.clientId, (c) => ({
          ...c,
          discoveredBeacon: beacon,
        }));
        if (client.connectionStatus !== 'connected') {
          this.sendHelloOrHeartbeat(
            client.config.clientId,
            client.reconnectAttempts > 0 ? 'RECONNECT' : 'HELLO'
          );
        }
      }
    });
  }

  sendHelloOrHeartbeat(
    clientId: string,
    packetType: 'HELLO' | 'HEARTBEAT' | 'RECONNECT'
  ): void {
    const client = this.getClient(clientId);
    if (!client) return;
    const now = new Date().toISOString();

    const envelope: ModuleEnvelope = {
      envelopeId: makeId('env'),
      correlationId: makeId('cor'),
      schemaVersion: ENVELOPE_SCHEMA_VERSION,
      channel: 'telemetry',
      fromModule: 'client-agent',
      toModule: 'server-node',
      eventOrCommand:
        packetType === 'HELLO'
          ? 'CLIENT_HELLO'
          : packetType === 'RECONNECT'
          ? 'CLIENT_RECONNECT'
          : 'CLIENT_HEARTBEAT',
      targetMachineIds: [client.config.machineId],
      timestamp: now,
      payload: {
        clientId: client.config.clientId,
        machineId: client.config.machineId,
        machineCode: client.config.machineCode,
        ip: client.config.localIp,
        subnet: client.config.subnet,
        transport: client.config.transport,
        targetServerName: client.config.targetServerName,
        port: client.config.port,
        studentName: client.syncedSession.studentName,
        seatIndex: client.syncedSession.seatIndex,
      },
    };

    const result = transportChannel.sendClientToServer({
      lane: 'control',
      packetType,
      fromClientId: client.config.clientId,
      fromMachineCode: client.config.machineCode,
      targetServerName: client.config.targetServerName,
      targetPort: client.config.port,
      targetManualIp: client.config.manualServerIp,
      discoveryMode: client.config.discoveryMode,
      summary: `${packetType} → ${client.config.targetServerName}:${client.config.port}`,
      envelope,
    });

    if (result.delivered) {
      const wasDisconnected = client.connectionStatus !== 'connected';
      this.updateClient(clientId, (c) => ({
        ...c,
        connectionStatus: 'connected',
        connectedServerName: c.config.targetServerName,
        connectedServerIp:
          c.discoveredBeacon?.serverIp ?? c.config.manualServerIp,
        rttMs: result.rttMs,
        missedHeartbeats: 0,
        reconnectAttempts: 0,
        nextRetryInMs: 0,
        lastHeartbeatSentAt: now,
        lastDisconnectReason: undefined,
        runtime: {
          ...c.runtime,
          lanConnected: true,
          lastSyncedAt: now,
        },
      }));
      if (wasDisconnected && (packetType === 'HELLO' || packetType === 'RECONNECT')) {
        transportChannel.appendLog(
          'success',
          'client-agent',
          `${client.config.machineCode} (${client.config.transport}) đã kết nối với máy chủ "${client.config.targetServerName}" (${result.rttMs}ms).`
        );
      }
    } else {
      const nextMissed = client.missedHeartbeats + 1;
      const nextStatus =
        nextMissed >= 2 || client.linkDown ? 'disconnected' : 'reconnecting';
      this.updateClient(clientId, (c) => ({
        ...c,
        connectionStatus: nextStatus,
        connectedServerName:
          nextStatus === 'disconnected' ? null : c.connectedServerName,
        missedHeartbeats: nextMissed,
        reconnectAttempts: c.reconnectAttempts + 1,
        nextRetryInMs: 2000,
        lastHeartbeatSentAt: now,
        lastDisconnectReason: result.dropReason,
        runtime: {
          ...c.runtime,
          lanConnected: false,
        },
      }));
    }
  }

  tickAllClients(): void {
    this.clients.forEach((client) => {
      if (client.connectionStatus === 'connected') {
        this.sendHelloOrHeartbeat(client.config.clientId, 'HEARTBEAT');
      } else {
        this.sendHelloOrHeartbeat(
          client.config.clientId,
          client.reconnectAttempts > 0 ? 'RECONNECT' : 'HELLO'
        );
      }
    });
  }

  private pushInbox(
    clientId: string,
    msg: Omit<ClientInboxMessage, 'id' | 'receivedAt'>
  ): void {
    const entry: ClientInboxMessage = {
      id: makeId('msg'),
      receivedAt: new Date().toISOString(),
      ...msg,
    };
    this.updateClient(clientId, (c) => ({
      ...c,
      inboxMessages: [entry, ...c.inboxMessages].slice(0, 12),
    }));
  }

  private handleIncomingServerEnvelope(
    clientId: string,
    envelope: ModuleEnvelope,
    meta: { lane: 'control' | 'data'; rttMs: number }
  ): void {
    const client = this.getClient(clientId);
    if (!client) return;
    const now = new Date().toISOString();
    const payload = envelope.payload as Record<string, unknown>;

    if (envelope.eventOrCommand === 'SERVER_PING_MSG') {
      const text = String(payload.text ?? 'Tin nhắn kiểm thử từ Máy chủ');
      const sender = String(payload.senderName ?? 'Máy chủ');
      this.pushInbox(clientId, {
        from: sender,
        kind: 'message',
        text,
      });
      this.updateClient(clientId, (c) => ({
        ...c,
        rttMs: meta.rttMs,
        lastAckAt: now,
      }));
      this.sendAckToServer(
        clientId,
        envelope.correlationId,
        `Đã nhận tin nhắn "${text}"`
      );
      return;
    }

    if (envelope.eventOrCommand === 'DATA_SYNC_SESSION') {
      const campusName = String(
        payload.campusName ?? client.syncedSession.campusName
      );
      const className = String(
        payload.className ?? client.syncedSession.className
      );
      const receivedFiles = Array.isArray(payload.receivedFiles)
        ? payload.receivedFiles.map(String)
        : client.syncedSession.receivedFiles;

      this.updateClient(clientId, (c) => ({
        ...c,
        rttMs: meta.rttMs,
        syncedSession: {
          ...c.syncedSession,
          campusName,
          className,
          receivedFiles,
          lastDataSyncAt: now,
        },
      }));
      this.pushInbox(clientId, {
        from: 'Máy chủ (Kênh Data)',
        kind: 'command',
        text: `Đã đồng bộ lớp ${className} và ${receivedFiles.length} tệp học tập`,
      });
      this.sendAckToServer(
        clientId,
        envelope.correlationId,
        `Đã nhận dữ liệu lớp ${className} & ${receivedFiles.length} tệp`
      );
      return;
    }

    if (envelope.eventOrCommand.startsWith('QUICK_CONTROL_')) {
      const action = payload.action as QuickControlAction;
      let detail = 'Đã thực thi lệnh';

      this.updateClient(clientId, (c) => {
        const rt = { ...c.runtime, lanConnected: true, lastSyncedAt: now };

        switch (action) {
          case 'lock_screen': {
            rt.screenLocked = !rt.screenLocked;
            rt.lockMessage = String(
              payload.lockMessage ?? rt.lockMessage ?? DEFAULT_LOCK_MESSAGE
            );
            detail = rt.screenLocked
              ? `Đã khóa màn hình ("${rt.lockMessage}")`
              : 'Đã mở khóa màn hình';
            break;
          }
          case 'black_screen': {
            rt.blackScreen = !rt.blackScreen;
            detail = rt.blackScreen
              ? 'Đã phủ màn hình đen'
              : 'Đã bỏ màn hình đen';
            break;
          }
          case 'lock_input': {
            rt.inputLocked = !rt.inputLocked;
            detail = rt.inputLocked
              ? 'Đã khóa phím & chuột'
              : 'Đã mở khóa phím & chuột';
            break;
          }
          case 'toggle_internet': {
            rt.internetBlocked = !rt.internetBlocked;
            rt.lanConnected = true;
            detail = rt.internetBlocked
              ? 'Đã chặn Internet ngoài (giữ LAN máy chủ)'
              : 'Đã mở lại Internet';
            break;
          }
          case 'toggle_mute': {
            const nextMute = !rt.muted;
            const prevVol =
              rt.volumeLevel > 0 ? rt.volumeLevel : rt.previousVolume || 75;
            rt.muted = nextMute;
            rt.previousVolume = prevVol;
            rt.volumeLevel = nextMute ? 0 : prevVol;
            detail = nextMute
              ? 'Đã tắt tiếng (0%)'
              : `Đã bật tiếng (${prevVol}%)`;
            break;
          }
          case 'quick_launch': {
            const launchType = (payload.launchType as 'app' | 'url') ?? 'app';
            const rawTarget = String(
              payload.launchTarget ?? payload.appName ?? 'Scratch 3.0'
            );
            const target =
              launchType === 'url' ? normalizeUrl(rawTarget) : rawTarget;
            const label =
              String(payload.appName ?? '').trim() ||
              (launchType === 'url'
                ? target.replace(/^https?:\/\//i, '')
                : target);
            const displayLabel =
              launchType === 'url' ? `Web: ${label}` : label;
            const entry: QuickLaunchEntry = {
              id: makeId('ql'),
              type: launchType,
              label,
              target,
              status: 'success',
              message:
                launchType === 'url'
                  ? `Đã mở URL ${target}`
                  : `Đã khởi chạy ${label}`,
              launchedAt: now,
            };
            rt.openApps = [
              displayLabel,
              ...rt.openApps.filter((a) => a !== displayLabel),
            ].slice(0, 6);
            rt.launchedItems = [entry, ...rt.launchedItems].slice(0, 6);
            detail = entry.message;
            break;
          }
          case 'cleanup_apps': {
            const closedList = [...rt.openApps];
            const cleanupRes: CleanupResultRecord = {
              closedCount: closedList.length,
              cleanedApps: closedList,
              cleanedAt: now,
              mode: payload.cleanupMode === 'immediate' ? 'immediate' : 'ask',
            };
            rt.openApps = [];
            rt.lastCleanupResult = cleanupRes;
            detail = `Đã dọn dẹp ${closedList.length} ứng dụng đang mở`;
            break;
          }
          case 'refresh_state': {
            detail = 'Đã làm mới trạng thái & đồng bộ LAN';
            break;
          }
        }

        return {
          ...c,
          rttMs: meta.rttMs,
          lastAckAt: now,
          runtime: rt,
        };
      });

      this.pushInbox(clientId, {
        from: 'Máy chủ (Lệnh)',
        kind: 'command',
        text: detail,
      });
      this.sendAckToServer(clientId, envelope.correlationId, detail);
    }
  }

  private sendAckToServer(
    clientId: string,
    correlationId: string,
    detail: string
  ): void {
    const client = this.getClient(clientId);
    if (!client) return;
    const now = new Date().toISOString();

    const ackEnvelope: ModuleEnvelope = {
      envelopeId: makeId('env'),
      correlationId,
      schemaVersion: ENVELOPE_SCHEMA_VERSION,
      channel: 'telemetry',
      fromModule: 'client-agent',
      toModule: 'server-node',
      eventOrCommand: 'CLIENT_COMMAND_ACK',
      targetMachineIds: [client.config.machineId],
      timestamp: now,
      payload: {
        clientId: client.config.clientId,
        machineCode: client.config.machineCode,
        detail,
      },
    };

    transportChannel.sendClientToServer({
      lane: 'control',
      packetType: 'ACK',
      fromClientId: client.config.clientId,
      fromMachineCode: client.config.machineCode,
      targetServerName: client.config.targetServerName,
      targetPort: client.config.port,
      targetManualIp: client.config.manualServerIp,
      discoveryMode: client.config.discoveryMode,
      summary: `ACK(${client.config.machineCode}): ${detail}`,
      envelope: ackEnvelope,
    });
  }
}

export const clientAgentManager = new ClientAgentManager();

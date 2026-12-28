import { eventBus } from '../../core/event-bus/EventBus';
import { ENVELOPE_SCHEMA_VERSION, ModuleEnvelope } from '../../core/types';
import {
  DEFAULT_LOCK_MESSAGE,
  QuickControlAction,
} from '../../class-management/logic/contracts';
import { QuickControlOptions } from '../../class-management/logic/quick-controls.service';
import { classManagementStore } from '../../class-management/logic/state-store';
import {
  ConnectedClientSession,
  NetworkInterfacePreset,
  RoomNetworkConfig,
  ServerAckLogRecord,
  ServerBeacon,
  ServerDispatchedCommandRecord,
  ServerNodeState,
  TransportType,
} from '../../network-connector/logic/contracts';
import { transportChannel } from '../../network-connector/logic/transport-channel';

type Listener = () => void;

const STORAGE_KEY_ROOM_CONFIG = 'dclab_room_network_config_v2';

export const NETWORK_INTERFACE_PRESETS: NetworkInterfacePreset[] = [
  {
    id: 'lan_main',
    label: 'Ethernet LAN Phòng máy (Tự động phát hiện)',
    hostIp: '192.168.10.1',
    subnetCidr: '192.168.10.0/24',
    routeHint: 'LAN',
  },
  {
    id: 'wifi_lab',
    label: 'Wi-Fi Giáo viên / AP Phòng Tin học',
    hostIp: '192.168.1.10',
    subnetCidr: '192.168.1.0/24',
    routeHint: 'Wi-Fi',
  },
  {
    id: 'routed_vlan',
    label: 'Cổng định tuyến liên VLAN (Khác router thông tuyến)',
    hostIp: '10.10.0.1',
    subnetCidr: '10.10.0.0/24',
    routeHint: 'Khác router',
  },
];

const DEFAULT_ROOM_CONFIG: RoomNetworkConfig = {
  serverName: 'phongtinhoc',
  roomName: 'Phòng Tin học 1',
  roomCode: 'PTH01',
  port: 8765,
  networkInterface: 'lan_main',
  hostIp: '192.168.10.1',
  discoveryMode: 'broadcast + subnet_scan + manual_ip',
  heartbeatIntervalMs: 2500,
  reconnectBackoffMs: 2000,
  missedHeartbeatThreshold: 2,
  manualServerIp: '192.168.10.1',
  subnetCidr: '192.168.10.0/24',
};

function loadInitialRoomConfig(): RoomNetworkConfig {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(STORAGE_KEY_ROOM_CONFIG);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<RoomNetworkConfig>;
        return { ...DEFAULT_ROOM_CONFIG, ...parsed };
      }
    }
  } catch {
    // Bỏ qua lỗi đọc localStorage, dùng mặc định
  }
  return { ...DEFAULT_ROOM_CONFIG };
}

function persistRoomConfig(cfg: RoomNetworkConfig): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY_ROOM_CONFIG, JSON.stringify(cfg));
    }
  } catch {
    // Bỏ qua nếu trình duyệt chặn localStorage
  }
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Tầng logic độc lập phía Máy chủ (`server-node`).
 * - Quản lý cấu hình phòng/máy chủ (`phongtinhoc`, cổng `8765`, IP/card mạng, cơ chế dò tìm),
 *   `ActiveSessionContext`, `ConnectedClientSessions`, nhật ký lệnh và phản hồi `ACK`.
 * - Tuyệt đối không dùng chung hay sửa trực tiếp state nội bộ của `client-agent`.
 */
class ServerNodeService {
  private state: ServerNodeState;
  private listeners = new Set<Listener>();

  constructor() {
    const config = loadInitialRoomConfig();
    const cmState = classManagementStore.getState();
    const campus = cmState.tables.campuses.find(
      (c) => c.id === cmState.context.campusId
    );
    const cls = cmState.tables.classes.find(
      (c) => c.id === cmState.context.classId
    );

    this.state = {
      serverId: 'srv_main',
      powerStatus: 'running',
      config,
      activeSession: cmState.context,
      campusName: campus?.name ?? 'Cơ sở Chính',
      className: cls?.name ?? 'Chưa chọn lớp',
      sessions: {},
      selectedClientIds: [],
      defaultLockMessage: cmState.defaultLockMessage || DEFAULT_LOCK_MESSAGE,
      cleanupConfirmMode: cmState.cleanupConfirmMode,
      lastBeaconAt: new Date().toISOString(),
      commandHistory: [],
      ackLogs: [],
    };

    this.syncEndpointRegistration();

    transportChannel.registerServerHandler((pkt) => {
      this.handleIncomingClientPacket(pkt);
    });

    classManagementStore.subscribe(() => {
      const nextCm = classManagementStore.getState();
      const nextCampus = nextCm.tables.campuses.find(
        (c) => c.id === nextCm.context.campusId
      );
      const nextClass = nextCm.tables.classes.find(
        (c) => c.id === nextCm.context.classId
      );
      const contextChanged =
        nextCm.context.campusId !== this.state.activeSession.campusId ||
        nextCm.context.classId !== this.state.activeSession.classId;

      if (contextChanged) {
        this.state = {
          ...this.state,
          activeSession: nextCm.context,
          campusName: nextCampus?.name ?? this.state.campusName,
          className: nextClass?.name ?? 'Chưa chọn lớp',
        };
        this.notify();
        this.emitBeacon();
        this.pushSessionDataToClients();
      }
    });
  }

  getState(): ServerNodeState {
    return this.state;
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

  private syncEndpointRegistration(): void {
    transportChannel.registerServerEndpoint({
      serverId: this.state.serverId,
      serverName: this.state.config.serverName,
      serverIp: this.state.config.hostIp || this.state.config.manualServerIp,
      port: this.state.config.port,
      status: this.state.powerStatus,
    });
  }

  updateConfig(patch: Partial<RoomNetworkConfig>): void {
    const prev = this.state.config;
    const nextHostIp =
      (patch.hostIp ?? patch.manualServerIp ?? prev.hostIp).trim() ||
      '192.168.10.1';

    const nextConfig: RoomNetworkConfig = {
      ...prev,
      ...patch,
      serverName: (patch.serverName ?? prev.serverName).trim() || 'phongtinhoc',
      roomName: (patch.roomName ?? prev.roomName).trim() || 'Phòng Tin học 1',
      roomCode: (patch.roomCode ?? prev.roomCode).trim() || 'PTH01',
      port: Number(patch.port ?? prev.port) || 8765,
      hostIp: nextHostIp,
      manualServerIp: nextHostIp,
      heartbeatIntervalMs: Math.max(
        1000,
        Number(patch.heartbeatIntervalMs ?? prev.heartbeatIntervalMs) || 2500
      ),
      reconnectBackoffMs: Math.max(
        800,
        Number(patch.reconnectBackoffMs ?? prev.reconnectBackoffMs) || 2000
      ),
    };

    const renamed = prev.serverName !== nextConfig.serverName;
    const portChanged = prev.port !== nextConfig.port;

    this.state = {
      ...this.state,
      config: nextConfig,
    };
    persistRoomConfig(nextConfig);
    this.syncEndpointRegistration();

    if (renamed || portChanged) {
      transportChannel.appendLog(
        'warn',
        'server-node',
        `Máy chủ đổi định danh thành "${nextConfig.serverName}:${nextConfig.port}". Các máy con cần khớp tên/cổng hoặc dò lại beacon.`
      );
      const updatedSessions: Record<string, ConnectedClientSession> = {};
      for (const [cid, s] of Object.entries(this.state.sessions)) {
        const stillMatches =
          s.targetServerName.toLowerCase() ===
            nextConfig.serverName.toLowerCase() && s.port === nextConfig.port;
        updatedSessions[cid] = stillMatches
          ? s
          : { ...s, status: 'reconnecting' };
      }
      this.state = { ...this.state, sessions: updatedSessions };
    } else {
      transportChannel.appendLog(
        'info',
        'server-node',
        `Đã lưu cấu hình phòng "${nextConfig.roomName}" (${nextConfig.roomCode} · ${nextConfig.hostIp}:${nextConfig.port}).`
      );
    }

    this.notify();
    this.emitBeacon();
  }

  resetDefaultConfig(): void {
    this.updateConfig({ ...DEFAULT_ROOM_CONFIG });
  }

  setPowerStatus(status: 'running' | 'stopped'): void {
    if (this.state.powerStatus === status) return;
    const nextSessions: Record<string, ConnectedClientSession> = {};
    for (const [cid, s] of Object.entries(this.state.sessions)) {
      nextSessions[cid] =
        status === 'stopped' ? { ...s, status: 'disconnected' } : s;
    }

    this.state = {
      ...this.state,
      powerStatus: status,
      sessions: nextSessions,
    };
    this.syncEndpointRegistration();

    transportChannel.appendLog(
      status === 'running' ? 'success' : 'error',
      'server-node',
      status === 'running'
        ? `Máy chủ "${this.state.config.serverName}:${this.state.config.port}" đang hoạt động.`
        : `Máy chủ "${this.state.config.serverName}" đã tạm dừng — các máy con mất kết nối.`
    );
    this.notify();
    if (status === 'running') {
      this.emitBeacon();
    }
  }

  toggleClientSelection(clientId: string): void {
    const exists = this.state.selectedClientIds.includes(clientId);
    this.state = {
      ...this.state,
      selectedClientIds: exists
        ? this.state.selectedClientIds.filter((id) => id !== clientId)
        : [...this.state.selectedClientIds, clientId],
    };
    this.notify();
  }

  setSelectedClientIds(clientIds: string[]): void {
    this.state = {
      ...this.state,
      selectedClientIds: clientIds,
    };
    this.notify();
  }

  setDefaultLockMessage(message: string): void {
    this.state = {
      ...this.state,
      defaultLockMessage: message.trim() || DEFAULT_LOCK_MESSAGE,
    };
    this.notify();
  }

  emitBeacon(): void {
    if (this.state.powerStatus === 'stopped') return;
    const now = new Date().toISOString();
    const beacon: ServerBeacon = {
      serverId: this.state.serverId,
      serverName: this.state.config.serverName,
      roomName: this.state.config.roomName,
      roomCode: this.state.config.roomCode,
      serverIp: this.state.config.hostIp || this.state.config.manualServerIp,
      port: this.state.config.port,
      status: this.state.powerStatus,
      campusId: this.state.activeSession.campusId,
      campusName: this.state.campusName,
      activeClassId: this.state.activeSession.classId,
      activeClassName: this.state.className,
      emittedAt: now,
    };
    this.state = { ...this.state, lastBeaconAt: now };
    transportChannel.emitBeacon(beacon);
    this.notify();
  }

  evaluateSessionTimeouts(): void {
    if (this.state.powerStatus === 'stopped') return;
    const nowMs = Date.now();
    const interval = this.state.config.heartbeatIntervalMs;
    const threshold = this.state.config.missedHeartbeatThreshold;
    let changed = false;

    const nextSessions: Record<string, ConnectedClientSession> = {};
    for (const [cid, session] of Object.entries(this.state.sessions)) {
      const elapsed = nowMs - new Date(session.lastHeartbeatAt).getTime();
      const missed = Math.max(0, Math.floor(elapsed / interval));
      let nextStatus = session.status;
      if (missed >= threshold + 1) {
        nextStatus = 'disconnected';
      } else if (missed >= 1) {
        nextStatus = 'reconnecting';
      }

      if (nextStatus !== session.status || missed !== session.missedHeartbeats) {
        changed = true;
        if (nextStatus === 'disconnected' && session.status !== 'disconnected') {
          transportChannel.appendLog(
            'error',
            'server-node',
            `Máy ${session.machineCode} mất ${missed} nhịp HEARTBEAT — chuyển sang Chưa kết nối với máy chủ.`
          );
        }
        nextSessions[cid] = {
          ...session,
          missedHeartbeats: missed,
          status: nextStatus,
        };
      } else {
        nextSessions[cid] = session;
      }
    }

    if (changed) {
      this.state = { ...this.state, sessions: nextSessions };
      this.notify();
    }
  }

  private handleIncomingClientPacket(params: {
    packetType: string;
    fromClientId: string;
    rttMs: number;
    envelope?: ModuleEnvelope;
  }): void {
    if (this.state.powerStatus === 'stopped' || !params.envelope) return;

    const now = new Date().toISOString();
    const payload = params.envelope.payload as Record<string, unknown>;

    if (
      params.packetType === 'HELLO' ||
      params.packetType === 'HEARTBEAT' ||
      params.packetType === 'RECONNECT'
    ) {
      const machineId = String(payload.machineId ?? params.fromClientId);
      const machineCode = String(payload.machineCode ?? params.fromClientId);
      const ip = String(payload.ip ?? '192.168.10.x');
      const subnet = String(payload.subnet ?? '192.168.10.0/24');
      const transport = (payload.transport as TransportType) ?? 'LAN';
      const targetServerName = String(
        payload.targetServerName ?? this.state.config.serverName
      );
      const port = Number(payload.port ?? this.state.config.port);
      const activeStudentName = String(
        payload.studentName ?? 'Học sinh thực hành'
      );
      const seatIndex = Number(payload.seatIndex ?? 1);

      const prevSession = this.state.sessions[params.fromClientId];
      const wasOffline = !prevSession || prevSession.status !== 'connected';

      const nextSession: ConnectedClientSession = {
        clientId: params.fromClientId,
        machineId,
        machineCode,
        ip,
        subnet,
        transport,
        rttMs: params.rttMs,
        status: 'connected',
        missedHeartbeats: 0,
        lastHeartbeatAt: now,
        joinedAt: prevSession?.joinedAt ?? now,
        targetServerName,
        port,
        activeStudentName,
        seatIndex,
        lastAckSummary: prevSession?.lastAckSummary,
      };

      this.state = {
        ...this.state,
        sessions: {
          ...this.state.sessions,
          [params.fromClientId]: nextSession,
        },
      };

      if (wasOffline) {
        transportChannel.appendLog(
          'success',
          'server-node',
          `Máy ${machineCode} (${transport} · ${ip}) đã kết nối tới máy chủ "${this.state.config.serverName}".`
        );
      }
      this.notify();
      return;
    }

    if (
      params.packetType === 'ACK' ||
      params.packetType === 'ERROR' ||
      params.packetType === 'PING/MSG'
    ) {
      const corrId = params.envelope.correlationId;
      const isError = params.packetType === 'ERROR';
      const machineCode = String(payload.machineCode ?? params.fromClientId);
      const detail = String(
        payload.detail ?? payload.text ?? 'Đã nhận phản hồi'
      );
      const existingSession = this.state.sessions[params.fromClientId];

      const ackEntry: ServerAckLogRecord = {
        id: makeId('ack'),
        fromClientId: params.fromClientId,
        fromMachineCode: existingSession?.machineCode ?? machineCode,
        kind: params.packetType === 'PING/MSG' ? 'FEEDBACK' : 'ACK',
        message: detail,
        rttMs: params.rttMs,
        timestamp: now,
      };

      const nextSessions = existingSession
        ? {
            ...this.state.sessions,
            [params.fromClientId]: {
              ...existingSession,
              rttMs: params.rttMs,
              lastAckSummary: detail,
            },
          }
        : this.state.sessions;

      const nextHistory = this.state.commandHistory.map((cmd) => {
        if (cmd.correlationId !== corrId) return cmd;
        return {
          ...cmd,
          ackedClientIds:
            !isError && !cmd.ackedClientIds.includes(params.fromClientId)
              ? [...cmd.ackedClientIds, params.fromClientId]
              : cmd.ackedClientIds,
          errorClientIds:
            isError && !cmd.errorClientIds.includes(params.fromClientId)
              ? [...cmd.errorClientIds, params.fromClientId]
              : cmd.errorClientIds,
        };
      });

      this.state = {
        ...this.state,
        sessions: nextSessions,
        commandHistory: nextHistory,
        ackLogs: [ackEntry, ...this.state.ackLogs].slice(0, 40),
      };
      this.notify();
    }
  }

  resolveTargetSessions(explicitClientIds?: string[]): ConnectedClientSession[] {
    const allSessions = Object.values(this.state.sessions);
    if (explicitClientIds && explicitClientIds.length > 0) {
      const set = new Set(explicitClientIds);
      return allSessions.filter((s) => set.has(s.clientId));
    }
    if (this.state.selectedClientIds.length > 0) {
      const set = new Set(this.state.selectedClientIds);
      return allSessions.filter((s) => set.has(s.clientId));
    }
    const connected = allSessions.filter((s) => s.status === 'connected');
    return connected.length > 0 ? connected : allSessions;
  }

  /**
   * Máy chủ gửi tin nhắn / PING kiểm thử tới máy con được chọn hoặc toàn bộ máy đang kết nối.
   */
  dispatchTestMessage(
    message: string,
    explicitClientIds?: string[]
  ): void {
    if (this.state.powerStatus === 'stopped') {
      transportChannel.appendLog(
        'error',
        'server-node',
        'Không thể gửi tin nhắn kiểm thử vì Máy chủ đang tạm dừng.'
      );
      return;
    }

    const targets = this.resolveTargetSessions(explicitClientIds);
    if (targets.length === 0) {
      transportChannel.appendLog(
        'warn',
        'server-node',
        'Chưa có máy con nào đang kết nối để gửi tin nhắn kiểm thử.'
      );
      return;
    }

    const cleanText =
      message.trim() || 'Kiểm tra kết nối từ Máy chủ phòng Tin học';
    const correlationId = makeId('cor');
    const commandId = makeId('cmd');
    const now = new Date().toISOString();

    const record: ServerDispatchedCommandRecord = {
      commandId,
      correlationId,
      lane: 'control',
      eventOrCommand: 'SERVER_PING_MSG',
      summary: `Tin nhắn "${cleanText}" → ${targets.map((t) => t.machineCode).join(', ')}`,
      targetClientIds: targets.map((t) => t.clientId),
      ackedClientIds: [],
      errorClientIds: [],
      sentAt: now,
    };

    this.state = {
      ...this.state,
      commandHistory: [record, ...this.state.commandHistory].slice(0, 30),
    };
    this.notify();

    const busEnvelope = eventBus.emit({
      fromModule: 'server-node',
      toModule: 'client-agent',
      channel: 'command',
      eventOrCommand: 'SERVER_PING_MSG',
      targetMachineIds: targets.map((t) => t.machineId),
      correlationId,
      payload: {
        senderName: this.state.config.serverName,
        text: cleanText,
      },
    });

    for (const target of targets) {
      const env: ModuleEnvelope = {
        ...busEnvelope,
        envelopeId: makeId('env'),
        schemaVersion: ENVELOPE_SCHEMA_VERSION,
        targetMachineIds: [target.machineId],
      };

      const res = transportChannel.sendServerToClient({
        lane: 'control',
        packetType: 'PING/MSG',
        targetClientId: target.clientId,
        targetMachineCode: target.machineCode,
        summary: `PING/MSG "${cleanText}" → ${target.machineCode}`,
        envelope: env,
      });

      if (!res.delivered) {
        this.state = {
          ...this.state,
          commandHistory: this.state.commandHistory.map((h) =>
            h.commandId === commandId
              ? {
                  ...h,
                  errorClientIds: [...h.errorClientIds, target.clientId],
                }
              : h
          ),
        };
      }
    }
    this.notify();
  }

  dispatchQuickControl(
    action: QuickControlAction,
    options?: QuickControlOptions,
    explicitClientIds?: string[]
  ): void {
    if (this.state.powerStatus === 'stopped') {
      transportChannel.appendLog(
        'error',
        'server-node',
        'Không thể gửi lệnh điều khiển vì Máy chủ đang tạm dừng.'
      );
      return;
    }

    const targets = this.resolveTargetSessions(explicitClientIds);
    if (targets.length === 0) {
      transportChannel.appendLog(
        'warn',
        'server-node',
        'Chưa có máy con nào trong phiên kết nối để gửi lệnh.'
      );
      return;
    }

    const correlationId = makeId('cor');
    const commandId = makeId('cmd');
    const now = new Date().toISOString();
    const lockMsg =
      options?.lockMessage?.trim() || this.state.defaultLockMessage;

    if (action === 'lock_screen' && options?.lockMessage) {
      this.state = { ...this.state, defaultLockMessage: lockMsg };
    }

    const summary = `Lệnh ${action} → ${targets.map((t) => t.machineCode).join(', ')}`;
    const record: ServerDispatchedCommandRecord = {
      commandId,
      correlationId,
      lane: 'control',
      eventOrCommand: `QUICK_CONTROL_${action.toUpperCase()}`,
      summary,
      targetClientIds: targets.map((t) => t.clientId),
      ackedClientIds: [],
      errorClientIds: [],
      sentAt: now,
    };

    this.state = {
      ...this.state,
      commandHistory: [record, ...this.state.commandHistory].slice(0, 30),
    };
    this.notify();

    const busEnvelope = eventBus.emit({
      fromModule: 'server-node',
      toModule: 'client-agent',
      channel: 'command',
      eventOrCommand: `QUICK_CONTROL_${action.toUpperCase()}`,
      targetMachineIds: targets.map((t) => t.machineId),
      correlationId,
      payload: {
        action,
        lockMessage: lockMsg,
        launchType: options?.launchType ?? 'app',
        appName: options?.appName,
        launchTarget: options?.launchTarget,
        cleanupMode: options?.cleanupMode ?? this.state.cleanupConfirmMode,
        toggledHint: true,
      },
    });

    for (const target of targets) {
      const env: ModuleEnvelope = {
        ...busEnvelope,
        envelopeId: makeId('env'),
        schemaVersion: ENVELOPE_SCHEMA_VERSION,
        targetMachineIds: [target.machineId],
      };

      const res = transportChannel.sendServerToClient({
        lane: 'control',
        packetType: 'COMMAND',
        targetClientId: target.clientId,
        targetMachineCode: target.machineCode,
        summary: `Lệnh(${action}) → ${target.machineCode}`,
        envelope: env,
      });

      if (!res.delivered) {
        this.state = {
          ...this.state,
          commandHistory: this.state.commandHistory.map((h) =>
            h.commandId === commandId
              ? {
                  ...h,
                  errorClientIds: [...h.errorClientIds, target.clientId],
                }
              : h
          ),
        };
      }
    }
    this.notify();
  }

  pushSessionDataToClients(
    fileNames: string[] = [],
    explicitClientIds?: string[]
  ): void {
    if (this.state.powerStatus === 'stopped') return;
    const targets = this.resolveTargetSessions(explicitClientIds);
    if (targets.length === 0) return;

    const correlationId = makeId('cor');
    const now = new Date().toISOString();

    for (const target of targets) {
      const envelope: ModuleEnvelope = {
        envelopeId: makeId('env'),
        correlationId,
        schemaVersion: ENVELOPE_SCHEMA_VERSION,
        channel: 'event',
        fromModule: 'server-node',
        toModule: 'client-agent',
        eventOrCommand: 'DATA_SYNC_SESSION',
        targetMachineIds: [target.machineId],
        timestamp: now,
        payload: {
          campusName: this.state.campusName,
          className: this.state.className,
          receivedFiles: fileNames,
        },
      };

      transportChannel.sendServerToClient({
        lane: 'data',
        packetType: 'DATA_SYNC',
        targetClientId: target.clientId,
        targetMachineCode: target.machineCode,
        summary: `Đồng bộ lớp ${this.state.className} (${fileNames.length} tệp) → ${target.machineCode}`,
        envelope,
      });
    }
  }
}

export const serverNodeService = new ServerNodeService();

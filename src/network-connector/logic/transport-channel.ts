import { ModuleEnvelope } from '../../core/types';
import {
  ConnectionEventLog,
  NetworkFaultSettings,
  NetworkLane,
  NetworkPacketRecord,
  PacketType,
  ServerBeacon,
  TransportType,
} from './contracts';

type Listener = () => void;

export interface TransportDeliveryResult {
  delivered: boolean;
  rttMs: number;
  dropReason?: string;
  packet: NetworkPacketRecord;
}

export interface ServerEndpointRegistration {
  serverId: string;
  serverName: string;
  serverIp: string;
  port: number;
  status: 'running' | 'stopped';
}

export interface ClientNicRegistration {
  clientId: string;
  machineCode: string;
  ip: string;
  subnet: string;
  transport: TransportType;
  linkDown: boolean;
}

const BASE_RTT_BY_TRANSPORT: Record<TransportType, number> = {
  LAN: 4,
  'Wi-Fi': 16,
  'Khác router': 28,
};

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Kênh truyền tải chuẩn hóa (`TransportChannel`) đóng vai trò Switch/Router ảo
 * tách biệt hoàn toàn ranh giới giữa Máy chủ (`server-node`) và Máy con (`client-agent`).
 */
class VirtualTransportChannel {
  private faultSettings: NetworkFaultSettings = {
    roomLinkDown: false,
    extraLatencyMs: 0,
    packetLossPct: 0,
    autoTickEnabled: true,
  };

  private serverEndpoint: ServerEndpointRegistration = {
    serverId: 'srv_main',
    serverName: 'phongtinhoc',
    serverIp: '192.168.10.1',
    port: 8765,
    status: 'running',
  };

  private clientNics = new Map<string, ClientNicRegistration>();
  private packets: NetworkPacketRecord[] = [];
  private connectionLogs: ConnectionEventLog[] = [];
  private latestBeacon: ServerBeacon | null = null;
  private listeners = new Set<Listener>();

  private clientCommandHandlers = new Map<
    string,
    (envelope: ModuleEnvelope, meta: { lane: NetworkLane; rttMs: number }) => void
  >();
  private clientBeaconListeners = new Set<(beacon: ServerBeacon) => void>();
  private serverPacketHandler:
    | ((params: {
        packetType: PacketType;
        lane: NetworkLane;
        fromClientId: string;
        rttMs: number;
        envelope?: ModuleEnvelope;
      }) => void)
    | null = null;

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    this.listeners.forEach((l) => l());
  }

  registerServerEndpoint(endpoint: ServerEndpointRegistration): void {
    this.serverEndpoint = { ...endpoint };
    this.notify();
  }

  getServerEndpoint(): ServerEndpointRegistration {
    return this.serverEndpoint;
  }

  registerClientNic(nic: ClientNicRegistration): void {
    this.clientNics.set(nic.clientId, { ...nic });
  }

  unregisterClientNic(clientId: string): void {
    this.clientNics.delete(clientId);
  }

  getFaultSettings(): NetworkFaultSettings {
    return this.faultSettings;
  }

  updateFaultSettings(patch: Partial<NetworkFaultSettings>): void {
    const prev = this.faultSettings;
    this.faultSettings = { ...prev, ...patch };
    if (
      patch.roomLinkDown !== undefined &&
      patch.roomLinkDown !== prev.roomLinkDown
    ) {
      this.appendLog(
        patch.roomLinkDown ? 'error' : 'success',
        'network-connector',
        patch.roomLinkDown
          ? 'Đã ngắt kết nối mạng toàn phòng (LAN / Wi-Fi / Khác router bị cô lập).'
          : 'Đã khôi phục hạ tầng mạng toàn phòng.'
      );
    }
    this.notify();
  }

  getPackets(): NetworkPacketRecord[] {
    return this.packets;
  }

  clearPackets(): void {
    this.packets = [];
    this.notify();
  }

  getConnectionLogs(): ConnectionEventLog[] {
    return this.connectionLogs;
  }

  getLatestBeacon(): ServerBeacon | null {
    return this.latestBeacon;
  }

  appendLog(
    level: ConnectionEventLog['level'],
    source: ConnectionEventLog['source'],
    message: string
  ): void {
    const entry: ConnectionEventLog = {
      id: makeId('clog'),
      level,
      source,
      message,
      timestamp: new Date().toISOString(),
    };
    this.connectionLogs = [entry, ...this.connectionLogs].slice(0, 120);
    this.notify();
  }

  private recordPacket(packet: NetworkPacketRecord): void {
    this.packets = [packet, ...this.packets].slice(0, 150);
    this.notify();
  }

  computeRtt(transport: TransportType, lane: NetworkLane): number {
    const base = BASE_RTT_BY_TRANSPORT[transport];
    const jitter = Math.floor(Math.random() * 5);
    const laneOverhead = lane === 'data' ? 12 : 0;
    return base + jitter + laneOverhead + this.faultSettings.extraLatencyMs;
  }

  private checkLinkDrop(nic: ClientNicRegistration | undefined): string | undefined {
    if (this.serverEndpoint.status === 'stopped') {
      return 'Máy chủ đang tạm dừng (Port đóng)';
    }
    if (this.faultSettings.roomLinkDown) {
      return 'Mất kết nối mạng toàn phòng';
    }
    if (!nic) {
      return 'Không tìm thấy card mạng máy con trên switch ảo';
    }
    if (nic.linkDown) {
      return 'Máy con bị ngắt cáp mạng / Wi-Fi';
    }
    if (
      this.faultSettings.packetLossPct > 0 &&
      Math.random() * 100 < this.faultSettings.packetLossPct
    ) {
      return `Rớt gói tin mô phỏng (${this.faultSettings.packetLossPct}%)`;
    }
    return undefined;
  }

  registerServerHandler(
    handler: (params: {
      packetType: PacketType;
      lane: NetworkLane;
      fromClientId: string;
      rttMs: number;
      envelope?: ModuleEnvelope;
    }) => void
  ): void {
    this.serverPacketHandler = handler;
  }

  registerClientHandler(
    clientId: string,
    handler: (
      envelope: ModuleEnvelope,
      meta: { lane: NetworkLane; rttMs: number }
    ) => void
  ): () => void {
    this.clientCommandHandlers.set(clientId, handler);
    return () => {
      this.clientCommandHandlers.delete(clientId);
    };
  }

  onBeacon(listener: (beacon: ServerBeacon) => void): () => void {
    this.clientBeaconListeners.add(listener);
    return () => {
      this.clientBeaconListeners.delete(listener);
    };
  }

  /** Máy chủ phát gói quảng bá ServerBeacon định kỳ */
  emitBeacon(beacon: ServerBeacon): void {
    this.latestBeacon = beacon;
    if (beacon.status === 'stopped' || this.faultSettings.roomLinkDown) {
      this.notify();
      return;
    }

    this.recordPacket({
      packetId: makeId('pkt'),
      lane: 'control',
      packetType: 'BEACON',
      fromNode: `${beacon.serverName}:${beacon.port}`,
      toNode: 'Quảng bá (LAN / Wi-Fi / Khác router)',
      rttMs: 1,
      dropped: false,
      summary: `Quảng bá "${beacon.serverName}" (${beacon.roomCode} · ${beacon.serverIp}:${beacon.port})`,
      timestamp: beacon.emittedAt,
    });

    this.clientBeaconListeners.forEach((cb) => cb(beacon));
  }

  /** Máy chủ gửi gói tin qua switch ảo tới đúng máy con */
  sendServerToClient(params: {
    lane: NetworkLane;
    packetType: PacketType;
    targetClientId: string;
    targetMachineCode: string;
    summary: string;
    envelope: ModuleEnvelope;
  }): TransportDeliveryResult {
    const nic = this.clientNics.get(params.targetClientId);
    const transport: TransportType = nic?.transport ?? 'LAN';
    const rttMs = this.computeRtt(transport, params.lane);
    const dropReason = this.checkLinkDrop(nic);

    const packet: NetworkPacketRecord = {
      packetId: makeId('pkt'),
      correlationId: params.envelope.correlationId,
      lane: params.lane,
      packetType: params.packetType,
      fromNode: `${this.serverEndpoint.serverName}:${this.serverEndpoint.port}`,
      toNode: params.targetMachineCode,
      transport,
      rttMs,
      dropped: Boolean(dropReason),
      dropReason,
      summary: params.summary,
      envelope: params.envelope,
      timestamp: new Date().toISOString(),
    };

    this.recordPacket(packet);

    if (dropReason) {
      return { delivered: false, rttMs, dropReason, packet };
    }

    const handler = this.clientCommandHandlers.get(params.targetClientId);
    if (!handler) {
      return {
        delivered: false,
        rttMs,
        dropReason: 'Agent máy con chưa mở cổng lắng nghe',
        packet,
      };
    }

    handler(params.envelope, { lane: params.lane, rttMs });
    return { delivered: true, rttMs, packet };
  }

  /** Máy con gửi gói tin (HELLO, HEARTBEAT, RECONNECT, PING/MSG, ACK, ERROR) tới Máy chủ */
  sendClientToServer(params: {
    lane: NetworkLane;
    packetType: PacketType;
    fromClientId: string;
    fromMachineCode: string;
    targetServerName: string;
    targetPort: number;
    targetManualIp?: string;
    discoveryMode: string;
    summary: string;
    envelope?: ModuleEnvelope;
  }): TransportDeliveryResult {
    const nic = this.clientNics.get(params.fromClientId);
    const transport: TransportType = nic?.transport ?? 'LAN';
    const rttMs = this.computeRtt(transport, params.lane);

    let dropReason = this.checkLinkDrop(nic);

    // Kiểm tra khả năng thông tuyến & định danh máy chủ
    if (!dropReason) {
      const nameMatched =
        params.targetServerName.trim().toLowerCase() ===
        this.serverEndpoint.serverName.trim().toLowerCase();
      const manualIpMatched =
        params.discoveryMode.includes('manual_ip') &&
        params.targetManualIp?.trim() === this.serverEndpoint.serverIp;

      if (!nameMatched && !manualIpMatched) {
        dropReason = `Không tìm thấy máy chủ "${params.targetServerName}" (hiện có: "${this.serverEndpoint.serverName}")`;
      } else if (params.targetPort !== this.serverEndpoint.port) {
        dropReason = `Sai cổng kết nối (${params.targetPort} ≠ ${this.serverEndpoint.port})`;
      } else if (
        nic?.transport === 'Khác router' &&
        !params.discoveryMode.includes('subnet_scan') &&
        !params.discoveryMode.includes('manual_ip')
      ) {
        dropReason =
          'Máy khác router cần chế độ quét subnet (subnet_scan) hoặc IP dự phòng (manual_ip)';
      }
    }

    const packet: NetworkPacketRecord = {
      packetId: makeId('pkt'),
      correlationId: params.envelope?.correlationId,
      lane: params.lane,
      packetType: params.packetType,
      fromNode: params.fromMachineCode,
      toNode: `${params.targetServerName}:${params.targetPort}`,
      transport,
      rttMs,
      dropped: Boolean(dropReason),
      dropReason,
      summary: params.summary,
      envelope: params.envelope,
      timestamp: new Date().toISOString(),
    };

    this.recordPacket(packet);

    if (dropReason) {
      return { delivered: false, rttMs, dropReason, packet };
    }

    if (this.serverPacketHandler) {
      this.serverPacketHandler({
        packetType: params.packetType,
        lane: params.lane,
        fromClientId: params.fromClientId,
        rttMs,
        envelope: params.envelope,
      });
    }

    return { delivered: true, rttMs, packet };
  }
}

export const transportChannel = new VirtualTransportChannel();

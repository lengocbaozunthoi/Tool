import { ModuleEnvelope } from '../../core/types';
import {
  ActiveSessionContext,
  CleanupConfirmMode,
  MachineQuickControlState,
} from '../../class-management/logic/contracts';

export type TransportType = 'LAN' | 'Wi-Fi' | 'Khác router';

export type DiscoveryMode =
  | 'broadcast + subnet_scan + manual_ip'
  | 'broadcast'
  | 'subnet_scan'
  | 'manual_ip';

export type NetworkLane = 'control' | 'data';

export type PacketType =
  | 'BEACON'
  | 'HELLO'
  | 'HEARTBEAT'
  | 'PING/MSG'
  | 'RECONNECT'
  | 'COMMAND'
  | 'ACK'
  | 'ERROR'
  | 'DATA_SYNC';

export type SessionStatus = 'connected' | 'reconnecting' | 'disconnected';

export interface NetworkInterfacePreset {
  id: string;
  label: string;
  hostIp: string;
  subnetCidr: string;
  routeHint: TransportType;
}

/** Cấu hình phòng máy & máy chủ (`Hệ thống → Cài đặt → Cài đặt phòng`) */
export interface RoomNetworkConfig {
  serverName: string; // Mặc định: 'phongtinhoc'
  roomName: string; // Mặc định: 'Phòng Tin học 1'
  roomCode: string; // Mặc định: 'PTH01'
  port: number; // Mặc định: 8765
  networkInterface: string;
  hostIp: string;
  discoveryMode: DiscoveryMode;
  heartbeatIntervalMs: number; // Mặc định: 2500
  reconnectBackoffMs: number; // Mặc định: 2000
  missedHeartbeatThreshold: number;
  manualServerIp: string;
  subnetCidr: string;
}

/** Gói tin quảng bá định kỳ do Máy chủ phát để Máy con tự dò tìm */
export interface ServerBeacon {
  serverId: string;
  serverName: string;
  roomName: string;
  roomCode: string;
  serverIp: string;
  port: number;
  status: 'running' | 'stopped';
  campusId: string;
  campusName: string;
  activeClassId: string;
  activeClassName: string;
  emittedAt: string;
}

/** Phiên kết nối của một máy con được Máy chủ ghi nhận qua mạng */
export interface ConnectedClientSession {
  clientId: string;
  machineId: string;
  machineCode: string;
  ip: string;
  subnet: string;
  transport: TransportType;
  rttMs: number;
  status: SessionStatus;
  missedHeartbeats: number;
  lastHeartbeatAt: string;
  joinedAt: string;
  targetServerName: string;
  port: number;
  activeStudentName: string;
  seatIndex: number;
  lastAckSummary?: string;
}

/** Cấu hình kết nối lưu độc lập trên từng Máy con (`client-agent`) */
export interface ClientConnectionConfig {
  clientId: string;
  machineId: string;
  machineCode: string;
  localIp: string;
  subnet: string;
  transport: TransportType;
  targetServerName: string; // Mặc định: 'phongtinhoc'
  port: number; // Mặc định: 8765
  discoveryMode: DiscoveryMode;
  manualServerIp: string; // IP / Host dự phòng khi qua khác router
}

export interface ClientSyncedSessionInfo {
  campusName: string;
  className: string;
  seatIndex: number;
  studentName: string;
  receivedFiles: string[];
  lastDataSyncAt?: string;
}

export interface ClientInboxMessage {
  id: string;
  from: string;
  kind: 'message' | 'command';
  text: string;
  receivedAt: string;
}

/** Trạng thái độc lập hoàn toàn của một Máy con (`client-agent`) */
export interface IndependentClientNodeState {
  config: ClientConnectionConfig;
  connectionStatus: SessionStatus;
  connectedServerName: string | null;
  connectedServerIp: string | null;
  discoveredBeacon: ServerBeacon | null;
  rttMs: number;
  missedHeartbeats: number;
  reconnectAttempts: number;
  nextRetryInMs: number;
  lastHeartbeatSentAt?: string;
  lastAckAt?: string;
  lastDisconnectReason?: string;
  linkDown: boolean;
  runtime: MachineQuickControlState;
  syncedSession: ClientSyncedSessionInfo;
  inboxMessages: ClientInboxMessage[];
}

export interface ServerAckLogRecord {
  id: string;
  fromClientId: string;
  fromMachineCode: string;
  kind: 'ACK' | 'FEEDBACK';
  message: string;
  rttMs: number;
  timestamp: string;
}

/** Lịch sử lệnh do Máy chủ phát và kết quả Ack từ Máy con */
export interface ServerDispatchedCommandRecord {
  commandId: string;
  correlationId: string;
  lane: NetworkLane;
  eventOrCommand: string;
  summary: string;
  targetClientIds: string[];
  ackedClientIds: string[];
  errorClientIds: string[];
  sentAt: string;
}

/** Trạng thái độc lập hoàn toàn của Máy chủ (`server-node`) */
export interface ServerNodeState {
  serverId: string;
  powerStatus: 'running' | 'stopped';
  config: RoomNetworkConfig;
  activeSession: ActiveSessionContext;
  campusName: string;
  className: string;
  sessions: Record<string, ConnectedClientSession>;
  selectedClientIds: string[];
  defaultLockMessage: string;
  cleanupConfirmMode: CleanupConfirmMode;
  lastBeaconAt: string;
  commandHistory: ServerDispatchedCommandRecord[];
  ackLogs: ServerAckLogRecord[];
}

/** Bản ghi gói tin truyền qua `TransportChannel` (tách kênh control / data) */
export interface NetworkPacketRecord {
  packetId: string;
  correlationId?: string;
  lane: NetworkLane;
  packetType: PacketType;
  fromNode: string;
  toNode: string;
  transport?: TransportType;
  rttMs: number;
  dropped: boolean;
  dropReason?: string;
  summary: string;
  envelope?: ModuleEnvelope;
  timestamp: string;
}

/** Nhật ký sự kiện kết nối / mất kết nối / tự kết nối lại */
export interface ConnectionEventLog {
  id: string;
  level: 'info' | 'warn' | 'error' | 'success';
  source: 'server-node' | 'client-agent' | 'network-connector';
  message: string;
  timestamp: string;
}

/** Tham số mô phỏng môi trường mạng toàn phòng */
export interface NetworkFaultSettings {
  roomLinkDown: boolean;
  extraLatencyMs: number;
  packetLossPct: number;
  autoTickEnabled: boolean;
}

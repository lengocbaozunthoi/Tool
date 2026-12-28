import { eventBus } from '../../core/event-bus/EventBus';
import { ModuleEnvelope } from '../../core/types';
import { LAN_BRIDGE_MODULE_ID, LAN_CLIENT_PRESENCE_EVENT, LAN_UI_STATE_CHANGED_EVENT, LAN_ALERT_EVENT_NAME } from './eventBusBridge';
import {
  CAPTURE_COMPAT_COMMANDS,
  CaptureCompatCommand,
  classifyLanNetworkProfile,
  createEnvelope,
  CursorStatePayload,
  describeImageSource,
  generateMessageId,
  isBackgroundStreamCommand,
  isCommandAckError,
  isImagePlaceholder,
  isImageUrlString,
  inspectBase64Payload,
  isPlaceholderCampusId,
  isSampleMachineId,
  isSimulatedClientId,
  LAN_NETWORK_PROFILE_THRESHOLDS,
  LanDebugPacketEntry,
  LanLinkMetricsSnapshot,
  mapCursorShapeToCssCursor,
  normalizeBase64ImageSrc,
  normalizeCommandDispatchPayload,
  RemoteCssCursor,
  resolveEffectiveCampusId,
  resolveEffectiveSessionId,
} from './protocol';
import { LanClientSession } from './sessionRegistry';

const MAX_DEBUG_PACKETS = 500;

const EXPECTS_ACK_DOWNLINK_TYPES = new Set([
  'help.resolved',
  'command.dispatch',
  'capture.config',
  'screen.stream_policy',
  'monitor.stream_quality',
  'seat.self_selection_requested',
  'seat.self_selection_closed',
  'game.force_stop',
  'game.leaderboard_final',
]);

function expectsAckForType(type: string): boolean {
  return EXPECTS_ACK_DOWNLINK_TYPES.has(type);
}

function isValidTargetClientId(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return (
    trimmed.length > 0 &&
    trimmed !== '*' &&
    trimmed.toLowerCase() !== '(missing-clientid)'
  );
}

export const LAN_SESSIONS_SYNCED_EVENT = 'network.lan_sessions_synced';
export const LAN_COMMAND_TRANSPORT_EVENT = 'network.command_transport_result';
export const LAN_CURSOR_STATE_EVENT = 'network.cursor_state';
export const LAN_LINK_METRICS_EVENT = 'network.lan_link_metrics';

export interface LanCursorStateSnapshot extends CursorStatePayload {
  clientId: string;
  cssCursor: RemoteCssCursor;
  updatedAt: string;
  reset?: boolean;
}

export interface LanSkippedTarget {
  clientId: string;
  errorCode: string;
  reason: string;
}

export interface LanCommandTransportResult {
  status: 'sent' | 'partial' | 'error';
  type: string;
  clientId: string;
  requestId?: string;
  correlationId?: string;
  sentCount: number;
  skippedCount?: number;
  summaryOnly?: boolean;
  errorCode?: string;
  reason?: string;
  skippedTargets?: LanSkippedTarget[];
  timestamp: string;
}

export interface LanDirtyTileInput {
  x: number;
  y: number;
  w: number;
  h: number;
  mimeType?: string;
  binary?: ArrayBuffer;
  blob?: Blob;
  imageData?: string;
  byteLength?: number;
}

export interface LanScreenFrameSnapshot {
  clientId: string;
  frameKind?: 'full' | 'dirty_tiles';
  seq?: number;
  prevSeq?: number;
  tiles?: LanDirtyTileInput[];
  imageData?: string;
  url?: string;
  mimeType?: string;
  width?: number;
  height?: number;
  hash?: string;
  unchanged?: boolean;
  activeApp?: string;
  windowTitle?: string;
  openApps?: string[];
  runningProcesses?: string[];
  cpuPct?: number;
  ramPct?: number;
  capturedAt: string;
  lastFrameAt: string;
  framesRxCount: number;
  bytesRx: number;
  lastFrameBytes: number;
  lastFrameError?: string;
}

export interface LanScreenFrameDiagnostic {
  clientId: string;
  framesRxCount: number;
  bytesRx: number;
  lastFrameBytes: number;
  lastFrameAt: string;
  lastFrameHash?: string;
  unchanged?: boolean;
  width?: number;
  height?: number;
  lastFrameError?: string;
}

export interface LanSoloFrameInput {
  clientId: string;
  frameKind?: 'full' | 'dirty_tiles';
  isKeyframe?: boolean;
  binary?: ArrayBuffer;
  blob?: Blob;
  imageData?: string;
  url?: string;
  mimeType: string;
  width?: number;
  height?: number;
  seq?: number;
  prevSeq?: number;
  tiles?: LanDirtyTileInput[];
  framesRxCount?: number;
  lastFrameBytes?: number;
  capturedAt: string;
  lastFrameAt: string;
  lastFrameError?: string;
}

const FRAME_UI_THROTTLE_MS = 180;

function estimateBase64PayloadBytes(b64: string): number {
  const clean = b64.replace(/\s+/g, '');
  if (!clean) return 0;
  let pad = 0;
  if (clean.endsWith('==')) pad = 2;
  else if (clean.endsWith('=')) pad = 1;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - pad);
}

function parseIncomingScreenFrame(
  raw: Record<string, unknown>,
  prev?: LanScreenFrameSnapshot
): LanScreenFrameSnapshot | null {
  const nested =
    raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data)
      ? (raw.data as Record<string, unknown>)
      : raw.payload && typeof raw.payload === 'object' && !Array.isArray(raw.payload)
      ? (raw.payload as Record<string, unknown>)
      : undefined;
  const src = nested ? { ...nested, ...raw } : raw;
  const sessObj =
    src.session && typeof src.session === 'object' && !Array.isArray(src.session)
      ? (src.session as Record<string, unknown>)
      : undefined;

  const clientId =
    (typeof src.clientId === 'string' && src.clientId.trim()) ||
    (typeof sessObj?.clientId === 'string' && sessObj.clientId.trim()) ||
    '';
  if (!clientId) return null;

  const mimeType =
    typeof src.mimeType === 'string' && src.mimeType.trim()
      ? src.mimeType.trim()
      : 'image/jpeg';

  const declaredKind =
    typeof src.frameKind === 'string'
      ? src.frameKind.trim().toLowerCase()
      : typeof src.kind === 'string'
      ? src.kind.trim().toLowerCase()
      : typeof src.type === 'string'
      ? src.type.trim().toLowerCase()
      : '';
  const rawTileList = Array.isArray(src.dirty_tiles)
    ? src.dirty_tiles
    : Array.isArray(src.dirtyTiles)
    ? src.dirtyTiles
    : Array.isArray(src.tiles)
    ? src.tiles
    : null;
  const binaryStreamActive = src.binaryStreamActive === true;
  const packetSeq =
    typeof src.seq === 'number' && Number.isFinite(src.seq)
      ? Math.floor(src.seq)
      : typeof src.frameSeq === 'number' && Number.isFinite(src.frameSeq)
      ? Math.floor(src.frameSeq)
      : undefined;
  const packetPrevSeq =
    typeof src.prevSeq === 'number' && Number.isFinite(src.prevSeq)
      ? Math.floor(src.prevSeq)
      : typeof src.baseSeq === 'number' && Number.isFinite(src.baseSeq)
      ? Math.floor(src.baseSeq)
      : undefined;

  if (declaredKind === 'dirty_tiles' || rawTileList !== null) {
    const parsedTiles: LanDirtyTileInput[] = [];
    let tileBytesTotal = 0;
    if (!binaryStreamActive && rawTileList) {
      for (const rawItem of rawTileList) {
        if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) continue;
        const item = rawItem as Record<string, unknown>;
        const x = typeof item.x === 'number' && Number.isFinite(item.x) ? Math.max(0, Math.round(item.x)) : 0;
        const y = typeof item.y === 'number' && Number.isFinite(item.y) ? Math.max(0, Math.round(item.y)) : 0;
        const rawW = typeof item.w === 'number' ? item.w : typeof item.width === 'number' ? item.width : 0;
        const rawH = typeof item.h === 'number' ? item.h : typeof item.height === 'number' ? item.height : 0;
        const w = Math.round(rawW);
        const h = Math.round(rawH);
        if (w <= 0 || h <= 0) continue;
        const tileMime =
          typeof item.mimeType === 'string' && item.mimeType.trim()
            ? item.mimeType.trim()
            : mimeType;
        const rawStr =
          typeof item.data === 'string'
            ? item.data
            : typeof item.imageData === 'string'
            ? item.imageData
            : typeof item.base64 === 'string'
            ? item.base64
            : typeof item.imageBase64 === 'string'
            ? item.imageBase64
            : undefined;
        const normalized =
          rawStr && !isImagePlaceholder(rawStr)
            ? normalizeBase64ImageSrc(rawStr, tileMime)
            : undefined;
        if (!normalized) continue;
        const commaIdx = normalized.indexOf(',');
        const byteLen =
          typeof item.byteLength === 'number' && item.byteLength > 0
            ? item.byteLength
            : commaIdx >= 0
            ? estimateBase64PayloadBytes(normalized.slice(commaIdx + 1))
            : normalized.length;
        tileBytesTotal += byteLen;
        parsedTiles.push({
          x,
          y,
          w,
          h,
          mimeType: tileMime,
          imageData: normalized,
          byteLength: byteLen,
        });
      }
    }

    const framesRxCount =
      typeof src.framesRxCount === 'number' && src.framesRxCount >= 0
        ? src.framesRxCount
        : (prev?.framesRxCount ?? 0) + 1;
    const incomingBytes =
      typeof src.lastFrameBytes === 'number' && src.lastFrameBytes >= 0
        ? src.lastFrameBytes
        : tileBytesTotal;
    const bytesRx =
      typeof src.bytesRx === 'number' && src.bytesRx >= 0
        ? src.bytesRx
        : (prev?.bytesRx ?? 0) + incomingBytes;
    const width =
      typeof src.width === 'number' && src.width > 0 ? Math.round(src.width) : prev?.width;
    const height =
      typeof src.height === 'number' && src.height > 0 ? Math.round(src.height) : prev?.height;
    const nowIso = new Date().toISOString();
    return {
      clientId,
      frameKind: 'dirty_tiles',
      ...(packetSeq !== undefined ? { seq: packetSeq } : {}),
      ...(packetPrevSeq !== undefined ? { prevSeq: packetPrevSeq } : {}),
      ...(!binaryStreamActive ? { tiles: parsedTiles } : {}),
      mimeType,
      ...(width !== undefined ? { width } : {}),
      ...(height !== undefined ? { height } : {}),
      unchanged: parsedTiles.length === 0 && src.unchanged === true,
      activeApp: typeof src.activeApp === 'string' ? src.activeApp : prev?.activeApp,
      windowTitle: typeof src.windowTitle === 'string' ? src.windowTitle : prev?.windowTitle,
      capturedAt:
        typeof src.capturedAt === 'string' && src.capturedAt.trim()
          ? src.capturedAt
          : nowIso,
      lastFrameAt:
        typeof src.lastFrameAt === 'string' && src.lastFrameAt.trim()
          ? src.lastFrameAt
          : nowIso,
      framesRxCount,
      bytesRx,
      lastFrameBytes: incomingBytes,
    };
  }

  const candidates = [
    src.imageData,
    src.dataUrl,
    src.imageBase64,
    src.frameBase64,
    src.base64,
    src.frame,
    src.image,
    src.screenshot,
    src.thumbnail,
    src.imageUrl,
    src.frameUrl,
    src.url,
  ];

  let imageData: string | undefined;
  let url: string | undefined;
  let computedBytes = 0;

  for (const cand of candidates) {
    if (typeof cand !== 'string') continue;
    const trimmed = cand.trim();
    if (!trimmed || isImagePlaceholder(trimmed)) continue;
    if (isImageUrlString(trimmed)) {
      url = trimmed;
      imageData = trimmed;
      computedBytes = trimmed.length;
      break;
    }
    const normalized = normalizeBase64ImageSrc(trimmed, mimeType);
    if (normalized) {
      imageData = normalized;
      const commaIdx = normalized.indexOf(',');
      computedBytes =
        commaIdx >= 0
          ? estimateBase64PayloadBytes(normalized.slice(commaIdx + 1))
          : normalized.length;
      break;
    }
  }

  const unchanged = typeof src.unchanged === 'boolean' ? src.unchanged : undefined;
  const prevValidImage =
    !binaryStreamActive && prev?.imageData && !isImagePlaceholder(prev.imageData)
      ? prev.imageData
      : undefined;
  const prevValidUrl =
    !binaryStreamActive && prev?.url && !isImagePlaceholder(prev.url) ? prev.url : undefined;
  const effectiveImageData = binaryStreamActive ? undefined : imageData ?? prevValidImage;
  const effectiveUrl = binaryStreamActive
    ? undefined
    : url ?? (imageData ? undefined : prevValidUrl);
  const effectiveMimeType = imageData || !prev?.mimeType ? mimeType : prev.mimeType;

  const framesRxCount =
    typeof src.framesRxCount === 'number' && src.framesRxCount >= 0
      ? src.framesRxCount
      : (prev?.framesRxCount ?? 0) + 1;
  const incomingBytes =
    typeof src.lastFrameBytes === 'number' && src.lastFrameBytes >= 0
      ? src.lastFrameBytes
      : typeof src.sizeBytes === 'number' && src.sizeBytes >= 0
      ? src.sizeBytes
      : computedBytes;
  const lastFrameBytes =
    incomingBytes > 0
      ? incomingBytes
      : unchanged || (!imageData && prevValidImage)
      ? prev?.lastFrameBytes ?? 0
      : 0;
  const bytesRx =
    typeof src.bytesRx === 'number' && src.bytesRx >= 0
      ? src.bytesRx
      : (prev?.bytesRx ?? 0) + incomingBytes;
  const width =
    typeof src.width === 'number' && src.width > 0 ? Math.round(src.width) : prev?.width;
  const height =
    typeof src.height === 'number' && src.height > 0 ? Math.round(src.height) : prev?.height;
  const hash = typeof src.hash === 'string' && src.hash.trim() ? src.hash.trim() : prev?.hash;
  const nowIso = new Date().toISOString();
  const capturedAt =
    typeof src.capturedAt === 'string' && src.capturedAt.trim()
      ? src.capturedAt
      : nowIso;
  const lastFrameAt =
    typeof src.lastFrameAt === 'string' && src.lastFrameAt.trim()
      ? src.lastFrameAt
      : nowIso;
  const rawError =
    typeof src.lastFrameError === 'string' && src.lastFrameError.trim()
      ? src.lastFrameError.trim()
      : undefined;
  const lastFrameError =
    effectiveImageData || binaryStreamActive
      ? rawError && !rawError.startsWith('FRAME_EMPTY_IMAGE')
        ? rawError
        : undefined
      : rawError ?? 'FRAME_EMPTY_IMAGE';

  return {
    clientId,
    frameKind: 'full',
    ...(packetSeq !== undefined ? { seq: packetSeq } : {}),
    ...(effectiveImageData ? { imageData: effectiveImageData } : {}),
    ...(effectiveUrl ? { url: effectiveUrl } : {}),
    mimeType: effectiveMimeType,
    ...(width !== undefined ? { width } : {}),
    ...(height !== undefined ? { height } : {}),
    ...(hash ? { hash } : {}),
    ...(unchanged !== undefined ? { unchanged } : {}),
    activeApp: typeof src.activeApp === 'string' ? src.activeApp : prev?.activeApp,
    windowTitle: typeof src.windowTitle === 'string' ? src.windowTitle : prev?.windowTitle,
    openApps: Array.isArray(src.openApps) ? (src.openApps as string[]) : prev?.openApps,
    runningProcesses: Array.isArray(src.runningProcesses)
      ? (src.runningProcesses as string[])
      : prev?.runningProcesses,
    cpuPct: typeof src.cpuPct === 'number' ? src.cpuPct : prev?.cpuPct,
    ramPct: typeof src.ramPct === 'number' ? src.ramPct : prev?.ramPct,
    capturedAt,
    lastFrameAt,
    framesRxCount,
    bytesRx,
    lastFrameBytes,
    ...(lastFrameError ? { lastFrameError } : {}),
  };
}

const BROWSER_DOWNLINK_TYPES = [
  'display.sync',
  'seat.self_selection_requested',
  'seat.self_selection_closed',
  'help.resolved',
  'game.force_stop',
  'game.leaderboard_final',
  'command.dispatch',
  'screen.stream_policy',
  'monitor.stream_quality',
  'capture.config',
  'remote.input',
  'input.mouse',
  'input.keyboard',
  'remote.stop',
  'screen.broadcast_client',
] as const;

const BROWSER_COMMAND_EVENTS = [
  'control.command_dispatched',
  'machine_control_command',
  'CLASS_MGMT_QUICK_CONTROL_EXECUTED',
  'QUICK_CONTROL_EXECUTED',
  'MACHINE_CONTROL_COMMAND',
  'NETWORK_POLICY_UPDATED',
  'FILES_SENT_TO_STUDENTS',
  'ASSIGNMENTS_COLLECTED',
] as const;

function getCandidateBaseUrls(): string[] {
  if (typeof window === 'undefined') return [];
  const host = window.location.hostname || '127.0.0.1';
  const sameOrigin = '';
  const bridgeDirect = `http://${host}:8765`;
  return window.location.port === '8765' ? [sameOrigin] : [sameOrigin, bridgeDirect];
}

/**
 * Cầu nối phía trình duyệt giữa `LAN-Bridge` (Node.js `ws://0.0.0.0:8765/ws`)
 * và `EventBus` nội bộ để `class-monitor` + `seating-map` hiển thị dữ liệu thật
 * và gửi lệnh chiều xuống (`help.resolved`, `display.sync`, `seat.self_selection_requested`, `command.dispatch`).
 */
class BrowserLanBridgeClient {
  private started = false;
  private eventSource: EventSource | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private activeBaseUrl = '';
  private baseIndex = 0;
  private sessionsById = new Map<string, LanClientSession>();
  private unsubscribers: Array<() => void> = [];
  private connected = false;
  private debugEnabled = false;
  private debugPackets: LanDebugPacketEntry[] = [];
  private debugListeners = new Set<(packets: LanDebugPacketEntry[]) => void>();
  private pendingHelpResolutions = new Map<string, ModuleEnvelope<Record<string, unknown>>>();
  /** Kênh ảnh tách biệt khỏi Tx/Rx lệnh: chỉ giữ DUY NHẤT frame mới nhất theo clientId trong RAM */
  private latestFramesByClientId = new Map<string, LanScreenFrameSnapshot>();
  private frameStatsByClientId = new Map<string, LanScreenFrameDiagnostic>();
  private loggedFirstFrameDiagByClientId = new Set<string>();
  private pendingFrameBatch = new Map<string, LanScreenFrameSnapshot>();
  private frameFlushRafId: number | null = null;
  private frameFlushTimer: ReturnType<typeof setTimeout> | null = null;
  private screenFrameListeners = new Set<(frames: Map<string, LanScreenFrameSnapshot>) => void>();
  private soloRemoteClientId: string | null = null;
  private soloFrameListeners = new Map<string, Set<(frame: LanSoloFrameInput) => void>>();
  private soloWs: WebSocket | null = null;
  private soloWsClientKey: string | null = null;
  private soloWsActive = false;
  private soloWsReconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private lastKeyframeReqAtByClientId = new Map<string, number>();
  private soloLinkMetricsByClientId = new Map<string, LanLinkMetricsSnapshot>();
  private soloLinkMetricsListeners = new Map<
    string,
    Set<(metrics: LanLinkMetricsSnapshot) => void>
  >();
  private soloProbeTimer: ReturnType<typeof setInterval> | null = null;
  private soloProbeInitialTimers: Array<ReturnType<typeof setTimeout>> = [];
  private soloProbeSeq = 0;
  private latestCursorByClientId = new Map<string, LanCursorStateSnapshot>();
  private lastCursorSeqByClientId = new Map<string, number>();
  private unsupportedCommandsByClientId = new Map<string, Set<string>>();
  private lastDisplaySyncSentByClientId = new Map<
    string,
    { fingerprint: string; sentAtMs: number }
  >();
  private activeContext: {
    campusId?: string;
    classId?: string;
    className?: string;
    sessionId?: string;
  } = {};

  start(): void {
    if (this.started || typeof window === 'undefined') return;
    this.started = true;
    this.wireDownlinkForwarders();
    this.connectSse();
  }

  stop(): void {
    if (!this.started) return;
    this.started = false;
    this.connected = false;
    this.clearSoloRemoteBuffer();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.frameFlushRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.frameFlushRafId);
      this.frameFlushRafId = null;
    }
    if (this.frameFlushTimer) {
      clearTimeout(this.frameFlushTimer);
      this.frameFlushTimer = null;
    }
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
    while (this.unsubscribers.length > 0) {
      this.unsubscribers.pop()?.();
    }
  }

  isConnected(): boolean {
    return this.connected;
  }

  getActiveBaseUrl(): string {
    return this.activeBaseUrl;
  }

  getSessions(): LanClientSession[] {
    return Array.from(this.sessionsById.values());
  }

  getActiveContext(): {
    campusId?: string;
    classId?: string;
    className?: string;
    sessionId?: string;
  } {
    return { ...this.activeContext };
  }

  getUnsupportedCommands(clientId: string): string[] {
    const set = this.unsupportedCommandsByClientId.get(clientId);
    const sess = this.sessionsById.get(clientId);
    return Array.from(
      new Set([...(set ? Array.from(set) : []), ...(sess?.unsupportedCommands ?? [])])
    );
  }

  getPreferredCaptureCommand(
    clientId: string,
    preferred: CaptureCompatCommand = 'capture.config'
  ): CaptureCompatCommand {
    const sess = this.sessionsById.get(clientId);
    const unsupported = new Set([
      ...(this.unsupportedCommandsByClientId.get(clientId) ?? []),
      ...(sess?.unsupportedCommands ?? []),
    ]);
    const supported = sess?.supportedCommands ?? [];
    if (supported.length > 0) {
      const supportedSet = new Set(supported);
      if (supportedSet.has(preferred) && !unsupported.has(preferred)) {
        return preferred;
      }
      for (const candidate of CAPTURE_COMPAT_COMMANDS) {
        if (supportedSet.has(candidate) && !unsupported.has(candidate)) {
          return candidate;
        }
      }
    }
    if (!unsupported.has(preferred)) return preferred;
    for (const candidate of CAPTURE_COMPAT_COMMANDS) {
      if (!unsupported.has(candidate)) {
        return candidate;
      }
    }
    return preferred;
  }

  getLatestScreenFrame(clientId: string): LanScreenFrameSnapshot | undefined {
    const clean = clientId.trim();
    if (!clean) return undefined;
    const direct = this.latestFramesByClientId.get(clean);
    if (direct) return direct;
    const lower = clean.toLowerCase();
    for (const [k, v] of this.latestFramesByClientId.entries()) {
      if (k.toLowerCase() === lower) return v;
    }
    return undefined;
  }

  getScreenFrameDiagnostics(clientId: string): LanScreenFrameDiagnostic | undefined {
    const clean = clientId.trim();
    if (!clean) return undefined;
    const direct = this.frameStatsByClientId.get(clean);
    if (direct) return direct;
    const lower = clean.toLowerCase();
    for (const [k, v] of this.frameStatsByClientId.entries()) {
      if (k.toLowerCase() === lower) return v;
    }
    return undefined;
  }

  getAllLatestScreenFrames(): Map<string, LanScreenFrameSnapshot> {
    return new Map(this.latestFramesByClientId);
  }

  subscribeScreenFrames(
    listener: (frames: Map<string, LanScreenFrameSnapshot>) => void
  ): () => void {
    this.screenFrameListeners.add(listener);
    listener(new Map(this.latestFramesByClientId));
    return () => {
      this.screenFrameListeners.delete(listener);
    };
  }

  private resolveViewerWsUrl(clientId: string): string | null {
    if (typeof window === 'undefined') return null;
    const base = this.activeBaseUrl || `http://${window.location.hostname || '127.0.0.1'}:8765`;
    try {
      const parsed = new URL(base, window.location.href);
      const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${wsProto}//${parsed.host}/ws-viewer?clientId=${encodeURIComponent(clientId)}`;
    } catch {
      const host = window.location.hostname || '127.0.0.1';
      return `ws://${host}:8765/ws-viewer?clientId=${encodeURIComponent(clientId)}`;
    }
  }

  private disconnectSoloViewerWs(): void {
    if (this.soloWsReconnectTimer) {
      clearTimeout(this.soloWsReconnectTimer);
      this.soloWsReconnectTimer = null;
    }
    this.soloWsActive = false;
    this.soloWsClientKey = null;
    if (this.soloWs) {
      const ws = this.soloWs;
      this.soloWs = null;
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try {
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close(1000, 'Solo stream stopped');
        }
      } catch {
        // Bỏ qua
      }
    }
  }

  private decodeViewerBinaryPacket(buf: ArrayBuffer): LanSoloFrameInput | null {
    if (!(buf instanceof ArrayBuffer) || buf.byteLength < 8) return null;
    const view = new DataView(buf);
    const bytes = new Uint8Array(buf);

    // Định dạng [4-byte uint32BE metaLen][JSON meta][raw image bytes / packed dirty tiles]
    const metaLen = view.getUint32(0, false);
    if (metaLen > 1 && metaLen <= 512 * 1024 && 4 + metaLen <= buf.byteLength) {
      try {
        const metaText = new TextDecoder().decode(bytes.subarray(4, 4 + metaLen));
        const meta = JSON.parse(metaText) as Record<string, unknown>;
        const cid = typeof meta.clientId === 'string' ? meta.clientId.trim() : '';
        const defaultMime =
          typeof meta.mimeType === 'string' && meta.mimeType.trim()
            ? meta.mimeType.trim()
            : 'image/jpeg';
        const nowIso = new Date().toISOString();
        const rawTiles = Array.isArray(meta.tiles)
          ? meta.tiles
          : Array.isArray(meta.dirtyTiles)
          ? meta.dirtyTiles
          : Array.isArray(meta.dirty_tiles)
          ? meta.dirty_tiles
          : null;
        const isDirty =
          meta.frameKind === 'dirty_tiles' ||
          meta.kind === 'dirty_tiles' ||
          rawTiles !== null;

        if (cid && isDirty) {
          const payloadStart = 4 + metaLen;
          let cursor = payloadStart;
          const tiles: LanDirtyTileInput[] = [];
          for (const rawTile of rawTiles ?? []) {
            if (!rawTile || typeof rawTile !== 'object' || Array.isArray(rawTile)) continue;
            const item = rawTile as Record<string, unknown>;
            const x =
              typeof item.x === 'number' && Number.isFinite(item.x)
                ? Math.max(0, Math.round(item.x))
                : 0;
            const y =
              typeof item.y === 'number' && Number.isFinite(item.y)
                ? Math.max(0, Math.round(item.y))
                : 0;
            const w = Math.round(
              typeof item.w === 'number'
                ? item.w
                : typeof item.width === 'number'
                ? item.width
                : 0
            );
            const h = Math.round(
              typeof item.h === 'number'
                ? item.h
                : typeof item.height === 'number'
                ? item.height
                : 0
            );
            if (w <= 0 || h <= 0) continue;
            const len = Math.floor(
              typeof item.byteLength === 'number'
                ? item.byteLength
                : typeof item.size === 'number'
                ? item.size
                : typeof item.length === 'number'
                ? item.length
                : 0
            );
            if (len <= 0) continue;
            const start =
              typeof item.offset === 'number' && item.offset >= 0
                ? payloadStart + Math.floor(item.offset)
                : cursor;
            if (start + len > buf.byteLength) continue;
            const tileBin = buf.slice(start, start + len);
            if (typeof item.offset !== 'number') {
              cursor = start + len;
            }
            tiles.push({
              x,
              y,
              w,
              h,
              mimeType:
                typeof item.mimeType === 'string' && item.mimeType.trim()
                  ? item.mimeType.trim()
                  : defaultMime,
              binary: tileBin,
              byteLength: len,
            });
          }

          return {
            clientId: cid,
            frameKind: 'dirty_tiles',
            isKeyframe: false,
            mimeType: defaultMime,
            width: typeof meta.width === 'number' ? meta.width : undefined,
            height: typeof meta.height === 'number' ? meta.height : undefined,
            seq: typeof meta.seq === 'number' ? meta.seq : undefined,
            prevSeq: typeof meta.prevSeq === 'number' ? meta.prevSeq : undefined,
            tiles,
            framesRxCount:
              typeof meta.framesRxCount === 'number' ? meta.framesRxCount : undefined,
            lastFrameBytes:
              typeof meta.lastFrameBytes === 'number'
                ? meta.lastFrameBytes
                : Math.max(0, buf.byteLength - payloadStart),
            capturedAt: typeof meta.capturedAt === 'string' ? meta.capturedAt : nowIso,
            lastFrameAt: typeof meta.lastFrameAt === 'string' ? meta.lastFrameAt : nowIso,
          };
        }

        const imageBuffer = buf.slice(4 + metaLen);
        if (cid && imageBuffer.byteLength > 0) {
          return {
            clientId: cid,
            frameKind: 'full',
            isKeyframe: meta.isKeyframe !== false,
            binary: imageBuffer,
            mimeType: defaultMime,
            width: typeof meta.width === 'number' ? meta.width : undefined,
            height: typeof meta.height === 'number' ? meta.height : undefined,
            seq: typeof meta.seq === 'number' ? meta.seq : undefined,
            framesRxCount:
              typeof meta.framesRxCount === 'number' ? meta.framesRxCount : undefined,
            lastFrameBytes:
              typeof meta.lastFrameBytes === 'number'
                ? meta.lastFrameBytes
                : imageBuffer.byteLength,
            capturedAt: typeof meta.capturedAt === 'string' ? meta.capturedAt : nowIso,
            lastFrameAt: typeof meta.lastFrameAt === 'string' ? meta.lastFrameAt : nowIso,
          };
        }
      } catch {
        // Thử fallback raw image bytes bên dưới
      }
    }

    // Fallback raw JPEG/PNG/WebP ArrayBuffer không có header JSON
    if (this.soloRemoteClientId && bytes.byteLength > 4) {
      let mimeType: string | null = null;
      if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
        mimeType = 'image/jpeg';
      } else if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
        mimeType = 'image/png';
      } else if (bytes.byteLength >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) {
        mimeType = 'image/webp';
      }
      if (mimeType) {
        const nowIso = new Date().toISOString();
        return {
          clientId: this.soloRemoteClientId,
          frameKind: 'full',
          isKeyframe: true,
          binary: buf,
          mimeType,
          lastFrameBytes: buf.byteLength,
          capturedAt: nowIso,
          lastFrameAt: nowIso,
        };
      }
    }
    return null;
  }

  private emitSoloFrameToListeners(frame: LanSoloFrameInput): void {
    const key = frame.clientId.trim().toLowerCase();
    const listeners = this.soloFrameListeners.get(key);
    if (!listeners || listeners.size === 0) return;
    for (const listener of listeners) {
      listener(frame);
    }
  }

  private connectSoloViewerWs(clientId: string): void {
    if (typeof window === 'undefined' || typeof WebSocket === 'undefined') return;
    const clean = clientId.trim();
    const key = clean.toLowerCase();
    if (!clean) return;
    if (
      this.soloWs &&
      this.soloWsClientKey === key &&
      (this.soloWs.readyState === WebSocket.OPEN ||
        this.soloWs.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }
    this.disconnectSoloViewerWs();
    const wsUrl = this.resolveViewerWsUrl(clean);
    if (!wsUrl) return;
    this.soloWsClientKey = key;
    try {
      const ws = new WebSocket(wsUrl);
      ws.binaryType = 'arraybuffer';
      this.soloWs = ws;
      ws.onopen = () => {
        if (this.soloWs === ws && this.soloRemoteClientId?.toLowerCase() === key) {
          this.sendSoloLinkProbe(clean);
        }
      };
      ws.onmessage = (ev) => {
        if (this.soloWs !== ws || this.soloRemoteClientId?.toLowerCase() !== key) return;
        if (typeof ev.data === 'string') {
          try {
            const msg = JSON.parse(ev.data) as Record<string, unknown>;
            if (msg && msg.type === 'probe.pong') {
              const viewerRttMs =
                typeof msg.clientSentAt === 'number' && Number.isFinite(msg.clientSentAt)
                  ? Math.max(1, Math.round(performance.now() - msg.clientSentAt))
                  : undefined;
              this.handleIncomingLinkTelemetry(clean, msg, viewerRttMs);
            } else if (msg && msg.type === 'link.metrics') {
              this.handleIncomingLinkTelemetry(clean, msg);
            }
          } catch {
            // Bỏ qua text message không hợp lệ trên /ws-viewer
          }
          return;
        }
        if (!(ev.data instanceof ArrayBuffer)) return;
        const parsed = this.decodeViewerBinaryPacket(ev.data);
        if (!parsed) return;
        this.soloWsActive = true;
        const prevStats = this.frameStatsByClientId.get(parsed.clientId);
        const frameBytes = parsed.lastFrameBytes ?? parsed.binary?.byteLength ?? 0;
        this.frameStatsByClientId.set(parsed.clientId, {
          clientId: parsed.clientId,
          framesRxCount: parsed.framesRxCount ?? (prevStats?.framesRxCount ?? 0) + 1,
          bytesRx: (prevStats?.bytesRx ?? 0) + frameBytes,
          lastFrameBytes: frameBytes,
          lastFrameAt: parsed.lastFrameAt,
          ...(parsed.width !== undefined ? { width: parsed.width } : prevStats?.width !== undefined ? { width: prevStats.width } : {}),
          ...(parsed.height !== undefined ? { height: parsed.height } : prevStats?.height !== undefined ? { height: prevStats.height } : {}),
        });
        this.emitSoloFrameToListeners(parsed);
      };
      ws.onerror = () => {
        if (this.soloWs === ws) {
          this.soloWsActive = false;
        }
      };
      ws.onclose = () => {
        if (this.soloWs !== ws) return;
        this.soloWs = null;
        this.soloWsActive = false;
        if (
          this.started &&
          this.soloRemoteClientId &&
          this.soloRemoteClientId.toLowerCase() === key &&
          !this.soloWsReconnectTimer
        ) {
          this.soloWsReconnectTimer = setTimeout(() => {
            this.soloWsReconnectTimer = null;
            if (this.soloRemoteClientId?.toLowerCase() === key) {
              this.connectSoloViewerWs(clean);
            }
          }, 1500);
        }
      };
    } catch {
      this.soloWsActive = false;
    }
  }

  setSoloRemoteClient(clientId: string | null): void {
    const clean = clientId?.trim() || null;
    if (!clean) {
      this.clearSoloRemoteBuffer();
      return;
    }
    const nextLower = clean.toLowerCase();
    if (this.soloRemoteClientId?.toLowerCase() !== nextLower) {
      this.soloRemoteClientId = clean;
      this.connectSoloViewerWs(clean);
    } else if (!this.soloWs) {
      this.connectSoloViewerWs(clean);
    }
  }

  subscribeSoloFrames(
    clientId: string,
    listener: (frame: LanSoloFrameInput) => void
  ): () => void {
    const clean = clientId.trim();
    const key = clean.toLowerCase();
    if (!key) return () => undefined;
    let set = this.soloFrameListeners.get(key);
    if (!set) {
      set = new Set<(frame: LanSoloFrameInput) => void>();
      this.soloFrameListeners.set(key, set);
    }
    set.add(listener);
    this.setSoloRemoteClient(clean);

    // Gửi khung hình gần nhất hiện có 1 lần làm điểm khởi đầu tức thì
    const initial = this.getLatestScreenFrame(clean);
    if (initial && (initial.imageData || initial.url)) {
      listener({
        clientId: initial.clientId,
        imageData: initial.imageData,
        url: initial.url,
        mimeType: initial.mimeType || 'image/jpeg',
        width: initial.width,
        height: initial.height,
        seq: initial.framesRxCount,
        framesRxCount: initial.framesRxCount,
        lastFrameBytes: initial.lastFrameBytes,
        capturedAt: initial.capturedAt,
        lastFrameAt: initial.lastFrameAt,
        lastFrameError: initial.lastFrameError,
      });
    }

    return () => {
      const group = this.soloFrameListeners.get(key);
      if (group) {
        group.delete(listener);
        if (group.size === 0) {
          this.soloFrameListeners.delete(key);
        }
      }
      if (this.soloFrameListeners.size === 0 && this.soloRemoteClientId?.toLowerCase() === key) {
        this.clearSoloRemoteBuffer(clean);
      }
    };
  }

  clearSoloRemoteBuffer(clientId?: string): void {
    const targetLower = clientId?.trim().toLowerCase() || this.soloRemoteClientId?.toLowerCase();
    this.stopSoloLinkProbe(clientId);
    this.disconnectSoloViewerWs();
    if (!clientId || !this.soloRemoteClientId || this.soloRemoteClientId.toLowerCase() === targetLower) {
      this.soloRemoteClientId = null;
    }
    if (targetLower) {
      this.lastKeyframeReqAtByClientId.delete(targetLower);
      for (const key of Array.from(this.pendingFrameBatch.keys())) {
        if (key.toLowerCase() === targetLower) {
          this.pendingFrameBatch.delete(key);
        }
      }
      for (const [key, snap] of this.latestFramesByClientId.entries()) {
        if (key.toLowerCase() === targetLower) {
          const { imageData: _omitImg, url: _omitUrl, tiles: _omitTiles, ...metaOnly } = snap;
          this.latestFramesByClientId.set(key, metaOnly);
        }
      }
    } else {
      this.lastKeyframeReqAtByClientId.clear();
    }
  }

  private handleIncomingLinkTelemetry(
    clientId: string,
    raw: Record<string, unknown>,
    viewerRttSampleMs?: number
  ): void {
    const clean = clientId.trim();
    const key = clean.toLowerCase();
    if (!key) return;
    const prev = this.soloLinkMetricsByClientId.get(key);

    const readNum = (v: unknown): number | undefined =>
      typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined;

    const agentRttMs = readNum(raw.agentRttMs) ?? prev?.agentRttMs;
    const ackRttMs = readNum(raw.ackRttMs) ?? prev?.ackRttMs;
    const viewerRttMs =
      viewerRttSampleMs !== undefined
        ? prev?.viewerRttMs !== undefined
          ? Math.max(1, Math.round(prev.viewerRttMs * 0.35 + viewerRttSampleMs * 0.65))
          : viewerRttSampleMs
        : readNum(raw.viewerRttMs) ?? prev?.viewerRttMs;

    const rttCandidates = [agentRttMs, ackRttMs, viewerRttMs].filter(
      (v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
    );
    const effectiveRttMs =
      rttCandidates.length > 0 ? Math.max(...rttCandidates) : undefined;
    const inFlightFrames = Math.max(
      0,
      Math.round(readNum(raw.inFlightFrames) ?? prev?.inFlightFrames ?? 0)
    );
    const viewerBufferedBytes = Math.max(
      0,
      Math.round(readNum(raw.viewerBufferedBytes) ?? prev?.viewerBufferedBytes ?? 0)
    );
    const fps = readNum(raw.fps) ?? prev?.fps ?? 0;
    const kbps = readNum(raw.kbps) ?? prev?.kbps ?? 0;
    const framesRxCount = readNum(raw.framesRxCount) ?? prev?.framesRxCount;

    const profile = classifyLanNetworkProfile({
      rttMs: effectiveRttMs,
      inFlightFrames,
      viewerBufferedBytes,
      fps,
      currentProfile: prev?.profile,
    });

    const snap: LanLinkMetricsSnapshot = {
      clientId: typeof raw.clientId === 'string' && raw.clientId.trim() ? raw.clientId.trim() : clean,
      ...(agentRttMs !== undefined ? { agentRttMs } : {}),
      ...(viewerRttMs !== undefined ? { viewerRttMs } : {}),
      ...(ackRttMs !== undefined ? { ackRttMs } : {}),
      ...(effectiveRttMs !== undefined ? { effectiveRttMs } : {}),
      inFlightFrames,
      viewerBufferedBytes,
      fps,
      kbps,
      ...(framesRxCount !== undefined ? { framesRxCount } : {}),
      profile,
      updatedAt: new Date().toISOString(),
    };

    this.soloLinkMetricsByClientId.set(key, snap);
    const listeners = this.soloLinkMetricsListeners.get(key);
    if (listeners && listeners.size > 0) {
      for (const listener of listeners) {
        listener(snap);
      }
    }
    eventBus.emit({
      fromModule: LAN_BRIDGE_MODULE_ID,
      toModule: '*',
      channel: 'telemetry',
      eventOrCommand: LAN_LINK_METRICS_EVENT,
      targetMachineIds: [snap.clientId],
      payload: snap,
    });
  }

  private sendSoloLinkProbe(clientId: string): void {
    const clean = clientId.trim();
    const key = clean.toLowerCase();
    if (!clean || isSimulatedClientId(clean)) return;
    if (this.soloRemoteClientId && this.soloRemoteClientId.toLowerCase() !== key) return;

    const seq = ++this.soloProbeSeq;
    const sentPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (
      this.soloWs &&
      this.soloWs.readyState === WebSocket.OPEN &&
      this.soloWsClientKey === key
    ) {
      try {
        this.soloWs.send(
          JSON.stringify({
            type: 'probe.ping',
            clientId: clean,
            seq,
            clientSentAt: sentPerf,
            wallAt: Date.now(),
          })
        );
        return;
      } catch {
        // Fallback HTTP probe bên dưới nếu socket bận
      }
    }

    if (typeof window === 'undefined' || !this.connected) return;
    const base = this.activeBaseUrl || '';
    void fetch(`${base}/health`, { cache: 'no-store' })
      .then((res) => {
        if (!res.ok) return;
        const nowPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const rtt = Math.max(1, Math.round(nowPerf - sentPerf));
        this.handleIncomingLinkTelemetry(clean, { clientId: clean }, rtt);
      })
      .catch(() => {
        // Bỏ qua lỗi probe thoáng qua
      });
  }

  startSoloLinkProbe(clientId: string): void {
    const clean = clientId.trim();
    if (!clean || typeof window === 'undefined') return;
    this.stopSoloLinkProbe();
    this.setSoloRemoteClient(clean);

    const t1 = setTimeout(() => this.sendSoloLinkProbe(clean), 350);
    const t2 = setTimeout(() => this.sendSoloLinkProbe(clean), 1800);
    this.soloProbeInitialTimers.push(t1, t2);
    this.soloProbeTimer = setInterval(() => {
      this.sendSoloLinkProbe(clean);
    }, LAN_NETWORK_PROFILE_THRESHOLDS.probeIntervalMs);
  }

  stopSoloLinkProbe(clientId?: string): void {
    if (this.soloProbeTimer) {
      clearInterval(this.soloProbeTimer);
      this.soloProbeTimer = null;
    }
    while (this.soloProbeInitialTimers.length > 0) {
      const t = this.soloProbeInitialTimers.pop();
      if (t) clearTimeout(t);
    }
    if (clientId) {
      this.soloLinkMetricsByClientId.delete(clientId.trim().toLowerCase());
    } else {
      this.soloLinkMetricsByClientId.clear();
    }
  }

  getSoloLinkMetrics(clientId: string): LanLinkMetricsSnapshot | undefined {
    const clean = clientId.trim().toLowerCase();
    return clean ? this.soloLinkMetricsByClientId.get(clean) : undefined;
  }

  subscribeSoloLinkMetrics(
    clientId: string,
    listener: (metrics: LanLinkMetricsSnapshot) => void
  ): () => void {
    const clean = clientId.trim();
    const key = clean.toLowerCase();
    if (!key) return () => undefined;
    let group = this.soloLinkMetricsListeners.get(key);
    if (!group) {
      group = new Set<(metrics: LanLinkMetricsSnapshot) => void>();
      this.soloLinkMetricsListeners.set(key, group);
    }
    group.add(listener);
    const existing = this.soloLinkMetricsByClientId.get(key);
    if (existing) {
      listener(existing);
    }
    return () => {
      const cur = this.soloLinkMetricsListeners.get(key);
      if (cur) {
        cur.delete(listener);
        if (cur.size === 0) {
          this.soloLinkMetricsListeners.delete(key);
        }
      }
    };
  }

  requestSoloKeyframe(clientId: string, reason = 'keyframe_sync'): void {
    const clean = clientId.trim();
    if (!clean || isSimulatedClientId(clean)) return;
    const key = clean.toLowerCase();
    const nowMs = Date.now();
    const prevAt = this.lastKeyframeReqAtByClientId.get(key) ?? 0;
    if (nowMs - prevAt < 400) return;
    this.lastKeyframeReqAtByClientId.set(key, nowMs);

    if (
      this.soloWs &&
      this.soloWs.readyState === WebSocket.OPEN &&
      this.soloWsClientKey === key
    ) {
      try {
        this.soloWs.send(
          JSON.stringify({
            type: 'keyframe.request',
            clientId: clean,
            reason,
            timestamp: nowMs,
          })
        );
        return;
      } catch {
        // Fallback sang HTTP send bên dưới nếu socket lỗi
      }
    }

    if (typeof window === 'undefined' || !this.connected) return;
    const cmdType = this.getPreferredCaptureCommand(clean, 'capture.config');
    const reqId = `keyframe_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const sess = this.sessionsById.get(clean);
    const sessionMeta = {
      campusId: sess?.campusId || this.activeContext.campusId,
      classId: sess?.classId || this.activeContext.classId,
      sessionId: sess?.sessionId || this.activeContext.sessionId,
    };
    const payload = {
      commandId: reqId,
      requestId: reqId,
      correlationId: reqId,
      clientId: clean,
      mode: 'remote_control',
      paused: false,
      priority: 'focused',
      forceKeyframe: true,
      keyframe: true,
      fullFrame: true,
      targetClientIds: [clean],
      scope: 'selected',
      reason: `Keyframe sync (${reason})`,
      ...sessionMeta,
    };
    void fetch(`${this.activeBaseUrl}/api/lan-bridge/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: cmdType === 'set_stream_quality' ? 'command.dispatch' : cmdType,
        correlationId: reqId,
        requestId: reqId,
        targetMachineIds: [clean],
        session: sessionMeta,
        payload:
          cmdType === 'set_stream_quality'
            ? {
                ...payload,
                command: 'machine_control_command',
                action: 'set_stream_quality',
                commandType: 'set_stream_quality',
              }
            : payload,
      }),
    }).catch(() => {
      // Bỏ qua lỗi thoáng qua khi yêu cầu keyframe
    });
  }

  getLatestCursorState(clientId: string): LanCursorStateSnapshot | undefined {
    const clean = clientId.trim().toLowerCase();
    return this.latestCursorByClientId.get(clean);
  }

  resetCursorState(clientId: string): void {
    const clean = clientId.trim().toLowerCase();
    if (!clean) return;
    this.lastCursorSeqByClientId.delete(clean);
    const resetSnap: LanCursorStateSnapshot = {
      clientId: clientId.trim(),
      seq: 0,
      visible: true,
      shape: 'arrow',
      cssCursor: 'default',
      updatedAt: new Date().toISOString(),
      reset: true,
    };
    this.latestCursorByClientId.set(clean, resetSnap);
    eventBus.emit({
      fromModule: LAN_BRIDGE_MODULE_ID,
      toModule: '*',
      channel: 'event',
      eventOrCommand: LAN_CURSOR_STATE_EVENT,
      targetMachineIds: [clientId.trim()],
      payload: resetSnap,
    });
  }

  private enqueueIncomingScreenFrame(frame: LanScreenFrameSnapshot): void {
    const isSoloTarget =
      Boolean(this.soloRemoteClientId) &&
      frame.clientId.toLowerCase() === this.soloRemoteClientId!.toLowerCase();

    this.frameStatsByClientId.set(frame.clientId, {
      clientId: frame.clientId,
      framesRxCount: frame.framesRxCount,
      bytesRx: frame.bytesRx,
      lastFrameBytes: frame.lastFrameBytes,
      lastFrameAt: frame.lastFrameAt,
      ...(frame.hash ? { lastFrameHash: frame.hash } : {}),
      ...(frame.unchanged !== undefined ? { unchanged: frame.unchanged } : {}),
      ...(frame.width !== undefined ? { width: frame.width } : {}),
      ...(frame.height !== undefined ? { height: frame.height } : {}),
      ...(frame.lastFrameError ? { lastFrameError: frame.lastFrameError } : {}),
    });

    if (isSoloTarget) {
      // Kênh 1-1: không lưu lịch sử imageBase64/tiles trong latestFramesByClientId / React store
      if (!this.soloWsActive) {
        if (frame.frameKind === 'dirty_tiles' && Array.isArray(frame.tiles)) {
          this.emitSoloFrameToListeners({
            clientId: frame.clientId,
            frameKind: 'dirty_tiles',
            isKeyframe: false,
            mimeType: frame.mimeType || 'image/jpeg',
            width: frame.width,
            height: frame.height,
            seq: frame.seq,
            prevSeq: frame.prevSeq,
            tiles: frame.tiles,
            framesRxCount: frame.framesRxCount,
            lastFrameBytes: frame.lastFrameBytes,
            capturedAt: frame.capturedAt,
            lastFrameAt: frame.lastFrameAt,
            lastFrameError: frame.lastFrameError,
          });
        } else if (frame.imageData || frame.url) {
          this.emitSoloFrameToListeners({
            clientId: frame.clientId,
            frameKind: 'full',
            isKeyframe: true,
            imageData: frame.imageData,
            url: frame.url,
            mimeType: frame.mimeType || 'image/jpeg',
            width: frame.width,
            height: frame.height,
            seq: frame.seq ?? frame.framesRxCount,
            framesRxCount: frame.framesRxCount,
            lastFrameBytes: frame.lastFrameBytes,
            capturedAt: frame.capturedAt,
            lastFrameAt: frame.lastFrameAt,
            lastFrameError: frame.lastFrameError,
          });
        }
      }
      const { imageData: _omitImg, url: _omitUrl, tiles: _omitTiles, ...metaOnly } = frame;
      this.latestFramesByClientId.set(frame.clientId, metaOnly);
      this.pendingFrameBatch.set(frame.clientId, metaOnly);
    } else {
      // Chỉ giữ frame mới nhất trong RAM cho từng clientId — không ghi SQLite/disk, không đẩy vào Tx/Rx
      const prevStoredLen = this.latestFramesByClientId.get(frame.clientId)?.imageData?.length ?? 0;
      this.latestFramesByClientId.set(frame.clientId, frame);
      this.pendingFrameBatch.set(frame.clientId, frame);
      const diagKey = frame.clientId.toLowerCase();
      if (!this.loggedFirstFrameDiagByClientId.has(diagKey)) {
        this.loggedFirstFrameDiagByClientId.add(diagKey);
        const desc = describeImageSource(frame.imageData || frame.url);
        const insp = inspectBase64Payload(frame.imageData || frame.url);
        console.info('[LAN-Bridge] UI_STORE first screen.frame', {
          clientId: frame.clientId,
          typeofImageSrc: desc.typeofImageSrc,
          startsWithData: desc.startsWithData,
          rawLen: insp.rawLen,
          cleanLen: insp.cleanLen,
          expectedB64Len: Math.floor((frame.lastFrameBytes * 4) / 3),
          hasWhitespace: insp.hasWhitespace,
          isValidBase64Chars: insp.isValidBase64Chars,
          isTruncated: insp.isTruncated,
          mod4: insp.mod4,
          first30Chars: desc.first30Chars,
          endsWith20Chars: insp.endsWith20Chars,
          mimeType: frame.mimeType,
          lastValidImageLength: prevStoredLen,
        });
      }
    }

    if (frame.framesRxCount === 1 || frame.framesRxCount % 30 === 0 || frame.lastFrameError) {
      console.info(
        `[LAN-Bridge] screen.frame clientId=${frame.clientId} framesRxCount=${frame.framesRxCount} bytesRx=${frame.bytesRx} lastFrameBytes=${frame.lastFrameBytes} lastFrameAt=${frame.lastFrameAt}${frame.lastFrameError ? ` error=${frame.lastFrameError}` : ''}`
      );
    }
    if (this.frameFlushRafId !== null || this.frameFlushTimer) return;
    const flushBatch = () => {
      this.frameFlushRafId = null;
      this.frameFlushTimer = null;
      if (this.pendingFrameBatch.size === 0) return;
      const batch = Array.from(this.pendingFrameBatch.values());
      this.pendingFrameBatch.clear();
      if (!this.soloRemoteClientId) {
        const snapshot = new Map(this.latestFramesByClientId);
        for (const listener of this.screenFrameListeners) {
          listener(snapshot);
        }
      }
      for (const item of batch) {
        eventBus.emit({
          fromModule: LAN_BRIDGE_MODULE_ID,
          toModule: 'class-monitor',
          channel: 'telemetry',
          eventOrCommand: 'screen.frame',
          targetMachineIds: [item.clientId],
          payload: item,
        });
      }
    };
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      this.frameFlushRafId = window.requestAnimationFrame(flushBatch);
    } else {
      this.frameFlushTimer = setTimeout(flushBatch, Math.min(FRAME_UI_THROTTLE_MS, 16));
    }
  }

  isDebugEnabled(): boolean {
    return this.debugEnabled;
  }

  setDebugEnabled(enabled: boolean): void {
    if (this.debugEnabled === enabled) return;
    this.debugEnabled = enabled;
    if (!enabled) {
      this.debugPackets = [];
      this.notifyDebugListeners();
    }
    if (this.started) {
      if (this.reconnectTimer) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
      const candidates = getCandidateBaseUrls();
      const knownIdx = this.activeBaseUrl ? candidates.indexOf(this.activeBaseUrl) : -1;
      this.baseIndex = knownIdx >= 0 ? knownIdx : 0;
      this.connectSse();
    }
  }

  getDebugPackets(): LanDebugPacketEntry[] {
    return this.debugEnabled ? this.debugPackets : [];
  }

  clearDebugPackets(): void {
    this.debugPackets = [];
    this.notifyDebugListeners();
  }

  subscribeDebugPackets(listener: (packets: LanDebugPacketEntry[]) => void): () => void {
    this.debugListeners.add(listener);
    listener(this.getDebugPackets());
    return () => {
      this.debugListeners.delete(listener);
    };
  }

  private notifyDebugListeners(): void {
    const snapshot = this.debugEnabled ? [...this.debugPackets] : [];
    for (const listener of this.debugListeners) {
      listener(snapshot);
    }
  }

  private updateTxAckState(params: {
    clientId: string;
    requestId?: string;
    correlationId?: string;
    ackStatus: 'ack_ok' | 'ack_error';
    ackDetail?: string;
    localId?: string;
  }): boolean {
    if (!this.debugEnabled) return false;
    const keys = [params.requestId, params.correlationId].filter(
      (k): k is string => Boolean(k && k.trim())
    );
    const paramCidLower = params.clientId.toLowerCase();
    let changed = false;
    const next = this.debugPackets.map((row) => {
      if (row.direction !== 'TX') return row;
      const idMatch = params.localId ? row.id === params.localId : false;
      const clientMatch =
        row.clientId.toLowerCase() === paramCidLower ||
        (params.clientId === '*' && row.clientId.length > 0);
      const keyMatch =
        keys.length > 0 &&
        clientMatch &&
        keys.some(
          (k) => row.requestId === k || row.correlationId === k || row.messageId === k
        );
      if (!idMatch && !keyMatch) return row;
      changed = true;
      return {
        ...row,
        ackStatus: params.ackStatus,
        ackDetail: params.ackDetail ?? row.ackDetail,
      };
    });
    if (changed) {
      this.debugPackets = next;
      this.notifyDebugListeners();
    }
    return changed;
  }

  private sanitizeDebugEntry(entry: LanDebugPacketEntry): LanDebugPacketEntry {
    if (entry.type !== 'screen.frame') return entry;
    const base64Keys = [
      'imageBase64',
      'imageData',
      'dataUrl',
      'frameBase64',
      'base64',
      'frame',
      'image',
      'screenshot',
      'thumbnail',
    ];
    const scrub = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map((item) => scrub(item));
      if (!value || typeof value !== 'object') return value;
      const out: Record<string, unknown> = {};
      for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
        if (
          base64Keys.includes(key) &&
          typeof val === 'string' &&
          val.length > 64 &&
          !isImagePlaceholder(val)
        ) {
          out[key] = `[base64 ${estimateBase64PayloadBytes(val)} bytes]`;
        } else {
          out[key] = scrub(val);
        }
      }
      return out;
    };
    const cleanPayload = (scrub(entry.payload ?? {}) as Record<string, unknown>) ?? {};
    const env = entry.envelope;
    const cleanEnv = env
      ? {
          ...env,
          payload: (scrub(env.payload ?? {}) as Record<string, unknown>) ?? {},
        }
      : env;
    return {
      ...entry,
      payload: cleanPayload,
      envelope: cleanEnv,
    };
  }

  private recordDebugPacket(rawEntry: LanDebugPacketEntry): void {
    if (!this.debugEnabled) return;
    // Cô lập kênh điều khiển chuột/phím để không làm phình bảng TX/RX của lớp
    if (
      rawEntry.type === 'remote.input' ||
      rawEntry.type === 'input.mouse' ||
      rawEntry.type === 'input.keyboard'
    ) {
      return;
    }
    const entry = this.sanitizeDebugEntry(rawEntry);
    let next = this.debugPackets;
    if (entry.id && next.some((row) => row.id === entry.id)) {
      return;
    }

    // Gộp gói TX echo từ server vào gói TX đã ghi nhận cục bộ ngay khi phát lệnh (tránh trùng dòng)
    if (entry.direction === 'TX') {
      const keys = [entry.requestId, entry.correlationId].filter(
        (k): k is string => Boolean(k && k.trim())
      );
      const entryCidLower = entry.clientId.toLowerCase();
      const existingIdx =
        keys.length > 0
          ? next.findIndex(
              (row) =>
                row.direction === 'TX' &&
                row.id.startsWith('tx_local_') &&
                row.clientId.toLowerCase() === entryCidLower &&
                row.type === entry.type &&
                keys.some((k) => row.requestId === k || row.correlationId === k)
            )
          : -1;
      if (existingIdx >= 0) {
        const copy = [...next];
        const existingAck = copy[existingIdx].ackStatus;
        copy[existingIdx] = {
          ...copy[existingIdx],
          messageId: entry.messageId,
          envelope: entry.envelope,
          payload: entry.payload,
          machineName: entry.machineName ?? copy[existingIdx].machineName,
          ackStatus:
            existingAck === 'ack_ok' || existingAck === 'ack_error'
              ? existingAck
              : entry.ackStatus,
        };
        this.debugPackets = copy;
        this.notifyDebugListeners();
        return;
      }
    }

    next = [...next, entry];

    if (entry.direction === 'RX' && (entry.type === 'command.ack' || entry.type === 'transport.error')) {
      const keys = [entry.requestId, entry.correlationId].filter(
        (k): k is string => Boolean(k && k.trim())
      );
      const entryCidLower = entry.clientId.toLowerCase();
      if (keys.length > 0) {
        next = next.map((row) => {
          if (row.direction !== 'TX' || row.clientId.toLowerCase() !== entryCidLower) return row;
          const matches = keys.some(
            (k) => row.requestId === k || row.correlationId === k || row.messageId === k
          );
          if (!matches) return row;
          return {
            ...row,
            ackStatus: entry.ackStatus === 'ack_error' ? 'ack_error' : 'ack_ok',
            ackDetail: entry.ackDetail,
          };
        });
      }
    }

    if (next.length > MAX_DEBUG_PACKETS) {
      next = next.slice(next.length - MAX_DEBUG_PACKETS);
    }
    this.debugPackets = next;
    this.notifyDebugListeners();
  }

  private emitTransportResult(result: LanCommandTransportResult): void {
    eventBus.emit({
      fromModule: LAN_BRIDGE_MODULE_ID,
      toModule: '*',
      channel: result.status === 'error' ? 'audit' : 'telemetry',
      eventOrCommand: LAN_COMMAND_TRANSPORT_EVENT,
      targetMachineIds: result.clientId ? [result.clientId] : ['*'],
      correlationId: result.correlationId ?? result.requestId,
      payload: result,
    });
  }

  private emitSessionsSnapshot(): void {
    eventBus.emit({
      fromModule: LAN_BRIDGE_MODULE_ID,
      toModule: '*',
      channel: 'telemetry',
      eventOrCommand: LAN_SESSIONS_SYNCED_EVENT,
      payload: {
        sessions: this.getSessions(),
        syncedAt: new Date().toISOString(),
      },
    });
  }

  private scheduleReconnect(delayMs = 4000): void {
    if (!this.started || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connectSse();
    }, delayMs);
  }

  private connectSse(): void {
    if (!this.started || typeof EventSource === 'undefined') return;
    const candidates = getCandidateBaseUrls();
    if (candidates.length === 0) return;

    const base = candidates[this.baseIndex % candidates.length];
    this.baseIndex = (this.baseIndex + 1) % candidates.length;

    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }

    try {
      const query = this.debugEnabled ? '?debug=1' : '';
      const es = new EventSource(`${base}/api/lan-bridge/events${query}`);
      this.eventSource = es;

      es.addEventListener('snapshot', (ev) => {
        try {
          const snap = JSON.parse((ev as MessageEvent<string>).data) as {
            sessions?: LanClientSession[];
            latestFrames?: Array<Record<string, unknown>>;
            frameDiagnostics?: Record<string, LanScreenFrameDiagnostic>;
          };
          this.connected = true;
          this.activeBaseUrl = base;
          if (snap.frameDiagnostics && typeof snap.frameDiagnostics === 'object') {
            for (const [cid, diag] of Object.entries(snap.frameDiagnostics)) {
              if (diag && typeof diag.framesRxCount === 'number') {
                this.frameStatsByClientId.set(cid, diag);
              }
            }
          }
          if (Array.isArray(snap.latestFrames) && snap.latestFrames.length > 0) {
            for (const rawFrame of snap.latestFrames) {
              if (!rawFrame || typeof rawFrame !== 'object') continue;
              const cid = typeof rawFrame.clientId === 'string' ? rawFrame.clientId.trim() : '';
              const parsed = parseIncomingScreenFrame(
                rawFrame,
                cid ? this.getLatestScreenFrame(cid) : undefined
              );
              if (parsed) {
                this.enqueueIncomingScreenFrame(parsed);
              }
            }
          }
          if (Array.isArray(snap.sessions)) {
            this.sessionsById.clear();
            const targetCampus = this.activeContext.campusId;
            const targetClass = this.activeContext.classId;
            for (const s of snap.sessions) {
              if (s && typeof s.clientId === 'string') {
                const effCampusId =
                  s.campusAssignedBy === 'teacher' && s.campusId
                    ? s.campusId
                    : resolveEffectiveCampusId(s.campusId, targetCampus);
                const inTargetCampus =
                  !targetCampus ||
                  !effCampusId ||
                  effCampusId === targetCampus ||
                  s.campusAssignedBy !== 'teacher';
                const effClassId =
                  targetClass && inTargetCampus ? targetClass : s.classId;
                const effSessionId = inTargetCampus
                  ? resolveEffectiveSessionId(s.sessionId, this.activeContext.sessionId)
                  : s.sessionId;
                const normalizedSession: LanClientSession = {
                  ...s,
                  ...(effCampusId ? { campusId: effCampusId } : {}),
                  ...(effClassId ? { classId: effClassId } : {}),
                  ...(effSessionId ? { sessionId: effSessionId } : {}),
                  campusAssignedBy:
                    s.campusAssignedBy ?? (effCampusId ? 'default' : undefined),
                };
                this.sessionsById.set(s.clientId, normalizedSession);
                if (Array.isArray(s.unsupportedCommands) && s.unsupportedCommands.length > 0) {
                  const set =
                    this.unsupportedCommandsByClientId.get(s.clientId) ?? new Set<string>();
                  s.unsupportedCommands.forEach((c) => set.add(c));
                  this.unsupportedCommandsByClientId.set(s.clientId, set);
                } else {
                  this.unsupportedCommandsByClientId.delete(s.clientId);
                }
              }
            }
            this.emitSessionsSnapshot();
          }
          this.flushPendingHelpResolutions();
          this.syncStoredRoomConfigToBeacon();
          if (this.activeContext.campusId || this.activeContext.classId) {
            void this.syncActiveContext(this.activeContext);
          }
        } catch {
          // Bỏ qua frame lỗi
        }
      });

      es.addEventListener('presence', (ev) => {
        try {
          const payload = JSON.parse((ev as MessageEvent<string>).data) as {
            clientId?: string;
            machineName?: string;
            ipAddress?: string;
            status?: 'online' | 'offline';
            isOnline?: boolean;
            reason?: string;
            session?: LanClientSession;
          };
          let effectiveSession = payload.session;
          if (payload.session?.clientId) {
            const existing = this.sessionsById.get(payload.session.clientId);
            const targetCampus = this.activeContext.campusId;
            const effCampusId =
              payload.session.campusAssignedBy === 'teacher' && payload.session.campusId
                ? payload.session.campusId
                : resolveEffectiveCampusId(
                    payload.session.campusId,
                    existing?.campusId ?? targetCampus
                  );
            const inTargetCampus =
              !targetCampus ||
              !effCampusId ||
              effCampusId === targetCampus ||
              payload.session.campusAssignedBy !== 'teacher';
            const effClassId =
              this.activeContext.classId && inTargetCampus
                ? this.activeContext.classId
                : payload.session.classId ?? existing?.classId;
            const effSessionId = inTargetCampus
              ? resolveEffectiveSessionId(
                  payload.session.sessionId,
                  this.activeContext.sessionId,
                  existing?.sessionId
                )
              : payload.session.sessionId ?? existing?.sessionId;
            const incomingSession: LanClientSession = {
              ...payload.session,
              ...(effCampusId ? { campusId: effCampusId } : {}),
              ...(effClassId ? { classId: effClassId } : {}),
              ...(effSessionId ? { sessionId: effSessionId } : {}),
              campusAssignedBy:
                payload.session.campusAssignedBy ?? (effCampusId ? 'default' : undefined),
            };
            effectiveSession = incomingSession;
            this.sessionsById.set(incomingSession.clientId, incomingSession);
            if (
              Array.isArray(incomingSession.unsupportedCommands) &&
              incomingSession.unsupportedCommands.length > 0
            ) {
              const set =
                this.unsupportedCommandsByClientId.get(incomingSession.clientId) ??
                new Set<string>();
              incomingSession.unsupportedCommands.forEach((c) => set.add(c));
              this.unsupportedCommandsByClientId.set(incomingSession.clientId, set);
            } else if (payload.reason === 'REGISTERED' || payload.reason === 'RECONNECTED') {
              this.unsupportedCommandsByClientId.delete(incomingSession.clientId);
            }
            this.emitSessionsSnapshot();
          }
          const resolvedStatus = payload.status ?? effectiveSession?.status ?? 'online';
          eventBus.emit({
            fromModule: LAN_BRIDGE_MODULE_ID,
            toModule: '*',
            channel: 'telemetry',
            eventOrCommand: LAN_CLIENT_PRESENCE_EVENT,
            targetMachineIds: payload.clientId ? [payload.clientId] : ['*'],
            payload: {
              ...payload,
              status: resolvedStatus,
              isOnline:
                typeof payload.isOnline === 'boolean'
                  ? payload.isOnline
                  : resolvedStatus === 'online',
              ...(effectiveSession ? { session: effectiveSession, campusId: effectiveSession.campusId, campusAssignedBy: effectiveSession.campusAssignedBy } : {}),
            },
          });
        } catch {
          // Bỏ qua frame lỗi
        }
      });

      es.addEventListener('ui_state', (ev) => {
        try {
          const payload = JSON.parse((ev as MessageEvent<string>).data) as {
            clientId?: string;
            session?: LanClientSession;
          };
          if (payload.session?.clientId) {
            this.sessionsById.set(payload.session.clientId, payload.session);
            this.emitSessionsSnapshot();
          }
          eventBus.emit({
            fromModule: LAN_BRIDGE_MODULE_ID,
            toModule: '*',
            channel: 'event',
            eventOrCommand: LAN_UI_STATE_CHANGED_EVENT,
            targetMachineIds: payload.clientId ? [payload.clientId] : ['*'],
            payload,
          });
        } catch {
          // Bỏ qua frame lỗi
        }
      });

      es.addEventListener('uplink', (ev) => {
        try {
          const packet = JSON.parse((ev as MessageEvent<string>).data) as {
            type?: string;
            messageId?: string;
            timestamp?: string;
            correlationId?: string;
            requestId?: string;
            helpId?: string;
            clientId?: string;
            machineName?: string;
            ipAddress?: string;
            session?: Record<string, unknown>;
            source?: Record<string, unknown>;
            data?: Record<string, unknown>;
          };
          if (!packet.type) return;
          if (packet.type === 'command.ack' && packet.clientId) {
            const rawAckData = packet.data ?? {};
            const ackError = isCommandAckError(rawAckData);
            const ackErrorCode =
              typeof rawAckData.errorCode === 'string'
                ? rawAckData.errorCode.trim().toUpperCase()
                : '';
            if (ackError && ackErrorCode === 'UNSUPPORTED_COMMAND') {
              const failedCmd =
                (typeof rawAckData.failedCommand === 'string' &&
                  rawAckData.failedCommand.trim()) ||
                (typeof rawAckData.commandType === 'string' &&
                  rawAckData.commandType.trim()) ||
                (typeof rawAckData.command === 'string' && rawAckData.command.trim()) ||
                '';
              if (failedCmd) {
                const set =
                  this.unsupportedCommandsByClientId.get(packet.clientId) ?? new Set<string>();
                set.add(failedCmd);
                this.unsupportedCommandsByClientId.set(packet.clientId, set);
              }
            }
            const ackDetail =
              (typeof rawAckData.reason === 'string' && rawAckData.reason.trim()) ||
              (typeof rawAckData.detail === 'string' && rawAckData.detail.trim()) ||
              (typeof rawAckData.errorCode === 'string' && rawAckData.errorCode.trim()) ||
              (ackError ? 'Máy con trả ACK lỗi' : 'OK');
            this.updateTxAckState({
              clientId: packet.clientId,
              requestId: packet.requestId ?? (typeof rawAckData.requestId === 'string' ? rawAckData.requestId : undefined),
              correlationId: packet.correlationId,
              ackStatus: ackError ? 'ack_error' : 'ack_ok',
              ackDetail,
            });
          }
          eventBus.emit({
            fromModule: LAN_BRIDGE_MODULE_ID,
            toModule: '*',
            channel: packet.type === 'agent.runtime_error' ? 'audit' : 'event',
            eventOrCommand: packet.type,
            targetMachineIds: packet.clientId ? [packet.clientId] : ['*'],
            correlationId: packet.requestId ?? packet.correlationId ?? packet.helpId ?? packet.messageId,
            payload: packet,
          });
        } catch {
          // Bỏ qua frame lỗi
        }
      });

      es.addEventListener('screen_frame', (ev) => {
        try {
          const rawFrame = JSON.parse((ev as MessageEvent<string>).data) as Record<
            string,
            unknown
          >;
          const cid = typeof rawFrame.clientId === 'string' ? rawFrame.clientId.trim() : '';
          if (!cid) return;
          const parsed = parseIncomingScreenFrame(rawFrame, this.getLatestScreenFrame(cid));
          if (!parsed) return;
          this.enqueueIncomingScreenFrame(parsed);
        } catch (err) {
          console.error('[LAN-Bridge] Lỗi xử lý SSE screen_frame:', err);
        }
      });

      es.addEventListener('cursor_state', (ev) => {
        try {
          const raw = JSON.parse((ev as MessageEvent<string>).data) as Record<string, unknown>;
          const cid = typeof raw.clientId === 'string' ? raw.clientId.trim() : '';
          if (!cid) return;
          const key = cid.toLowerCase();
          const isReset = raw.reset === true;
          const seq = typeof raw.seq === 'number' && Number.isFinite(raw.seq) ? Math.floor(raw.seq) : 0;
          if (!isReset) {
            const prevSeq = this.lastCursorSeqByClientId.get(key) ?? -1;
            if (seq <= prevSeq) return;
            this.lastCursorSeqByClientId.set(key, seq);
          } else {
            this.lastCursorSeqByClientId.delete(key);
          }
          const visible = raw.visible !== false;
          const shape = typeof raw.shape === 'string' && raw.shape.trim() ? raw.shape.trim() : 'arrow';
          const cssCursor = mapCursorShapeToCssCursor(shape, visible);
          const snap: LanCursorStateSnapshot = {
            clientId: cid,
            seq,
            visible,
            shape,
            win32Id:
              typeof raw.win32Id === 'string' || typeof raw.win32Id === 'number'
                ? raw.win32Id
                : undefined,
            hotspot:
              raw.hotspot && typeof raw.hotspot === 'object'
                ? (raw.hotspot as { x: number; y: number })
                : undefined,
            dpiScale: typeof raw.dpiScale === 'number' ? raw.dpiScale : undefined,
            cssCursor,
            updatedAt: new Date().toISOString(),
            reset: isReset,
          };
          this.latestCursorByClientId.set(key, snap);
          eventBus.emit({
            fromModule: LAN_BRIDGE_MODULE_ID,
            toModule: '*',
            channel: 'event',
            eventOrCommand: LAN_CURSOR_STATE_EVENT,
            targetMachineIds: [cid],
            payload: snap,
          });
        } catch (err) {
          console.error('[LAN-Bridge] Lỗi xử lý SSE cursor_state:', err);
        }
      });

      es.addEventListener('link_metrics', (ev) => {
        try {
          const raw = JSON.parse((ev as MessageEvent<string>).data) as Record<string, unknown>;
          const cid = typeof raw.clientId === 'string' ? raw.clientId.trim() : '';
          if (!cid) return;
          if (this.soloRemoteClientId && this.soloRemoteClientId.toLowerCase() === cid.toLowerCase()) {
            this.handleIncomingLinkTelemetry(cid, raw);
          }
        } catch {
          // Bỏ qua frame link_metrics lỗi
        }
      });

      es.addEventListener('alert', (ev) => {
        try {
          const alert = JSON.parse((ev as MessageEvent<string>).data) as {
            clientId?: string;
            correlationId?: string;
          };
          eventBus.emit({
            fromModule: LAN_BRIDGE_MODULE_ID,
            toModule: '*',
            channel: 'event',
            eventOrCommand: LAN_ALERT_EVENT_NAME,
            targetMachineIds: alert.clientId ? [alert.clientId] : ['*'],
            correlationId: alert.correlationId,
            payload: alert,
          });
        } catch {
          // Bỏ qua frame lỗi
        }
      });

      es.addEventListener('packet_log', (ev) => {
        if (!this.debugEnabled) return;
        try {
          const entry = JSON.parse((ev as MessageEvent<string>).data) as LanDebugPacketEntry;
          if (entry && entry.type && entry.direction) {
            this.recordDebugPacket(entry);
          }
        } catch {
          // Bỏ qua frame lỗi
        }
      });

      es.onerror = () => {
        const hadConnection = this.connected;
        this.connected = false;
        es.close();
        if (this.eventSource === es) {
          this.eventSource = null;
        }
        const delayMs =
          !hadConnection && candidates.length > 1 && this.baseIndex % candidates.length !== 0
            ? 300
            : 3000;
        this.scheduleReconnect(delayMs);
      };
    } catch {
      this.connected = false;
      this.scheduleReconnect(3000);
    }
  }

  private wireDownlinkForwarders(): void {
    for (const type of BROWSER_DOWNLINK_TYPES) {
      const off = eventBus.on<Record<string, unknown>>(
        `${LAN_BRIDGE_MODULE_ID}:browser`,
        type,
        (env) => {
          if (env.fromModule === LAN_BRIDGE_MODULE_ID) return;
          void this.postDownlink(type, env);
        }
      );
      this.unsubscribers.push(off);
    }

    for (const cmdEvent of BROWSER_COMMAND_EVENTS) {
      const off = eventBus.on<Record<string, unknown>>(
        `${LAN_BRIDGE_MODULE_ID}:browser`,
        cmdEvent,
        (env) => {
          if (env.fromModule === LAN_BRIDGE_MODULE_ID) return;
          const raw = env.payload ?? {};
          const rawCommandType =
            typeof raw.commandType === 'string'
              ? raw.commandType
              : typeof raw.action === 'string'
              ? raw.action
              : cmdEvent;

          const normalizedPayload = normalizeCommandDispatchPayload(raw, rawCommandType);
          const action =
            typeof normalizedPayload.action === 'string' && normalizedPayload.action.trim()
              ? normalizedPayload.action.trim()
              : rawCommandType;

          const requestId =
            (typeof raw.requestId === 'string' && raw.requestId.trim()) ||
            (typeof raw.commandId === 'string' && raw.commandId.trim()) ||
            env.correlationId;
          const correlationId = env.correlationId ?? requestId;

          void this.postDownlink('command.dispatch', {
            ...env,
            correlationId,
            payload: {
              command: 'machine_control_command',
              action,
              ...normalizedPayload,
              ...(requestId ? { requestId } : {}),
              ...(correlationId ? { correlationId } : {}),
            },
          });
        }
      );
      this.unsubscribers.push(off);
    }
  }

  private flushPendingHelpResolutions(): void {
    if (!this.connected || this.pendingHelpResolutions.size === 0) return;
    const entries = Array.from(this.pendingHelpResolutions.entries());
    this.pendingHelpResolutions.clear();
    for (const [, env] of entries) {
      void this.postDownlink('help.resolved', env);
    }
  }

  private async postDownlink(
    type: string,
    env: ModuleEnvelope<Record<string, unknown>>
  ): Promise<void> {
    const raw = env.payload ?? {};
    const nowIso = new Date().toISOString();
    const rawTargetList = Array.isArray(env.targetMachineIds) ? env.targetMachineIds : [];
    const hadWildcard = rawTargetList.some(
      (t) => typeof t === 'string' && t.trim() === '*'
    );
    const rawTargets = rawTargetList
      .map((t) => (typeof t === 'string' ? t.trim() : ''))
      .filter((t): t is string => isValidTargetClientId(t));
    const payloadClientId = isValidTargetClientId(raw.clientId)
      ? raw.clientId.trim()
      : undefined;
    const rawMachineId = isValidTargetClientId(raw.machineId)
      ? raw.machineId.trim()
      : undefined;
    let targets =
      rawTargets.length > 0
        ? rawTargets
        : payloadClientId
        ? [payloadClientId]
        : rawMachineId
        ? [rawMachineId]
        : [];
    if (
      targets.length === 0 &&
      (hadWildcard ||
        type === 'seat.self_selection_requested' ||
        type === 'seat.self_selection_closed')
    ) {
      const targetClass =
        (typeof raw.classId === 'string' && raw.classId.trim()) ||
        this.activeContext.classId;
      const targetCampus =
        (typeof raw.campusId === 'string' && raw.campusId.trim()) ||
        this.activeContext.campusId;
      const onlineSessions = Array.from(this.sessionsById.values()).filter(
        (s) => s.status === 'online' && isValidTargetClientId(s.clientId)
      );
      const classMatched = targetClass
        ? onlineSessions.filter((s) => s.classId === targetClass)
        : [];
      const campusMatched =
        classMatched.length > 0
          ? classMatched
          : onlineSessions.filter(
              (s) =>
                !targetCampus ||
                s.campusId === targetCampus ||
                s.campusAssignedBy !== 'teacher' ||
                isPlaceholderCampusId(s.campusId, targetCampus)
            );
      targets = (campusMatched.length > 0 ? campusMatched : onlineSessions).map(
        (s) => s.clientId
      );
    }
    const queueKey = payloadClientId || targets[0] || '*';

    const resolvedRequestId =
      (typeof raw.requestId === 'string' && raw.requestId.trim()) ||
      (typeof raw.helpId === 'string' && raw.helpId.trim()) ||
      (typeof raw.commandId === 'string' && raw.commandId.trim()) ||
      env.correlationId ||
      generateMessageId('req');
    const resolvedCorrelationId = env.correlationId ?? resolvedRequestId;

    const isBackground = isBackgroundStreamCommand(type, raw);
    let effectiveTargets = targets;
    const preSkippedTargets: LanSkippedTarget[] = [];

    if (targets.length > 0) {
      const filtered: string[] = [];
      for (const cid of targets) {
        if (!isValidTargetClientId(cid)) continue;
        const matchedSess =
          this.sessionsById.get(cid) ??
          Array.from(this.sessionsById.values()).find(
            (s) =>
              s.clientId.toLowerCase() === cid.toLowerCase() ||
              s.machineName.toLowerCase() === cid.toLowerCase()
          );
        if (isSimulatedClientId(cid) || (isSampleMachineId(cid) && !matchedSess)) {
          preSkippedTargets.push({
            clientId: cid,
            errorCode: isSampleMachineId(cid) ? 'SAMPLE_MACHINE_SKIPPED' : 'SIMULATED_CLIENT_SKIPPED',
            reason: isSampleMachineId(cid)
              ? `Bỏ qua máy mẫu chưa kết nối LAN (${cid})`
              : `Bỏ qua máy giả lập (${cid})`,
          });
          continue;
        }
        if (isBackground && (this.connected || this.sessionsById.size > 0)) {
          if (!matchedSess) {
            preSkippedTargets.push({
              clientId: cid,
              errorCode: 'CLIENT_NOT_REGISTERED',
              reason: `Chưa đăng ký LAN (${cid})`,
            });
            continue;
          }
          if (matchedSess.status !== 'online') {
            preSkippedTargets.push({
              clientId: matchedSess.clientId,
              errorCode: 'CLIENT_OFFLINE',
              reason: `Máy đang ngoại tuyến (${matchedSess.machineName})`,
            });
            continue;
          }
          filtered.push(matchedSess.clientId);
        } else {
          filtered.push(matchedSess?.clientId ?? cid);
        }
      }
      effectiveTargets = Array.from(new Set(filtered.filter((id) => isValidTargetClientId(id))));
      if (preSkippedTargets.length > 0 && effectiveTargets.length === 0) {
        const summaryReason = isBackground
          ? `Đã bỏ qua ${preSkippedTargets.length} máy chưa đăng ký LAN / giả lập cho ${type} (không lặp lỗi CLIENT_NOT_REGISTERED).`
          : `Đã bỏ qua ${preSkippedTargets.length} máy mẫu / giả lập chưa kết nối LAN cho ${type}.`;
        this.emitTransportResult({
          status: 'error',
          type,
          clientId: preSkippedTargets[0]?.clientId ?? '*',
          requestId: resolvedRequestId,
          correlationId: resolvedCorrelationId,
          sentCount: 0,
          skippedCount: preSkippedTargets.length,
          summaryOnly: true,
          errorCode: preSkippedTargets[0]?.errorCode ?? 'SAMPLE_MACHINE_SKIPPED',
          reason: summaryReason,
          skippedTargets: preSkippedTargets,
          timestamp: nowIso,
        });
        return;
      }
    }

    const firstMatchedSess =
      effectiveTargets.length > 0 ? this.sessionsById.get(effectiveTargets[0]) : undefined;
    const rawCampus =
      typeof raw.campusId === 'string' && raw.campusId.trim() ? raw.campusId.trim() : undefined;
    const rawClass =
      typeof raw.classId === 'string' && raw.classId.trim() ? raw.classId.trim() : undefined;
    const rawSession =
      typeof raw.sessionId === 'string' && raw.sessionId.trim() ? raw.sessionId.trim() : undefined;

    // Ưu tiên ngữ cảnh: activeSession của clientId đang kết nối -> ngữ cảnh phiên/lớp trên Ribbon -> giá trị dự phòng
    const sessionRef = {
      campusId:
        firstMatchedSess?.campusAssignedBy === 'teacher' && firstMatchedSess.campusId
          ? firstMatchedSess.campusId
          : resolveEffectiveCampusId(
              firstMatchedSess?.campusId,
              this.activeContext.campusId ?? rawCampus
            ) ?? resolveEffectiveCampusId(rawCampus, this.activeContext.campusId),
      classId: firstMatchedSess?.classId?.trim() || this.activeContext.classId?.trim() || rawClass,
      sessionId: resolveEffectiveSessionId(
        firstMatchedSess?.sessionId,
        this.activeContext.sessionId,
        rawSession
      ),
    };

    const basePayload =
      type === 'command.dispatch' ? normalizeCommandDispatchPayload(raw) : { ...raw };
    const shouldStampContextInPayload =
      type === 'command.dispatch' ||
      type === 'capture.config' ||
      type === 'screen.stream_policy' ||
      type === 'monitor.stream_quality' ||
      type === 'seat.self_selection_requested' ||
      type === 'seat.self_selection_closed';
    const outboundPayload: Record<string, unknown> = {
      ...basePayload,
      ...(shouldStampContextInPayload
        ? {
            ...(effectiveTargets.length === 1 ? { clientId: effectiveTargets[0] } : {}),
            ...(sessionRef.campusId ? { campusId: sessionRef.campusId } : {}),
            ...(sessionRef.classId ? { classId: sessionRef.classId } : {}),
            ...(sessionRef.sessionId ? { sessionId: sessionRef.sessionId } : {}),
            requestId: resolvedRequestId,
            correlationId: resolvedCorrelationId,
          }
        : {}),
    };

    if (
      type === 'display.sync' &&
      effectiveTargets.length > 0 &&
      raw.explicitClear !== true &&
      raw.forceClear !== true
    ) {
      const rawNotice = typeof raw.noticeText === 'string' ? raw.noticeText.trim() : '';
      const normalizedNotice = rawNotice.endsWith(': Chưa gán học sinh') ? '' : rawNotice;
      const fingerprint = JSON.stringify({
        uiMode: raw.uiMode ?? '',
        lockState: raw.lockState ?? '',
        noticeText: normalizedNotice,
        unreadFilesCount: raw.unreadFilesCount ?? 0,
        className: raw.className ?? '',
        machineName: raw.machineName ?? '',
        studentName: raw.studentName ?? '',
        studentNames: Array.isArray(raw.studentNames) ? raw.studentNames : [],
        hasPendingHelp: raw.hasPendingHelp ?? null,
        helpResolved: raw.helpResolved ?? null,
        campusId: sessionRef.campusId ?? '',
        classId: sessionRef.classId ?? '',
        sessionId: sessionRef.sessionId ?? '',
      });
      const nowMs = Date.now();
      const nonDupTargets = effectiveTargets.filter((cid) => {
        const prev = this.lastDisplaySyncSentByClientId.get(cid);
        return !(prev && prev.fingerprint === fingerprint && nowMs - prev.sentAtMs < 1500);
      });
      if (nonDupTargets.length === 0) {
        return;
      }
      effectiveTargets = nonDupTargets;
      for (const cid of effectiveTargets) {
        this.lastDisplaySyncSentByClientId.set(cid, { fingerprint, sentAtMs: nowMs });
      }
    }

    // Chặn gửi sớm khi thiếu clientId hợp lệ — tuyệt đối không ghi TX "(missing-clientId)" hay bắn ra socket
    if (effectiveTargets.length === 0) {
      const reason =
        'Thiếu clientId hợp lệ (máy con chưa chọn hoặc chưa kết nối LAN) — đã chặn gửi ở tầng bridge.';
      this.emitTransportResult({
        status: 'error',
        type,
        clientId: '',
        requestId: resolvedRequestId,
        correlationId: resolvedCorrelationId,
        sentCount: 0,
        skippedCount: preSkippedTargets.length || 1,
        summaryOnly: true,
        errorCode: 'MISSING_CLIENT_ID',
        reason,
        ...(preSkippedTargets.length > 0 ? { skippedTargets: preSkippedTargets } : {}),
        timestamp: nowIso,
      });
      return;
    }

    const txTargets = effectiveTargets;
    const localTxIds = new Map<string, string>();
    const txMessageIds = new Map<string, string>();
    const initialAckStatus = expectsAckForType(type) ? 'pending' : 'none';

    // Luôn ghi nhận gói TX ngay khi phát lệnh (trừ các máy giả lập/chưa đăng ký đã bị lọc ở lệnh nền)
    for (const cid of txTargets) {
      const localTxId = generateMessageId('tx_local');
      const localMsgId = generateMessageId('msg_cli');
      localTxIds.set(cid, localTxId);
      txMessageIds.set(cid, localMsgId);
      const sessForCid = this.sessionsById.get(cid);
      const cidCampus =
        sessForCid?.campusAssignedBy === 'teacher' && sessForCid.campusId
          ? sessForCid.campusId
          : resolveEffectiveCampusId(sessForCid?.campusId, sessionRef.campusId) ??
            sessionRef.campusId;
      const cidClass = sessForCid?.classId?.trim() || sessionRef.classId;
      const cidSession = resolveEffectiveSessionId(sessForCid?.sessionId, sessionRef.sessionId);
      const cidPayload: Record<string, unknown> = shouldStampContextInPayload
        ? {
            ...outboundPayload,
            clientId: cid,
            ...(cidCampus ? { campusId: cidCampus } : {}),
            ...(cidClass ? { classId: cidClass } : {}),
            ...(cidSession ? { sessionId: cidSession } : {}),
          }
        : outboundPayload;
      const localEnvelope = createEnvelope({
        messageId: localMsgId,
        type,
        correlationId: resolvedCorrelationId,
        requestId: resolvedRequestId,
        session: {
          clientId: cid,
          campusId: cidCampus,
          classId: cidClass,
          sessionId: cidSession,
          machineName:
            sessForCid?.machineName ??
            (typeof raw.machineName === 'string' ? raw.machineName : undefined),
        },
        source: { role: 'server', id: env.fromModule || 'class-monitor' },
        payload: cidPayload,
      });
      if (
        type !== 'remote.input' &&
        type !== 'input.mouse' &&
        type !== 'input.keyboard'
      ) {
        this.recordDebugPacket({
          id: localTxId,
          timestamp: nowIso,
          direction: 'TX',
          clientId: cid,
          machineName:
            sessForCid?.machineName ??
            (typeof raw.machineName === 'string' ? raw.machineName : undefined),
          type,
          messageId: localMsgId,
          requestId: resolvedRequestId,
          correlationId: resolvedCorrelationId,
          ackStatus: initialAckStatus,
          payload: cidPayload,
          envelope: localEnvelope,
        });
      }
    }

    const recordTransportError = (
      clientId: string,
      errorCode: string,
      reason: string
    ) => {
      const localTxId = localTxIds.get(clientId);
      const errTime = new Date().toISOString();
      this.updateTxAckState({
        clientId,
        requestId: resolvedRequestId,
        correlationId: resolvedCorrelationId,
        ackStatus: 'ack_error',
        ackDetail: reason,
        localId: localTxId,
      });
      const errEnvelope = createEnvelope({
        type: 'transport.error',
        correlationId: resolvedCorrelationId,
        requestId: resolvedRequestId,
        session: {
          clientId,
          campusId: sessionRef.campusId,
          classId: sessionRef.classId,
          sessionId: sessionRef.sessionId,
        },
        source: { role: 'bridge', id: 'browser-lan-bridge' },
        payload: {
          status: 'error',
          errorCode,
          reason,
          forType: type,
          requestId: resolvedRequestId,
          correlationId: resolvedCorrelationId,
        },
      });
      this.recordDebugPacket({
        id: generateMessageId('rx_err'),
        timestamp: errTime,
        direction: 'RX',
        clientId,
        type: 'transport.error',
        messageId: errEnvelope.messageId,
        requestId: resolvedRequestId,
        correlationId: resolvedCorrelationId,
        ackStatus: 'ack_error',
        ackDetail: reason,
        payload: errEnvelope.payload,
        envelope: errEnvelope,
      });
      this.emitTransportResult({
        status: 'error',
        type,
        clientId,
        requestId: resolvedRequestId,
        correlationId: resolvedCorrelationId,
        sentCount: 0,
        errorCode,
        reason,
        timestamp: errTime,
      });
    };

    if (!this.connected) {
      if (type === 'help.resolved') {
        this.pendingHelpResolutions.set(queueKey, env);
      }
      const reason =
        'Cầu nối LAN-Bridge chưa sẵn sàng (chưa kết nối SSE /api/lan-bridge/events — kiểm tra máy chủ đang chạy cổng 8765).';
      for (const cid of effectiveTargets) {
        recordTransportError(cid, 'BRIDGE_NOT_CONNECTED', reason);
      }
      return;
    }

    try {
      const resp = await fetch(`${this.activeBaseUrl}/api/lan-bridge/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type,
          correlationId: resolvedCorrelationId,
          requestId: resolvedRequestId,
          targetMachineIds: effectiveTargets,
          session: sessionRef,
          payload: outboundPayload,
        }),
      });
      let body: {
        ok?: boolean;
        sentCount?: number;
        error?: string;
        message?: string;
        reason?: string;
        skippedTargets?: LanSkippedTarget[];
      } | undefined;
      try {
        body = (await resp.json()) as {
          ok?: boolean;
          sentCount?: number;
          error?: string;
          message?: string;
          reason?: string;
          skippedTargets?: LanSkippedTarget[];
        };
      } catch {
        body = undefined;
      }

      if (!resp.ok) {
        if (type === 'help.resolved') {
          this.pendingHelpResolutions.set(queueKey, env);
        }
        const reason =
          body?.message ||
          body?.reason ||
          body?.error ||
          `LAN-Bridge trả lỗi HTTP ${resp.status}`;
        for (const cid of effectiveTargets) {
          recordTransportError(cid, body?.error || `HTTP_${resp.status}`, reason);
        }
        return;
      }

      const sentCount = typeof body?.sentCount === 'number' ? body.sentCount : 0;
      const serverSkipped = Array.isArray(body?.skippedTargets) ? body.skippedTargets : [];
      const allSkipped = [...preSkippedTargets, ...serverSkipped];

      if (isBackground && allSkipped.length > 0) {
        // Không đổ N dòng RX transport.error tràn bảng Tx/Rx cho lệnh nền — chỉ phát 1 tóm tắt
        for (const s of serverSkipped) {
          this.updateTxAckState({
            clientId: s.clientId,
            requestId: resolvedRequestId,
            correlationId: resolvedCorrelationId,
            ackStatus: 'ack_error',
            ackDetail: s.reason,
            localId: localTxIds.get(s.clientId),
          });
        }
        this.emitTransportResult({
          status: sentCount > 0 ? 'partial' : 'error',
          type,
          clientId: effectiveTargets[0] ?? allSkipped[0]?.clientId ?? '*',
          requestId: resolvedRequestId,
          correlationId: resolvedCorrelationId,
          sentCount,
          skippedCount: allSkipped.length,
          summaryOnly: true,
          errorCode: serverSkipped[0]?.errorCode ?? preSkippedTargets[0]?.errorCode,
          reason: `Lệnh nền ${type}: đã gửi ${sentCount} máy, bỏ qua ${allSkipped.length} máy chưa đăng ký LAN / giả lập.`,
          skippedTargets: allSkipped,
          timestamp: new Date().toISOString(),
        });
      } else if (serverSkipped.length > 0) {
        const realErrors = serverSkipped.filter(
          (s) =>
            s.errorCode !== 'SAMPLE_MACHINE_SKIPPED' &&
            s.errorCode !== 'SIMULATED_CLIENT_SKIPPED'
        );
        for (const s of realErrors) {
          recordTransportError(s.clientId, s.errorCode, s.reason);
        }
        if (sentCount > 0) {
          this.emitTransportResult({
            status: realErrors.length > 0 ? 'partial' : 'sent',
            type,
            clientId: effectiveTargets[0],
            requestId: resolvedRequestId,
            correlationId: resolvedCorrelationId,
            sentCount,
            ...(realErrors.length > 0
              ? { skippedCount: realErrors.length, skippedTargets: realErrors }
              : {}),
            timestamp: new Date().toISOString(),
          });
        }
      } else if (sentCount === 0) {
        const reason =
          body?.reason ||
          body?.message ||
          'Socket máy con chưa mở hoặc clientId chưa đăng ký với LAN-Bridge (sentCount=0).';
        for (const cid of effectiveTargets) {
          recordTransportError(cid, 'SOCKET_NOT_OPEN', reason);
        }
      } else {
        this.emitTransportResult({
          status: 'sent',
          type,
          clientId: effectiveTargets[0],
          requestId: resolvedRequestId,
          correlationId: resolvedCorrelationId,
          sentCount,
          timestamp: new Date().toISOString(),
        });
      }
    } catch (err) {
      if (type === 'help.resolved') {
        this.pendingHelpResolutions.set(queueKey, env);
      }
      const msg = err instanceof Error ? err.message : 'Lỗi mạng không xác định';
      const reason = `Không gửi được tới LAN-Bridge (${this.activeBaseUrl || 'same-origin'}/api/lan-bridge/send): ${msg}`;
      for (const cid of effectiveTargets) {
        recordTransportError(cid, 'FETCH_FAILED', reason);
      }
    }
  }

  private syncStoredRoomConfigToBeacon(): void {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      const raw = window.localStorage.getItem('dclab_room_network_config_v2');
      if (!raw) return;
      const parsed = JSON.parse(raw) as {
        serverName?: string;
        roomName?: string;
        roomCode?: string;
      };
      if (parsed.serverName || parsed.roomName || parsed.roomCode) {
        void this.syncBeaconConfig({
          serverName: parsed.serverName,
          roomName: parsed.roomName,
          roomCode: parsed.roomCode,
        });
      }
    } catch {
      // Bỏ qua lỗi đọc cấu hình cục bộ
    }
  }

  async syncBeaconConfig(config: {
    serverName?: string;
    roomName?: string;
    roomCode?: string;
  }): Promise<void> {
    if (typeof window === 'undefined') return;
    const candidates = this.activeBaseUrl
      ? [this.activeBaseUrl]
      : getCandidateBaseUrls();
    for (const base of candidates) {
      try {
        const res = await fetch(`${base}/api/lan-bridge/beacon-config`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(config),
        });
        if (res.ok) return;
      } catch {
        // Thử URL dự phòng tiếp theo
      }
    }
  }

  async syncActiveContext(context: {
    campusId?: string;
    classId?: string;
    className?: string;
    sessionId?: string;
  }): Promise<void> {
    this.activeContext = {
      ...this.activeContext,
      ...(context.campusId !== undefined && !isPlaceholderCampusId(context.campusId)
        ? { campusId: context.campusId }
        : {}),
      ...(context.classId !== undefined ? { classId: context.classId } : {}),
      ...(context.className !== undefined ? { className: context.className } : {}),
      ...(context.sessionId !== undefined ? { sessionId: context.sessionId } : {}),
    };
    if (this.activeContext.campusId || this.activeContext.classId) {
      let localUpdated = false;
      const targetCampus = this.activeContext.campusId;
      const targetClass = this.activeContext.classId;
      const targetSessionId = resolveEffectiveSessionId(this.activeContext.sessionId);
      for (const [cid, sess] of this.sessionsById.entries()) {
        let nextSess = sess;
        let sessChanged = false;
        if (
          targetCampus &&
          sess.campusAssignedBy !== 'teacher' &&
          (!sess.campusId ||
            sess.campusAssignedBy === 'default' ||
            isPlaceholderCampusId(sess.campusId, targetCampus)) &&
          sess.campusId !== targetCampus
        ) {
          nextSess = {
            ...nextSess,
            campusId: targetCampus,
            campusAssignedBy: 'default',
          };
          sessChanged = true;
        }
        const inTargetCampus =
          !targetCampus ||
          !nextSess.campusId ||
          nextSess.campusId === targetCampus ||
          nextSess.campusAssignedBy !== 'teacher';
        if (targetClass && inTargetCampus && nextSess.classId !== targetClass) {
          nextSess = {
            ...nextSess,
            classId: targetClass,
          };
          sessChanged = true;
        }
        if (
          targetSessionId &&
          inTargetCampus &&
          (!nextSess.sessionId || nextSess.sessionId.toLowerCase() === 'default')
        ) {
          nextSess = {
            ...nextSess,
            sessionId: targetSessionId,
          };
          sessChanged = true;
        }
        if (sessChanged) {
          this.sessionsById.set(cid, nextSess);
          localUpdated = true;
        }
      }
      if (localUpdated) {
        this.emitSessionsSnapshot();
      }
    }
    if (typeof window === 'undefined') return;
    const candidates = this.activeBaseUrl
      ? [this.activeBaseUrl]
      : getCandidateBaseUrls();
    for (const base of candidates) {
      try {
        const res = await fetch(`${base}/api/lan-bridge/active-context`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(this.activeContext),
        });
        if (res.ok) return;
      } catch {
        // Thử URL dự phòng tiếp theo
      }
    }
  }

  async reassignClientCampus(
    clientId: string,
    campusId: string,
    classId?: string
  ): Promise<void> {
    const existing = this.sessionsById.get(clientId);
    if (existing) {
      this.sessionsById.set(clientId, {
        ...existing,
        campusId,
        campusAssignedBy: 'teacher',
        ...(classId !== undefined ? { classId } : {}),
      });
      this.emitSessionsSnapshot();
    }
    if (typeof window === 'undefined') return;
    const candidates = this.activeBaseUrl
      ? [this.activeBaseUrl]
      : getCandidateBaseUrls();
    for (const base of candidates) {
      try {
        const res = await fetch(`${base}/api/lan-bridge/session-campus`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clientId, campusId, classId }),
        });
        if (res.ok) return;
      } catch {
        // Thử URL dự phòng tiếp theo
      }
    }
  }
}

export const browserLanBridgeClient = new BrowserLanBridgeClient();

/// <reference types="node" />
import crypto from 'node:crypto';
import http, { IncomingMessage, ServerResponse } from 'node:http';
import { URL } from 'node:url';
import { RawData, WebSocket, WebSocketServer } from 'ws';
import { eventBus } from '../../core/event-bus/EventBus';
import {
  CAPTURE_COMPAT_COMMANDS,
  CaptureCompatCommand,
  classifyLanNetworkProfile,
  createEnvelope,
  describeImageSource,
  DisplaySyncPayload,
  DownlinkMessageType,
  generateMessageId,
  HelpResolvedPayload,
  isBackgroundStreamCommand,
  isCommandAckError,
  isDownlinkMessageType,
  isImagePlaceholder,
  isImageUrlString,
  inspectBase64Payload,
  isPlaceholderCampusId,
  isPlainObject,
  isSampleMachineId,
  isSimulatedClientId,
  isStudentAgentUiMode,
  LanAlertEvent,
  LanBridgeLogMonitor,
  LanClientSession,
  LanDebugAckStatus,
  LanDebugPacketEntry,
  LanEventBusBridge,
  LanLinkMetricsSnapshot,
  LanSessionRegistry,
  mapCursorShapeToCssCursor,
  MessageEnvelope,
  normalizeBase64ImageSrc,
  normalizeCommandDispatchPayload,
  normalizeDisplaySyncPayload,
  normalizeUiMode,
  parseAndValidateEnvelope,
  resolveEffectiveCampusId,
  resolveEffectiveSessionId,
  StudentAgentUiMode,
} from '../lan-bridge';
import { UdpLanBeacon, UdpLanBeaconStatus } from './udpBeacon';
import { FirewallRuleResult } from './windowsFirewall';

export type HeartbeatAckMode = 'on_request' | 'always' | 'off';

export interface LanBridgeServerOptions {
  host?: string;
  port?: number;
  wsPath?: string;
  /** Đường dẫn WebSocket tương thích ngược (VD: ['/ws/agent']) — luôn ghi cảnh báo khi máy con dùng */
  legacyWsPaths?: string[];
  heartbeatIntervalMs?: number;
  offlineTimeoutMs?: number;
  /** Chế độ phản hồi gói client.heartbeat (mặc định: 'on_request' — chỉ gửi heartbeat.ack nhẹ khi máy con yêu cầu) */
  heartbeatAckMode?: HeartbeatAckMode;
  maxPayloadBytes?: number;
  authToken?: string;
  logToConsole?: boolean;
  bus?: typeof eventBus;
  /** Bật phát UDP LAN Beacon định kỳ (mặc định: false ở unit server, true trong CLI launcher) */
  enableBeacon?: boolean;
  beaconPort?: number;
  beaconIntervalMs?: number;
  serverName?: string;
  roomName?: string;
  roomCode?: string;
  advertiseHost?: string;
  firewallStatus?: FirewallRuleResult | null;
}

export interface LanFrameDiagnosticEntry {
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

export interface LanBridgeStatusSnapshot {
  endpoint: string;
  host: string;
  port: number;
  wsPath: string;
  legacyWsPaths: string[];
  running: boolean;
  heartbeatIntervalMs: number;
  offlineTimeoutMs: number;
  onlineCount: number;
  hiddenCount: number;
  totalSessions: number;
  beacon: UdpLanBeaconStatus | null;
  firewall: FirewallRuleResult | null;
  counters: ReturnType<LanBridgeLogMonitor['getCounters']>;
  sessions: LanClientSession[];
  recentAlerts: LanAlertEvent[];
  latestFrames?: Array<Record<string, unknown>>;
  frameDiagnostics?: Record<string, LanFrameDiagnosticEntry>;
}

const DEFAULT_HOST = '0.0.0.0';
const DEFAULT_PORT = 8765;
const DEFAULT_WS_PATH = '/ws';
const DEFAULT_HEARTBEAT_MS = 2000;
const DEFAULT_MAX_PAYLOAD_BYTES = 16 * 1024 * 1024;
const MAX_HTTP_BODY_BYTES = 128 * 1024;

function normalizeIp(raw: string | undefined): string {
  if (!raw) return 'unknown';
  return raw.startsWith('::ffff:') ? raw.slice(7) : raw;
}

export function normalizeWsPath(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return DEFAULT_WS_PATH;
  const withLeadingSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  if (withLeadingSlash.length > 1 && withLeadingSlash.endsWith('/')) {
    return withLeadingSlash.replace(/\/+$/, '') || '/';
  }
  return withLeadingSlash;
}

function timingSafeTokenMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function extractToken(req: IncomingMessage): string | undefined {
  const headerToken = req.headers['x-lan-bridge-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) {
    return headerToken.trim();
  }
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  if (req.url) {
    try {
      const parsedUrl = new URL(req.url, 'http://localhost');
      const queryToken = parsedUrl.searchParams.get('token');
      if (queryToken && queryToken.trim()) return queryToken.trim();
    } catch {
      // Bỏ qua lỗi URL
    }
  }
  return undefined;
}

function rawDataToUint8Array(data: RawData): Uint8Array {
  if (Array.isArray(data)) {
    const merged = Buffer.concat(data);
    return new Uint8Array(merged.buffer, merged.byteOffset, merged.byteLength);
  }
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

function detectImageMimeFromBuffer(buf: Buffer): string | null {
  if (buf.length < 4) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return 'image/png';
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (buf.subarray(0, 4).toString('ascii') === 'GIF8') {
    return 'image/gif';
  }
  if (buf[0] === 0x42 && buf[1] === 0x4d) {
    return 'image/bmp';
  }
  return null;
}

function looksLikeJsonText(buf: Buffer): boolean {
  for (let i = 0; i < Math.min(buf.length, 32); i++) {
    const b = buf[i];
    if (b === 0x20 || b === 0x09 || b === 0x0a || b === 0x0d) continue;
    return b === 0x7b; // '{'
  }
  return false;
}

interface ExtractedBinaryTile {
  x: number;
  y: number;
  w: number;
  h: number;
  mimeType: string;
  buffer: Buffer;
}

type ExtractedBinaryScreenFrame =
  | {
      kind: 'full';
      mimeType: string;
      imageBuffer: Buffer;
      meta?: Record<string, unknown>;
    }
  | {
      kind: 'dirty_tiles';
      mimeType: string;
      tiles: ExtractedBinaryTile[];
      meta: Record<string, unknown>;
      totalBytes: number;
    };

function parseBinaryDirtyTilesFromHeader(
  meta: Record<string, unknown>,
  rest: Buffer
): ExtractedBinaryScreenFrame | null {
  const rawList = Array.isArray(meta.tiles)
    ? meta.tiles
    : Array.isArray(meta.dirtyTiles)
    ? meta.dirtyTiles
    : Array.isArray(meta.dirty_tiles)
    ? meta.dirty_tiles
    : null;
  const declaredKind =
    typeof meta.frameKind === 'string'
      ? meta.frameKind.trim().toLowerCase()
      : typeof meta.kind === 'string'
      ? meta.kind.trim().toLowerCase()
      : typeof meta.type === 'string'
      ? meta.type.trim().toLowerCase()
      : '';
  if (declaredKind !== 'dirty_tiles' && !rawList) {
    return null;
  }
  const defaultMime = normalizeImageMimeType(meta.mimeType ?? meta.contentType ?? meta.format);
  const tiles: ExtractedBinaryTile[] = [];
  let cursor = 0;
  let totalBytes = 0;

  for (const item of rawList ?? []) {
    if (!isPlainObject(item)) continue;
    const x = typeof item.x === 'number' && Number.isFinite(item.x) ? Math.max(0, Math.round(item.x)) : 0;
    const y = typeof item.y === 'number' && Number.isFinite(item.y) ? Math.max(0, Math.round(item.y)) : 0;
    const rawW = typeof item.w === 'number' ? item.w : typeof item.width === 'number' ? item.width : 0;
    const rawH = typeof item.h === 'number' ? item.h : typeof item.height === 'number' ? item.height : 0;
    const w = Math.round(rawW);
    const h = Math.round(rawH);
    if (w <= 0 || h <= 0) continue;

    let tileBuf: Buffer | null = null;
    const explicitLen =
      typeof item.byteLength === 'number'
        ? item.byteLength
        : typeof item.size === 'number'
        ? item.size
        : typeof item.length === 'number'
        ? item.length
        : typeof item.bytes === 'number'
        ? item.bytes
        : undefined;

    if (typeof explicitLen === 'number' && explicitLen > 0) {
      const len = Math.floor(explicitLen);
      const start =
        typeof item.offset === 'number' && item.offset >= 0
          ? Math.floor(item.offset)
          : cursor;
      if (start + len <= rest.length) {
        tileBuf = Buffer.from(rest.subarray(start, start + len));
        if (typeof item.offset !== 'number') {
          cursor = start + len;
        }
      }
    } else {
      const strCand =
        typeof item.data === 'string'
          ? item.data
          : typeof item.imageData === 'string'
          ? item.imageData
          : typeof item.base64 === 'string'
          ? item.base64
          : typeof item.imageBase64 === 'string'
          ? item.imageBase64
          : undefined;
      if (strCand) {
        const commaIdx = strCand.indexOf(',');
        const b64 = (commaIdx >= 0 ? strCand.slice(commaIdx + 1) : strCand).replace(/\s+/g, '');
        if (b64) {
          try {
            const decoded = Buffer.from(b64, 'base64');
            if (decoded.length > 0) tileBuf = decoded;
          } catch {
            tileBuf = null;
          }
        }
      }
    }

    if (!tileBuf || tileBuf.length === 0) continue;
    const tileMime =
      detectImageMimeFromBuffer(tileBuf) ??
      normalizeImageMimeType(item.mimeType ?? defaultMime);
    totalBytes += tileBuf.length;
    tiles.push({
      x,
      y,
      w,
      h,
      mimeType: tileMime,
      buffer: tileBuf,
    });
  }

  return {
    kind: 'dirty_tiles',
    mimeType: defaultMime,
    tiles,
    meta,
    totalBytes,
  };
}

function extractBinaryScreenFrame(bytes: Uint8Array): ExtractedBinaryScreenFrame | null {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // Hỗ trợ header JSON 1 dòng + '\n' + binary ảnh (full hoặc dirty_tiles)
  if (buf.length > 4 && buf[0] === 0x7b) {
    const nlIdx = buf.indexOf(0x0a);
    if (nlIdx > 1 && nlIdx < 512 * 1024) {
      let meta: Record<string, unknown> | undefined;
      try {
        const parsed = JSON.parse(buf.subarray(0, nlIdx).toString('utf8'));
        if (isPlainObject(parsed)) meta = parsed;
      } catch {
        meta = undefined;
      }
      if (meta) {
        const rest = buf.subarray(nlIdx + 1);
        const dirty = parseBinaryDirtyTilesFromHeader(meta, rest);
        if (dirty) return dirty;
        const mime = detectImageMimeFromBuffer(rest);
        if (mime) {
          return { kind: 'full', mimeType: mime, imageBuffer: rest, meta };
        }
      }
    }
  }

  // Hỗ trợ [4-byte uint32BE headerLen] + JSON + binary ảnh (full hoặc dirty_tiles)
  if (buf.length > 8) {
    const headerLen = buf.readUInt32BE(0);
    if (
      headerLen > 1 &&
      headerLen <= 512 * 1024 &&
      4 + headerLen <= buf.length &&
      buf[4] === 0x7b
    ) {
      let meta: Record<string, unknown> | undefined;
      try {
        const parsed = JSON.parse(buf.subarray(4, 4 + headerLen).toString('utf8'));
        if (isPlainObject(parsed)) meta = parsed;
      } catch {
        meta = undefined;
      }
      if (meta) {
        const rest = buf.subarray(4 + headerLen);
        const dirty = parseBinaryDirtyTilesFromHeader(meta, rest);
        if (dirty) return dirty;
        const mime = detectImageMimeFromBuffer(rest);
        if (mime) {
          return { kind: 'full', mimeType: mime, imageBuffer: rest, meta };
        }
      }
    }
  }

  const directMime = detectImageMimeFromBuffer(buf);
  if (directMime) {
    return { kind: 'full', mimeType: directMime, imageBuffer: buf };
  }

  return null;
}

function normalizeImageMimeType(rawMime: unknown): string {
  if (typeof rawMime !== 'string') return 'image/jpeg';
  const trimmed = rawMime.trim().toLowerCase();
  if (!trimmed) return 'image/jpeg';
  if (trimmed === 'jpg' || trimmed === 'jpeg') return 'image/jpeg';
  if (trimmed === 'png') return 'image/png';
  if (trimmed === 'webp') return 'image/webp';
  if (trimmed === 'gif') return 'image/gif';
  if (trimmed.startsWith('image/')) return trimmed;
  return 'image/jpeg';
}

function estimateBase64Bytes(b64: string): number {
  const clean = b64.replace(/\s+/g, '');
  if (!clean) return 0;
  let pad = 0;
  if (clean.endsWith('==')) pad = 2;
  else if (clean.endsWith('=')) pad = 1;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - pad);
}

function extractBufferLikeBytes(raw: unknown): Buffer | null {
  if (!raw) return null;
  if (Array.isArray(raw) && raw.every((n) => typeof n === 'number')) {
    return Buffer.from(raw);
  }
  if (
    isPlainObject(raw) &&
    raw.type === 'Buffer' &&
    Array.isArray(raw.data)
  ) {
    return Buffer.from(raw.data as number[]);
  }
  return null;
}

function extractScreenFrameFromPayload(
  payload: Record<string, unknown>,
  fallbackTimestamp: string
): {
  imageData?: string;
  url?: string;
  mimeType: string;
  frameBytes: number;
  hashSource?: string;
  sourceField?: string;
  first30Chars?: string;
  magicHex?: string;
  width?: number;
  height?: number;
  activeApp?: string;
  windowTitle?: string;
  openApps?: string[];
  runningProcesses?: string[];
  cpuPct?: number;
  ramPct?: number;
  capturedAt: string;
} {
  const nested = isPlainObject(payload.data) ? payload.data : undefined;
  const src = nested ? { ...nested, ...payload } : payload;
  const mimeType = normalizeImageMimeType(
    src.mimeType ?? src.contentType ?? src.format
  );

  const stringCandidates: Array<[string, unknown]> = [
    ['imageData', src.imageData],
    ['dataUrl', src.dataUrl],
    ['imageBase64', src.imageBase64],
    ['frameBase64', src.frameBase64],
    ['base64', src.base64],
    ['frame', src.frame],
    ['image', src.image],
    ['screenshot', src.screenshot],
    ['thumbnail', src.thumbnail],
    ['imageUrl', src.imageUrl],
    ['frameUrl', src.frameUrl],
    ['url', src.url],
  ];

  let imageData: string | undefined;
  let url: string | undefined;
  let frameBytes = 0;
  let hashSource: string | undefined;
  let sourceField: string | undefined;
  let first30Chars: string | undefined;
  let magicHex: string | undefined;
  let resolvedMime = mimeType;

  for (const [fieldName, cand] of stringCandidates) {
    if (typeof cand !== 'string') continue;
    const raw = cand.trim();
    if (!raw || isImagePlaceholder(raw)) continue;
    if (isImageUrlString(raw)) {
      url = raw;
      imageData = raw;
      hashSource = raw;
      sourceField = fieldName;
      first30Chars = raw.slice(0, 30);
      frameBytes =
        typeof src.byteLength === 'number'
          ? src.byteLength
          : typeof src.bytesLength === 'number'
          ? src.bytesLength
          : typeof src.sizeBytes === 'number'
          ? src.sizeBytes
          : Buffer.byteLength(raw, 'utf8');
      break;
    }
    const normalized = normalizeBase64ImageSrc(raw, mimeType);
    if (!normalized) continue;
    imageData = normalized;
    sourceField = fieldName;
    first30Chars = normalized.slice(0, 30);
    const headerMatch = normalized.match(/^data:([^;,]+)/i);
    if (headerMatch?.[1]) resolvedMime = headerMatch[1].toLowerCase();
    const commaIdx = normalized.indexOf(',');
    const b64Part = commaIdx >= 0 ? normalized.slice(commaIdx + 1) : normalized;
    hashSource = b64Part;
    frameBytes = estimateBase64Bytes(b64Part);
    try {
      const headBuf = Buffer.from(b64Part.slice(0, 24), 'base64');
      magicHex = headBuf.subarray(0, 8).toString('hex');
      const detectedMime = detectImageMimeFromBuffer(headBuf);
      if (detectedMime && detectedMime !== resolvedMime) {
        resolvedMime = detectedMime;
        imageData = `data:${detectedMime};base64,${b64Part}`;
        first30Chars = imageData.slice(0, 30);
      }
    } catch {
      magicHex = undefined;
    }
    break;
  }

  if (!imageData) {
    const buf =
      extractBufferLikeBytes(src.bytes) ??
      extractBufferLikeBytes(src.buffer) ??
      extractBufferLikeBytes(src.imageBytes);
    if (buf && buf.length > 0) {
      const detectedMime = detectImageMimeFromBuffer(buf) ?? mimeType;
      const b64 = buf.toString('base64');
      resolvedMime = detectedMime;
      imageData = `data:${detectedMime};base64,${b64}`;
      hashSource = b64;
      sourceField = 'binary';
      first30Chars = imageData.slice(0, 30);
      magicHex = buf.subarray(0, 8).toString('hex');
      frameBytes = buf.length;
    }
  }

  if (
    frameBytes === 0 &&
    typeof src.byteLength === 'number' &&
    src.byteLength > 0
  ) {
    frameBytes = src.byteLength;
  } else if (
    frameBytes === 0 &&
    typeof src.sizeBytes === 'number' &&
    src.sizeBytes > 0
  ) {
    frameBytes = src.sizeBytes;
  }

  const width =
    typeof src.width === 'number' && Number.isFinite(src.width)
      ? Math.round(src.width)
      : undefined;
  const height =
    typeof src.height === 'number' && Number.isFinite(src.height)
      ? Math.round(src.height)
      : undefined;

  return {
    imageData,
    url,
    mimeType: resolvedMime,
    frameBytes,
    hashSource,
    sourceField,
    first30Chars,
    magicHex,
    width,
    height,
    activeApp: typeof src.activeApp === 'string' ? src.activeApp : undefined,
    windowTitle: typeof src.windowTitle === 'string' ? src.windowTitle : undefined,
    openApps: Array.isArray(src.openApps) ? (src.openApps as string[]) : undefined,
    runningProcesses: Array.isArray(src.runningProcesses)
      ? (src.runningProcesses as string[])
      : undefined,
    cpuPct: typeof src.cpuPct === 'number' ? src.cpuPct : undefined,
    ramPct: typeof src.ramPct === 'number' ? src.ramPct : undefined,
    capturedAt:
      typeof src.capturedAt === 'string' && src.capturedAt.trim()
        ? src.capturedAt
        : fallbackTimestamp,
  };
}

const IMAGE_BASE64_LOG_KEYS = [
  'imageData',
  'dataUrl',
  'imageBase64',
  'frameBase64',
  'base64',
  'frame',
  'image',
  'screenshot',
  'thumbnail',
] as const;

function cloneAndRedactPayloadForDebug(
  value: unknown,
  fallbackSizeBytes: number
): unknown {
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => cloneAndRedactPayloadForDebug(item, fallbackSizeBytes));
  }
  if (!isPlainObject(value)) {
    return value;
  }
  const cloned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if ((IMAGE_BASE64_LOG_KEYS as readonly string[]).includes(k)) {
      if (typeof v === 'string' && v.trim().length > 0) {
        if (isImagePlaceholder(v)) {
          cloned[k] = v.trim();
        } else {
          const approxBytes = v.startsWith('data:')
            ? estimateBase64Bytes(v.slice(v.indexOf(',') + 1))
            : estimateBase64Bytes(v);
          cloned[k] = `[base64 ${approxBytes || fallbackSizeBytes} bytes]`;
        }
      }
      continue;
    }
    if (k === 'bytes' || k === 'buffer' || k === 'imageBytes') {
      cloned[k] = `[binary ${fallbackSizeBytes} bytes]`;
      continue;
    }
    cloned[k] = cloneAndRedactPayloadForDebug(v, fallbackSizeBytes);
  }
  return cloned;
}

function sanitizeScreenFramePayloadForDebug(
  rawPayload: Record<string, unknown>,
  meta: {
    sizeBytes: number;
    hash: string;
    unchanged: boolean;
    framesRxCount: number;
    bytesRx: number;
    mimeType: string;
    width?: number;
    height?: number;
  }
): Record<string, unknown> {
  const sanitized = cloneAndRedactPayloadForDebug(
    rawPayload,
    meta.sizeBytes
  ) as Record<string, unknown>;
  return {
    ...sanitized,
    mimeType: meta.mimeType,
    sizeBytes: meta.sizeBytes,
    ...(meta.width !== undefined ? { width: meta.width } : {}),
    ...(meta.height !== undefined ? { height: meta.height } : {}),
    hash: meta.hash,
    unchanged: meta.unchanged,
    framesRxCount: meta.framesRxCount,
    bytesRx: meta.bytesRx,
  };
}

function isAllowedLocalOrigin(origin: string | undefined): boolean {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true;
    if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
    if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
    const m172 = host.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
    if (m172) {
      const second = Number(m172[1]);
      if (second >= 16 && second <= 31) return true;
    }
    return false;
  } catch {
    return false;
  }
}

function applyLocalCorsHeaders(req: IncomingMessage, res: ServerResponse): void {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
  if (origin && isAllowedLocalOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-lan-bridge-token');
  }
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function readHttpJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    req.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_HTTP_BODY_BYTES) {
        reject(new Error('BODY_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });

    req.on('error', () => reject(new Error('READ_ERROR')));
  });
}

/**
 * Máy chủ LAN WebSocket Bridge kết nối trực tiếp với C# `RoomManager.StudentAgent`
 * tại `ws://0.0.0.0:8765/ws` và cầu nối hai chiều với `EventBus`.
 */
export class LanBridgeServer {
  private readonly host: string;
  private readonly port: number;
  private readonly wsPath: string;
  private readonly legacyWsPaths: ReadonlySet<string>;
  private readonly maxPayloadBytes: number;
  private readonly heartbeatAckMode: HeartbeatAckMode;
  private readonly authToken?: string;
  private readonly logToConsole: boolean;

  private readonly registry: LanSessionRegistry;
  private readonly monitor: LanBridgeLogMonitor;
  private readonly busBridge: LanEventBusBridge;
  private readonly beacon: UdpLanBeacon | null;
  private firewallStatus: FirewallRuleResult | null;

  private readonly socketsByClientId = new Map<string, WebSocket>();
  private readonly clientIdBySocket = new WeakMap<WebSocket, string>();
  private readonly socketIpMap = new WeakMap<WebSocket, string>();
  private readonly socketDiagMap = new WeakMap<
    WebSocket,
    {
      connId: number;
      connectedAtMs: number;
      ipAddress: string;
      lastInboundType?: string;
      lastOutboundType?: string;
      lastInboundAtMs?: number;
      lastPingSentAtMs?: number;
      closeInitiator?:
        | 'server_replace'
        | 'server_heartbeat_timeout'
        | 'server_shutdown'
        | 'client_or_network';
      closeReason?: string;
      closeCode?: number;
      closeTimer?: ReturnType<typeof setTimeout>;
    }
  >();
  private nextConnId = 0;
  private readonly sseClients = new Set<ServerResponse>();
  private readonly debugSseClients = new Set<ServerResponse>();
  private readonly openHelpByClientId = new Map<
    string,
    {
      helpId: string;
      clientId: string;
      sessionId: string;
      classId?: string;
      reason: string;
      requestedAt: string;
    }
  >();
  private readonly pendingHelpResolutionsByClientId = new Map<
    string,
    { helpId: string; clientId: string; sessionId: string; resolvedBy: 'teacher'; resolvedAt: string }
  >();
  private readonly resolvedHelpClientIds = new Set<string>();
  private readonly lastDisplaySyncByContextClient = new Map<string, DisplaySyncPayload>();
  private readonly lastSentDisplaySyncByClientId = new Map<
    string,
    { fingerprint: string; sentAtMs: number }
  >();
  /** Chỉ giữ frame ảnh mới nhất của từng clientId trong RAM (không ghi xuống SQLite/disk) */
  private readonly latestScreenFrameByClientId = new Map<string, Record<string, unknown>>();
  private readonly latestBinaryFrameByClientId = new Map<
    string,
    {
      buffer: Buffer;
      mimeType: string;
      seq: number;
      width?: number;
      height?: number;
      capturedAt: string;
      lastFrameAt: string;
      activeApp?: string;
      windowTitle?: string;
    }
  >();
  private readonly loggedFirstFrameDiagByClientId = new Set<string>();
  private readonly frameStatsByClientId = new Map<string, LanFrameDiagnosticEntry>();
  private readonly initialStreamFallbackTriedByClientId = new Map<string, Set<string>>();
  private activeCapturePolicy: {
    mode: '500ms' | '1000ms' | 'auto';
    effectiveIntervalMs: number;
    qualityHint: 'auto' | 'low' | 'medium' | 'high';
    fps: number;
    maxWidth: number;
  } = {
    mode: 'auto',
    effectiveIntervalMs: 1000,
    qualityHint: 'medium',
    fps: 2,
    maxWidth: 480,
  };
  private activeSeatContext: {
    campusId?: string;
    classId?: string;
    className?: string;
    sessionId?: string;
  } | null = null;
  private readonly preserveUiModeEnvelopes = new WeakSet<MessageEnvelope>();
  private recentAlerts: LanAlertEvent[] = [];
  private recentDebugPackets: LanDebugPacketEntry[] = [];

  private httpServer: http.Server | null = null;
  private wss: WebSocketServer | null = null;
  private viewerWss: WebSocketServer | null = null;
  private readonly viewerSocketsByClientId = new Map<string, Set<WebSocket>>();
  private readonly viewerSendState = new WeakMap<
    WebSocket,
    {
      inFlight: boolean;
      pendingFull: { seq: number; packet: Buffer } | null;
      pendingDirty: {
        clientId: string;
        mimeType: string;
        width?: number;
        height?: number;
        seq: number;
        prevSeq?: number;
        framesRxCount: number;
        capturedAt: string;
        lastFrameAt: string;
        activeApp?: string;
        windowTitle?: string;
        tilesByRect: Map<string, ExtractedBinaryTile>;
        totalBytes: number;
      } | null;
    }
  >();
  private readonly dirtySinceLastFullByClientId = new Set<string>();
  private readonly lastKeyframeRequestAtByClientId = new Map<string, number>();
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private lastRemoteInputLogAtMs = 0;
  private remoteInputLogCountSinceLast = 0;
  private lastCursorSeqByClientId = new Map<string, number>();
  private readonly activeImeDisabledClientIds = new Set<string>();
  private readonly pendingImeRestoreTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly clientLinkTelemetryByClientId = new Map<
    string,
    {
      clientId: string;
      agentRttMs?: number;
      ackRttMs?: number;
      lastPongAtMs?: number;
      lastAckAtMs?: number;
      recentFps: number;
      recentKbps: number;
      sampleFrames: number;
      sampleBytes: number;
      sampleWindowStartMs: number;
      lastMetricsPushAtMs: number;
      lastSsePushAtMs: number;
    }
  >();
  private readonly outboundCmdSentAtByCorrKey = new Map<string, number>();
  private rcCommandDedupCache = new Map<
    string,
    {
      expiresAtMs: number;
      messageId: string;
      clientId: string;
      correlationId?: string;
      commandId?: string;
      ack: Record<string, unknown>;
    }
  >();
  private static readonly RC_DEDUP_TTL_MS = 250;

  constructor(options?: LanBridgeServerOptions) {
    this.host = options?.host ?? DEFAULT_HOST;
    this.port = options?.port ?? DEFAULT_PORT;
    this.wsPath = normalizeWsPath(options?.wsPath ?? DEFAULT_WS_PATH);
    const normalizedLegacy = (options?.legacyWsPaths ?? [])
      .map((p) => normalizeWsPath(p))
      .filter((p) => p !== this.wsPath);
    this.legacyWsPaths = new Set(normalizedLegacy);
    this.maxPayloadBytes = options?.maxPayloadBytes ?? DEFAULT_MAX_PAYLOAD_BYTES;
    this.heartbeatAckMode = options?.heartbeatAckMode ?? 'on_request';
    this.authToken = options?.authToken?.trim() || undefined;
    this.logToConsole = options?.logToConsole ?? true;
    this.firewallStatus = options?.firewallStatus ?? null;

    const heartbeatMs = options?.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_MS;
    const timeoutMs = options?.offlineTimeoutMs ?? heartbeatMs * 3;

    this.registry = new LanSessionRegistry({
      heartbeatIntervalMs: heartbeatMs,
      offlineTimeoutMs: timeoutMs,
    });
    this.monitor = new LanBridgeLogMonitor(250);
    this.busBridge = new LanEventBusBridge({
      bus: options?.bus ?? eventBus,
      onSendDownlink: ({ envelope, targetMachineIds }) =>
        this.sendToTargets(envelope, targetMachineIds),
      onAlert: (alert) => this.handleAlert(alert),
    });

    this.beacon = options?.enableBeacon
      ? new UdpLanBeacon({
          wsPort: this.port,
          wsPath: this.wsPath,
          udpPort: options.beaconPort ?? 8766,
          intervalMs: options.beaconIntervalMs ?? 2000,
          serverName: options.serverName,
          roomName: options.roomName,
          roomCode: options.roomCode,
          advertiseHost: options.advertiseHost,
          logToConsole: this.logToConsole,
        })
      : null;
  }

  setFirewallStatus(status: FirewallRuleResult): void {
    this.firewallStatus = status;
  }

  getBeaconStatus(): UdpLanBeaconStatus | null {
    return this.beacon ? this.beacon.getStatus() : null;
  }

  updateBeaconConfig(patch: {
    serverName?: string;
    roomName?: string;
    roomCode?: string;
  }): UdpLanBeaconStatus | null {
    if (!this.beacon) return null;
    const nextStatus = this.beacon.updateConfig(patch);
    this.broadcastSseEvent('snapshot', this.getStatusSnapshot());
    return nextStatus;
  }

  setActiveContext(context: {
    campusId?: string;
    classId?: string;
    className?: string;
    sessionId?: string;
  }): void {
    const nextCampusId =
      context.campusId !== undefined && !isPlaceholderCampusId(context.campusId)
        ? context.campusId
        : this.activeSeatContext?.campusId ?? context.campusId;
    this.activeSeatContext = {
      ...(this.activeSeatContext ?? {}),
      ...(nextCampusId !== undefined ? { campusId: nextCampusId } : {}),
      ...(context.classId !== undefined ? { classId: context.classId } : {}),
      ...(context.className !== undefined ? { className: context.className } : {}),
      ...(context.sessionId !== undefined ? { sessionId: context.sessionId } : {}),
    };
    const updatedSessions = this.registry.applyDefaultCampusToUnassigned(
      this.activeSeatContext.campusId,
      this.activeSeatContext.classId,
      this.activeSeatContext.sessionId
    );
    for (const updated of updatedSessions) {
      this.busBridge.emitClientPresence(updated, updated.status, 'CAMPUS_SOFT_SYNCED');
      this.broadcastSseEvent('presence', {
        clientId: updated.clientId,
        machineName: updated.machineName,
        ipAddress: updated.ipAddress,
        campusId: updated.campusId,
        classId: updated.classId,
        sessionId: updated.sessionId,
        status: updated.status,
        reason: 'CAMPUS_SOFT_SYNCED',
        session: { ...updated },
      });
      if (
        updated.status === 'online' &&
        this.activeSeatContext?.classId &&
        this.hasSocket(updated.clientId)
      ) {
        this.lastSentDisplaySyncByClientId.delete(updated.clientId);
        this.replayCachedSeatDisplaySync(updated);
      }
    }
  }

  reassignClientCampus(
    clientId: string,
    campusId: string,
    classId?: string
  ): LanClientSession | null {
    const updated = this.registry.setSessionCampus(clientId, campusId, classId);
    if (!updated) return null;
    this.busBridge.emitClientPresence(updated, updated.status, 'CAMPUS_REASSIGNED');
    this.broadcastSseEvent('presence', {
      clientId: updated.clientId,
      machineName: updated.machineName,
      ipAddress: updated.ipAddress,
      campusId: updated.campusId,
      status: updated.status,
      reason: 'CAMPUS_REASSIGNED',
      session: { ...updated },
    });
    return updated;
  }

  getEndpointUrl(): string {
    return `ws://${this.host}:${this.port}${this.wsPath}`;
  }

  private isAuthorized(req: IncomingMessage): boolean {
    if (!this.authToken) return true;
    const provided = extractToken(req);
    if (!provided) return false;
    return timingSafeTokenMatch(provided, this.authToken);
  }

  private printLog(
    level: 'info' | 'warn' | 'error',
    direction: 'in' | 'out' | 'sys' | 'alert',
    summary: string,
    meta?: { clientId?: string; machineName?: string; ipAddress?: string; type?: string }
  ): void {
    const entry = this.monitor.record({
      level,
      direction,
      clientId: meta?.clientId,
      machineName: meta?.machineName,
      ipAddress: meta?.ipAddress,
      type: meta?.type ?? direction,
      summary,
    });

    if (!this.logToConsole) return;

    const counters = this.monitor.getCounters();
    const online = this.registry.getOnlineCount();
    const cid = meta?.clientId ?? '-';
    const mname = meta?.machineName ?? '-';
    const ip = meta?.ipAddress ?? '-';
    const tag = direction.toUpperCase().padEnd(5, ' ');
    const line = `[LAN-Bridge] ${entry.timestamp} | ${tag} | online=${online} in=${counters.packetsIn} out=${counters.packetsOut} | clientId=${cid} machineName=${mname} ip=${ip} | ${summary}`;

    if (level === 'error') {
      console.error(line);
    } else if (level === 'warn') {
      console.warn(line);
    } else {
      console.info(line);
    }
  }

  private handleAlert(alert: LanAlertEvent): void {
    this.recentAlerts = [alert, ...this.recentAlerts].slice(0, 60);
    this.printLog(
      alert.severity === 'warning' ? 'warn' : 'error',
      'alert',
      `${alert.alertType}: ${alert.message}`,
      {
        clientId: alert.clientId,
        machineName: alert.machineName,
        ipAddress: alert.ipAddress,
        type: alert.alertType,
      }
    );
    this.broadcastSseEvent('alert', alert);
  }

  private broadcastSseEvent(eventName: string, data: unknown): void {
    if (this.sseClients.size === 0) return;
    const frame = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of this.sseClients) {
      if (res.writableEnded || res.destroyed) {
        this.sseClients.delete(res);
        continue;
      }
      try {
        res.write(frame);
      } catch {
        this.sseClients.delete(res);
      }
    }
  }

  private recordAndBroadcastDebugPacket(entry: LanDebugPacketEntry): void {
    this.recentDebugPackets = [...this.recentDebugPackets, entry].slice(-200);
    this.broadcastDebugPacket(entry);
  }

  private broadcastDebugPacket(entry: LanDebugPacketEntry): void {
    if (this.debugSseClients.size === 0) return;
    const frame = `event: packet_log\ndata: ${JSON.stringify(entry)}\n\n`;
    for (const res of this.debugSseClients) {
      if (res.writableEnded || res.destroyed) {
        this.debugSseClients.delete(res);
        continue;
      }
      try {
        res.write(frame);
      } catch {
        this.debugSseClients.delete(res);
      }
    }
  }

  /** Gắn kết nối SSE đẩy sự kiện LAN Bridge thời gian thực tới giao diện trình duyệt. */
  attachSseStream(req: IncomingMessage, res: ServerResponse): void {
    let debugEnabled = false;
    try {
      const parsed = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`);
      const dbg = parsed.searchParams.get('debug') ?? parsed.searchParams.get('debugConsole');
      debugEnabled = dbg === '1' || dbg === 'true';
    } catch {
      debugEnabled = false;
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(`event: snapshot\ndata: ${JSON.stringify(this.getStatusSnapshot())}\n\n`);
    this.sseClients.add(res);
    if (debugEnabled) {
      this.debugSseClients.add(res);
      for (const entry of this.recentDebugPackets) {
        try {
          res.write(`event: packet_log\ndata: ${JSON.stringify(entry)}\n\n`);
        } catch {
          break;
        }
      }
    }

    const keepAlive = setInterval(() => {
      if (res.writableEnded || res.destroyed) {
        clearInterval(keepAlive);
        this.sseClients.delete(res);
        this.debugSseClients.delete(res);
        return;
      }
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        this.sseClients.delete(res);
        this.debugSseClients.delete(res);
      }
    }, 15000);

    const cleanup = () => {
      clearInterval(keepAlive);
      this.sseClients.delete(res);
      this.debugSseClients.delete(res);
    };
    req.on('close', cleanup);
    res.on('close', cleanup);
  }

  async start(): Promise<void> {
    if (this.running) return;

    this.httpServer = http.createServer((req, res) => {
      void this.handleHttpRequest(req, res);
    });

    this.wss = new WebSocketServer({
      noServer: true,
      maxPayload: this.maxPayloadBytes,
    });

    this.viewerWss = new WebSocketServer({
      noServer: true,
      maxPayload: this.maxPayloadBytes,
    });

    this.viewerWss.on('connection', (viewerWs, req) => {
      this.handleViewerConnection(viewerWs, req);
    });

    this.httpServer.on('upgrade', (req, socket, head) => {
      const ipAddress = normalizeIp(req.socket.remoteAddress);
      let pathname = '/';
      try {
        pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
      } catch {
        this.printLog('warn', 'sys', 'Handshake thất bại: URL nâng cấp không hợp lệ (HTTP 400)', {
          ipAddress,
          type: 'ws.handshake_error',
        });
        socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
        socket.destroy();
        return;
      }

      if (pathname !== this.wsPath) {
        pathname = normalizeWsPath(pathname);
      }

      if (pathname === '/ws-viewer') {
        if (!this.isAuthorized(req)) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }
        this.viewerWss?.handleUpgrade(req, socket, head, (viewerWs) => {
          this.viewerWss?.emit('connection', viewerWs, req);
        });
        return;
      }

      const isCanonicalPath = pathname === this.wsPath;
      const isLegacyPath = !isCanonicalPath && this.legacyWsPaths.has(pathname);

      if (!isCanonicalPath && !isLegacyPath) {
        const accepted = [this.wsPath, ...this.legacyWsPaths].join(', ');
        this.printLog(
          'warn',
          'sys',
          `Handshake thất bại: sai đường dẫn "${pathname}" (chấp nhận: ${accepted}, HTTP 404)`,
          { ipAddress, type: 'ws.handshake_error' }
        );
        socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
        socket.destroy();
        return;
      }

      if (isLegacyPath) {
        this.printLog(
          'warn',
          'sys',
          `Cảnh báo tương thích ngược: máy con kết nối bằng đường dẫn cũ "${pathname}" — khuyến nghị đổi sang "${this.wsPath}"`,
          { ipAddress, type: 'ws.legacy_path' }
        );
      }

      if (!this.isAuthorized(req)) {
        this.printLog(
          'warn',
          'sys',
          'Handshake thất bại: thiếu hoặc sai LAN_BRIDGE_TOKEN (HTTP 401)',
          { ipAddress, type: 'ws.handshake_error' }
        );
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      socket.on('error', (err) => {
        this.printLog('error', 'sys', `Lỗi socket khi handshake: ${err.message}`, {
          ipAddress,
          type: 'ws.handshake_error',
        });
      });

      this.wss?.handleUpgrade(req, socket, head, (ws) => {
        this.wss?.emit('connection', ws, req);
      });
    });

    this.wss.on('wsClientError', (err, socket) => {
      const ipAddress = normalizeIp(
        (socket as { remoteAddress?: string }).remoteAddress
      );
      this.printLog('warn', 'sys', `Lỗi handshake WebSocket: ${err.message}`, {
        ipAddress,
        type: 'ws.handshake_error',
      });
    });

    this.wss.on('connection', (ws, req) => {
      this.handleConnection(ws, req);
    });

    this.busBridge.attach();

    this.heartbeatTimer = setInterval(() => {
      this.runHeartbeatSweep();
    }, this.registry.heartbeatIntervalMs);

    await new Promise<void>((resolve, reject) => {
      const onListenError = (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE') {
          this.printLog(
            'error',
            'sys',
            `Cổng ${this.host}:${this.port} đang bị chiếm (EADDRINUSE) — có tiến trình LAN-Bridge/Node khác đang chạy chồng! Hãy tắt tiến trình cũ trước khi khởi động lại.`,
            { type: 'server.eaddrinuse' }
          );
        }
        reject(err);
      };
      this.httpServer?.once('error', onListenError);
      this.httpServer?.listen(this.port, this.host, () => {
        this.httpServer?.removeListener('error', onListenError);
        resolve();
      });
    });

    if (this.beacon) {
      try {
        await this.beacon.start();
      } catch (err) {
        this.printLog(
          'warn',
          'sys',
          `Không thể khởi động UDP LAN Beacon: ${err instanceof Error ? err.message : 'unknown'}`
        );
      }
    }

    this.running = true;
    const legacyNote =
      this.legacyWsPaths.size > 0
        ? `, legacy=[${Array.from(this.legacyWsPaths).join(', ')}]`
        : '';
    if (this.host === '127.0.0.1' || this.host === 'localhost') {
      this.printLog(
        'warn',
        'sys',
        `LAN Bridge đang lắng nghe trên ${this.host}:${this.port} — máy con LAN khác PC sẽ không kết nối được; khuyến nghị dùng 0.0.0.0:${this.port}.`
      );
    }
    const beaconCandidates = this.beacon?.getStatus().candidates ?? [];
    const lanUrlsNote =
      beaconCandidates.length > 0
        ? `, lanUrls=[${beaconCandidates.map((c) => `ws://${c.address}:${this.port}${this.wsPath}`).join(', ')}]`
        : '';
    this.printLog(
      'info',
      'sys',
      `Đã mở LAN WebSocket Bridge tại ${this.getEndpointUrl()} (heartbeat=${this.registry.heartbeatIntervalMs}ms, timeout=${this.registry.offlineTimeoutMs}ms, beacon=${this.beacon ? 'ON' : 'OFF'}, auth=${this.authToken ? 'TOKEN' : 'OFF'}${legacyNote}${lanUrlsNote})`
    );
  }

  async stop(): Promise<void> {
    if (!this.running && !this.httpServer) return;
    this.running = false;

    if (this.beacon) {
      await this.beacon.stop();
    }

    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }

    this.busBridge.detach();

    for (const [key, socket] of this.socketsByClientId.entries()) {
      this.closeSocketGracefully(
        socket,
        1001,
        'LAN Bridge shutting down',
        'server_shutdown',
        this.clientIdBySocket.get(socket) ?? key
      );
    }
    this.socketsByClientId.clear();

    for (const viewerSet of this.viewerSocketsByClientId.values()) {
      for (const viewerWs of viewerSet) {
        try {
          viewerWs.close(1001, 'LAN Bridge shutting down');
        } catch {
          // Bỏ qua
        }
      }
    }
    this.viewerSocketsByClientId.clear();
    this.latestBinaryFrameByClientId.clear();
    this.latestScreenFrameByClientId.clear();
    this.dirtySinceLastFullByClientId.clear();
    this.lastKeyframeRequestAtByClientId.clear();
    this.clientLinkTelemetryByClientId.clear();
    this.outboundCmdSentAtByCorrKey.clear();
    for (const timer of this.pendingImeRestoreTimers.values()) {
      clearTimeout(timer);
    }
    this.pendingImeRestoreTimers.clear();
    this.activeImeDisabledClientIds.clear();

    await new Promise<void>((resolve) => {
      if (!this.viewerWss) {
        resolve();
        return;
      }
      this.viewerWss.close(() => resolve());
    });
    this.viewerWss = null;

    await new Promise<void>((resolve) => {
      if (!this.wss) {
        resolve();
        return;
      }
      this.wss.close(() => resolve());
    });
    this.wss = null;

    await new Promise<void>((resolve) => {
      if (!this.httpServer) {
        resolve();
        return;
      }
      this.httpServer.close(() => resolve());
    });
    this.httpServer = null;

    this.printLog('info', 'sys', 'Đã dừng LAN WebSocket Bridge an toàn.');
  }

  private normalizeClientKey(clientId: string): string {
    return clientId.trim().toLowerCase();
  }

  private getSocket(clientId: string): WebSocket | undefined {
    const key = this.normalizeClientKey(clientId);
    if (!key) return undefined;
    return this.socketsByClientId.get(key);
  }

  private hasSocket(clientId: string): boolean {
    return Boolean(this.getSocket(clientId));
  }

  private setSocket(clientId: string, ws: WebSocket): void {
    const key = this.normalizeClientKey(clientId);
    if (!key) return;
    this.socketsByClientId.set(key, ws);
  }

  private deleteSocket(clientId: string): void {
    const key = this.normalizeClientKey(clientId);
    if (!key) return;
    this.socketsByClientId.delete(key);
  }

  private closeSocketGracefully(
    ws: WebSocket,
    code: number,
    reason: string,
    initiator: 'server_replace' | 'server_heartbeat_timeout' | 'server_shutdown',
    clientId?: string,
    machineName?: string
  ): void {
    const diag = this.socketDiagMap.get(ws);
    if (diag) {
      if (diag.closeTimer) {
        clearTimeout(diag.closeTimer);
        diag.closeTimer = undefined;
      }
      diag.closeInitiator = initiator;
      diag.closeReason = reason;
      diag.closeCode = code;
    }

    if (ws.readyState === WebSocket.CLOSED) return;

    try {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close(code, reason);
      }
    } catch (err) {
      this.printLog(
        'warn',
        'sys',
        `Lỗi gửi Close handshake (connId=#${diag?.connId ?? '?'}, code=${code}): ${
          err instanceof Error ? err.message : 'unknown'
        }`,
        {
          clientId,
          machineName,
          ipAddress: diag?.ipAddress,
          type: 'ws.close_error',
        }
      );
    }

    // Chỉ fallback terminate() sau 5s nếu phía đối diện không hoàn tất close handshake
    const timer = setTimeout(() => {
      if (ws.readyState === WebSocket.CLOSED) return;
      this.printLog(
        'warn',
        'sys',
        `Buộc đóng socket treo sau 5000ms không phản hồi Close handshake (connId=#${diag?.connId ?? '?'}, initiator=${initiator}, state=${ws.readyState})`,
        {
          clientId,
          machineName,
          ipAddress: diag?.ipAddress,
          type: 'ws.close_timeout',
        }
      );
      try {
        ws.terminate();
      } catch {
        // Bỏ qua
      }
    }, 5000);
    if (typeof timer.unref === 'function') {
      timer.unref();
    }
    if (diag) {
      diag.closeTimer = timer;
    }
  }

  private handleConnection(ws: WebSocket, req: IncomingMessage): void {
    const ipAddress = normalizeIp(req.socket.remoteAddress);
    const connId = ++this.nextConnId;
    this.socketIpMap.set(ws, ipAddress);
    this.socketDiagMap.set(ws, {
      connId,
      connectedAtMs: Date.now(),
      ipAddress,
    });

    this.printLog('info', 'sys', `Kết nối WebSocket mới (connId=#${connId}), chờ client.register`, {
      ipAddress,
      type: 'ws.open',
    });

    ws.on('message', (data, isBinary) => {
      const bytes = rawDataToUint8Array(data);
      if (isBinary) {
        const rawBuf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        if (looksLikeJsonText(rawBuf)) {
          this.handleIncomingFrame(ws, bytes, ipAddress);
          return;
        }
        const binaryFrame = extractBinaryScreenFrame(bytes);
        const registeredClientId = this.clientIdBySocket.get(ws);
        const registeredSession = registeredClientId
          ? this.registry.get(registeredClientId)
          : undefined;
        if (binaryFrame && registeredSession) {
          try {
            this.registry.upsertOnMessage({
              clientId: registeredSession.clientId,
              ipAddress: registeredSession.ipAddress || ipAddress,
              machineName: registeredSession.machineName,
              isHeartbeat: true,
            });
            const nowIso = new Date().toISOString();
            if (binaryFrame.kind === 'dirty_tiles') {
              this.processDirtyTilesFrame(
                registeredSession,
                binaryFrame.meta,
                binaryFrame.tiles,
                nowIso,
                binaryFrame.totalBytes
              );
            } else {
              const viewerSubscribers = this.viewerSocketsByClientId.get(
                registeredSession.clientId.trim().toLowerCase()
              );
              const hasViewerSubscribers = Boolean(
                viewerSubscribers && viewerSubscribers.size > 0
              );
              const metaPayload: Record<string, unknown> = {
                ...(binaryFrame.meta ?? {}),
                ...(hasViewerSubscribers
                  ? {}
                  : {
                      imageData: `data:${binaryFrame.mimeType};base64,${binaryFrame.imageBuffer.toString('base64')}`,
                    }),
                mimeType: binaryFrame.mimeType,
                byteLength: binaryFrame.imageBuffer.length,
              };
              this.processScreenFrame(
                registeredSession,
                metaPayload,
                nowIso,
                binaryFrame.imageBuffer.length,
                undefined,
                binaryFrame.imageBuffer
              );
            }
          } catch (err) {
            console.error('[LAN-Bridge] Lỗi xử lý screen.frame (binary):', err);
          }
          return;
        }
        this.sendProtocolError(
          ws,
          'BINARY_NOT_SUPPORTED',
          'LAN Bridge chỉ hỗ trợ khung văn bản JSON UTF-8 hoặc binary ảnh (JPEG/PNG/WebP) sau khi client.register.',
          'Gửi WebSocketMessageType.Text với chuỗi JSON UTF-8 (hoặc binary ảnh sau khi đăng ký).'
        );
        this.monitor.recordDropped({
          ipAddress,
          clientId: registeredClientId,
          errorCode: 'BINARY_NOT_SUPPORTED',
          reason: 'Từ chối frame binary không phải JSON UTF-8 hoặc ảnh hợp lệ.',
        });
        return;
      }
      this.handleIncomingFrame(ws, bytes, ipAddress);
    });

    ws.on('pong', (data) => {
      const pongClientId = this.clientIdBySocket.get(ws);
      if (!pongClientId) return;
      const nowMs = Date.now();
      const diag = this.socketDiagMap.get(ws);
      let sentAtMs = diag?.lastPingSentAtMs;
      if (Buffer.isBuffer(data) && data.length >= 8) {
        try {
          const decoded = data.readDoubleBE(0);
          if (Number.isFinite(decoded) && decoded > 0 && nowMs - decoded >= 0 && nowMs - decoded < 60_000) {
            sentAtMs = decoded;
          }
        } catch {
          // Bỏ qua payload pong không đọc được
        }
      }
      if (typeof sentAtMs !== 'number' || !Number.isFinite(sentAtMs)) return;
      const sampleRtt = Math.max(1, Math.round(nowMs - sentAtMs));
      if (sampleRtt > 60_000) return;
      const entry = this.getOrCreateClientLinkTelemetry(pongClientId);
      entry.agentRttMs =
        typeof entry.agentRttMs === 'number'
          ? Math.max(1, Math.round(entry.agentRttMs * 0.35 + sampleRtt * 0.65))
          : sampleRtt;
      entry.lastPongAtMs = nowMs;
      const key = this.normalizeClientKey(pongClientId);
      if (this.viewerSocketsByClientId.has(key)) {
        this.pushLinkMetricsToViewers(pongClientId);
      }
    });

    ws.on('close', (code, reasonBuf) => {
      const diag = this.socketDiagMap.get(ws);
      if (diag?.closeTimer) {
        clearTimeout(diag.closeTimer);
        diag.closeTimer = undefined;
      }
      const aliveMs = diag ? Math.max(0, Date.now() - diag.connectedAtMs) : -1;
      const initiator = diag?.closeInitiator ?? 'client_or_network';
      const rawReason = reasonBuf.toString('utf8').trim();
      const reason = rawReason || diag?.closeReason || `WebSocket closed (code=${code})`;
      const clientId = this.clientIdBySocket.get(ws);
      const detail = `connId=#${diag?.connId ?? '?'} | code=${code} | initiator=${initiator} | aliveMs=${aliveMs} | lastIn=${diag?.lastInboundType ?? 'none'} | lastOut=${diag?.lastOutboundType ?? 'none'} | reason="${reason}"`;

      if (!clientId) {
        this.printLog('warn', 'sys', `Đóng kết nối trước khi gửi client.register (${detail})`, {
          ipAddress,
          type: 'ws.close',
        });
        return;
      }

      const knownSession = this.registry.get(clientId);
      // Chỉ đánh dấu offline nếu socket này vẫn là socket hiện hành của clientId
      const currentSocket = this.getSocket(clientId);
      if (currentSocket !== ws) {
        this.printLog(
          'info',
          'sys',
          `Đóng socket cũ (đã thay thế bởi kết nối mới) (${detail})`,
          {
            clientId,
            machineName: knownSession?.machineName,
            ipAddress,
            type: 'ws.close',
          }
        );
        return;
      }

      this.deleteSocket(clientId);
      this.latestBinaryFrameByClientId.delete(clientId);
      const clientKey = this.normalizeClientKey(clientId);
      this.clientLinkTelemetryByClientId.delete(clientKey);
      for (const corrKey of Array.from(this.outboundCmdSentAtByCorrKey.keys())) {
        if (corrKey.startsWith(`${clientKey}::`)) {
          this.outboundCmdSentAtByCorrKey.delete(corrKey);
        }
      }
      const offlineSession = this.registry.markOffline(clientId);
      const pendingImeTimer = this.pendingImeRestoreTimers.get(clientKey);
      if (pendingImeTimer) {
        clearTimeout(pendingImeTimer);
        this.pendingImeRestoreTimers.delete(clientKey);
      }
      this.activeImeDisabledClientIds.delete(clientKey);
      this.resetCursorStateForClient(clientId, 'ws_close');
      if (offlineSession) {
        this.busBridge.emitClientPresence(offlineSession, 'offline', reason);
        this.broadcastSseEvent('presence', {
          clientId: offlineSession.clientId,
          machineName: offlineSession.machineName,
          ipAddress: offlineSession.ipAddress,
          status: 'offline',
          reason,
          session: { ...offlineSession },
        });
        this.printLog('warn', 'sys', `Ngắt kết nối WS (${detail})`, {
          clientId,
          machineName: offlineSession.machineName,
          ipAddress,
          type: 'ws.close',
        });
      }
    });

    ws.on('error', (err) => {
      const diag = this.socketDiagMap.get(ws);
      const clientId = this.clientIdBySocket.get(ws);
      const knownSession = clientId ? this.registry.get(clientId) : undefined;
      const errCode = (err as NodeJS.ErrnoException).code ?? 'unknown';
      const aliveMs = diag ? Math.max(0, Date.now() - diag.connectedAtMs) : -1;
      this.printLog(
        'error',
        'sys',
        `Lỗi socket WS (connId=#${diag?.connId ?? '?'}, errCode=${errCode}, state=${ws.readyState}, aliveMs=${aliveMs}, lastIn=${diag?.lastInboundType ?? 'none'}, lastOut=${diag?.lastOutboundType ?? 'none'}): ${err.message}`,
        {
          clientId,
          machineName: knownSession?.machineName,
          ipAddress,
          type: 'ws.error',
        }
      );
    });
  }

  private handleIncomingFrame(ws: WebSocket, bytes: Uint8Array, ipAddress: string): void {
    const fallbackClientId = this.clientIdBySocket.get(ws);
    const parsed = parseAndValidateEnvelope(bytes, {
      fallbackClientIp: ipAddress,
      fallbackClientId,
    });
    if (!parsed.ok) {
      const existingId = this.clientIdBySocket.get(ws);
      const existingSession = existingId ? this.registry.get(existingId) : undefined;
      const rejectedType = parsed.packetType ?? 'unknown';
      this.monitor.recordDropped({
        ipAddress,
        clientId: existingId,
        errorCode: parsed.errorCode,
        reason: `[type=${rejectedType}] ${parsed.reason}`,
      });
      this.printLog(
        'warn',
        'sys',
        `Gói tin bị từ chối (${parsed.errorCode}, type=${rejectedType}): ${parsed.reason}`,
        {
          clientId: existingId,
          machineName: existingSession?.machineName,
          ipAddress,
          type: `dropped:${parsed.errorCode}:${rejectedType}`,
        }
      );
      this.sendProtocolError(ws, parsed.errorCode, parsed.reason, parsed.suggestedFix);
      return;
    }

    const envelope = parsed.envelope;
    const clientId = envelope.session.clientId;
    const reportedName = envelope.session.machineName ?? envelope.source.machineName;

    if (parsed.usedSourceClientIdFallback) {
      this.printLog(
        'warn',
        'sys',
        `Đã đọc dự phòng clientId từ source.clientId cho gói "${envelope.type}" (khuyến nghị gửi trong session.clientId)`,
        {
          clientId,
          machineName: reportedName,
          ipAddress,
          type: envelope.type,
        }
      );
    }

    const inboundDiag = this.socketDiagMap.get(ws);
    if (inboundDiag) {
      inboundDiag.lastInboundType = envelope.type;
      inboundDiag.lastInboundAtMs = Date.now();
    }

    // Gắn socket hiện tại theo clientId cố định (không phân biệt hoa/thường; đóng socket cũ bằng close handshake hợp lệ)
    const previousSocket = this.getSocket(clientId);
    if (previousSocket && previousSocket !== ws) {
      const prevDiag = this.socketDiagMap.get(previousSocket);
      const prevAliveMs = prevDiag ? Math.max(0, Date.now() - prevDiag.connectedAtMs) : -1;
      this.printLog(
        'warn',
        'sys',
        `Thay thế socket trùng clientId (oldConnId=#${prevDiag?.connId ?? '?'} [${prevDiag?.ipAddress ?? '?'}, state=${previousSocket.readyState}, aliveMs=${prevAliveMs}, lastIn=${prevDiag?.lastInboundType ?? 'none'}, lastOut=${prevDiag?.lastOutboundType ?? 'none'}] -> newConnId=#${inboundDiag?.connId ?? '?'} [${ipAddress}, msg=${envelope.type}])`,
        {
          clientId,
          machineName: reportedName,
          ipAddress,
          type: 'ws.replace',
        }
      );
      this.closeSocketGracefully(
        previousSocket,
        1000,
        'Replaced by newer connection with same clientId',
        'server_replace',
        clientId,
        reportedName
      );
    }
    this.setSocket(clientId, ws);
    this.clientIdBySocket.set(ws, clientId);

    const upsertResult = this.registry.upsertOnMessage({
      clientId,
      ipAddress: envelope.source.ip ?? ipAddress,
      machineName: reportedName,
      sessionId: envelope.session.sessionId,
      campusId: envelope.session.campusId,
      defaultCampusId: this.activeSeatContext?.campusId,
      classId: envelope.session.classId,
      defaultClassId: this.activeSeatContext?.classId,
      defaultSessionId: this.activeSeatContext?.sessionId,
      seatId: envelope.session.seatId,
      studentId: envelope.session.studentId,
      agentVersion: envelope.source.version,
      isHeartbeat: envelope.type === 'client.heartbeat',
    });

    const session = upsertResult.session;
    // Đồng bộ campusId/classId/sessionId đã chuẩn hóa của máy chủ vào envelope.session (tránh client.register giữ classId mẫu cũ như sample_cls_4a10)
    if (session.campusId) envelope.session.campusId = session.campusId;
    if (session.classId) envelope.session.classId = session.classId;
    if (session.sessionId) envelope.session.sessionId = session.sessionId;

    if (upsertResult.machineNameChanged) {
      this.printLog(
        'info',
        'sys',
        `Đổi tên máy không ngắt phiên: "${upsertResult.previousMachineName}" → "${session.machineName}" (clientId=${clientId})`,
        {
          clientId,
          machineName: session.machineName,
          ipAddress: session.ipAddress,
          type: 'session.renamed',
        }
      );
    }

    if (upsertResult.ipChanged) {
      this.printLog(
        'info',
        'sys',
        `Cập nhật IP DHCP máy con (giữ nguyên ánh xạ theo clientId): ${upsertResult.previousIpAddress} → ${session.ipAddress}`,
        {
          clientId,
          machineName: session.machineName,
          ipAddress: session.ipAddress,
          type: 'session.ip_changed',
        }
      );
    }

    if (envelope.type === 'client.register') {
      this.registry.clearUnsupportedCommands(clientId);
      this.initialStreamFallbackTriedByClientId.delete(clientId);
      if (typeof envelope.payload.uiMode === 'string') {
        const normalized = normalizeUiMode(envelope.payload.uiMode, session.uiMode);
        if (normalized !== session.uiMode) {
          const updated = this.registry.updateUiPrefs(clientId, { uiMode: normalized });
          if (updated) {
            session.uiMode = updated.uiMode;
          }
        }
      }
      const rawCaps =
        envelope.payload.supportedCommands ??
        envelope.payload.capabilities ??
        envelope.payload.commands;
      const capList: string[] = [];
      if (Array.isArray(rawCaps)) {
        for (const item of rawCaps) {
          if (typeof item === 'string' && item.trim()) capList.push(item.trim());
        }
      } else if (isPlainObject(rawCaps)) {
        for (const [key, val] of Object.entries(rawCaps)) {
          if (val === true && key.trim()) capList.push(key.trim());
        }
      }
      if (capList.length > 0) {
        this.registry.updateSupportedCommands(clientId, capList);
      }
    }

    if (
      upsertResult.isNew ||
      upsertResult.reconnected ||
      upsertResult.machineNameChanged ||
      upsertResult.ipChanged
    ) {
      const presenceReason = upsertResult.reconnected
        ? 'RECONNECTED'
        : upsertResult.ipChanged
        ? 'IP_CHANGED'
        : upsertResult.machineNameChanged
        ? 'RENAMED'
        : 'REGISTERED';
      this.busBridge.emitClientPresence(session, 'online', presenceReason);
      this.broadcastSseEvent('presence', {
        clientId: session.clientId,
        machineName: session.machineName,
        ipAddress: session.ipAddress,
        status: 'online',
        reason: presenceReason,
        session: { ...session },
      });
    }

    if (envelope.type === 'client.ui_prefs_updated') {
      const updated = this.registry.updateUiPrefs(clientId, envelope.payload);
      if (updated) {
        this.busBridge.emitClientUiStateChanged(updated, 'client.ui_prefs_updated');
        this.broadcastSseEvent('ui_state', {
          clientId: updated.clientId,
          machineName: updated.machineName,
          uiMode: updated.uiMode,
          hiddenByAgent: updated.hiddenByAgent,
          trigger: 'client.ui_prefs_updated',
          session: { ...updated },
        });
      }
    }

    if (envelope.type === 'agent.hide_requested') {
      const reason =
        typeof envelope.payload.reason === 'string' && envelope.payload.reason.trim()
          ? envelope.payload.reason.trim()
          : 'Học sinh tạm ẩn giao diện máy con';
      const updated = this.registry.markAgentHidden(clientId, reason);
      if (updated) {
        this.busBridge.emitClientUiStateChanged(updated, 'agent.hide_requested', reason);
        this.broadcastSseEvent('ui_state', {
          clientId: updated.clientId,
          machineName: updated.machineName,
          uiMode: updated.uiMode,
          hiddenByAgent: updated.hiddenByAgent,
          trigger: 'agent.hide_requested',
          reason,
          session: { ...updated },
        });
      }
      this.printLog('info', 'sys', `Máy con yêu cầu ẩn giao diện (uiMode=hidden): ${reason}`, {
        clientId,
        machineName: session.machineName,
        ipAddress: session.ipAddress,
        type: 'agent.hide_requested',
      });
    }

    // Kênh ảnh thu nhỏ riêng (chỉ giữ frame mới nhất trong RAM, ghi tóm tắt TX/RX không chứa base64)
    if (envelope.type === 'screen.frame') {
      try {
        this.processScreenFrame(
          session,
          envelope.payload,
          envelope.timestamp,
          undefined,
          envelope
        );
      } catch (err) {
        console.error('[LAN-Bridge] Lỗi xử lý screen.frame:', err);
      }
      return;
    }

    // Kênh đồng bộ trạng thái con trỏ chuột (cursor.state): bỏ gói cũ seq <= lastCursorSeq, phát SSE riêng
    if (envelope.type === 'cursor.state') {
      try {
        this.processCursorState(session, envelope.payload, envelope.timestamp);
      } catch (err) {
        console.error('[LAN-Bridge] Lỗi xử lý cursor.state:', err);
      }
      return;
    }

    this.printLog('info', 'in', `${envelope.type} (clientId=${clientId})`, {
      clientId,
      machineName: session.machineName,
      ipAddress: session.ipAddress,
      type: envelope.type,
    });

    // Lưu bản ghi trợ giúp đang mở theo clientId + helpId (tự sinh helpId nếu máy con không gửi)
    let activeHelpId: string | undefined;
    if (envelope.type === 'help.requested') {
      const readStr = (v: unknown): string | undefined =>
        typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;
      activeHelpId =
        readStr(envelope.payload.helpId) ??
        readStr(envelope.payload.requestId) ??
        readStr(envelope.requestId) ??
        readStr(envelope.correlationId) ??
        generateMessageId('help');
      const reason =
        readStr(envelope.payload.reason) ??
        readStr(envelope.payload.message) ??
        'Học sinh yêu cầu hỗ trợ.';
      const readRealSessionId = (v: unknown): string | undefined => {
        const s = readStr(v);
        return s && s !== 'default' ? s : undefined;
      };
      const helpSessionId =
        readRealSessionId(envelope.session.sessionId) ??
        readRealSessionId(envelope.payload.sessionId) ??
        readRealSessionId(session.sessionId) ??
        'default';
      const helpClassId =
        readStr(envelope.session.classId) ??
        readStr(envelope.payload.classId) ??
        readStr(session.classId);

      this.pendingHelpResolutionsByClientId.delete(clientId);
      this.resolvedHelpClientIds.delete(clientId);
      this.openHelpByClientId.set(clientId, {
        helpId: activeHelpId,
        clientId,
        sessionId: helpSessionId,
        ...(helpClassId ? { classId: helpClassId } : {}),
        reason,
        requestedAt: envelope.timestamp,
      });

      // Đồng bộ helpId/requestId/correlationId/sessionId/classId xuyên suốt xử lý của lượt này
      envelope.requestId = activeHelpId;
      envelope.correlationId = activeHelpId;
      envelope.session.sessionId = helpSessionId;
      if (helpClassId) envelope.session.classId = helpClassId;
      envelope.payload.helpId = activeHelpId;
      envelope.payload.requestId = activeHelpId;
      envelope.payload.sessionId = helpSessionId;
      if (helpClassId) envelope.payload.classId = helpClassId;
    }

    // Đối chiếu command.ack cho lượt help.resolved đang chờ & đo RTT command.ack cho adaptive streaming
    if (envelope.type === 'command.ack') {
      const readAckIdStr = (v: unknown): string | undefined =>
        typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;
      const rttAckCorrId =
        readAckIdStr(envelope.requestId) ??
        readAckIdStr(envelope.correlationId) ??
        readAckIdStr(envelope.payload.requestId) ??
        readAckIdStr(envelope.payload.commandId);
      if (rttAckCorrId) {
        const corrKey = `${this.normalizeClientKey(clientId)}::${rttAckCorrId}`;
        const sentAtMs = this.outboundCmdSentAtByCorrKey.get(corrKey);
        if (typeof sentAtMs === 'number') {
          this.outboundCmdSentAtByCorrKey.delete(corrKey);
          const nowAckMs = Date.now();
          const ackSample = Math.max(1, Math.round(nowAckMs - sentAtMs));
          if (ackSample <= 30_000) {
            const entry = this.getOrCreateClientLinkTelemetry(clientId);
            entry.ackRttMs =
              typeof entry.ackRttMs === 'number'
                ? Math.max(1, Math.round(entry.ackRttMs * 0.4 + ackSample * 0.6))
                : ackSample;
            entry.lastAckAtMs = nowAckMs;
            if (this.viewerSocketsByClientId.has(this.normalizeClientKey(clientId))) {
              this.pushLinkMetricsToViewers(clientId);
            }
          }
        }
      }
      if (isCommandAckError(envelope.payload)) {
        const errCode =
          typeof envelope.payload.errorCode === 'string'
            ? envelope.payload.errorCode.trim().toUpperCase()
            : '';
        if (errCode === 'UNSUPPORTED_COMMAND') {
          const failedCmd =
            (typeof envelope.payload.failedCommand === 'string' &&
              envelope.payload.failedCommand.trim()) ||
            (typeof envelope.payload.commandType === 'string' &&
              envelope.payload.commandType.trim()) ||
            (typeof envelope.payload.command === 'string' &&
              envelope.payload.command.trim()) ||
            '';
          if (failedCmd) {
            const updatedSession = this.registry.markUnsupportedCommand(clientId, failedCmd);
            if (updatedSession) {
              this.broadcastSseEvent('presence', {
                clientId: updatedSession.clientId,
                machineName: updatedSession.machineName,
                ipAddress: updatedSession.ipAddress,
                status: updatedSession.status,
                reason: 'CAPABILITIES_UPDATED',
                session: { ...updatedSession },
              });
            }
          }
          const ackCorr =
            (typeof envelope.requestId === 'string' && envelope.requestId.trim()) ||
            (typeof envelope.correlationId === 'string' && envelope.correlationId.trim()) ||
            (typeof envelope.payload.requestId === 'string' && envelope.payload.requestId.trim()) ||
            '';
          if (ackCorr.startsWith('stream_init_')) {
            const tried =
              this.initialStreamFallbackTriedByClientId.get(clientId) ?? new Set<string>();
            if (failedCmd) tried.add(failedCmd);
            const nextCmd = CAPTURE_COMPAT_COMMANDS.find(
              (c) =>
                !tried.has(c) &&
                !(session.unsupportedCommands ?? []).includes(c)
            );
            if (nextCmd) {
              tried.add(nextCmd);
              this.initialStreamFallbackTriedByClientId.set(clientId, tried);
              this.sendInitialStreamConfig(session, ackCorr, nextCmd);
            }
          }
        }
      }
      const pendingHelp = this.pendingHelpResolutionsByClientId.get(clientId);
      if (pendingHelp) {
        const readStr = (v: unknown): string | undefined =>
          typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;
        const ackReqId =
          readStr(envelope.requestId) ??
          readStr(envelope.correlationId) ??
          readStr(envelope.payload.requestId) ??
          readStr(envelope.payload.commandId) ??
          readStr(envelope.payload.helpId);
        if (ackReqId && ackReqId === pendingHelp.helpId) {
          this.pendingHelpResolutionsByClientId.delete(clientId);
          if (isCommandAckError(envelope.payload)) {
            this.printLog(
              'warn',
              'sys',
              `ACK lỗi cho help.resolved (helpId=${pendingHelp.helpId}) — không tự bật lại cầu cứu`,
              {
                clientId,
                machineName: session.machineName,
                ipAddress: session.ipAddress,
                type: 'help.resolved.ack_error',
              }
            );
          } else {
            this.printLog(
              'info',
              'sys',
              `Đã xác nhận ACK help.resolved (helpId=${pendingHelp.helpId})`,
              {
                clientId,
                machineName: session.machineName,
                ipAddress: session.ipAddress,
                type: 'help.resolved.ack_ok',
              }
            );
          }
        }
      }
    }

    {
      const readStr = (v: unknown): string | undefined =>
        typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;
      const rxReqId =
        activeHelpId ??
        readStr(envelope.requestId) ??
        readStr(envelope.payload.requestId) ??
        readStr(envelope.payload.commandId) ??
        readStr(envelope.payload.helpId) ??
        readStr(envelope.correlationId);
      let ackStatus: LanDebugAckStatus = 'none';
      let ackDetail: string | undefined;
      if (envelope.type === 'command.ack') {
        if (isCommandAckError(envelope.payload)) {
          ackStatus = 'ack_error';
          ackDetail =
            readStr(envelope.payload.reason) ??
            readStr(envelope.payload.detail) ??
            readStr(envelope.payload.errorCode) ??
            'ACK lỗi';
        } else {
          ackStatus = 'ack_ok';
          ackDetail = readStr(envelope.payload.ackFor) ?? 'OK';
        }
      }
      this.recordAndBroadcastDebugPacket({
        id: generateMessageId('rx'),
        timestamp: envelope.timestamp,
        direction: 'RX',
        clientId: session.clientId,
        machineName: session.machineName,
        type: envelope.type,
        messageId: envelope.messageId,
        ...(rxReqId ? { requestId: rxReqId } : {}),
        ...(envelope.correlationId ? { correlationId: envelope.correlationId } : {}),
        ackStatus,
        ...(ackDetail ? { ackDetail } : {}),
        payload: envelope.payload,
        envelope,
      });
    }

    // Bỏ qua cảnh báo lỗi command.ack nếu máy con chưa đăng ký handler cho heartbeat.ack
    const reasonText =
      typeof envelope.payload.reason === 'string' ? envelope.payload.reason.toLowerCase() : '';
    const detailText =
      typeof envelope.payload.detail === 'string' ? envelope.payload.detail.toLowerCase() : '';
    const isBenignHeartbeatAckMissing =
      envelope.type === 'command.ack' &&
      (envelope.payload.ackFor === 'heartbeat.ack' ||
        envelope.payload.commandType === 'heartbeat.ack' ||
        envelope.payload.command === 'heartbeat.ack' ||
        envelope.payload.messageType === 'heartbeat.ack' ||
        envelope.payload.type === 'heartbeat.ack' ||
        reasonText.includes('heartbeat.ack') ||
        detailText.includes('heartbeat.ack'));

    if (!isBenignHeartbeatAckMissing) {
      const alert = this.busBridge.forwardUplinkToBus(envelope, session);
      if (
        alert &&
        (alert.alertType === 'command.ack.error' || alert.alertType === 'agent.runtime_error')
      ) {
        this.registry.recordClientError(clientId, {
          errorCode: alert.errorCode,
          reason: alert.reason ?? alert.message,
          suggestedFix: alert.suggestedFix,
        });
      }
      // Đẩy sự kiện uplink thật lên giao diện trình duyệt qua SSE (giảm tải log heartbeat)
      if (envelope.type !== 'client.heartbeat') {
        const effectiveRequestId =
          activeHelpId ??
          envelope.requestId ??
          envelope.correlationId ??
          (typeof envelope.payload.requestId === 'string' ? envelope.payload.requestId : undefined);
        this.broadcastSseEvent('uplink', {
          type: envelope.type,
          messageId: envelope.messageId,
          timestamp: envelope.timestamp,
          correlationId: effectiveRequestId ?? envelope.correlationId,
          ...(effectiveRequestId ? { requestId: effectiveRequestId } : {}),
          ...(activeHelpId ? { helpId: activeHelpId } : {}),
          clientId: session.clientId,
          machineName: session.machineName,
          ipAddress: session.ipAddress,
          session: envelope.session,
          source: envelope.source,
          data: envelope.payload,
        });
      }
    }

    // Nếu máy con vừa reconnect / register lại trong lúc còn lệnh help.resolved chờ đồng bộ -> gửi lại
    if (
      (upsertResult.reconnected || envelope.type === 'client.register') &&
      this.pendingHelpResolutionsByClientId.has(clientId)
    ) {
      this.resendPendingHelpResolution(clientId, session);
    }

    // Phản hồi heartbeat.ack nhẹ chỉ khi máy con yêu cầu (hoặc cấu hình always) — không gửi command.ack cho heartbeat
    if (envelope.type === 'client.heartbeat') {
      const clientRequestedAck =
        envelope.payload.expectAck === true ||
        envelope.payload.requireAck === true ||
        envelope.payload.requestAck === true;
      const shouldSendHeartbeatAck =
        this.heartbeatAckMode === 'always' ||
        (this.heartbeatAckMode === 'on_request' && clientRequestedAck);

      if (shouldSendHeartbeatAck) {
        const ack = createEnvelope({
          type: 'heartbeat.ack',
          correlationId: envelope.messageId,
          session: {
            clientId: session.clientId,
            sessionId: session.sessionId,
            machineName: session.machineName,
          },
          payload: {
            status: 'ok',
            serverTime: new Date().toISOString(),
          },
        });
        this.sendEnvelopeToClient(session.clientId, ack);
      }
      return;
    }

    // Phản hồi ACK cho register & agent.hide_requested
    if (envelope.type === 'client.register' || envelope.type === 'agent.hide_requested') {
      const ack = createEnvelope({
        type: 'command.ack',
        correlationId: envelope.messageId,
        session: {
          clientId: session.clientId,
          sessionId: session.sessionId,
          machineName: session.machineName,
          campusId: session.campusId,
          classId: session.classId,
        },
        payload: {
          status: 'ok',
          ackFor: envelope.type,
          uiMode: session.uiMode,
          recallable: true,
          serverTime: new Date().toISOString(),
          heartbeatIntervalMs: this.registry.heartbeatIntervalMs,
          offlineTimeoutMs: this.registry.offlineTimeoutMs,
        },
      });
      this.sendEnvelopeToClient(session.clientId, ack);

      if (envelope.type === 'agent.hide_requested') {
        const hasOpenHelp = this.openHelpByClientId.has(session.clientId);
        const alreadyResolved = !hasOpenHelp && this.resolvedHelpClientIds.has(session.clientId);
        const syncEnv = createEnvelope<DisplaySyncPayload>({
          type: 'display.sync',
          correlationId: envelope.messageId,
          session: {
            clientId: session.clientId,
            sessionId: session.sessionId,
            machineName: session.machineName,
            campusId: session.campusId,
            classId: session.classId,
          },
          payload: {
            uiMode: 'hidden',
            lockState: 'unlocked',
            noticeText: '',
            unreadFilesCount: 0,
            ...(alreadyResolved ? { hasPendingHelp: false, helpResolved: true } : {}),
          },
        });
        this.sendEnvelopeToClient(session.clientId, syncEnv);
      }
      if (envelope.type === 'client.register') {
        this.lastSentDisplaySyncByClientId.delete(session.clientId);
        this.replayCachedSeatDisplaySync(session, envelope.messageId);
        this.sendInitialStreamConfig(session, `stream_init_${envelope.messageId}`);
      }
    } else if (upsertResult.reconnected || upsertResult.ipChanged) {
      this.lastSentDisplaySyncByClientId.delete(session.clientId);
      this.replayCachedSeatDisplaySync(session, envelope.messageId);
      if (upsertResult.reconnected) {
        this.sendInitialStreamConfig(session, `stream_init_${envelope.messageId}`);
      }
    }
  }

  private buildViewerBinaryPacket(
    meta: {
      clientId: string;
      frameKind?: 'full' | 'dirty_tiles';
      isKeyframe?: boolean;
      mimeType: string;
      width?: number;
      height?: number;
      seq: number;
      prevSeq?: number;
      framesRxCount: number;
      lastFrameBytes: number;
      capturedAt: string;
      lastFrameAt: string;
      activeApp?: string;
      windowTitle?: string;
      tiles?: Array<{
        x: number;
        y: number;
        w: number;
        h: number;
        byteLength: number;
        mimeType?: string;
      }>;
    },
    payloadBuffer: Buffer
  ): Buffer {
    const headerBuf = Buffer.from(JSON.stringify(meta), 'utf8');
    const out = Buffer.allocUnsafe(4 + headerBuf.length + payloadBuffer.length);
    out.writeUInt32BE(headerBuf.length, 0);
    headerBuf.copy(out, 4);
    payloadBuffer.copy(out, 4 + headerBuf.length);
    return out;
  }

  private requestKeyframeFromClient(clientId: string, reason = 'keyframe_sync'): boolean {
    const cleanCid = clientId.trim();
    if (!cleanCid) return false;
    const key = cleanCid.toLowerCase();
    const nowMs = Date.now();
    const prevReqAt = this.lastKeyframeRequestAtByClientId.get(key) ?? 0;
    if (nowMs - prevReqAt < 400) {
      return false;
    }
    this.lastKeyframeRequestAtByClientId.set(key, nowMs);

    const session = this.registry.get(cleanCid);
    if (!session || session.status !== 'online' || !this.hasSocket(session.clientId)) {
      return false;
    }

    const compatCmd = this.registry.resolveCaptureCommand(session.clientId, 'capture.config');
    const reqId = `keyframe_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const basePayload: Record<string, unknown> = {
      commandId: reqId,
      requestId: reqId,
      correlationId: reqId,
      clientId: session.clientId,
      mode: 'remote_control',
      paused: false,
      priority: 'focused',
      forceKeyframe: true,
      keyframe: true,
      fullFrame: true,
      targetClientIds: [session.clientId],
      scope: 'selected',
      reason: `Keyframe sync (${reason})`,
    };
    const isDispatch = compatCmd === 'set_stream_quality';
    const env = createEnvelope({
      type: isDispatch ? 'command.dispatch' : compatCmd,
      correlationId: reqId,
      requestId: reqId,
      session: {
        clientId: session.clientId,
        sessionId: session.sessionId,
        campusId: session.campusId,
        classId: session.classId,
        machineName: session.machineName,
      },
      payload: isDispatch
        ? {
            ...basePayload,
            command: 'machine_control_command',
            action: 'set_stream_quality',
            commandType: 'set_stream_quality',
          }
        : basePayload,
    });
    const ok = this.sendEnvelopeToClient(session.clientId, env);
    if (ok && this.logToConsole) {
      console.info(
        `[LAN-Bridge] TX keyframe.request | clientId=${session.clientId} | reason=${reason} | cmd=${compatCmd}`
      );
    }
    return ok;
  }

  private getOrCreateViewerSendState(viewerWs: WebSocket) {
    let state = this.viewerSendState.get(viewerWs);
    if (!state) {
      state = { inFlight: false, pendingFull: null, pendingDirty: null };
      this.viewerSendState.set(viewerWs, state);
    }
    return state;
  }

  private drainViewerSendState(viewerWs: WebSocket): void {
    if (viewerWs.readyState !== WebSocket.OPEN) return;
    const state = this.getOrCreateViewerSendState(viewerWs);
    if (state.inFlight || viewerWs.bufferedAmount > 0) return;

    let packet: Buffer | null = null;
    if (state.pendingFull) {
      packet = state.pendingFull.packet;
      state.pendingFull = null;
    } else if (state.pendingDirty) {
      const pending = state.pendingDirty;
      state.pendingDirty = null;
      const tiles = Array.from(pending.tilesByRect.values());
      if (tiles.length > 0) {
        const packedBuf = Buffer.concat(tiles.map((t) => t.buffer));
        packet = this.buildViewerBinaryPacket(
          {
            clientId: pending.clientId,
            frameKind: 'dirty_tiles',
            isKeyframe: false,
            mimeType: pending.mimeType,
            width: pending.width,
            height: pending.height,
            seq: pending.seq,
            ...(pending.prevSeq !== undefined ? { prevSeq: pending.prevSeq } : {}),
            framesRxCount: pending.framesRxCount,
            lastFrameBytes: packedBuf.length,
            capturedAt: pending.capturedAt,
            lastFrameAt: pending.lastFrameAt,
            activeApp: pending.activeApp,
            windowTitle: pending.windowTitle,
            tiles: tiles.map((t) => ({
              x: t.x,
              y: t.y,
              w: t.w,
              h: t.h,
              byteLength: t.buffer.length,
              mimeType: t.mimeType,
            })),
          },
          packedBuf
        );
      }
    }

    if (!packet) return;

    state.inFlight = true;
    viewerWs.send(packet, { binary: true }, (err) => {
      state.inFlight = false;
      if (err || viewerWs.readyState !== WebSocket.OPEN) {
        state.pendingFull = null;
        state.pendingDirty = null;
        return;
      }
      if (state.pendingFull || state.pendingDirty) {
        this.drainViewerSendState(viewerWs);
      }
    });
  }

  private sendViewerPacketLatestWins(
    viewerWs: WebSocket,
    packet: Buffer,
    seq = 0
  ): void {
    if (viewerWs.readyState !== WebSocket.OPEN) return;
    const state = this.getOrCreateViewerSendState(viewerWs);
    if (state.inFlight || viewerWs.bufferedAmount > 0) {
      // Latest-frame-wins: frame full mới ghi đè cả pending full và delta cũ trước đó
      state.pendingFull = { seq, packet };
      state.pendingDirty = null;
      return;
    }
    state.pendingFull = { seq, packet };
    state.pendingDirty = null;
    this.drainViewerSendState(viewerWs);
  }

  private sendViewerDirtyTilesLatestWins(
    viewerWs: WebSocket,
    meta: {
      clientId: string;
      mimeType: string;
      width?: number;
      height?: number;
      seq: number;
      prevSeq?: number;
      framesRxCount: number;
      capturedAt: string;
      lastFrameAt: string;
      activeApp?: string;
      windowTitle?: string;
    },
    tiles: ExtractedBinaryTile[],
    packedBuffer: Buffer
  ): void {
    if (viewerWs.readyState !== WebSocket.OPEN) return;
    const state = this.getOrCreateViewerSendState(viewerWs);
    if (!state.inFlight && viewerWs.bufferedAmount === 0 && !state.pendingFull && !state.pendingDirty) {
      const packet = this.buildViewerBinaryPacket(
        {
          ...meta,
          frameKind: 'dirty_tiles',
          isKeyframe: false,
          lastFrameBytes: packedBuffer.length,
          tiles: tiles.map((t) => ({
            x: t.x,
            y: t.y,
            w: t.w,
            h: t.h,
            byteLength: t.buffer.length,
            mimeType: t.mimeType,
          })),
        },
        packedBuffer
      );
      state.inFlight = true;
      viewerWs.send(packet, { binary: true }, (err) => {
        state.inFlight = false;
        if (err || viewerWs.readyState !== WebSocket.OPEN) {
          state.pendingFull = null;
          state.pendingDirty = null;
          return;
        }
        if (state.pendingFull || state.pendingDirty) {
          this.drainViewerSendState(viewerWs);
        }
      });
      return;
    }

    // Coalesce dirty rects trong khi socket bận: ghi đè ô trùng tọa độ (mới thắng cũ) để không rách hình
    const existingDirty = state.pendingDirty;
    if (
      existingDirty &&
      existingDirty.width === meta.width &&
      existingDirty.height === meta.height &&
      existingDirty.tilesByRect.size + tiles.length <= 160 &&
      existingDirty.totalBytes + packedBuffer.length <= 4 * 1024 * 1024
    ) {
      for (const t of tiles) {
        const rectKey = `${t.x}:${t.y}:${t.w}:${t.h}`;
        const prev = existingDirty.tilesByRect.get(rectKey);
        if (prev) {
          existingDirty.totalBytes -= prev.buffer.length;
        }
        existingDirty.tilesByRect.set(rectKey, t);
        existingDirty.totalBytes += t.buffer.length;
      }
      existingDirty.seq = meta.seq;
      existingDirty.framesRxCount = meta.framesRxCount;
      existingDirty.capturedAt = meta.capturedAt;
      existingDirty.lastFrameAt = meta.lastFrameAt;
      if (meta.activeApp) existingDirty.activeApp = meta.activeApp;
      if (meta.windowTitle) existingDirty.windowTitle = meta.windowTitle;
    } else {
      if (existingDirty) {
        // Quá tải hàng đợi delta: yêu cầu máy con gửi lại keyframe
        this.requestKeyframeFromClient(meta.clientId, 'viewer_delta_overflow');
      }
      const tilesByRect = new Map<string, ExtractedBinaryTile>();
      let totalBytes = 0;
      for (const t of tiles) {
        tilesByRect.set(`${t.x}:${t.y}:${t.w}:${t.h}`, t);
        totalBytes += t.buffer.length;
      }
      state.pendingDirty = {
        ...meta,
        tilesByRect,
        totalBytes,
      };
    }

    if (!state.inFlight && viewerWs.bufferedAmount === 0) {
      this.drainViewerSendState(viewerWs);
    }
  }

  private getOrCreateClientLinkTelemetry(clientId: string) {
    const key = this.normalizeClientKey(clientId);
    let entry = this.clientLinkTelemetryByClientId.get(key);
    if (!entry) {
      entry = {
        clientId: clientId.trim() || key,
        recentFps: 0,
        recentKbps: 0,
        sampleFrames: 0,
        sampleBytes: 0,
        sampleWindowStartMs: Date.now(),
        lastMetricsPushAtMs: 0,
        lastSsePushAtMs: 0,
      };
      this.clientLinkTelemetryByClientId.set(key, entry);
    }
    return entry;
  }

  private getViewerQueueStats(clientId: string): {
    inFlightFrames: number;
    viewerBufferedBytes: number;
  } {
    const key = this.normalizeClientKey(clientId);
    const subscribers = this.viewerSocketsByClientId.get(key);
    if (!subscribers || subscribers.size === 0) {
      return { inFlightFrames: 0, viewerBufferedBytes: 0 };
    }
    let inFlightFrames = 0;
    let viewerBufferedBytes = 0;
    for (const viewerWs of subscribers) {
      if (viewerWs.readyState !== WebSocket.OPEN) continue;
      const state = this.viewerSendState.get(viewerWs);
      if (state) {
        const queued =
          (state.inFlight ? 1 : 0) +
          (state.pendingFull ? 1 : 0) +
          (state.pendingDirty ? 1 : 0);
        if (queued > inFlightFrames) {
          inFlightFrames = queued;
        }
        const dirtyBytes = state.pendingDirty?.totalBytes ?? 0;
        const fullBytes = state.pendingFull?.packet.length ?? 0;
        const totalBuf = (viewerWs.bufferedAmount ?? 0) + dirtyBytes + fullBytes;
        if (totalBuf > viewerBufferedBytes) {
          viewerBufferedBytes = totalBuf;
        }
      }
    }
    return { inFlightFrames, viewerBufferedBytes };
  }

  private buildClientLinkMetricsPayload(clientId: string): LanLinkMetricsSnapshot {
    const key = this.normalizeClientKey(clientId);
    const entry = this.clientLinkTelemetryByClientId.get(key);
    const { inFlightFrames, viewerBufferedBytes } = this.getViewerQueueStats(clientId);
    const frameStats = this.frameStatsByClientId.get(entry?.clientId ?? clientId);
    const agentRttMs = entry?.agentRttMs;
    const ackRttMs = entry?.ackRttMs;
    const rttCandidates = [agentRttMs, ackRttMs].filter(
      (v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
    );
    const effectiveRttMs =
      rttCandidates.length > 0 ? Math.max(...rttCandidates) : undefined;
    const fps = entry?.recentFps ?? 0;
    const kbps = entry?.recentKbps ?? 0;
    const profile = classifyLanNetworkProfile({
      rttMs: effectiveRttMs,
      inFlightFrames,
      viewerBufferedBytes,
      fps,
    });
    return {
      clientId: entry?.clientId ?? clientId,
      ...(agentRttMs !== undefined ? { agentRttMs } : {}),
      ...(ackRttMs !== undefined ? { ackRttMs } : {}),
      ...(effectiveRttMs !== undefined ? { effectiveRttMs } : {}),
      inFlightFrames,
      viewerBufferedBytes,
      fps,
      kbps,
      ...(frameStats?.framesRxCount !== undefined
        ? { framesRxCount: frameStats.framesRxCount }
        : {}),
      profile,
      updatedAt: new Date().toISOString(),
    };
  }

  private pushLinkMetricsToViewers(clientId: string, force = false): void {
    const key = this.normalizeClientKey(clientId);
    const entry = this.getOrCreateClientLinkTelemetry(clientId);
    const nowMs = Date.now();
    const subscribers = this.viewerSocketsByClientId.get(key);
    const payload = this.buildClientLinkMetricsPayload(clientId);
    if (subscribers && subscribers.size > 0) {
      if (force || nowMs - entry.lastMetricsPushAtMs >= 1000) {
        entry.lastMetricsPushAtMs = nowMs;
        const jsonMsg = JSON.stringify({
          type: 'link.metrics',
          ...payload,
        });
        for (const viewerWs of subscribers) {
          if (viewerWs.readyState === WebSocket.OPEN) {
            try {
              viewerWs.send(jsonMsg);
            } catch {
              // Bỏ qua lỗi gửi telemetry trên /ws-viewer
            }
          }
        }
      }
    }
    if (nowMs - entry.lastSsePushAtMs >= 2500 && this.sseClients.size > 0 && subscribers && subscribers.size > 0) {
      entry.lastSsePushAtMs = nowMs;
      this.broadcastSseEvent('link_metrics', payload);
    }
  }

  private recordFrameSampleForTelemetry(clientId: string, frameBytes: number): void {
    const entry = this.getOrCreateClientLinkTelemetry(clientId);
    const nowMs = Date.now();
    entry.sampleFrames += 1;
    entry.sampleBytes += Math.max(0, frameBytes);
    const elapsedMs = nowMs - entry.sampleWindowStartMs;
    if (elapsedMs >= 1000) {
      const elapsedSec = elapsedMs / 1000;
      entry.recentFps = Math.round((entry.sampleFrames / elapsedSec) * 10) / 10;
      entry.recentKbps = Math.round((entry.sampleBytes / 1024 / elapsedSec) * 10) / 10;
      entry.sampleFrames = 0;
      entry.sampleBytes = 0;
      entry.sampleWindowStartMs = nowMs;
      if (this.viewerSocketsByClientId.has(this.normalizeClientKey(clientId))) {
        this.pushLinkMetricsToViewers(clientId);
      }
    }
  }

  private pingClientSocketNow(clientId: string, minGapMs = 600): void {
    const ws = this.getSocket(clientId);
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    const nowMs = Date.now();
    const diag = this.socketDiagMap.get(ws);
    if (diag?.lastPingSentAtMs && nowMs - diag.lastPingSentAtMs < minGapMs) {
      return;
    }
    if (diag) {
      diag.lastPingSentAtMs = nowMs;
    }
    try {
      const buf = Buffer.allocUnsafe(8);
      buf.writeDoubleBE(nowMs, 0);
      ws.ping(buf);
    } catch {
      // Bỏ qua lỗi ping
    }
  }

  private handleViewerConnection(viewerWs: WebSocket, req: IncomingMessage): void {
    let clientId = '';
    try {
      const parsed = new URL(req.url ?? '/', 'http://localhost');
      clientId = (parsed.searchParams.get('clientId') ?? '').trim();
    } catch {
      clientId = '';
    }
    const key = clientId.toLowerCase();
    if (!key) {
      viewerWs.close(1008, 'Missing clientId');
      return;
    }

    let set = this.viewerSocketsByClientId.get(key);
    if (!set) {
      set = new Set<WebSocket>();
      this.viewerSocketsByClientId.set(key, set);
    }
    set.add(viewerWs);
    const prevRestoreTimer = this.pendingImeRestoreTimers.get(key);
    if (prevRestoreTimer) {
      clearTimeout(prevRestoreTimer);
      this.pendingImeRestoreTimers.delete(key);
    }
    this.viewerSendState.set(viewerWs, {
      inFlight: false,
      pendingFull: null,
      pendingDirty: null,
    });
    this.pingClientSocketNow(clientId, 200);

    const cleanup = () => {
      const state = this.viewerSendState.get(viewerWs);
      if (state) {
        state.pendingFull = null;
        state.pendingDirty = null;
      }
      const group = this.viewerSocketsByClientId.get(key);
      if (group) {
        group.delete(viewerWs);
        if (group.size === 0) {
          this.viewerSocketsByClientId.delete(key);
          if (this.activeImeDisabledClientIds.has(key) && this.running) {
            const existingTimer = this.pendingImeRestoreTimers.get(key);
            if (existingTimer) clearTimeout(existingTimer);
            const timer = setTimeout(() => {
              this.pendingImeRestoreTimers.delete(key);
              if (
                !this.running ||
                this.viewerSocketsByClientId.has(key) ||
                !this.activeImeDisabledClientIds.has(key)
              ) {
                return;
              }
              this.activeImeDisabledClientIds.delete(key);
              const stopId = generateMessageId('ime_auto_stop');
              const sess = this.registry.get(clientId);
              this.dispatchDownlink({
                type: 'remote.stop',
                correlationId: stopId,
                requestId: stopId,
                targetMachineIds: [clientId],
                session: {
                  sessionId: sess?.sessionId,
                  campusId: sess?.campusId,
                  classId: sess?.classId,
                },
                payload: {
                  commandId: stopId,
                  requestId: stopId,
                  correlationId: stopId,
                  clientId,
                  releaseMouseButtons: true,
                  releaseModifiers: true,
                  releaseKeys: true,
                  releaseAll: true,
                  disableLocalIme: false,
                  imeMode: 'restore',
                  imeAction: 'restore',
                  reason: 'Mất kết nối cửa sổ điều khiển — tự nhả phím & khôi phục IME',
                  timestamp: Date.now(),
                },
              });
            }, 1200);
            timer.unref?.();
            this.pendingImeRestoreTimers.set(key, timer);
          }
        }
      }
    };
    viewerWs.on('close', cleanup);
    viewerWs.on('error', cleanup);
    viewerWs.on('message', (raw) => {
      try {
        const text = rawDataToUint8Array(raw);
        const msg = JSON.parse(Buffer.from(text).toString('utf8')) as Record<string, unknown>;
        if (msg && msg.type === 'keyframe.request') {
          const reason =
            typeof msg.reason === 'string' && msg.reason.trim()
              ? msg.reason.trim()
              : 'viewer_request';
          this.requestKeyframeFromClient(clientId, reason);
        } else if (msg && msg.type === 'probe.ping') {
          this.pingClientSocketNow(clientId, 450);
          if (viewerWs.readyState === WebSocket.OPEN) {
            const snapshot = this.buildClientLinkMetricsPayload(clientId);
            viewerWs.send(
              JSON.stringify({
                type: 'probe.pong',
                seq: typeof msg.seq === 'number' ? msg.seq : 0,
                clientSentAt:
                  typeof msg.clientSentAt === 'number' ? msg.clientSentAt : undefined,
                ...snapshot,
              })
            );
          }
        }
      } catch {
        // Bỏ qua frame text không hợp lệ trên /ws-viewer
      }
    });

    const existing = this.resolveLatestBinaryFrame(clientId);
    if (existing) {
      const stats = this.frameStatsByClientId.get(existing.clientId);
      const packet = this.buildViewerBinaryPacket(
        {
          clientId: existing.clientId,
          frameKind: 'full',
          isKeyframe: true,
          mimeType: existing.mimeType,
          width: existing.width,
          height: existing.height,
          seq: existing.seq,
          framesRxCount: stats?.framesRxCount ?? existing.seq,
          lastFrameBytes: existing.buffer.length,
          capturedAt: existing.capturedAt,
          lastFrameAt: existing.lastFrameAt,
          activeApp: existing.activeApp,
          windowTitle: existing.windowTitle,
        },
        existing.buffer
      );
      this.sendViewerPacketLatestWins(viewerWs, packet, existing.seq);
      if (this.dirtySinceLastFullByClientId.has(key)) {
        this.requestKeyframeFromClient(existing.clientId, 'viewer_connect_sync');
      }
    } else {
      this.requestKeyframeFromClient(clientId, 'viewer_initial_frame');
    }
  }

  private resolveLatestBinaryFrame(clientId: string): {
    clientId: string;
    buffer: Buffer;
    mimeType: string;
    seq: number;
    width?: number;
    height?: number;
    capturedAt: string;
    lastFrameAt: string;
    activeApp?: string;
    windowTitle?: string;
  } | null {
    const clean = clientId.trim();
    if (!clean) return null;
    const directBin = this.latestBinaryFrameByClientId.get(clean);
    if (directBin) {
      return { clientId: clean, ...directBin };
    }
    const lower = clean.toLowerCase();
    for (const [cid, entry] of this.latestBinaryFrameByClientId.entries()) {
      if (cid.toLowerCase() === lower) {
        return { clientId: cid, ...entry };
      }
    }
    let matchedCid = clean;
    let jsonFrame = this.latestScreenFrameByClientId.get(clean);
    if (!jsonFrame) {
      for (const [cid, rec] of this.latestScreenFrameByClientId.entries()) {
        if (cid.toLowerCase() === lower) {
          matchedCid = cid;
          jsonFrame = rec;
          break;
        }
      }
    }
    if (!jsonFrame || typeof jsonFrame.imageData !== 'string') return null;
    const img = jsonFrame.imageData;
    if (!img.startsWith('data:')) return null;
    const commaIdx = img.indexOf(',');
    if (commaIdx < 0) return null;
    const header = img.slice(5, commaIdx);
    const mimeType = header.split(';')[0] || 'image/jpeg';
    try {
      const buffer = Buffer.from(img.slice(commaIdx + 1), 'base64');
      if (buffer.length === 0) return null;
      return {
        clientId: matchedCid,
        buffer,
        mimeType,
        seq:
          typeof jsonFrame.seq === 'number'
            ? jsonFrame.seq
            : typeof jsonFrame.framesRxCount === 'number'
            ? jsonFrame.framesRxCount
            : 1,
        width: typeof jsonFrame.width === 'number' ? jsonFrame.width : undefined,
        height: typeof jsonFrame.height === 'number' ? jsonFrame.height : undefined,
        capturedAt:
          typeof jsonFrame.capturedAt === 'string'
            ? jsonFrame.capturedAt
            : new Date().toISOString(),
        lastFrameAt:
          typeof jsonFrame.lastFrameAt === 'string'
            ? jsonFrame.lastFrameAt
            : new Date().toISOString(),
        activeApp: typeof jsonFrame.activeApp === 'string' ? jsonFrame.activeApp : undefined,
        windowTitle:
          typeof jsonFrame.windowTitle === 'string' ? jsonFrame.windowTitle : undefined,
      };
    } catch {
      return null;
    }
  }

  private pushBinaryFrameToViewers(
    clientId: string,
    meta: {
      clientId: string;
      mimeType: string;
      width?: number;
      height?: number;
      seq: number;
      framesRxCount: number;
      lastFrameBytes: number;
      capturedAt: string;
      lastFrameAt: string;
      activeApp?: string;
      windowTitle?: string;
    },
    imageBuffer: Buffer
  ): void {
    const subscribers = this.viewerSocketsByClientId.get(clientId.trim().toLowerCase());
    if (!subscribers || subscribers.size === 0) return;
    const packet = this.buildViewerBinaryPacket(
      {
        ...meta,
        frameKind: 'full',
        isKeyframe: true,
      },
      imageBuffer
    );
    for (const viewerWs of subscribers) {
      this.sendViewerPacketLatestWins(viewerWs, packet, meta.seq);
    }
  }

  private processDirtyTilesFrame(
    session: LanClientSession,
    rawPayload: Record<string, unknown>,
    tiles: ExtractedBinaryTile[],
    fallbackTimestamp: string,
    totalBytes: number,
    sourceEnvelope?: MessageEnvelope
  ): void {
    const nested = isPlainObject(rawPayload.data) ? rawPayload.data : undefined;
    const src = nested ? { ...nested, ...rawPayload } : rawPayload;
    const prevFrame = this.latestScreenFrameByClientId.get(session.clientId);
    const prevStats = this.frameStatsByClientId.get(session.clientId);
    const framesRxCount = (prevStats?.framesRxCount ?? 0) + 1;
    const bytesRx = (prevStats?.bytesRx ?? 0) + Math.max(0, totalBytes);
    const lastFrameAt = new Date().toISOString();
    const capturedAt =
      typeof src.capturedAt === 'string' && src.capturedAt.trim()
        ? src.capturedAt
        : fallbackTimestamp;

    const seq =
      typeof src.seq === 'number' && Number.isFinite(src.seq)
        ? Math.floor(src.seq)
        : typeof src.frameSeq === 'number' && Number.isFinite(src.frameSeq)
        ? Math.floor(src.frameSeq)
        : framesRxCount;
    const prevSeq =
      typeof src.prevSeq === 'number' && Number.isFinite(src.prevSeq)
        ? Math.floor(src.prevSeq)
        : typeof src.baseSeq === 'number' && Number.isFinite(src.baseSeq)
        ? Math.floor(src.baseSeq)
        : undefined;

    const effectiveWidth =
      typeof src.width === 'number' && Number.isFinite(src.width) && src.width > 0
        ? Math.round(src.width)
        : typeof prevFrame?.width === 'number'
        ? prevFrame.width
        : undefined;
    const effectiveHeight =
      typeof src.height === 'number' && Number.isFinite(src.height) && src.height > 0
        ? Math.round(src.height)
        : typeof prevFrame?.height === 'number'
        ? prevFrame.height
        : undefined;
    const effectiveMimeType = normalizeImageMimeType(
      src.mimeType ?? src.contentType ?? src.format ?? prevFrame?.mimeType
    );
    const resolvedActiveApp =
      typeof src.activeApp === 'string'
        ? src.activeApp
        : typeof prevFrame?.activeApp === 'string'
        ? prevFrame.activeApp
        : undefined;
    const resolvedWindowTitle =
      typeof src.windowTitle === 'string'
        ? src.windowTitle
        : typeof prevFrame?.windowTitle === 'string'
        ? prevFrame.windowTitle
        : undefined;

    const hash = `dt_${seq}_${tiles.length}_${totalBytes}`;
    const stats: LanFrameDiagnosticEntry = {
      clientId: session.clientId,
      framesRxCount,
      bytesRx,
      lastFrameBytes: totalBytes,
      lastFrameAt,
      lastFrameHash: hash,
      unchanged: tiles.length === 0,
      ...(effectiveWidth !== undefined ? { width: effectiveWidth } : {}),
      ...(effectiveHeight !== undefined ? { height: effectiveHeight } : {}),
    };
    this.frameStatsByClientId.set(session.clientId, stats);
    this.registry.recordScreenFrame(session.clientId, totalBytes, lastFrameAt);
    this.recordFrameSampleForTelemetry(session.clientId, totalBytes);
    this.dirtySinceLastFullByClientId.add(session.clientId.trim().toLowerCase());

    const viewerSubscribers = this.viewerSocketsByClientId.get(
      session.clientId.trim().toLowerCase()
    );
    const hasViewerSubscribers = Boolean(viewerSubscribers && viewerSubscribers.size > 0);
    if (hasViewerSubscribers && viewerSubscribers) {
      const packedBuffer = Buffer.concat(tiles.map((t) => t.buffer));
      const meta = {
        clientId: session.clientId,
        mimeType: effectiveMimeType,
        width: effectiveWidth,
        height: effectiveHeight,
        seq,
        ...(prevSeq !== undefined ? { prevSeq } : {}),
        framesRxCount,
        capturedAt,
        lastFrameAt,
        activeApp: resolvedActiveApp,
        windowTitle: resolvedWindowTitle,
      };
      for (const viewerWs of viewerSubscribers) {
        this.sendViewerDirtyTilesLatestWins(viewerWs, meta, tiles, packedBuffer);
      }
    }

    const prevImageData =
      typeof prevFrame?.imageData === 'string' && !isImagePlaceholder(prevFrame.imageData)
        ? prevFrame.imageData
        : undefined;
    const prevUrl =
      typeof prevFrame?.url === 'string' && !isImagePlaceholder(prevFrame.url)
        ? prevFrame.url
        : undefined;

    const frameRecord: Record<string, unknown> = {
      clientId: session.clientId,
      machineName: session.machineName,
      frameKind: 'dirty_tiles',
      seq,
      ...(prevSeq !== undefined ? { prevSeq } : {}),
      tileCount: tiles.length,
      ...(prevImageData ? { imageData: prevImageData } : {}),
      ...(prevUrl ? { url: prevUrl } : {}),
      mimeType: effectiveMimeType,
      framesRxCount,
      bytesRx,
      lastFrameBytes: totalBytes,
      lastFrameAt,
      hash,
      unchanged: tiles.length === 0,
      ...(effectiveWidth !== undefined ? { width: effectiveWidth } : {}),
      ...(effectiveHeight !== undefined ? { height: effectiveHeight } : {}),
      ...(resolvedActiveApp ? { activeApp: resolvedActiveApp } : {}),
      ...(resolvedWindowTitle ? { windowTitle: resolvedWindowTitle } : {}),
      capturedAt,
    };
    this.latestScreenFrameByClientId.set(session.clientId, frameRecord);

    if (hasViewerSubscribers) {
      const { imageData: _omitImg, url: _omitUrl, ...metaOnlyRecord } = frameRecord;
      this.broadcastSseEvent('screen_frame', {
        ...metaOnlyRecord,
        binaryStreamActive: true,
      });
    } else {
      this.broadcastSseEvent('screen_frame', {
        ...frameRecord,
        tiles: tiles.map((t) => ({
          x: t.x,
          y: t.y,
          w: t.w,
          h: t.h,
          mimeType: t.mimeType,
          data: `data:${t.mimeType};base64,${t.buffer.toString('base64')}`,
          byteLength: t.buffer.length,
        })),
      });
    }

    if (this.logToConsole && (framesRxCount === 1 || framesRxCount % 30 === 0)) {
      console.info(
        `[LAN-Bridge] RX screen.frame (dirty_tiles) | clientId=${session.clientId} | seq=${seq} | tiles=${tiles.length} | sizeBytes=${totalBytes}`
      );
    }

    this.monitor.record({
      level: 'info',
      direction: 'in',
      clientId: session.clientId,
      machineName: session.machineName,
      ipAddress: session.ipAddress,
      type: 'screen.frame',
      summary: `screen.frame dirty_tiles #${seq} (${tiles.length} tiles, ${totalBytes} B)`,
    });

    const sanitizedPayload: Record<string, unknown> = {
      frameKind: 'dirty_tiles',
      seq,
      ...(prevSeq !== undefined ? { prevSeq } : {}),
      tileCount: tiles.length,
      mimeType: effectiveMimeType,
      sizeBytes: totalBytes,
      ...(effectiveWidth !== undefined ? { width: effectiveWidth } : {}),
      ...(effectiveHeight !== undefined ? { height: effectiveHeight } : {}),
      framesRxCount,
      bytesRx,
    };
    const debugEnvelope: MessageEnvelope = sourceEnvelope
      ? {
          ...sourceEnvelope,
          payload: sanitizedPayload,
        }
      : createEnvelope({
          type: 'screen.frame',
          session: {
            clientId: session.clientId,
            sessionId: session.sessionId,
            campusId: session.campusId,
            classId: session.classId,
            machineName: session.machineName,
          },
          source: {
            role: 'student-agent',
            id: session.clientId,
            machineName: session.machineName,
            ip: session.ipAddress,
          },
          payload: sanitizedPayload,
        });
    this.recordAndBroadcastDebugPacket({
      id: generateMessageId('rx_frm'),
      timestamp: lastFrameAt,
      direction: 'RX',
      clientId: session.clientId,
      machineName: session.machineName,
      type: 'screen.frame',
      messageId: debugEnvelope.messageId,
      ackStatus: 'none',
      ackDetail: `dirty_tiles(${tiles.length}) · ${totalBytes} B`,
      payload: sanitizedPayload,
      envelope: debugEnvelope,
    });
  }

  private processScreenFrame(
    session: LanClientSession,
    rawPayload: Record<string, unknown>,
    fallbackTimestamp: string,
    explicitBytes?: number,
    sourceEnvelope?: MessageEnvelope,
    explicitBinaryBuffer?: Buffer
  ): void {
    try {
      const nestedRaw = isPlainObject(rawPayload.data) ? rawPayload.data : undefined;
      const mergedRaw = nestedRaw ? { ...nestedRaw, ...rawPayload } : rawPayload;
      const rawTileList = Array.isArray(mergedRaw.dirty_tiles)
        ? mergedRaw.dirty_tiles
        : Array.isArray(mergedRaw.dirtyTiles)
        ? mergedRaw.dirtyTiles
        : Array.isArray(mergedRaw.tiles)
        ? mergedRaw.tiles
        : null;
      const declaredKind =
        typeof mergedRaw.frameKind === 'string'
          ? mergedRaw.frameKind.trim().toLowerCase()
          : typeof mergedRaw.kind === 'string'
          ? mergedRaw.kind.trim().toLowerCase()
          : typeof mergedRaw.type === 'string'
          ? mergedRaw.type.trim().toLowerCase()
          : '';

      if (declaredKind === 'dirty_tiles' || rawTileList !== null) {
        const defaultMime = normalizeImageMimeType(
          mergedRaw.mimeType ?? mergedRaw.contentType ?? mergedRaw.format
        );
        const decodedTiles: ExtractedBinaryTile[] = [];
        let totalBytes = 0;
        for (const item of rawTileList ?? []) {
          if (!isPlainObject(item)) continue;
          const x =
            typeof item.x === 'number' && Number.isFinite(item.x)
              ? Math.max(0, Math.round(item.x))
              : 0;
          const y =
            typeof item.y === 'number' && Number.isFinite(item.y)
              ? Math.max(0, Math.round(item.y))
              : 0;
          const rawW =
            typeof item.w === 'number' ? item.w : typeof item.width === 'number' ? item.width : 0;
          const rawH =
            typeof item.h === 'number' ? item.h : typeof item.height === 'number' ? item.height : 0;
          const w = Math.round(rawW);
          const h = Math.round(rawH);
          if (w <= 0 || h <= 0) continue;

          let tileBuf: Buffer | null = extractBufferLikeBytes(item.bytes ?? item.buffer ?? item.data);
          if (!tileBuf) {
            const rawStr =
              typeof item.data === 'string'
                ? item.data
                : typeof item.imageData === 'string'
                ? item.imageData
                : typeof item.dataUrl === 'string'
                ? item.dataUrl
                : typeof item.base64 === 'string'
                ? item.base64
                : typeof item.imageBase64 === 'string'
                ? item.imageBase64
                : undefined;
            if (rawStr && !isImagePlaceholder(rawStr)) {
              const commaIdx = rawStr.indexOf(',');
              const b64 = (commaIdx >= 0 ? rawStr.slice(commaIdx + 1) : rawStr).replace(/\s+/g, '');
              if (b64) {
                try {
                  const decoded = Buffer.from(b64, 'base64');
                  if (decoded.length > 0) tileBuf = decoded;
                } catch {
                  tileBuf = null;
                }
              }
            }
          }
          if (!tileBuf || tileBuf.length === 0) continue;
          const tileMime =
            detectImageMimeFromBuffer(tileBuf) ??
            normalizeImageMimeType(item.mimeType ?? defaultMime);
          totalBytes += tileBuf.length;
          decodedTiles.push({
            x,
            y,
            w,
            h,
            mimeType: tileMime,
            buffer: tileBuf,
          });
        }
        this.processDirtyTilesFrame(
          session,
          rawPayload,
          decodedTiles,
          fallbackTimestamp,
          explicitBytes ?? totalBytes,
          sourceEnvelope
        );
        return;
      }

      const extracted = extractScreenFrameFromPayload(rawPayload, fallbackTimestamp);
      const prevFrame = this.latestScreenFrameByClientId.get(session.clientId);
      const prevImageData =
        typeof prevFrame?.imageData === 'string' &&
        !isImagePlaceholder(prevFrame.imageData)
          ? prevFrame.imageData
          : undefined;
      const prevUrl =
        typeof prevFrame?.url === 'string' && !isImagePlaceholder(prevFrame.url)
          ? prevFrame.url
          : undefined;
      const payloadUnchanged =
        rawPayload.unchanged === true ||
        (isPlainObject(rawPayload.data) && rawPayload.data.unchanged === true);

      const effectiveImageData = extracted.imageData ?? prevImageData;
      const effectiveUrl = extracted.url ?? (extracted.imageData ? undefined : prevUrl);
      const effectiveMimeType =
        extracted.imageData || typeof prevFrame?.mimeType !== 'string'
          ? extracted.mimeType
          : prevFrame.mimeType;
      const effectiveWidth =
        extracted.width ??
        (typeof prevFrame?.width === 'number' ? prevFrame.width : undefined);
      const effectiveHeight =
        extracted.height ??
        (typeof prevFrame?.height === 'number' ? prevFrame.height : undefined);
      const prevFrameBytes =
        typeof prevFrame?.lastFrameBytes === 'number' ? prevFrame.lastFrameBytes : 0;
      const frameBytes =
        explicitBytes ??
        (extracted.frameBytes > 0
          ? extracted.frameBytes
          : payloadUnchanged || (!extracted.imageData && prevImageData)
          ? prevFrameBytes
          : 0);

      const prevStats = this.frameStatsByClientId.get(session.clientId);
      const framesRxCount = (prevStats?.framesRxCount ?? 0) + 1;
      const packetSeq =
        typeof mergedRaw.seq === 'number' && Number.isFinite(mergedRaw.seq)
          ? Math.floor(mergedRaw.seq)
          : typeof mergedRaw.frameSeq === 'number' && Number.isFinite(mergedRaw.frameSeq)
          ? Math.floor(mergedRaw.frameSeq)
          : framesRxCount;
      const bytesRx =
        (prevStats?.bytesRx ?? 0) +
        Math.max(0, explicitBytes ?? extracted.frameBytes);
      const lastFrameAt = new Date().toISOString();
      const hashInput = extracted.hashSource ?? extracted.imageData ?? '';
      const hash = hashInput
        ? crypto.createHash('sha1').update(hashInput).digest('hex').slice(0, 12)
        : prevStats?.lastFrameHash ?? 'empty';
      const unchanged = Boolean(
        payloadUnchanged ||
          (hashInput && prevStats?.lastFrameHash && prevStats.lastFrameHash === hash) ||
          (!extracted.imageData && prevImageData)
      );
      const lastFrameError =
        effectiveImageData || explicitBinaryBuffer
          ? undefined
          : 'FRAME_EMPTY_IMAGE (thiếu imageBase64/imageData/url)';

      const stats: LanFrameDiagnosticEntry = {
        clientId: session.clientId,
        framesRxCount,
        bytesRx,
        lastFrameBytes: frameBytes,
        lastFrameAt,
        lastFrameHash: hash,
        unchanged,
        ...(effectiveWidth !== undefined ? { width: effectiveWidth } : {}),
        ...(effectiveHeight !== undefined ? { height: effectiveHeight } : {}),
        ...(lastFrameError ? { lastFrameError } : {}),
      };
      this.frameStatsByClientId.set(session.clientId, stats);
      this.registry.recordScreenFrame(
        session.clientId,
        explicitBytes ?? extracted.frameBytes,
        lastFrameAt
      );
      this.recordFrameSampleForTelemetry(
        session.clientId,
        explicitBytes ?? (extracted.frameBytes > 0 ? extracted.frameBytes : frameBytes)
      );

      const resolvedActiveApp = extracted.activeApp
        ? extracted.activeApp
        : typeof prevFrame?.activeApp === 'string'
        ? prevFrame.activeApp
        : undefined;
      const resolvedWindowTitle = extracted.windowTitle
        ? extracted.windowTitle
        : typeof prevFrame?.windowTitle === 'string'
        ? prevFrame.windowTitle
        : undefined;

      // Lưu 1 buffer nhị phân mới nhất & đẩy trực tiếp qua /ws-viewer nếu có viewer 1-1 đang mở
      const viewerSubscribers = this.viewerSocketsByClientId.get(
        session.clientId.trim().toLowerCase()
      );
      const hasViewerSubscribers = Boolean(viewerSubscribers && viewerSubscribers.size > 0);
      let rawBinaryToStore: Buffer | undefined = explicitBinaryBuffer
        ? Buffer.from(explicitBinaryBuffer)
        : undefined;
      if (
        !rawBinaryToStore &&
        !unchanged &&
        extracted.imageData &&
        extracted.imageData.startsWith('data:')
      ) {
        const commaIdx = extracted.imageData.indexOf(',');
        if (commaIdx >= 0) {
          try {
            const decoded = Buffer.from(extracted.imageData.slice(commaIdx + 1), 'base64');
            if (decoded.length > 0) {
              rawBinaryToStore = decoded;
            }
          } catch {
            rawBinaryToStore = undefined;
          }
        }
      }
      if (rawBinaryToStore && rawBinaryToStore.length > 0) {
        this.dirtySinceLastFullByClientId.delete(session.clientId.trim().toLowerCase());
        this.latestBinaryFrameByClientId.set(session.clientId, {
          buffer: rawBinaryToStore,
          mimeType: effectiveMimeType,
          seq: packetSeq,
          width: effectiveWidth,
          height: effectiveHeight,
          capturedAt: extracted.capturedAt,
          lastFrameAt,
          activeApp: resolvedActiveApp,
          windowTitle: resolvedWindowTitle,
        });
        if (hasViewerSubscribers) {
          this.pushBinaryFrameToViewers(
            session.clientId,
            {
              clientId: session.clientId,
              mimeType: effectiveMimeType,
              width: effectiveWidth,
              height: effectiveHeight,
              seq: packetSeq,
              framesRxCount,
              lastFrameBytes: rawBinaryToStore.length,
              capturedAt: extracted.capturedAt,
              lastFrameAt,
              activeApp: resolvedActiveApp,
              windowTitle: resolvedWindowTitle,
            },
            rawBinaryToStore
          );
        }
      }

      const frameRecord: Record<string, unknown> = {
        clientId: session.clientId,
        machineName: session.machineName,
        frameKind: 'full',
        seq: packetSeq,
        ...(effectiveImageData ? { imageData: effectiveImageData } : {}),
        ...(effectiveUrl ? { url: effectiveUrl } : {}),
        mimeType: effectiveMimeType,
        framesRxCount,
        bytesRx,
        lastFrameBytes: frameBytes,
        lastFrameAt,
        hash,
        unchanged,
        ...(effectiveWidth !== undefined ? { width: effectiveWidth } : {}),
        ...(effectiveHeight !== undefined ? { height: effectiveHeight } : {}),
        ...(lastFrameError ? { lastFrameError } : {}),
        ...(resolvedActiveApp ? { activeApp: resolvedActiveApp } : {}),
        ...(resolvedWindowTitle ? { windowTitle: resolvedWindowTitle } : {}),
        ...(extracted.openApps ? { openApps: extracted.openApps } : {}),
        ...(extracted.runningProcesses ? { runningProcesses: extracted.runningProcesses } : {}),
        ...(typeof extracted.cpuPct === 'number' ? { cpuPct: extracted.cpuPct } : {}),
        ...(typeof extracted.ramPct === 'number' ? { ramPct: extracted.ramPct } : {}),
        capturedAt: extracted.capturedAt,
      };
      this.latestScreenFrameByClientId.set(session.clientId, frameRecord);
      // Nếu viewer 1-1 đã nhận nhị phân trực tiếp qua /ws-viewer, gửi bản SSE gọn (không lặp chuỗi base64) cho metadata/stats
      if (hasViewerSubscribers) {
        const { imageData: _omitImg, url: _omitUrl, ...metaOnlyRecord } = frameRecord;
        this.broadcastSseEvent('screen_frame', {
          ...metaOnlyRecord,
          binaryStreamActive: true,
        });
      } else {
        this.broadcastSseEvent('screen_frame', frameRecord);
      }

      if (this.logToConsole) {
        if (!this.loggedFirstFrameDiagByClientId.has(session.clientId)) {
          this.loggedFirstFrameDiagByClientId.add(session.clientId);
          const desc = describeImageSource(effectiveImageData);
          const insp = inspectBase64Payload(effectiveImageData);
          const b64Body =
            typeof effectiveImageData === 'string' && effectiveImageData.includes(',')
              ? effectiveImageData.slice(effectiveImageData.indexOf(',') + 1)
              : effectiveImageData ?? '';
          const decodedBytes =
            typeof b64Body === 'string' && b64Body
              ? Buffer.byteLength(b64Body, 'base64')
              : 0;
          const expectedB64Len = Math.floor((frameBytes * 4) / 3);
          console.info(
            `[LAN-Bridge] screen.frame FIRST_FRAME_DIAG | clientId=${session.clientId} | field=${extracted.sourceField ?? 'none'} | typeof=${desc.typeofImageSrc} | startsWithData=${desc.startsWithData} | rawLen=${insp.rawLen} | cleanLen=${insp.cleanLen} | expectedB64Len=${expectedB64Len} | decodedBytes=${decodedBytes} | sizeBytes=${frameBytes} | hasWhitespace=${insp.hasWhitespace} | isValidBase64Chars=${insp.isValidBase64Chars} | isTruncated=${insp.isTruncated} | mod4=${insp.mod4} | first30Chars="${desc.first30Chars}" | endsWith20Chars="${insp.endsWith20Chars}" | mimeType=${effectiveMimeType} | magicHex=${extracted.magicHex ?? 'none'}`
          );
        }
        if (framesRxCount === 1 || framesRxCount % 30 === 0 || lastFrameError) {
          console.info(
            `[LAN-Bridge] RX screen.frame | clientId=${session.clientId} | seq=${packetSeq} | sizeBytes=${frameBytes} | hash=${hash} | unchanged=${unchanged}`
          );
        }
      }

      this.monitor.record({
        level: lastFrameError ? 'warn' : 'info',
        direction: 'in',
        clientId: session.clientId,
        machineName: session.machineName,
        ipAddress: session.ipAddress,
        type: 'screen.frame',
        summary: lastFrameError
          ? `screen.frame #${framesRxCount} (${frameBytes} B): ${lastFrameError}`
          : `screen.frame #${framesRxCount} (${frameBytes} B, ${extracted.mimeType}, hash=${hash}, unchanged=${unchanged})`,
      });

      const sanitizedPayload = sanitizeScreenFramePayloadForDebug(rawPayload, {
        sizeBytes: frameBytes,
        hash,
        unchanged,
        framesRxCount,
        bytesRx,
        mimeType: extracted.mimeType,
        width: extracted.width,
        height: extracted.height,
      });
      const debugEnvelope: MessageEnvelope = sourceEnvelope
        ? {
            ...sourceEnvelope,
            payload: sanitizedPayload,
          }
        : createEnvelope({
            type: 'screen.frame',
            session: {
              clientId: session.clientId,
              sessionId: session.sessionId,
              campusId: session.campusId,
              classId: session.classId,
              machineName: session.machineName,
            },
            source: {
              role: 'student-agent',
              id: session.clientId,
              machineName: session.machineName,
              ip: session.ipAddress,
            },
            payload: sanitizedPayload,
          });
      this.recordAndBroadcastDebugPacket({
        id: generateMessageId('rx_frm'),
        timestamp: lastFrameAt,
        direction: 'RX',
        clientId: session.clientId,
        machineName: session.machineName,
        type: 'screen.frame',
        messageId: debugEnvelope.messageId,
        ackStatus: lastFrameError ? 'ack_error' : 'none',
        ackDetail: lastFrameError ?? `${frameBytes} B · ${hash}`,
        payload: sanitizedPayload,
        envelope: debugEnvelope,
      });
    } catch (err) {
      console.error('[LAN-Bridge] Lỗi xử lý screen.frame:', err);
    }
  }

  private processCursorState(
    session: LanClientSession,
    rawPayload: Record<string, unknown>,
    envelopeTimestamp?: string
  ): void {
    const seq =
      typeof rawPayload.seq === 'number' && Number.isFinite(rawPayload.seq)
        ? Math.floor(rawPayload.seq)
        : -1;
    if (seq < 0) return;
    const key = session.clientId.trim().toLowerCase();
    const prevSeq = this.lastCursorSeqByClientId.get(key) ?? -1;
    if (seq <= prevSeq) {
      return;
    }
    this.lastCursorSeqByClientId.set(key, seq);

    const visible = rawPayload.visible !== false;
    const shape =
      typeof rawPayload.shape === 'string' && rawPayload.shape.trim().length > 0
        ? rawPayload.shape.trim()
        : 'arrow';
    const win32Id =
      typeof rawPayload.win32Id === 'string' || typeof rawPayload.win32Id === 'number'
        ? rawPayload.win32Id
        : undefined;
    const rawHotspot = rawPayload.hotspot;
    const hotspot =
      rawHotspot &&
      typeof rawHotspot === 'object' &&
      !Array.isArray(rawHotspot) &&
      typeof (rawHotspot as Record<string, unknown>).x === 'number' &&
      typeof (rawHotspot as Record<string, unknown>).y === 'number'
        ? {
            x: (rawHotspot as Record<string, unknown>).x as number,
            y: (rawHotspot as Record<string, unknown>).y as number,
          }
        : undefined;
    const dpiScale =
      typeof rawPayload.dpiScale === 'number' && Number.isFinite(rawPayload.dpiScale)
        ? rawPayload.dpiScale
        : undefined;
    const cssCursor = mapCursorShapeToCssCursor(shape, visible);
    const updatedAt = new Date().toISOString();

    this.broadcastSseEvent('cursor_state', {
      clientId: session.clientId,
      seq,
      visible,
      shape,
      ...(win32Id !== undefined ? { win32Id } : {}),
      ...(hotspot ? { hotspot } : {}),
      ...(dpiScale !== undefined ? { dpiScale } : {}),
      cssCursor,
      timestamp: rawPayload.timestamp ?? envelopeTimestamp ?? updatedAt,
      updatedAt,
      reset: false,
    });

    console.log(
      `[RX] cursor.state clientId=${session.clientId} seq=${seq} visible=${visible} shape=${shape} css=${cssCursor}` +
        (win32Id !== undefined ? ` win32Id=${win32Id}` : '') +
        (dpiScale !== undefined ? ` dpiScale=${dpiScale}` : '')
    );
  }

  private resetCursorStateForClient(clientId: string, reason?: string): void {
    const clean = clientId.trim();
    if (!clean) return;
    this.lastCursorSeqByClientId.delete(clean.toLowerCase());
    this.broadcastSseEvent('cursor_state', {
      clientId: clean,
      seq: 0,
      visible: true,
      shape: 'arrow',
      cssCursor: 'default',
      reset: true,
      ...(reason ? { reason } : {}),
      updatedAt: new Date().toISOString(),
    });
  }

  private isDiscreteRemoteInput(type: string, payload: Record<string, unknown>): boolean {
    if (payload.releaseAll === true) return false;
    if (type === 'input.keyboard') return true;
    if (type !== 'remote.input' && type !== 'input.mouse') return false;
    const action = typeof payload.action === 'string' ? payload.action.trim().toLowerCase() : '';
    const inputType =
      typeof payload.inputType === 'string' ? payload.inputType.trim().toLowerCase() : '';
    if (action === 'move' || inputType === 'mouse_move') return false;
    return true;
  }

  private pruneRcDedupCache(nowMs: number): void {
    if (this.rcCommandDedupCache.size <= 128) return;
    for (const [k, v] of this.rcCommandDedupCache.entries()) {
      if (v.expiresAtMs <= nowMs) {
        this.rcCommandDedupCache.delete(k);
      }
    }
  }

  private sendInitialStreamConfig(
    session: LanClientSession,
    correlationBase: string,
    forcedCommand?: CaptureCompatCommand
  ): boolean {
    const compatCmd =
      forcedCommand ?? this.registry.resolveCaptureCommand(session.clientId, 'capture.config');
    const tried =
      this.initialStreamFallbackTriedByClientId.get(session.clientId) ?? new Set<string>();
    tried.add(compatCmd);
    this.initialStreamFallbackTriedByClientId.set(session.clientId, tried);

    const policy = this.activeCapturePolicy;
    const reqId = correlationBase.startsWith('stream_init_')
      ? `${correlationBase}_${compatCmd.replace(/[^a-z0-9]/gi, '')}`
      : `stream_init_${Date.now().toString(36)}_${compatCmd.replace(/[^a-z0-9]/gi, '')}`;
    const effCampusId =
      session.campusAssignedBy === 'teacher' && session.campusId
        ? session.campusId
        : resolveEffectiveCampusId(session.campusId, this.activeSeatContext?.campusId) ??
          this.activeSeatContext?.campusId;
    const effClassId =
      session.classId?.trim() || this.activeSeatContext?.classId?.trim() || undefined;
    const effSessionId = resolveEffectiveSessionId(
      session.sessionId,
      this.activeSeatContext?.sessionId
    );
    const basePayload: Record<string, unknown> = {
      commandId: reqId,
      requestId: reqId,
      correlationId: reqId,
      clientId: session.clientId,
      ...(effCampusId ? { campusId: effCampusId } : {}),
      ...(effClassId ? { classId: effClassId } : {}),
      ...(effSessionId ? { sessionId: effSessionId } : {}),
      mode: policy.mode,
      effectiveIntervalMs: policy.effectiveIntervalMs,
      quality: policy.qualityHint,
      qualityHint: policy.qualityHint,
      fps: policy.fps,
      maxWidth: policy.maxWidth,
      paused: false,
      priority: 'background',
      targetClientIds: [session.clientId],
      scope: 'selected',
      reason: 'Khởi động luồng ảnh màn hình tự động sau client.register',
    };
    const isDispatch = compatCmd === 'set_stream_quality';
    const env = createEnvelope({
      type: isDispatch ? 'command.dispatch' : compatCmd,
      correlationId: reqId,
      requestId: reqId,
      session: {
        clientId: session.clientId,
        sessionId: effSessionId,
        campusId: effCampusId,
        classId: effClassId,
        machineName: session.machineName,
      },
      payload: isDispatch
        ? {
            ...basePayload,
            command: 'machine_control_command',
            action: 'set_stream_quality',
            commandType: 'set_stream_quality',
          }
        : basePayload,
    });
    return this.sendEnvelopeToClient(session.clientId, env);
  }

  private buildSeatCacheKey(campusId: string | undefined, classId: string | undefined): string {
    return `${campusId?.trim() || 'campus_default'}::${classId?.trim() || 'no_class'}`;
  }

  private replayCachedSeatDisplaySync(
    session: LanClientSession,
    correlationId?: string
  ): boolean {
    const ctx = this.activeSeatContext;
    if (!ctx?.classId) return false;

    const ctxKey = this.buildSeatCacheKey(ctx.campusId, ctx.classId);
    // Tách biệt tuyệt đối cache chỗ ngồi theo clientId (không dùng machineName tránh trộn khi chạy nhiều máy con trên cùng 1 PC)
    const cached = this.lastDisplaySyncByContextClient.get(`${ctxKey}::${session.clientId}`);

    const hasOpenHelp = this.openHelpByClientId.has(session.clientId);
    const alreadyResolved = !hasOpenHelp && this.resolvedHelpClientIds.has(session.clientId);

    const payload: DisplaySyncPayload = cached
      ? {
          uiMode: session.uiMode,
          lockState: cached.lockState ?? 'unlocked',
          noticeText: cached.noticeText ?? '',
          unreadFilesCount: cached.unreadFilesCount ?? 0,
          className: ctx.className ?? cached.className,
          machineName: session.machineName,
          studentName: cached.studentName ?? '',
          studentNames: cached.studentNames ?? [],
          ...(alreadyResolved ? { hasPendingHelp: false, helpResolved: true } : {}),
        }
      : {
          uiMode: session.uiMode,
          lockState: 'unlocked',
          noticeText: `Lớp ${ctx.className ?? ctx.classId} · ${session.machineName}: Chưa gán học sinh`,
          unreadFilesCount: 0,
          className: ctx.className,
          machineName: session.machineName,
          studentName: '',
          studentNames: [],
          ...(alreadyResolved ? { hasPendingHelp: false, helpResolved: true } : {}),
        };

    const syncEnv = createEnvelope<DisplaySyncPayload>({
      type: 'display.sync',
      correlationId,
      session: {
        clientId: session.clientId,
        sessionId: ctx.sessionId ?? session.sessionId,
        machineName: session.machineName,
        campusId: ctx.campusId ?? session.campusId,
        classId: ctx.classId,
      },
      payload,
    });
    return this.sendEnvelopeToClient(session.clientId, syncEnv);
  }

  private runHeartbeatSweep(): void {
    const timedOut = this.registry.sweepTimedOut(Date.now());
    for (const session of timedOut) {
      const ws = this.getSocket(session.clientId);
      const diag = ws ? this.socketDiagMap.get(ws) : undefined;
      const lastMsgAgeMs =
        diag?.lastInboundAtMs !== undefined ? Date.now() - diag.lastInboundAtMs : -1;
      if (ws) {
        this.deleteSocket(session.clientId);
        this.closeSocketGracefully(
          ws,
          1001,
          `Heartbeat timeout > ${this.registry.offlineTimeoutMs}ms`,
          'server_heartbeat_timeout',
          session.clientId,
          session.machineName
        );
      }
      const timedOutKey = this.normalizeClientKey(session.clientId);
      const pendingImeTimer = this.pendingImeRestoreTimers.get(timedOutKey);
      if (pendingImeTimer) {
        clearTimeout(pendingImeTimer);
        this.pendingImeRestoreTimers.delete(timedOutKey);
      }
      this.activeImeDisabledClientIds.delete(timedOutKey);
      this.resetCursorStateForClient(session.clientId, 'heartbeat_timeout');
      this.busBridge.emitClientPresence(
        session,
        'offline',
        `Heartbeat timeout > ${this.registry.offlineTimeoutMs}ms`
      );
      this.broadcastSseEvent('presence', {
        clientId: session.clientId,
        machineName: session.machineName,
        ipAddress: session.ipAddress,
        status: 'offline',
        reason: `Heartbeat timeout > ${this.registry.offlineTimeoutMs}ms`,
        session: { ...session },
      });
      this.printLog(
        'warn',
        'sys',
        `Ngắt kết nối do quá hạn heartbeat (connId=#${diag?.connId ?? '?'}, timeout=${this.registry.offlineTimeoutMs}ms, lastMsgAgeMs=${lastMsgAgeMs}, lastIn=${diag?.lastInboundType ?? 'none'}, lastOut=${diag?.lastOutboundType ?? 'none'})`,
        {
          clientId: session.clientId,
          machineName: session.machineName,
          ipAddress: session.ipAddress,
          type: 'heartbeat.timeout',
        }
      );
    }

    // Phát WebSocket control ping kèm timestamp để đo RTT thực tế tới từng máy con
    const nowPingMs = Date.now();
    const pingPayload = Buffer.allocUnsafe(8);
    pingPayload.writeDoubleBE(nowPingMs, 0);
    for (const ws of this.socketsByClientId.values()) {
      if (ws.readyState === WebSocket.OPEN) {
        const diag = this.socketDiagMap.get(ws);
        if (diag) {
          diag.lastPingSentAtMs = nowPingMs;
        }
        try {
          ws.ping(pingPayload);
        } catch {
          // Bỏ qua lỗi ping
        }
      }
    }
  }

  private sendProtocolError(
    ws: WebSocket,
    errorCode: string,
    reason: string,
    suggestedFix: string
  ): void {
    if (ws.readyState !== WebSocket.OPEN) return;
    const errEnv = createEnvelope({
      type: 'command.ack',
      session: { clientId: this.clientIdBySocket.get(ws) ?? 'unknown' },
      source: { role: 'bridge', id: 'lapmanager-lan-bridge' },
      payload: {
        status: 'error',
        errorCode,
        reason,
        suggestedFix,
      },
    });
    try {
      ws.send(JSON.stringify(errEnv));
    } catch {
      // Bỏ qua
    }
  }

  sendEnvelopeToClient(clientId: string, envelope: MessageEnvelope): boolean {
    const trimmedClientId = typeof clientId === 'string' ? clientId.trim() : '';
    if (
      !trimmedClientId ||
      trimmedClientId === '*' ||
      trimmedClientId.toLowerCase() === '(missing-clientid)'
    ) {
      return false;
    }
    const ws = this.getSocket(trimmedClientId);
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;

    const session = this.registry.get(trimmedClientId);
    const shouldStampHelpResolvedOnSync =
      envelope.type === 'display.sync' &&
      !this.openHelpByClientId.has(clientId) &&
      this.resolvedHelpClientIds.has(clientId);
    const shouldPreserveClientUiMode =
      envelope.type === 'display.sync' &&
      (this.preserveUiModeEnvelopes.has(envelope) ||
        !isStudentAgentUiMode(envelope.payload.uiMode));
    const effectiveUiMode =
      envelope.type === 'display.sync'
        ? shouldPreserveClientUiMode
          ? (session?.uiMode ?? 'top_bar')
          : normalizeUiMode(envelope.payload.uiMode, session?.uiMode ?? 'top_bar')
        : undefined;
    const isExplicitClear =
      envelope.type === 'display.sync' &&
      (envelope.payload.explicitClear === true || envelope.payload.forceClear === true);
    const outgoingCtxKey =
      envelope.type === 'display.sync' && envelope.session.classId
        ? this.buildSeatCacheKey(envelope.session.campusId, envelope.session.classId)
        : undefined;
    const cachedSeatSync = outgoingCtxKey
      ? this.lastDisplaySyncByContextClient.get(`${outgoingCtxKey}::${clientId}`)
      : undefined;
    const outgoingStudentNames = Array.isArray(envelope.payload.studentNames)
      ? envelope.payload.studentNames.filter(
          (n): n is string => typeof n === 'string' && n.trim().length > 0
        )
      : [];
    const outgoingStudentName =
      typeof envelope.payload.studentName === 'string' ? envelope.payload.studentName.trim() : '';
    const hasCachedStudents =
      Boolean(cachedSeatSync) &&
      ((Array.isArray(cachedSeatSync?.studentNames) && cachedSeatSync.studentNames.length > 0) ||
        (typeof cachedSeatSync?.studentName === 'string' &&
          cachedSeatSync.studentName.trim().length > 0));
    const shouldPreserveCachedSeats =
      envelope.type === 'display.sync' &&
      !isExplicitClear &&
      outgoingStudentNames.length === 0 &&
      outgoingStudentName.length === 0 &&
      hasCachedStudents;

    const basePayload: Record<string, unknown> =
      envelope.type === 'command.dispatch'
        ? normalizeCommandDispatchPayload(envelope.payload)
        : { ...envelope.payload };

    const effectiveCampusId =
      session?.campusAssignedBy === 'teacher' && session.campusId
        ? session.campusId
        : resolveEffectiveCampusId(
            session?.campusId,
            this.activeSeatContext?.campusId ?? envelope.session.campusId
          ) ??
          resolveEffectiveCampusId(
            envelope.session.campusId,
            this.activeSeatContext?.campusId
          );
    const effectiveClassId =
      session?.classId?.trim() ||
      this.activeSeatContext?.classId?.trim() ||
      envelope.session.classId?.trim() ||
      undefined;
    const effectiveSessionId = resolveEffectiveSessionId(
      session?.sessionId,
      this.activeSeatContext?.sessionId,
      envelope.session.sessionId
    );
    const isRemoteInputMsg =
      envelope.type === 'remote.input' ||
      envelope.type === 'input.mouse' ||
      envelope.type === 'input.keyboard';

    // Đảm bảo bóc tách đúng x, y, action, clientId dù nằm ở gốc payload hay lồng trong data/payload cũ
    const rawPl = isPlainObject(envelope.payload) ? envelope.payload : {};
    const nestedPl =
      isPlainObject(rawPl.payload) && !Array.isArray(rawPl.payload)
        ? (rawPl.payload as Record<string, unknown>)
        : isPlainObject(rawPl.data) && !Array.isArray(rawPl.data)
        ? (rawPl.data as Record<string, unknown>)
        : {};
    const mergedInputPayload = {
      ...nestedPl,
      ...rawPl,
    };
    const readStr = (v: unknown): string | undefined =>
      typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;
    const resolvedClientId =
      readStr(mergedInputPayload.clientId) ||
      readStr(envelope.session.clientId) ||
      clientId;

    const shouldStampContextIntoPayload =
      envelope.type === 'command.dispatch' ||
      envelope.type === 'capture.config' ||
      envelope.type === 'screen.stream_policy' ||
      envelope.type === 'monitor.stream_quality' ||
      envelope.type === 'seat.self_selection_requested' ||
      envelope.type === 'seat.self_selection_closed';

    const readUnitCoord = (a: unknown, b: unknown): number | undefined => {
      const v = typeof a === 'number' && Number.isFinite(a) ? a : typeof b === 'number' && Number.isFinite(b) ? b : undefined;
      if (v === undefined) return undefined;
      return Math.min(1, Math.max(0, Number(v.toFixed(4))));
    };
    const normX = isRemoteInputMsg ? readUnitCoord(mergedInputPayload.nx, mergedInputPayload.x) : undefined;
    const normY = isRemoteInputMsg ? readUnitCoord(mergedInputPayload.ny, mergedInputPayload.y) : undefined;

    const readRawText = (v: unknown): string | undefined =>
      typeof v === 'string' && v.length > 0 ? v.normalize('NFC') : undefined;
    const imeClientKey = this.normalizeClientKey(resolvedClientId);
    const isRemoteStopMsg = envelope.type === 'remote.stop';
    const isCaptureConfigMsg = envelope.type === 'capture.config';
    const shouldSuspendImeOnConfig =
      isCaptureConfigMsg &&
      mergedInputPayload.mode === 'remote_control' &&
      mergedInputPayload.paused !== true &&
      mergedInputPayload.disableLocalIme !== false &&
      mergedInputPayload.imeAction !== 'restore';
    const shouldRestoreImeOnConfig =
      isCaptureConfigMsg &&
      (mergedInputPayload.disableLocalIme === false ||
        mergedInputPayload.imeAction === 'restore' ||
        (mergedInputPayload.mode === 'thumbnail' &&
          mergedInputPayload.paused !== true &&
          this.activeImeDisabledClientIds.has(imeClientKey)));
    const isKeyboardReleaseAll =
      envelope.type === 'input.keyboard' && mergedInputPayload.releaseAll === true;

    if (shouldSuspendImeOnConfig) {
      this.activeImeDisabledClientIds.add(imeClientKey);
    } else if (
      isRemoteStopMsg ||
      shouldRestoreImeOnConfig ||
      (isKeyboardReleaseAll && mergedInputPayload.disableLocalIme !== true)
    ) {
      this.activeImeDisabledClientIds.delete(imeClientKey);
    }

    const enrichedPayload: Record<string, unknown> = {
      ...mergedInputPayload,
      ...(shouldPreserveCachedSeats && cachedSeatSync
        ? {
            studentNames: cachedSeatSync.studentNames ?? [],
            studentName:
              cachedSeatSync.studentName ?? (cachedSeatSync.studentNames ?? []).join(', '),
          }
        : {}),
      ...(envelope.type === 'display.sync' && effectiveUiMode ? { uiMode: effectiveUiMode } : {}),
      ...(shouldStampHelpResolvedOnSync ? { hasPendingHelp: false, helpResolved: true } : {}),
      ...(shouldSuspendImeOnConfig
        ? {
            disableLocalIme: true,
            imeMode: 'neutral',
            imeAction: 'suspend',
          }
        : {}),
      ...(shouldRestoreImeOnConfig
        ? {
            disableLocalIme: false,
            imeMode: 'restore',
            imeAction: 'restore',
          }
        : {}),
      ...(isRemoteStopMsg
        ? {
            releaseAll: true,
            releaseModifiers: true,
            releaseKeys: true,
            releaseMouseButtons: true,
            disableLocalIme: false,
            imeMode: 'restore',
            imeAction: 'restore',
          }
        : {}),
      ...(isRemoteInputMsg
        ? {
            clientId: resolvedClientId,
            ...(normX !== undefined ? { x: normX, nx: normX } : {}),
            ...(normY !== undefined ? { y: normY, ny: normY } : {}),
            ...(envelope.type === 'input.keyboard'
              ? {
                  type:
                    readStr(mergedInputPayload.type) ??
                    readStr(mergedInputPayload.inputType) ??
                    (mergedInputPayload.action === 'up'
                      ? 'key_up'
                      : mergedInputPayload.action === 'press'
                      ? 'key_press'
                      : mergedInputPayload.action === 'text'
                      ? 'text_input'
                      : 'key_down'),
                  ctrl: Boolean(mergedInputPayload.ctrl ?? mergedInputPayload.ctrlKey),
                  alt: Boolean(mergedInputPayload.alt ?? mergedInputPayload.altKey),
                  shift: Boolean(mergedInputPayload.shift ?? mergedInputPayload.shiftKey),
                  meta: Boolean(mergedInputPayload.meta ?? mergedInputPayload.metaKey),
                  ctrlKey: Boolean(mergedInputPayload.ctrl ?? mergedInputPayload.ctrlKey),
                  altKey: Boolean(mergedInputPayload.alt ?? mergedInputPayload.altKey),
                  shiftKey: Boolean(mergedInputPayload.shift ?? mergedInputPayload.shiftKey),
                  metaKey: Boolean(mergedInputPayload.meta ?? mergedInputPayload.metaKey),
                  ...(isKeyboardReleaseAll
                    ? {
                        releaseAll: true,
                        releaseModifiers: true,
                        releaseKeys: true,
                        disableLocalIme:
                          typeof mergedInputPayload.disableLocalIme === 'boolean'
                            ? mergedInputPayload.disableLocalIme
                            : false,
                        imeMode:
                          mergedInputPayload.disableLocalIme === true ? 'neutral' : 'restore',
                        imeAction:
                          mergedInputPayload.disableLocalIme === true ? 'suspend' : 'restore',
                      }
                    : {}),
                  ...(mergedInputPayload.type === 'text_input' ||
                  mergedInputPayload.inputType === 'text_input' ||
                  mergedInputPayload.action === 'text'
                    ? (() => {
                        const normalizedText =
                          readRawText(mergedInputPayload.text) ??
                          readRawText(mergedInputPayload.char) ??
                          readRawText(mergedInputPayload.key);
                        return normalizedText !== undefined
                          ? {
                              key: normalizedText,
                              text: normalizedText,
                              char: normalizedText,
                              unicode: true,
                            }
                          : { unicode: true };
                      })()
                    : {}),
                }
              : {}),
          }
        : {}),
      ...(shouldStampContextIntoPayload
        ? {
            clientId: resolvedClientId,
            ...(effectiveCampusId ? { campusId: effectiveCampusId } : {}),
            ...(effectiveClassId ? { classId: effectiveClassId } : {}),
            ...(effectiveSessionId ? { sessionId: effectiveSessionId } : {}),
          }
        : {}),
    };
    const resolvedSessionKey =
      this.registry.resolveClientIdsByTargets([resolvedClientId])[0] || resolvedClientId;
    const sessionByResolved = this.registry.get(resolvedSessionKey) ?? session;
    const enrichedSession = {
      ...envelope.session,
      clientId: resolvedClientId,
      ...(effectiveSessionId ? { sessionId: effectiveSessionId } : {}),
      ...(effectiveCampusId ? { campusId: effectiveCampusId } : {}),
      ...(effectiveClassId ? { classId: effectiveClassId } : {}),
      machineName: sessionByResolved?.machineName ?? envelope.session.machineName,
    };
    const enriched: MessageEnvelope = {
      ...envelope,
      session: enrichedSession,
      payload: enrichedPayload,
    };

    if (enriched.type === 'display.sync' && !isExplicitClear) {
      const rawNotice =
        typeof enriched.payload.noticeText === 'string' ? enriched.payload.noticeText.trim() : '';
      const normalizedNoticeForDedupe = rawNotice.endsWith(': Chưa gán học sinh') ? '' : rawNotice;
      const fingerprint = JSON.stringify({
        uiMode: enriched.payload.uiMode ?? '',
        lockState: enriched.payload.lockState ?? '',
        noticeText: normalizedNoticeForDedupe,
        unreadFilesCount: enriched.payload.unreadFilesCount ?? 0,
        className: enriched.payload.className ?? '',
        machineName: enriched.payload.machineName ?? '',
        studentName: enriched.payload.studentName ?? '',
        studentNames: Array.isArray(enriched.payload.studentNames)
          ? enriched.payload.studentNames
          : [],
        hasPendingHelp: enriched.payload.hasPendingHelp ?? null,
        helpResolved: enriched.payload.helpResolved ?? null,
        campusId: enriched.session.campusId ?? '',
        classId: enriched.session.classId ?? '',
        sessionId: enriched.session.sessionId ?? '',
      });
      const prevSync = this.lastSentDisplaySyncByClientId.get(clientId);
      const nowMs = Date.now();
      if (prevSync && prevSync.fingerprint === fingerprint && nowMs - prevSync.sentAtMs < 1500) {
        return true;
      }
      this.lastSentDisplaySyncByClientId.set(clientId, {
        fingerprint,
        sentAtMs: nowMs,
      });
    }

    try {
      ws.send(JSON.stringify(enriched));
      const outDiag = this.socketDiagMap.get(ws);
      if (outDiag) {
        outDiag.lastOutboundType = enriched.type;
      }
      this.registry.recordOutboundPacket(clientId);
      {
        const readStr = (v: unknown): string | undefined =>
          typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;
        const txReqId =
          readStr(enriched.requestId) ??
          readStr(enriched.payload.requestId) ??
          readStr(enriched.payload.helpId) ??
          readStr(enriched.correlationId);
        const expectsAck =
          enriched.type === 'help.resolved' ||
          enriched.type === 'command.dispatch' ||
          enriched.type === 'capture.config' ||
          enriched.type === 'screen.stream_policy' ||
          enriched.type === 'monitor.stream_quality' ||
          enriched.type === 'seat.self_selection_requested' ||
          enriched.type === 'seat.self_selection_closed' ||
          enriched.type === 'game.force_stop' ||
          enriched.type === 'game.leaderboard_final';
        if (expectsAck && txReqId) {
          if (this.outboundCmdSentAtByCorrKey.size > 400) {
            const firstKey = this.outboundCmdSentAtByCorrKey.keys().next().value;
            if (firstKey) this.outboundCmdSentAtByCorrKey.delete(firstKey);
          }
          this.outboundCmdSentAtByCorrKey.set(
            `${this.normalizeClientKey(trimmedClientId)}::${txReqId}`,
            Date.now()
          );
        }
        // Cô lập gói remote.input / input.mouse / input.keyboard khỏi bảng TX/RX lớp
        if (!isRemoteInputMsg) {
          this.recordAndBroadcastDebugPacket({
            id: generateMessageId('tx'),
            timestamp: enriched.timestamp,
            direction: 'TX',
            clientId,
            machineName: session?.machineName ?? enriched.session.machineName,
            type: enriched.type,
            messageId: enriched.messageId,
            ...(txReqId ? { requestId: txReqId } : {}),
            ...(enriched.correlationId ? { correlationId: enriched.correlationId } : {}),
            ackStatus: expectsAck ? 'pending' : 'none',
            payload: enriched.payload,
            envelope: enriched,
          });
        } else {
          const actionToken =
            typeof enriched.payload.action === 'string' ? enriched.payload.action : '';
          const isMoveOnly =
            enriched.type !== 'input.keyboard' &&
            (actionToken === 'move' || enriched.payload.inputType === 'mouse_move');
          const epochTag =
            typeof enriched.payload.sessionEpoch === 'number'
              ? ` epoch=${enriched.payload.sessionEpoch}`
              : '';
          const seqTag =
            typeof enriched.payload.seq === 'number' ? ` seq=${enriched.payload.seq}` : '';
          const corrTag = txReqId ? ` corrId=${txReqId}` : '';
          const px =
            typeof enriched.payload.nx === 'number'
              ? enriched.payload.nx.toFixed(4)
              : typeof enriched.payload.x === 'number'
              ? enriched.payload.x.toFixed(4)
              : '-';
          const py =
            typeof enriched.payload.ny === 'number'
              ? enriched.payload.ny.toFixed(4)
              : typeof enriched.payload.y === 'number'
              ? enriched.payload.y.toFixed(4)
              : '-';
          const btnTag =
            typeof enriched.payload.button === 'string'
              ? ` button=${enriched.payload.button}`
              : '';
          const keyTypeTag =
            typeof enriched.payload.type === 'string' && enriched.payload.type.trim()
              ? ` type=${enriched.payload.type.trim()}`
              : '';
          const keyCodeTag =
            typeof enriched.payload.keyCode === 'number' && Number.isFinite(enriched.payload.keyCode)
              ? ` keyCode=${enriched.payload.keyCode}`
              : '';
          const charTag =
            typeof enriched.payload.char === 'string' && enriched.payload.char.length > 0
              ? ` char=${enriched.payload.char}`
              : '';
          const unicodeTag = enriched.payload.unicode === true ? ' unicode=true' : '';
          const releaseTag = enriched.payload.releaseAll === true ? ' releaseAll=true' : '';
          const imeTag =
            typeof enriched.payload.disableLocalIme === 'boolean'
              ? ` disableLocalIme=${enriched.payload.disableLocalIme}`
              : '';
          const modStr =
            `${enriched.payload.ctrl || enriched.payload.ctrlKey ? 'C' : ''}` +
            `${enriched.payload.alt || enriched.payload.altKey ? 'A' : ''}` +
            `${enriched.payload.shift || enriched.payload.shiftKey ? 'S' : ''}` +
            `${enriched.payload.meta || enriched.payload.metaKey ? 'M' : ''}`;
          const modTag = modStr ? ` mod=${modStr}` : '';
          const detail =
            enriched.type === 'input.keyboard'
              ? `action=${actionToken || '-'}${keyTypeTag} key=${String(enriched.payload.key ?? '')} code=${String(enriched.payload.code ?? '')}${keyCodeTag}${charTag}${unicodeTag}${releaseTag}${imeTag}${modTag}`
              : `action=${actionToken || '-'} x=${px} y=${py} nx=${px} ny=${py}${btnTag}`;
          if (!isMoveOnly) {
            console.log(
              `[TX] ${enriched.type} clientId=${clientId}${epochTag}${seqTag}${corrTag} ${detail}`
            );
          } else {
            this.remoteInputLogCountSinceLast += 1;
            const nowLogMs = Date.now();
            if (nowLogMs - this.lastRemoteInputLogAtMs >= 500) {
              const count = this.remoteInputLogCountSinceLast;
              this.lastRemoteInputLogAtMs = nowLogMs;
              this.remoteInputLogCountSinceLast = 0;
              console.log(
                `[TX] ${enriched.type} clientId=${clientId}${epochTag}${seqTag} ${detail} [${count}/0.5s]`
              );
            }
          }
        }
      }
      if (enriched.type === 'remote.stop') {
        this.resetCursorStateForClient(clientId, 'remote.stop');
      } else if (
        enriched.type === 'capture.config' &&
        enriched.payload.mode === 'thumbnail' &&
        enriched.payload.paused !== true &&
        this.lastCursorSeqByClientId.has(clientId.trim().toLowerCase())
      ) {
        this.resetCursorStateForClient(clientId, 'restore_thumbnail');
      }
      if (envelope.type === 'display.sync') {
        const hasSeatPayload =
          Boolean(enriched.session.classId) ||
          Boolean(enriched.payload.className) ||
          Array.isArray(enriched.payload.studentNames) ||
          typeof enriched.payload.studentName === 'string';
        if (hasSeatPayload) {
          const cachedPayload = normalizeDisplaySyncPayload(
            enriched.payload,
            effectiveUiMode ?? session?.uiMode
          );
          const effCampusId = enriched.session.campusId;
          const effClassId = enriched.session.classId;
          if (effClassId) {
            this.activeSeatContext = {
              campusId: effCampusId,
              classId: effClassId,
              className: cachedPayload.className ?? this.activeSeatContext?.className,
              sessionId: enriched.session.sessionId,
            };
            const ctxKey = this.buildSeatCacheKey(effCampusId, effClassId);
            const hasNames =
              (Array.isArray(cachedPayload.studentNames) && cachedPayload.studentNames.length > 0) ||
              Boolean(cachedPayload.studentName && cachedPayload.studentName.trim().length > 0);
            if (isExplicitClear || hasNames || !this.lastDisplaySyncByContextClient.has(`${ctxKey}::${clientId}`)) {
              this.lastDisplaySyncByContextClient.set(`${ctxKey}::${clientId}`, cachedPayload);
            }
          }
        }
        const nextMode = effectiveUiMode ?? session?.uiMode ?? 'top_bar';
        const updated = this.registry.setUiMode(clientId, nextMode);
        if (updated) {
          this.busBridge.emitClientUiStateChanged(updated, 'display.sync');
        }
      }
      if (envelope.type !== 'heartbeat.ack') {
        this.printLog('info', 'out', `${envelope.type} → ${clientId}`, {
          clientId,
          machineName: session?.machineName,
          ipAddress: session?.ipAddress ?? this.socketIpMap.get(ws),
          type: envelope.type,
        });
      }
      return true;
    } catch (err) {
      this.printLog(
        'error',
        'sys',
        `Gửi gói tin thất bại (${err instanceof Error ? err.message : 'unknown'})`,
        {
          clientId,
          machineName: session?.machineName,
          ipAddress: session?.ipAddress,
          type: 'ws.send_error',
        }
      );
      return false;
    }
  }

  private resendPendingHelpResolution(clientId: string, session?: LanClientSession): boolean {
    const pending = this.pendingHelpResolutionsByClientId.get(clientId);
    if (!pending) return false;
    const envelope = createEnvelope<HelpResolvedPayload>({
      type: 'help.resolved',
      correlationId: pending.helpId,
      requestId: pending.helpId,
      session: {
        clientId,
        sessionId: pending.sessionId,
        machineName: session?.machineName ?? this.registry.get(clientId)?.machineName,
      },
      payload: {
        helpId: pending.helpId,
        clientId: pending.clientId,
        sessionId: pending.sessionId,
        resolvedBy: 'teacher',
        hasPendingHelp: false,
        helpResolved: true,
      },
    });
    const ok = this.sendEnvelopeToClient(clientId, envelope);
    if (ok) {
      this.printLog(
        'info',
        'sys',
        `Đã đồng bộ lại help.resolved sau reconnect (helpId=${pending.helpId})`,
        {
          clientId,
          machineName: session?.machineName ?? this.registry.get(clientId)?.machineName,
          ipAddress: session?.ipAddress ?? this.registry.get(clientId)?.ipAddress,
          type: 'help.resolved.resync',
        }
      );
    }
    return ok;
  }

  getOpenHelpRecord(clientId: string): {
    helpId: string;
    clientId: string;
    sessionId: string;
    classId?: string;
    reason: string;
    requestedAt: string;
  } | undefined {
    return this.openHelpByClientId.get(clientId);
  }

  private describeTargetFailure(clientId: string): { errorCode: string; reason: string } {
    const trimmed = clientId.trim();
    if (!trimmed || trimmed === '*' || trimmed.toLowerCase() === '(missing-clientid)') {
      return {
        errorCode: 'MISSING_CLIENT_ID',
        reason: 'Thiếu clientId hợp lệ — không thể gửi lệnh.',
      };
    }
    const session = this.registry.get(trimmed);
    const ws = this.getSocket(trimmed);
    if (!session) {
      return {
        errorCode: 'CLIENT_NOT_REGISTERED',
        reason: `Không tìm thấy phiên LAN cho clientId="${trimmed}" (máy con chưa kết nối hoặc chưa gửi client.register).`,
      };
    }
    if (!ws) {
      return {
        errorCode: 'SOCKET_MISSING',
        reason: `Máy con ${session.machineName} (${trimmed}) chưa có socket WebSocket đang mở (status=${session.status}).`,
      };
    }
    if (ws.readyState !== WebSocket.OPEN) {
      return {
        errorCode: 'SOCKET_NOT_OPEN',
        reason: `Socket của ${session.machineName} (${trimmed}) chưa sẵn sàng (readyState=${ws.readyState}, status=${session.status}).`,
      };
    }
    return {
      errorCode: 'SEND_FAILED',
      reason: `Không thể gửi khung WebSocket tới ${session.machineName} (${trimmed}).`,
    };
  }

  dispatchDownlink(input: {
    type: DownlinkMessageType;
    payload: Record<string, unknown>;
    targetMachineIds?: string[];
    correlationId?: string;
    requestId?: string;
    session?: { sessionId?: string; campusId?: string; classId?: string };
  }): {
    messageId: string;
    sentCount: number;
    helpId?: string;
    deduped?: boolean;
    dedupedCount?: number;
    ackStatus?: string;
    skippedTargets?: Array<{ clientId: string; errorCode: string; reason: string }>;
    reason?: string;
  } {
    if (input.type === 'help.resolved') {
      const readStr = (v: unknown): string | undefined =>
        typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;

      const resolvedIds = new Set<string>(
        this.registry.resolveClientIdsByTargets(input.targetMachineIds)
      );
      if (input.targetMachineIds && input.targetMachineIds.length > 0) {
        for (const rawId of input.targetMachineIds) {
          const id = rawId.trim();
          if (id && id !== '*') resolvedIds.add(id);
        }
      } else if (resolvedIds.size === 0) {
        for (const id of this.openHelpByClientId.keys()) resolvedIds.add(id);
      }

      let sentCount = 0;
      let lastMessageId = '';
      let lastHelpId = '';
      const skippedTargets: Array<{ clientId: string; errorCode: string; reason: string }> = [];
      const now = new Date().toISOString();

      for (const clientId of resolvedIds) {
        const openHelp = this.openHelpByClientId.get(clientId);
        const session = this.registry.get(clientId);
        const helpId =
          readStr(input.requestId) ??
          readStr(input.payload.helpId) ??
          readStr(input.payload.requestId) ??
          readStr(input.correlationId) ??
          openHelp?.helpId ??
          generateMessageId('help');
        const readRealSessionId = (v: unknown): string | undefined => {
          const s = readStr(v);
          return s && s !== 'default' ? s : undefined;
        };
        const sessionId =
          readRealSessionId(input.payload.sessionId) ??
          readRealSessionId(input.session?.sessionId) ??
          readRealSessionId(openHelp?.sessionId) ??
          readRealSessionId(session?.sessionId) ??
          'default';

        this.openHelpByClientId.delete(clientId);
        this.resolvedHelpClientIds.add(clientId);
        this.pendingHelpResolutionsByClientId.set(clientId, {
          helpId,
          clientId,
          sessionId,
          resolvedBy: 'teacher',
          resolvedAt: now,
        });

        const envelope = createEnvelope<HelpResolvedPayload>({
          type: 'help.resolved',
          correlationId: helpId,
          requestId: helpId,
          session: {
            clientId,
            sessionId,
            machineName: session?.machineName,
          },
          payload: {
            helpId,
            clientId,
            sessionId,
            resolvedBy: 'teacher',
            hasPendingHelp: false,
            helpResolved: true,
          },
        });
        lastMessageId = envelope.messageId;
        lastHelpId = helpId;
        if (this.sendEnvelopeToClient(clientId, envelope)) {
          sentCount += 1;
        } else {
          skippedTargets.push({ clientId, ...this.describeTargetFailure(clientId) });
        }
      }

      return {
        messageId: lastMessageId || generateMessageId('msg'),
        sentCount,
        ...(lastHelpId ? { helpId: lastHelpId } : {}),
        ...(skippedTargets.length > 0
          ? { skippedTargets, reason: skippedTargets.map((s) => s.reason).join(' | ') }
          : {}),
      };
    }

    const hasExplicitUiMode =
      input.type === 'display.sync' && isStudentAgentUiMode(input.payload.uiMode);
    const singleTargetSession =
      input.targetMachineIds?.length === 1
        ? this.registry.get(input.targetMachineIds[0])
        : undefined;
    const rawCampusId =
      typeof input.payload.campusId === 'string' && input.payload.campusId.trim()
        ? input.payload.campusId.trim()
        : undefined;
    const rawClassId =
      typeof input.payload.classId === 'string' && input.payload.classId.trim()
        ? input.payload.classId.trim()
        : undefined;
    const rawSessionId =
      typeof input.payload.sessionId === 'string' && input.payload.sessionId.trim()
        ? input.payload.sessionId.trim()
        : undefined;
    const effCampusId =
      singleTargetSession?.campusAssignedBy === 'teacher' && singleTargetSession.campusId
        ? singleTargetSession.campusId
        : resolveEffectiveCampusId(
            singleTargetSession?.campusId,
            this.activeSeatContext?.campusId ?? input.session?.campusId ?? rawCampusId
          ) ??
          resolveEffectiveCampusId(
            input.session?.campusId ?? rawCampusId,
            this.activeSeatContext?.campusId
          );
    const effClassId =
      singleTargetSession?.classId?.trim() ||
      this.activeSeatContext?.classId?.trim() ||
      input.session?.classId?.trim() ||
      rawClassId;
    const effSessionId = resolveEffectiveSessionId(
      singleTargetSession?.sessionId,
      this.activeSeatContext?.sessionId,
      input.session?.sessionId,
      rawSessionId
    );

    const payload: Record<string, unknown> =
      input.type === 'display.sync'
        ? normalizeDisplaySyncPayload(input.payload, singleTargetSession?.uiMode)
        : input.type === 'command.dispatch'
        ? normalizeCommandDispatchPayload(input.payload)
        : input.payload;
    if (input.type === 'display.sync') {
      const ds = payload as DisplaySyncPayload;
      if (effClassId) {
        this.activeSeatContext = {
          campusId: effCampusId,
          classId: effClassId,
          className: ds.className,
          sessionId: effSessionId,
        };
      }
    }
    const envelope = createEnvelope({
      type: input.type,
      correlationId: input.correlationId ?? input.requestId,
      requestId: input.requestId,
      session: {
        clientId: input.targetMachineIds?.length === 1 ? input.targetMachineIds[0] : '*',
        sessionId: effSessionId,
        campusId: effCampusId,
        classId: effClassId,
      },
      payload,
    });
    if (input.type === 'display.sync' && !hasExplicitUiMode) {
      this.preserveUiModeEnvelopes.add(envelope);
    }

    const rawInputTargets = input.targetMachineIds ?? [];
    const hasWildcardTarget = rawInputTargets.some(
      (t) => typeof t === 'string' && t.trim() === '*'
    );
    const missingClientTargets = rawInputTargets.filter(
      (t) => typeof t === 'string' && t.trim().toLowerCase() === '(missing-clientid)'
    );
    const rawTargets = rawInputTargets
      .map((t) => (typeof t === 'string' ? t.trim() : ''))
      .filter((t) => t.length > 0 && t !== '*' && t.toLowerCase() !== '(missing-clientid)');
    const isBackground = isBackgroundStreamCommand(input.type, payload);
    const isNonLanDemoTarget = (t: string) =>
      isSimulatedClientId(t) || (isSampleMachineId(t) && !this.registry.get(t));
    const simulatedIds = rawTargets.filter((t) => isNonLanDemoTarget(t));
    const explicitTargets = rawTargets.filter((t) => !isNonLanDemoTarget(t));
    const hadExplicitOnlyInvalidTargets =
      rawInputTargets.length > 0 && !hasWildcardTarget && rawTargets.length === 0;

    let resolvedClientIds = hadExplicitOnlyInvalidTargets
      ? []
      : explicitTargets.length > 0 || rawTargets.length === 0
      ? this.registry.resolveClientIdsByTargets(
          explicitTargets.length > 0 ? explicitTargets : undefined
        )
      : [];
    if (isBackground && rawTargets.length === 0 && !hadExplicitOnlyInvalidTargets) {
      resolvedClientIds = resolvedClientIds.filter(
        (cid) => this.registry.get(cid)?.status === 'online'
      );
    }

    const skippedTargets: Array<{ clientId: string; errorCode: string; reason: string }> = [];
    for (const simId of simulatedIds) {
      skippedTargets.push({
        clientId: simId,
        errorCode: isSampleMachineId(simId) ? 'SAMPLE_MACHINE_SKIPPED' : 'SIMULATED_CLIENT_SKIPPED',
        reason: isSampleMachineId(simId)
          ? `Bỏ qua máy mẫu chưa kết nối LAN (${simId}).`
          : `Bỏ qua máy giả lập (${simId}) khi phát lệnh ${input.type}.`,
      });
    }
    let sentCount = 0;

    const isCompatCaptureInput =
      (CAPTURE_COMPAT_COMMANDS as readonly string[]).includes(input.type) ||
      (input.type === 'command.dispatch' &&
        (payload.action === 'set_stream_quality' || payload.commandType === 'set_stream_quality'));

    const isSoloOrRemoteCapture =
      isCompatCaptureInput &&
      (payload.mode === 'remote_control' ||
        payload.paused === true ||
        payload.priority === 'focused');

    if (isCompatCaptureInput && !isSoloOrRemoteCapture) {
      const nextMode =
        payload.mode === '500ms' || payload.mode === '1000ms' || payload.mode === 'auto'
          ? payload.mode
          : this.activeCapturePolicy.mode;
      const nextInterval =
        typeof payload.effectiveIntervalMs === 'number' && payload.effectiveIntervalMs > 0
          ? payload.effectiveIntervalMs
          : nextMode === '500ms'
          ? 500
          : nextMode === '1000ms'
          ? 1000
          : this.activeCapturePolicy.effectiveIntervalMs;
      const nextQuality =
        payload.qualityHint === 'auto' ||
        payload.qualityHint === 'low' ||
        payload.qualityHint === 'medium' ||
        payload.qualityHint === 'high'
          ? payload.qualityHint
          : payload.quality === 'auto' ||
            payload.quality === 'low' ||
            payload.quality === 'medium' ||
            payload.quality === 'high'
          ? payload.quality
          : this.activeCapturePolicy.qualityHint;
      const nextFps =
        typeof payload.fps === 'number' && payload.fps > 0
          ? payload.fps
          : Math.max(0.5, Math.round((1000 / Math.max(200, nextInterval)) * 10) / 10);
      const nextMaxWidth =
        typeof payload.maxWidth === 'number' && payload.maxWidth > 0
          ? payload.maxWidth
          : this.activeCapturePolicy.maxWidth;
      this.activeCapturePolicy = {
        mode: nextMode,
        effectiveIntervalMs: nextInterval,
        qualityHint: nextQuality,
        fps: nextFps,
        maxWidth: nextMaxWidth,
      };
    }

    const buildEnvelopeForClient = (clientId: string): MessageEnvelope => {
      if (!isCompatCaptureInput) return envelope;
      const requestedCmd: CaptureCompatCommand =
        input.type === 'command.dispatch'
          ? 'set_stream_quality'
          : (input.type as CaptureCompatCommand);
      const compatCmd = this.registry.resolveCaptureCommand(clientId, requestedCmd);
      if (compatCmd === requestedCmd) return envelope;

      const clientSess = this.registry.get(clientId);
      const compatType: DownlinkMessageType =
        compatCmd === 'set_stream_quality' ? 'command.dispatch' : compatCmd;
      const compatPayload =
        compatCmd === 'set_stream_quality'
          ? {
              ...payload,
              command: 'machine_control_command',
              action: 'set_stream_quality',
              commandType: 'set_stream_quality',
              compatFrom: requestedCmd,
            }
          : {
              ...payload,
              compatFrom: requestedCmd,
            };
      return createEnvelope({
        type: compatType,
        correlationId: envelope.correlationId,
        requestId: envelope.requestId,
        session: {
          clientId,
          sessionId: resolveEffectiveSessionId(
            clientSess?.sessionId,
            this.activeSeatContext?.sessionId,
            effSessionId
          ),
          campusId:
            resolveEffectiveCampusId(
              clientSess?.campusId,
              this.activeSeatContext?.campusId ?? effCampusId
            ) ?? effCampusId,
          classId: clientSess?.classId ?? this.activeSeatContext?.classId ?? effClassId,
          machineName: clientSess?.machineName,
        },
        payload: compatPayload,
      });
    };

    if (hadExplicitOnlyInvalidTargets || missingClientTargets.length > 0) {
      skippedTargets.push({
        clientId: '(missing-clientId)',
        errorCode: 'MISSING_CLIENT_ID',
        reason: 'Thiếu clientId hợp lệ — đã chặn gửi ở tầng LAN-Bridge.',
      });
    }

    if (explicitTargets.length > 0 && resolvedClientIds.length === 0) {
      for (const rawId of explicitTargets) {
        const fail = this.describeTargetFailure(rawId);
        skippedTargets.push({ clientId: rawId, ...fail });
        if (!isBackground) {
          this.printLog('warn', 'sys', `Bỏ qua lệnh ${input.type}: ${fail.reason}`, {
            clientId: rawId,
            type: `tx_skipped:${fail.errorCode}`,
          });
        }
      }
    } else if (resolvedClientIds.length === 0) {
      if (!isBackground && simulatedIds.length === 0 && !hadExplicitOnlyInvalidTargets) {
        const reason = 'Chưa có máy con nào kết nối với LAN-Bridge.';
        skippedTargets.push({ clientId: '*', errorCode: 'NO_CONNECTED_CLIENTS', reason });
      }
    } else {
      let dedupedCount = 0;
      const isDiscreteRc = this.isDiscreteRemoteInput(input.type, payload);
      const nowDedupMs = isDiscreteRc ? Date.now() : 0;
      if (isDiscreteRc) {
        this.pruneRcDedupCache(nowDedupMs);
      }
      const readNonEmpty = (v: unknown): string | undefined =>
        typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;
      const rawCorrId =
        readNonEmpty(input.correlationId) ??
        readNonEmpty(input.requestId) ??
        readNonEmpty(payload.commandId) ??
        readNonEmpty(payload.correlationId) ??
        readNonEmpty(payload.requestId);
      const rawCommandId = readNonEmpty(payload.commandId) ?? rawCorrId;
      const rawEpoch =
        typeof payload.sessionEpoch === 'number' && Number.isFinite(payload.sessionEpoch)
          ? payload.sessionEpoch
          : undefined;
      const rawSeq =
        typeof payload.seq === 'number' && Number.isFinite(payload.seq) ? payload.seq : undefined;

      const isHoverPolicyEnvelope =
        isCompatCaptureInput &&
        !isSoloOrRemoteCapture &&
        (payload.hoverPreview === true ||
          payload.priority === 'hover' ||
          (typeof input.correlationId === 'string' &&
            input.correlationId.startsWith('stream_hover_')) ||
          (typeof input.requestId === 'string' && input.requestId.startsWith('stream_hover_')));

      for (const clientId of resolvedClientIds) {
        // Không để hover_boost / hover_restore chạy nền ghi đè phiên 1-1 đang mở trên /ws-viewer
        if (
          isHoverPolicyEnvelope &&
          this.viewerSocketsByClientId.has(this.normalizeClientKey(clientId))
        ) {
          continue;
        }
        const targetEnvelope = buildEnvelopeForClient(clientId);
        if (isDiscreteRc) {
          const idPart = rawCorrId
            ? `id:${rawCorrId}`
            : rawEpoch !== undefined && rawSeq !== undefined
            ? `es:${rawEpoch}:${rawSeq}`
            : undefined;
          const dedupKey = idPart
            ? `${clientId.trim().toLowerCase()}::${targetEnvelope.type}::${idPart}`
            : undefined;
          if (dedupKey) {
            const cached = this.rcCommandDedupCache.get(dedupKey);
            if (cached && cached.expiresAtMs > nowDedupMs) {
              dedupedCount += 1;
              console.log(
                `[TX] DEDUP_IGNORED ${targetEnvelope.type} clientId=${clientId}` +
                  (rawEpoch !== undefined ? ` epoch=${rawEpoch}` : '') +
                  (rawSeq !== undefined ? ` seq=${rawSeq}` : '') +
                  (rawCorrId ? ` corrId=${rawCorrId}` : '') +
                  ` ack=ignored reason=duplicate_within_${LanBridgeServer.RC_DEDUP_TTL_MS}ms`
              );
              const cachedAck = {
                ...cached.ack,
                deduped: true,
                status: 'ack_ok',
                ackStatus: 'ignored',
                reason: 'ignored (duplicate within TTL)',
                timestamp: new Date(nowDedupMs).toISOString(),
              };
              const targetSess = this.registry.get(clientId);
              this.broadcastSseEvent('uplink', {
                type: 'command.ack',
                clientId,
                machineName: targetSess?.machineName ?? clientId,
                ...(rawCorrId ? { correlationId: rawCorrId } : {}),
                ...(rawCommandId ? { requestId: rawCommandId } : {}),
                envelope: {
                  type: 'command.ack',
                  messageId: generateMessageId('ack_dedup'),
                  ...(rawCorrId ? { correlationId: rawCorrId } : {}),
                  ...(rawCommandId ? { requestId: rawCommandId } : {}),
                  timestamp: new Date(nowDedupMs).toISOString(),
                  session: {
                    clientId,
                    sessionId: targetSess?.sessionId ?? effSessionId,
                    campusId: targetSess?.campusId ?? effCampusId,
                    classId: targetSess?.classId ?? effClassId,
                    machineName: targetSess?.machineName,
                  },
                  payload: cachedAck,
                },
              });
              continue;
            }
          }

          if (this.sendEnvelopeToClient(clientId, targetEnvelope)) {
            sentCount += 1;
            if (dedupKey) {
              this.rcCommandDedupCache.set(dedupKey, {
                expiresAtMs: nowDedupMs + LanBridgeServer.RC_DEDUP_TTL_MS,
                messageId: targetEnvelope.messageId,
                clientId,
                correlationId: rawCorrId,
                commandId: rawCommandId,
                ack: {
                  clientId,
                  ...(rawCorrId ? { correlationId: rawCorrId } : {}),
                  ...(rawCommandId ? { commandId: rawCommandId, requestId: rawCommandId } : {}),
                  type: targetEnvelope.type,
                  action: payload.action,
                  status: 'ack_ok',
                },
              });
            }
          } else {
            const fail = this.describeTargetFailure(clientId);
            skippedTargets.push({ clientId, ...fail });
            if (!isBackground) {
              this.printLog('warn', 'sys', `Không gửi được ${input.type}: ${fail.reason}`, {
                clientId,
                type: `tx_skipped:${fail.errorCode}`,
              });
            }
          }
          continue;
        }

        if (this.sendEnvelopeToClient(clientId, targetEnvelope)) {
          sentCount += 1;
        } else {
          const fail = this.describeTargetFailure(clientId);
          skippedTargets.push({ clientId, ...fail });
          if (!isBackground) {
            this.printLog('warn', 'sys', `Không gửi được ${input.type}: ${fail.reason}`, {
              clientId,
              type: `tx_skipped:${fail.errorCode}`,
            });
          }
        }
      }
      if (dedupedCount > 0 && sentCount === 0 && skippedTargets.length === 0) {
        return {
          messageId: envelope.messageId,
          sentCount: 0,
          deduped: true,
          dedupedCount,
          ackStatus: 'ignored',
        };
      }
      // Báo thêm những explicitTargets không khớp với phiên đăng ký nào
      if (explicitTargets.length > 0 && resolvedClientIds.length < explicitTargets.length) {
        for (const rawId of explicitTargets) {
          const lower = rawId.toLowerCase();
          const matched = resolvedClientIds.some((cid) => {
            if (cid === rawId || cid.toLowerCase() === lower) return true;
            const s = this.registry.get(cid);
            return Boolean(
              s &&
                (s.machineName.toLowerCase() === lower ||
                  s.previousMachineNames.some((n) => n.toLowerCase() === lower))
            );
          });
          if (!matched) {
            const fail = this.describeTargetFailure(rawId);
            skippedTargets.push({ clientId: rawId, ...fail });
          }
        }
      }
    }

    if (isBackground && skippedTargets.length > 0) {
      this.printLog(
        'info',
        'sys',
        `Lệnh nền ${input.type}: đã gửi ${sentCount} máy LAN, bỏ qua ${skippedTargets.length} máy chưa đăng ký/mô phỏng.`,
        { type: `bg_summary:${input.type}` }
      );
    }

    const summaryReason =
      isBackground && skippedTargets.length > 0
        ? `Bỏ qua ${skippedTargets.length} máy chưa đăng ký LAN / giả lập cho lệnh nền ${input.type}.`
        : skippedTargets.map((s) => s.reason).join(' | ');

    return {
      messageId: envelope.messageId,
      sentCount,
      ...(skippedTargets.length > 0
        ? {
            skippedTargets,
            skippedCount: skippedTargets.length,
            background: isBackground,
            reason: summaryReason,
          }
        : {}),
    };
  }

  sendToTargets(envelope: MessageEnvelope, targetMachineIds?: string[]): number {
    if (envelope.type === 'help.resolved') {
      return this.dispatchDownlink({
        type: 'help.resolved',
        payload: envelope.payload,
        targetMachineIds,
        correlationId: envelope.correlationId,
        requestId: envelope.requestId,
        session: {
          sessionId: envelope.session.sessionId,
          campusId: envelope.session.campusId,
          classId: envelope.session.classId,
        },
      }).sentCount;
    }
    const rawList = targetMachineIds ?? [];
    const hasWildcard = rawList.some((t) => typeof t === 'string' && t.trim() === '*');
    const cleanTargets = rawList
      .map((t) => (typeof t === 'string' ? t.trim() : ''))
      .filter((t) => t.length > 0 && t !== '*' && t.toLowerCase() !== '(missing-clientid)');
    if (rawList.length > 0 && !hasWildcard && cleanTargets.length === 0) {
      return 0;
    }
    const targetIds = this.registry.resolveClientIdsByTargets(
      cleanTargets.length > 0 ? cleanTargets : undefined
    );
    let sentCount = 0;
    for (const clientId of targetIds) {
      if (this.sendEnvelopeToClient(clientId, envelope)) {
        sentCount += 1;
      }
    }
    return sentCount;
  }

  sendDisplaySync(payload: DisplaySyncPayload, targetMachineIds?: string[]): number {
    const normalized = normalizeDisplaySyncPayload(payload);
    const env = createEnvelope({
      type: 'display.sync',
      session: { clientId: '*' },
      payload: normalized,
    });
    return this.sendToTargets(env, targetMachineIds);
  }

  recallHiddenClients(
    targetUiMode: StudentAgentUiMode = 'top_bar',
    noticeText = ''
  ): { sentCount: number; recalledClientIds: string[] } {
    const mode: StudentAgentUiMode = targetUiMode === 'hidden' ? 'top_bar' : targetUiMode;
    const hiddenIds = this.registry.getHiddenClientIds(true);
    if (hiddenIds.length === 0) {
      return { sentCount: 0, recalledClientIds: [] };
    }
    const sentCount = this.sendDisplaySync(
      {
        uiMode: mode,
        lockState: 'unlocked',
        noticeText,
        unreadFilesCount: 0,
      },
      hiddenIds
    );
    return { sentCount, recalledClientIds: hiddenIds };
  }

  getStatusSnapshot(): LanBridgeStatusSnapshot {
    const sessions = this.registry.getAll();
    const hiddenCount = sessions.filter((s) => s.uiMode === 'hidden' && s.status === 'online').length;
    return {
      endpoint: this.getEndpointUrl(),
      host: this.host,
      port: this.port,
      wsPath: this.wsPath,
      legacyWsPaths: Array.from(this.legacyWsPaths),
      running: this.running,
      heartbeatIntervalMs: this.registry.heartbeatIntervalMs,
      offlineTimeoutMs: this.registry.offlineTimeoutMs,
      onlineCount: this.registry.getOnlineCount(),
      hiddenCount,
      totalSessions: sessions.length,
      beacon: this.getBeaconStatus(),
      firewall: this.firewallStatus,
      counters: this.monitor.getCounters(),
      sessions,
      recentAlerts: [...this.recentAlerts],
      latestFrames: Array.from(this.latestScreenFrameByClientId.values()),
      frameDiagnostics: Object.fromEntries(this.frameStatsByClientId.entries()),
    };
  }

  private async handleHttpRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    applyLocalCorsHeaders(req, res);
    const method = (req.method ?? 'GET').toUpperCase();

    if (method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    let pathname = '/';
    let limit = 100;

    try {
      const parsedUrl = new URL(req.url ?? '/', 'http://localhost');
      pathname = parsedUrl.pathname;
      const limitParam = Number(parsedUrl.searchParams.get('limit'));
      if (Number.isFinite(limitParam) && limitParam > 0) {
        limit = Math.min(250, Math.floor(limitParam));
      }
    } catch {
      sendJson(res, 400, { ok: false, error: 'INVALID_URL' });
      return;
    }

    if (method === 'GET' && pathname === '/health') {
      const counters = this.monitor.getCounters();
      sendJson(res, 200, {
        ok: true,
        running: this.running,
        onlineCount: this.registry.getOnlineCount(),
        hiddenCount: this.registry.getHiddenClientIds(true).length,
        beaconActive: Boolean(this.beacon?.getStatus().active),
        beaconHost: this.beacon?.getStatus().host ?? null,
        packetsIn: counters.packetsIn,
        packetsOut: counters.packetsOut,
      });
      return;
    }

    if (!this.isAuthorized(req)) {
      sendJson(res, 401, { ok: false, error: 'UNAUTHORIZED' });
      return;
    }

    if (method === 'GET' && pathname === '/api/lan-bridge/status') {
      sendJson(res, 200, this.getStatusSnapshot());
      return;
    }

    if (method === 'GET' && pathname === '/api/lan-bridge/events') {
      this.attachSseStream(req, res);
      return;
    }

    if (method === 'GET' && pathname === '/api/lan-bridge/frame') {
      let targetCid = '';
      try {
        const parsedUrl = new URL(req.url ?? '/', 'http://localhost');
        targetCid = (parsedUrl.searchParams.get('clientId') ?? '').trim();
      } catch {
        targetCid = '';
      }
      if (!targetCid) {
        sendJson(res, 400, { ok: false, error: 'MISSING_CLIENT_ID' });
        return;
      }
      const binFrame = this.resolveLatestBinaryFrame(targetCid);
      if (!binFrame) {
        res.writeHead(204, { 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
      res.writeHead(200, {
        'Content-Type': binFrame.mimeType,
        'Content-Length': String(binFrame.buffer.length),
        'Cache-Control': 'no-store',
        'X-Frame-Client-Id': binFrame.clientId,
        'X-Frame-Seq': String(binFrame.seq),
        ...(binFrame.width ? { 'X-Frame-Width': String(binFrame.width) } : {}),
        ...(binFrame.height ? { 'X-Frame-Height': String(binFrame.height) } : {}),
        'X-Frame-Timestamp': binFrame.lastFrameAt,
      });
      res.end(binFrame.buffer);
      return;
    }

    if (method === 'GET' && pathname === '/api/lan-bridge/logs') {
      sendJson(res, 200, {
        counters: this.monitor.getCounters(),
        logs: this.monitor.getLogs(limit),
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/lan-bridge/ui-mode') {
      try {
        const body = await readHttpJsonBody(req);
        if (!isPlainObject(body)) {
          sendJson(res, 400, { ok: false, error: 'BODY_MUST_BE_OBJECT' });
          return;
        }
        if (!isStudentAgentUiMode(body.uiMode)) {
          sendJson(res, 400, {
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
        const sentCount = this.sendDisplaySync(payload, targets);
        sendJson(res, 200, { ok: true, uiMode: payload.uiMode, sentCount });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'BAD_REQUEST';
        sendJson(res, code === 'BODY_TOO_LARGE' ? 413 : 400, { ok: false, error: code });
      }
      return;
    }

    if (method === 'POST' && pathname === '/api/lan-bridge/recall-hidden') {
      try {
        const body = await readHttpJsonBody(req);
        const obj = isPlainObject(body) ? body : {};
        const requestedMode = isStudentAgentUiMode(obj.uiMode) ? obj.uiMode : 'top_bar';
        const noticeText = typeof obj.noticeText === 'string' ? obj.noticeText : '';
        const result = this.recallHiddenClients(requestedMode, noticeText);
        sendJson(res, 200, { ok: true, uiMode: requestedMode === 'hidden' ? 'top_bar' : requestedMode, ...result });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'BAD_REQUEST';
        sendJson(res, code === 'BODY_TOO_LARGE' ? 413 : 400, { ok: false, error: code });
      }
      return;
    }

    if (method === 'POST' && pathname === '/api/lan-bridge/beacon-config') {
      try {
        const body = await readHttpJsonBody(req);
        if (!isPlainObject(body)) {
          sendJson(res, 400, { ok: false, error: 'BODY_MUST_BE_OBJECT' });
          return;
        }
        const beacon = this.updateBeaconConfig({
          serverName: typeof body.serverName === 'string' ? body.serverName : undefined,
          roomName: typeof body.roomName === 'string' ? body.roomName : undefined,
          roomCode: typeof body.roomCode === 'string' ? body.roomCode : undefined,
        });
        sendJson(res, 200, { ok: true, beacon });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'BAD_REQUEST';
        sendJson(res, code === 'BODY_TOO_LARGE' ? 413 : 400, { ok: false, error: code });
      }
      return;
    }

    if (method === 'POST' && pathname === '/api/lan-bridge/active-context') {
      try {
        const body = await readHttpJsonBody(req);
        if (!isPlainObject(body)) {
          sendJson(res, 400, { ok: false, error: 'BODY_MUST_BE_OBJECT' });
          return;
        }
        this.setActiveContext({
          campusId: typeof body.campusId === 'string' ? body.campusId : undefined,
          classId: typeof body.classId === 'string' ? body.classId : undefined,
          className: typeof body.className === 'string' ? body.className : undefined,
          sessionId: typeof body.sessionId === 'string' ? body.sessionId : undefined,
        });
        sendJson(res, 200, { ok: true });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'BAD_REQUEST';
        sendJson(res, code === 'BODY_TOO_LARGE' ? 413 : 400, { ok: false, error: code });
      }
      return;
    }

    if (method === 'POST' && pathname === '/api/lan-bridge/session-campus') {
      try {
        const body = await readHttpJsonBody(req);
        if (!isPlainObject(body) || typeof body.clientId !== 'string' || typeof body.campusId !== 'string') {
          sendJson(res, 400, { ok: false, error: 'INVALID_CLIENT_OR_CAMPUS' });
          return;
        }
        const updated = this.reassignClientCampus(
          body.clientId,
          body.campusId,
          typeof body.classId === 'string' ? body.classId : undefined
        );
        sendJson(res, 200, { ok: true, updated: Boolean(updated), session: updated });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'BAD_REQUEST';
        sendJson(res, code === 'BODY_TOO_LARGE' ? 413 : 400, { ok: false, error: code });
      }
      return;
    }

    if (method === 'POST' && pathname === '/api/lan-bridge/send') {
      try {
        const body = await readHttpJsonBody(req);
        if (!isPlainObject(body)) {
          sendJson(res, 400, { ok: false, error: 'BODY_MUST_BE_OBJECT' });
          return;
        }
        const type = typeof body.type === 'string' ? body.type.trim() : '';
        if (!isDownlinkMessageType(type as DownlinkMessageType) || type === 'heartbeat.ack') {
          sendJson(res, 400, {
            ok: false,
            error: 'UNSUPPORTED_DOWNLINK_TYPE',
            message: `Chỉ chấp nhận các type chiều xuống: display.sync, seat.self_selection_requested, seat.self_selection_closed, game.force_stop, game.leaderboard_final, command.dispatch, help.resolved, capture.config, screen.stream_policy, monitor.stream_quality, remote.input, input.mouse, input.keyboard, remote.stop, screen.broadcast_client.`,
          });
          return;
        }
        const rawPayload = isPlainObject(body.payload) ? body.payload : {};
        const targets = Array.isArray(body.targetMachineIds)
          ? body.targetMachineIds.filter((v): v is string => typeof v === 'string')
          : undefined;
        const sessionObj = isPlainObject(body.session) ? body.session : {};
        const result = this.dispatchDownlink({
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
        sendJson(res, 200, { ok: true, ...result });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'BAD_REQUEST';
        sendJson(res, code === 'BODY_TOO_LARGE' ? 413 : 400, { ok: false, error: code });
      }
      return;
    }

    sendJson(res, 404, { ok: false, error: 'NOT_FOUND' });
  }
}

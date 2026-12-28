export const MESSAGE_PROTOCOL_VERSION = '1.0' as const;

export const UPLINK_MESSAGE_TYPES = [
  'client.register',
  'client.heartbeat',
  'client.ui_prefs_updated',
  'agent.hide_requested',
  'seat.self_selection_confirmed',
  'help.requested',
  'game.progress_updated',
  'activity.score_submitted',
  'command.ack',
  'agent.runtime_error',
  'screen.frame',
  'cursor.state',
] as const;

export type UplinkMessageType = (typeof UPLINK_MESSAGE_TYPES)[number];

export const DOWNLINK_MESSAGE_TYPES = [
  'display.sync',
  'seat.self_selection_requested',
  'seat.self_selection_closed',
  'game.force_stop',
  'game.leaderboard_final',
  'command.dispatch',
  'help.resolved',
  'heartbeat.ack',
  'screen.stream_policy',
  'monitor.stream_quality',
  'capture.config',
  'remote.input',
  'input.mouse',
  'input.keyboard',
  'remote.stop',
  'screen.broadcast_client',
] as const;

export type DownlinkMessageType = (typeof DOWNLINK_MESSAGE_TYPES)[number];

export const CAPTURE_COMPAT_COMMANDS = [
  'capture.config',
  'screen.stream_policy',
  'monitor.stream_quality',
  'set_stream_quality',
] as const;

export type CaptureCompatCommand = (typeof CAPTURE_COMPAT_COMMANDS)[number];

export type LanMessageType = UplinkMessageType | DownlinkMessageType;

export interface LanSessionRef {
  clientId: string;
  sessionId?: string;
  campusId?: string;
  classId?: string;
  machineName?: string;
  seatId?: string;
  studentId?: string;
}

export interface LanMessageSource {
  role: 'server' | 'student-agent' | 'agent' | 'bridge';
  id: string;
  machineName?: string;
  ip?: string;
  version?: string;
}

/**
 * Chuẩn gói tin JSON UTF-8 trao đổi hai chiều giữa Máy chủ Node.js và
 * phần mềm máy con C# `RoomManager.StudentAgent`.
 */
export interface MessageEnvelope<TPayload extends Record<string, unknown> = Record<string, unknown>> {
  messageId: string;
  type: LanMessageType | (string & {});
  timestamp: string;
  session: LanSessionRef;
  source: LanMessageSource;
  correlationId?: string;
  requestId?: string;
  payload: TPayload;
}

export const STUDENT_AGENT_UI_MODES = ['top_bar', 'corner_widget', 'hidden'] as const;

export type StudentAgentUiMode = (typeof STUDENT_AGENT_UI_MODES)[number];

export interface ClientUiPrefs extends Record<string, unknown> {
  uiMode?: StudentAgentUiMode;
  cornerPosition?: 'top_left' | 'top_right' | 'bottom_left' | 'bottom_right';
  minimized?: boolean;
  opacity?: number;
  updatedAt?: string;
}

export interface DisplaySyncPayload extends Record<string, unknown> {
  uiMode: StudentAgentUiMode;
  lockState: string;
  noticeText: string;
  unreadFilesCount: number;
  hasPendingHelp?: boolean;
  helpResolved?: boolean;
  className?: string;
  machineName?: string;
  studentName?: string;
  studentNames?: string[];
}

export interface CommandAckErrorPayload extends Record<string, unknown> {
  commandId?: string;
  commandType?: string;
  status: 'ok' | 'success' | 'error' | 'failed' | 'timeout';
  errorCode?: string;
  reason?: string;
  suggestedFix?: string;
  detail?: string;
}

export interface RuntimeErrorPayload extends Record<string, unknown> {
  errorCode?: string;
  reason?: string;
  message?: string;
  stack?: string;
  suggestedFix?: string;
  severity?: 'warning' | 'error' | 'critical';
}

export interface HelpRequestedPayload extends Record<string, unknown> {
  helpId?: string;
  requestId?: string;
  reason?: string;
  message?: string;
  studentId?: string;
  studentName?: string;
  seatId?: string;
  urgency?: 'normal' | 'high';
}

export interface HelpResolvedPayload extends Record<string, unknown> {
  helpId: string;
  clientId: string;
  sessionId: string;
  resolvedBy: 'teacher' | (string & {});
  hasPendingHelp: false;
  helpResolved: true;
}

/** Frame ảnh thu nhỏ/màn hình mới nhất theo từng clientId (chỉ giữ trong RAM, không ghi SQLite/disk) */
export interface ScreenFramePayload extends Record<string, unknown> {
  clientId?: string;
  imageBase64?: string;
  imageData?: string;
  dataUrl?: string;
  mimeType?: 'image/jpeg' | 'image/webp' | 'image/png' | string;
  width?: number;
  height?: number;
  activeApp?: string;
  windowTitle?: string;
  openApps?: string[];
  runningProcesses?: string[];
  cpuPct?: number;
  ramPct?: number;
  capturedAt?: string;
  seq?: number;
}

const IMAGE_PLACEHOLDER_RE =
  /^\[(?:base64|binary|redacted|omitted)\b[^\]]*\]$|^<(?:redacted|base64|binary)>$/i;
const BASE64_BODY_RE = /^[A-Za-z0-9+/=_-]+$/;
const DATA_BASE64_PREFIX_RE = /^data:([^;,]+)?(?:;[^,]*)*;base64,/i;

export function isImagePlaceholder(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (IMAGE_PLACEHOLDER_RE.test(trimmed)) return true;
  if (trimmed.toLowerCase().startsWith('[base64 ') && trimmed.endsWith(']')) return true;
  if (trimmed.toLowerCase().startsWith('[binary ') && trimmed.endsWith(']')) return true;
  return false;
}

function canonicalizeImageMime(rawMime?: unknown): string {
  const cleaned = typeof rawMime === 'string' ? rawMime.trim().toLowerCase() : '';
  if (cleaned === 'jpg' || cleaned === 'jpeg' || cleaned === 'image/jpg') {
    return 'image/jpeg';
  }
  if (cleaned === 'png') return 'image/png';
  if (cleaned === 'webp') return 'image/webp';
  if (cleaned === 'gif') return 'image/gif';
  if (cleaned === 'bmp') return 'image/bmp';
  if (cleaned.startsWith('image/')) return cleaned;
  return 'image/jpeg';
}

export function sniffImageMimeFromBase64(b64: string): string | undefined {
  if (b64.startsWith('/9j/')) return 'image/jpeg';
  if (b64.startsWith('iVBORw0KGgo')) return 'image/png';
  if (b64.startsWith('R0lGOD')) return 'image/gif';
  if (b64.startsWith('UklGR')) return 'image/webp';
  if (b64.startsWith('Qk')) return 'image/bmp';
  return undefined;
}

export function isImageUrlString(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('blob:')
  ) {
    return true;
  }
  // TUYỆT ĐỐI KHÔNG coi chuỗi JPEG base64 (/9j/...) hoặc base64 bắt đầu bằng '/' là đường dẫn URL tương đối!
  if (trimmed.startsWith('/')) {
    if (
      trimmed.startsWith('/9j/') ||
      trimmed.startsWith('//') ||
      trimmed.length > 1024 ||
      trimmed.includes('==') ||
      /\s/.test(trimmed)
    ) {
      return false;
    }
    return (
      /^\/[A-Za-z0-9._\-/]+(?:\?[A-Za-z0-9._\-=&%]+)?$/.test(trimmed) &&
      (trimmed.startsWith('/api/') ||
        trimmed.startsWith('/frames/') ||
        trimmed.startsWith('/assets/') ||
        trimmed.startsWith('/static/') ||
        /\.(?:jpe?g|png|webp|gif|bmp|svg)(?:\?|$)/i.test(trimmed))
    );
  }
  return false;
}

export function inspectBase64Payload(raw: unknown): {
  rawLen: number;
  cleanLen: number;
  endsWith20Chars: string;
  hasWhitespace: boolean;
  isValidBase64Chars: boolean;
  isTruncated: boolean;
  mod4: number;
} {
  if (typeof raw !== 'string') {
    return {
      rawLen: 0,
      cleanLen: 0,
      endsWith20Chars: '',
      hasWhitespace: false,
      isValidBase64Chars: false,
      isTruncated: false,
      mod4: 0,
    };
  }
  let body = raw.trim();
  const match = body.match(DATA_BASE64_PREFIX_RE);
  if (match) {
    body = body.slice(match[0].length);
  }
  const hasWhitespace = /[\r\n\t\s]/.test(body);
  const clean = body.replace(/[\r\n\t\s]+/g, '');
  const noPad = clean.replace(/=+$/, '');
  const isTruncated = clean.includes('...') || noPad.length % 4 === 1;
  const isValidBase64Chars = clean.length >= 32 && BASE64_BODY_RE.test(clean);
  return {
    rawLen: body.length,
    cleanLen: clean.length,
    endsWith20Chars: clean.slice(-20),
    hasWhitespace,
    isValidBase64Chars,
    isTruncated,
    mod4: noPad.length % 4,
  };
}

function normalizeAndValidateBase64Body(rawBody: string): string | undefined {
  let compact = rawBody.replace(/[\r\n\t\s]+/g, '');
  if (compact.includes('...')) return undefined;
  if (compact.length < 32 || !BASE64_BODY_RE.test(compact)) return undefined;
  compact = compact.replace(/-/g, '+').replace(/_/g, '/');
  // Loại bỏ padding lạc giữa chuỗi nếu có trước khi kiểm tra padding chuẩn
  const firstPad = compact.indexOf('=');
  if (firstPad >= 0) {
    const afterPad = compact.slice(firstPad);
    if (!/^=+$/.test(afterPad) || afterPad.length > 2) return undefined;
    compact = compact.slice(0, firstPad);
  }
  const mod = compact.length % 4;
  if (mod === 1) return undefined;
  if (mod === 2) compact += '==';
  else if (mod === 3) compact += '=';
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(compact)) return undefined;
  return compact;
}

export function describeImageSource(src: unknown): {
  typeofImageSrc: string;
  startsWithData: boolean;
  length: number;
  first30Chars: string;
} {
  if (typeof src !== 'string') {
    return {
      typeofImageSrc: typeof src,
      startsWithData: false,
      length: 0,
      first30Chars: '',
    };
  }
  return {
    typeofImageSrc: 'string',
    startsWithData: src.startsWith('data:'),
    length: src.length,
    first30Chars: src.slice(0, 30),
  };
}

export function normalizeBase64ImageSrc(
  rawImage?: unknown,
  mimeType?: unknown
): string | undefined {
  if (typeof rawImage !== 'string') return undefined;
  let trimmed = rawImage.trim();
  // Gỡ dấu ngoặc kép thừa nếu máy con vô tình JSON-stringify chuỗi base64 hai lần
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  if (!trimmed || isImagePlaceholder(trimmed)) return undefined;
  if (isImageUrlString(trimmed)) {
    return trimmed;
  }

  // Gỡ mọi tiền tố `data:...;base64,` (kể cả khi bị lặp double-prefix)
  let headerMime: string | undefined;
  let working = trimmed;
  let strippedPrefixCount = 0;
  while (strippedPrefixCount < 3) {
    const match = working.match(DATA_BASE64_PREFIX_RE);
    if (!match) break;
    if (!headerMime && match[1]) headerMime = match[1];
    working = working.slice(match[0].length).trim();
    strippedPrefixCount += 1;
  }

  if (strippedPrefixCount > 0) {
    if (!working || isImagePlaceholder(working)) return undefined;
    const validBody = normalizeAndValidateBase64Body(working);
    if (!validBody) return undefined;
    const sniffedMime = sniffImageMimeFromBase64(validBody);
    const resolvedMime = sniffedMime ?? canonicalizeImageMime(headerMime ?? mimeType);
    return `data:${resolvedMime};base64,${validBody}`;
  }

  if (trimmed.startsWith('data:')) {
    const commaIdx = trimmed.indexOf(',');
    if (commaIdx < 0) return undefined;
    const header = trimmed.slice(0, commaIdx).toLowerCase();
    const body = trimmed.slice(commaIdx + 1).trim();
    if (!body || isImagePlaceholder(body)) return undefined;
    if (header.includes('image/svg+xml')) return trimmed;
    const validBody = normalizeAndValidateBase64Body(body);
    if (validBody) {
      const sniffedMime = sniffImageMimeFromBase64(validBody);
      const headerPart = header.slice(5).split(';')[0];
      const resolvedMime = sniffedMime ?? canonicalizeImageMime(headerPart || mimeType);
      return `data:${resolvedMime};base64,${validBody}`;
    }
    return undefined;
  }

  const validBody = normalizeAndValidateBase64Body(working);
  if (!validBody) return undefined;
  const sniffedMime = sniffImageMimeFromBase64(validBody);
  const resolvedMime = sniffedMime ?? canonicalizeImageMime(mimeType);
  return `data:${resolvedMime};base64,${validBody}`;
}

/** Chính sách nhịp & chất lượng stream gửi từ máy chủ xuống máy con */
export interface ScreenStreamPolicyPayload extends Record<string, unknown> {
  quality: 'auto' | 'low' | 'medium' | 'high';
  fps: number;
  maxWidth: number;
  paused?: boolean;
  priority?: 'background' | 'focused';
}

export type CaptureIntervalMode = '500ms' | '1000ms' | 'auto';
export type RemoteQualityPreset = 'auto' | 'sd' | 'hd' | 'fhd';

/** Cấu hình chu kỳ gửi ảnh màn hình theo 3 chế độ (0.5s / 1s / auto) hoặc chế độ thumbnail/remote_control */
export interface CaptureConfigPayload extends Record<string, unknown> {
  mode: CaptureIntervalMode | 'thumbnail' | 'remote_control';
  effectiveIntervalMs: number;
  qualityHint: 'auto' | 'low' | 'medium' | 'high';
  quality?: 'auto' | 'low' | 'medium' | 'high' | number;
  qualityPreset?: RemoteQualityPreset;
  targetClientIds: string[];
  scope: 'selected' | 'all';
  paused?: boolean;
  fps?: number;
  maxWidth?: number;
  priority?: 'background' | 'focused';
  hoverPreview?: boolean;
  reason?: string;
  latencyMs?: number;
  routeType?: 'LAN' | 'Wi-Fi' | 'Routed';
  ackDropRate?: number;
  visibleCount?: number;
  campusId?: string;
  classId?: string;
  sessionId?: string;
  requestId?: string;
  correlationId?: string;
}

/** Tính CSS aspect-ratio an toàn theo kích thước thực của frame (fallback 16 / 9) */
export function computeFrameAspectRatio(
  width?: number,
  height?: number,
  fallback: string = '16 / 9'
): string {
  if (
    typeof width === 'number' &&
    typeof height === 'number' &&
    Number.isFinite(width) &&
    Number.isFinite(height) &&
    width >= 16 &&
    height >= 16
  ) {
    const ratio = width / height;
    if (ratio >= 0.5 && ratio <= 3.0) {
      return `${Math.round(width)} / ${Math.round(height)}`;
    }
  }
  return fallback;
}

/** Gói điều khiển chuột/bàn phím chuẩn hóa tọa độ 0..1 trên luồng riêng remote.input */
export interface RemoteInputPayload extends Record<string, unknown> {
  clientId?: string;
  seq?: number;
  timestamp?: number;
  inputType:
    | 'mouse_move'
    | 'mouse_down'
    | 'mouse_up'
    | 'mouse_click'
    | 'mouse_dblclick'
    | 'mouse_wheel'
    | 'key_down'
    | 'key_up';
  /** Tọa độ chuẩn hóa [0..1] trên khung hình remote */
  x?: number;
  y?: number;
  /** Tọa độ pixel gốc theo kích thước ảnh/màn hình máy con */
  nativeX?: number;
  nativeY?: number;
  sourceWidth?: number;
  sourceHeight?: number;
  button?: 'left' | 'right' | 'middle';
  deltaY?: number;
  key?: string;
  code?: string;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  sentAt?: string;
}

export interface LanAlertEvent {
  alertId: string;
  severity: 'warning' | 'error' | 'critical';
  alertType: 'help.requested' | 'command.ack.error' | 'agent.runtime_error' | 'client.offline';
  clientId: string;
  machineName: string;
  ipAddress: string;
  title: string;
  message: string;
  errorCode?: string;
  reason?: string;
  suggestedFix?: string;
  correlationId?: string;
  timestamp: string;
  rawPayload: Record<string, unknown>;
}

export type LanDebugDirection = 'TX' | 'RX';
export type LanDebugAckStatus = 'pending' | 'ack_ok' | 'ack_error' | 'none';

export interface LanDebugPacketEntry {
  id: string;
  timestamp: string;
  direction: LanDebugDirection;
  clientId: string;
  machineName?: string;
  type: string;
  messageId: string;
  requestId?: string;
  correlationId?: string;
  ackStatus: LanDebugAckStatus;
  ackDetail?: string;
  payload: Record<string, unknown>;
  envelope: MessageEnvelope;
}

const UPLINK_SET: ReadonlySet<string> = new Set(UPLINK_MESSAGE_TYPES);
const DOWNLINK_SET: ReadonlySet<string> = new Set(DOWNLINK_MESSAGE_TYPES);

export function isUplinkMessageType(value: string): value is UplinkMessageType {
  return UPLINK_SET.has(value);
}

export function isDownlinkMessageType(value: string): value is DownlinkMessageType {
  return DOWNLINK_SET.has(value);
}

export function isSimulatedClientId(clientId?: string): boolean {
  if (!clientId) return false;
  const lower = clientId.trim().toLowerCase();
  return lower.startsWith('sim-client-') || lower.startsWith('sim_');
}

export function isSampleMachineId(machineId?: string): boolean {
  if (!machineId) return false;
  const lower = machineId.trim().toLowerCase();
  return lower.startsWith('sample_pc_') || lower.startsWith('sample-pc-');
}

export function isPlaceholderCampusId(
  campusId?: string,
  activeCampusId?: string
): boolean {
  const lower = (campusId ?? '').trim().toLowerCase();
  if (!lower) return true;
  if (
    lower === 'default' ||
    lower === 'default-campus' ||
    lower === 'campus-default' ||
    lower === 'unassigned'
  ) {
    return true;
  }
  if (lower === 'campus_default') {
    const activeLower = (activeCampusId ?? '').trim().toLowerCase();
    return Boolean(activeLower && activeLower !== 'campus_default');
  }
  return false;
}

export function resolveEffectiveCampusId(
  incomingCampusId?: string,
  defaultCampusId?: string
): string | undefined {
  const inc = incomingCampusId?.trim();
  const def = defaultCampusId?.trim();
  if (inc && !isPlaceholderCampusId(inc, def)) {
    return inc;
  }
  if (def) return def;
  return inc && !isPlaceholderCampusId(inc) ? inc : undefined;
}

const INVALID_SEAT_TARGET_TOKENS = new Set([
  'mouseover',
  'mouseenter',
  'mouseleave',
  'mouseout',
  'pointerover',
  'pointerenter',
  'pointerleave',
  'hover',
  'undefined',
  'null',
  '(missing-clientid)',
]);

export function isInvalidSeatTargetToken(value?: unknown): boolean {
  if (typeof value !== 'string') return true;
  const lower = value.trim().toLowerCase();
  if (!lower) return true;
  return INVALID_SEAT_TARGET_TOKENS.has(lower);
}

export function sanitizeSeatTargetToken(value?: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed || INVALID_SEAT_TARGET_TOKENS.has(trimmed.toLowerCase())) {
    return '';
  }
  return trimmed;
}

export function isSameEffectiveCampus(
  campusA?: string,
  campusB?: string,
  activeCampusId?: string
): boolean {
  const ref = (activeCampusId ?? campusB ?? campusA ?? '').trim();
  const normA = resolveEffectiveCampusId(campusA, ref) ?? '';
  const normB = resolveEffectiveCampusId(campusB, ref) ?? '';
  if (!normA || !normB) return true;
  return normA.toLowerCase() === normB.toLowerCase();
}

export function isBackgroundStreamCommand(
  type: string,
  payload?: Record<string, unknown>
): boolean {
  if (
    type === 'capture.config' ||
    type === 'screen.stream_policy' ||
    type === 'monitor.stream_quality'
  ) {
    return true;
  }
  if (type === 'command.dispatch' && payload) {
    const act =
      typeof payload.action === 'string'
        ? payload.action
        : typeof payload.commandType === 'string'
        ? payload.commandType
        : '';
    if (act === 'set_stream_quality' || act === 'monitor.stream_quality') {
      return true;
    }
  }
  return false;
}

export type AgentControlState = 'normal' | 'locked';

const BLANK_CONTROL_TOKENS = new Set([
  'screen_blanked',
  'blank',
  'dim',
  'curtain',
  'curtained',
  'curtain_screen',
  'black_screen',
  'screen_curtained',
]);

const LOCKED_CONTROL_TOKENS = new Set([
  'locked',
  'lock',
  'lock_machine',
  'lock_screen',
]);

const NORMAL_CONTROL_TOKENS = new Set([
  'normal',
  'unlocked',
  'unlock',
  'unlock_machine',
  'restore',
  'uncurtain',
  'uncurtain_screen',
  'clear',
]);

/**
 * Chuẩn hóa `controlState` gửi xuống StudentAgent / LapClient (tương thích ngược DclapClient): chỉ cho phép `"normal"` hoặc `"locked"`.
 * Mọi giá trị che/tắt/làm mờ màn hình (`screen_blanked`, `blank`, `dim`, `curtain_screen`) được ánh xạ về `"locked"`
 * kèm cờ `displayMode: "screen_blanked"` để tránh lỗi `INVALID_CONTROL_STATE`.
 */
export function normalizeAgentControlState(
  value: unknown,
  fallback: AgentControlState = 'normal'
): { controlState: AgentControlState; displayMode?: 'screen_blanked' } {
  const token = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!token) {
    return { controlState: fallback };
  }
  if (BLANK_CONTROL_TOKENS.has(token)) {
    return { controlState: 'locked', displayMode: 'screen_blanked' };
  }
  if (LOCKED_CONTROL_TOKENS.has(token)) {
    return { controlState: 'locked' };
  }
  if (NORMAL_CONTROL_TOKENS.has(token)) {
    return { controlState: 'normal' };
  }
  return { controlState: fallback };
}

export function normalizeCommandDispatchPayload(
  rawPayload: Record<string, unknown>,
  commandEventHint?: string
): Record<string, unknown> {
  const rawCommandType =
    typeof rawPayload.commandType === 'string' && rawPayload.commandType.trim()
      ? rawPayload.commandType.trim()
      : typeof rawPayload.action === 'string' && rawPayload.action.trim()
      ? rawPayload.action.trim()
      : commandEventHint?.trim() || '';
  const cmdLower = rawCommandType.toLowerCase();
  const hasControlStateField = rawPayload.controlState !== undefined;
  const isControlIntent =
    hasControlStateField ||
    rawPayload.action === 'set_control' ||
    cmdLower === 'set_control' ||
    cmdLower === 'lock_machine' ||
    cmdLower === 'unlock_machine' ||
    cmdLower === 'curtain_screen' ||
    cmdLower === 'uncurtain_screen' ||
    BLANK_CONTROL_TOKENS.has(cmdLower);

  if (!isControlIntent) {
    return { ...rawPayload };
  }

  const rawControlInput = hasControlStateField ? rawPayload.controlState : rawCommandType;
  const fallback: AgentControlState =
    cmdLower === 'lock_machine' ||
    cmdLower === 'curtain_screen' ||
    BLANK_CONTROL_TOKENS.has(cmdLower)
      ? 'locked'
      : 'normal';
  const normalized = normalizeAgentControlState(rawControlInput, fallback);
  const nextCommandType =
    normalized.controlState === 'locked'
      ? cmdLower === 'lock_machine' ||
        cmdLower === 'curtain_screen' ||
        BLANK_CONTROL_TOKENS.has(cmdLower) ||
        !rawCommandType ||
        cmdLower === 'set_control'
        ? 'lock_machine'
        : rawCommandType
      : cmdLower === 'unlock_machine' ||
        cmdLower === 'uncurtain_screen' ||
        !rawCommandType ||
        cmdLower === 'set_control'
      ? 'unlock_machine'
      : rawCommandType;

  return {
    ...rawPayload,
    command: 'machine_control_command',
    action: 'set_control',
    commandType: nextCommandType,
    controlState: normalized.controlState,
    ...(normalized.displayMode ? { displayMode: normalized.displayMode } : {}),
  };
}

export function isPlaceholderSessionId(sessionId?: string): boolean {
  const lower = (sessionId ?? '').trim().toLowerCase();
  return !lower || lower === 'default' || lower === 'ses-demo';
}

export function resolveEffectiveSessionId(
  ...candidates: Array<string | undefined>
): string | undefined {
  for (const cand of candidates) {
    const trimmed = cand?.trim();
    if (trimmed && !isPlaceholderSessionId(trimmed)) {
      return trimmed;
    }
  }
  for (const cand of candidates) {
    const trimmed = cand?.trim();
    if (trimmed) return trimmed;
  }
  return undefined;
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function generateMessageId(prefix = 'msg'): string {
  const random = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${random}`;
}

function readOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function sanitizeIdentifier(value: unknown, maxLen = 128): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLen) return undefined;
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return undefined;
  return trimmed;
}

export type EnvelopeParseResult =
  | { ok: true; envelope: MessageEnvelope; usedSourceClientIdFallback?: boolean }
  | { ok: false; errorCode: string; reason: string; suggestedFix: string; packetType?: string };

/**
 * Kiểm tra & chuẩn hóa gói tin JSON UTF-8 nhận từ `RoomManager.StudentAgent`.
 * Cô lập hoàn toàn gói tin lỗi để không ảnh hưởng các máy con khác.
 */
export function parseAndValidateEnvelope(
  rawData: string | Uint8Array,
  options?: { allowUnknownTypes?: boolean; fallbackClientIp?: string; fallbackClientId?: string }
): EnvelopeParseResult {
  let jsonText: string;

  if (typeof rawData === 'string') {
    jsonText = rawData;
  } else {
    try {
      const decoder = new TextDecoder('utf-8', { fatal: true });
      jsonText = decoder.decode(rawData);
    } catch {
      return {
        ok: false,
        errorCode: 'INVALID_UTF8',
        reason: 'Gói tin không phải chuỗi UTF-8 hợp lệ.',
        suggestedFix: 'Đảm bảo StudentAgent mã hóa JSON bằng Encoding.UTF8.',
      };
    }
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return {
      ok: false,
      errorCode: 'INVALID_JSON',
      reason: 'Không thể phân tích cú pháp JSON của gói tin.',
      suggestedFix: 'Kiểm tra bộ tuần tự hóa JSON ở phía StudentAgent.',
    };
  }

  if (!isPlainObject(parsed)) {
    return {
      ok: false,
      errorCode: 'INVALID_ENVELOPE',
      reason: 'Gói tin gốc phải là một JSON object.',
      suggestedFix: 'Gửi gói tin theo đúng khung MessageEnvelope.',
    };
  }

  const packetType = sanitizeIdentifier(parsed.type, 80);
  const type = packetType;
  if (!type) {
    return {
      ok: false,
      errorCode: 'MISSING_TYPE',
      reason: 'Thiếu trường bắt buộc type.',
      suggestedFix: 'Đặt type đúng danh mục sự kiện (VD: client.register, client.heartbeat, screen.frame).',
    };
  }

  const isScreenFrame = type === 'screen.frame';

  const messageId =
    sanitizeIdentifier(parsed.messageId) ??
    (isScreenFrame
      ? sanitizeIdentifier(parsed.id) ??
        sanitizeIdentifier(parsed.frameId) ??
        generateMessageId('frm')
      : undefined);
  if (!messageId) {
    return {
      ok: false,
      errorCode: 'MISSING_MESSAGE_ID',
      reason: 'Thiếu trường bắt buộc messageId.',
      suggestedFix: 'Sinh GUID/chuỗi duy nhất cho messageId trước khi gửi.',
      packetType,
    };
  }

  if (
    !options?.allowUnknownTypes &&
    !isUplinkMessageType(type) &&
    !isDownlinkMessageType(type)
  ) {
    return {
      ok: false,
      errorCode: 'UNSUPPORTED_MESSAGE_TYPE',
      reason: `Loại gói tin "${type}" chưa được LAN Bridge hỗ trợ.`,
      suggestedFix: `Sử dụng một trong các type chuẩn: ${UPLINK_MESSAGE_TYPES.join(', ')}.`,
      packetType: type,
    };
  }

  let timestamp: string;
  if (typeof parsed.timestamp === 'number' && Number.isFinite(parsed.timestamp)) {
    const ms = parsed.timestamp > 1e12 ? parsed.timestamp : parsed.timestamp * 1000;
    timestamp = new Date(ms).toISOString();
  } else {
    const rawTs = readOptionalString(parsed.timestamp);
    if (!rawTs) {
      timestamp = new Date().toISOString();
    } else if (Number.isNaN(Date.parse(rawTs))) {
      if (isScreenFrame) {
        timestamp = new Date().toISOString();
      } else {
        return {
          ok: false,
          errorCode: 'INVALID_TIMESTAMP',
          reason: 'Trường timestamp không đúng định dạng ISO-8601.',
          suggestedFix: 'Dùng DateTimeOffset.UtcNow.ToString("O") trong C#.',
          packetType: type,
        };
      }
    } else {
      timestamp = rawTs;
    }
  }

  const sessionObj = isPlainObject(parsed.session) ? parsed.session : undefined;
  const sourceObj = isPlainObject(parsed.source) ? parsed.source : undefined;
  const payloadObj = isPlainObject(parsed.payload)
    ? parsed.payload
    : isPlainObject(parsed.data)
    ? parsed.data
    : isScreenFrame
    ? { ...parsed }
    : undefined;

  if (!payloadObj) {
    return {
      ok: false,
      errorCode: 'INVALID_PAYLOAD',
      reason: 'Trường payload phải là JSON object.',
      suggestedFix: 'Gửi payload: {} nếu gói tin không có dữ liệu bổ sung.',
      packetType: type,
    };
  }

  const sessionClientId = sanitizeIdentifier(sessionObj?.clientId);
  const sourceClientId = sanitizeIdentifier(sourceObj?.clientId);
  const rootClientId = sanitizeIdentifier(parsed.clientId);
  const payloadClientId = sanitizeIdentifier(payloadObj.clientId);
  const socketFallbackClientId = sanitizeIdentifier(options?.fallbackClientId);
  const clientId =
    sessionClientId ??
    sourceClientId ??
    rootClientId ??
    payloadClientId ??
    socketFallbackClientId;
  const usedSourceClientIdFallback =
    !isScreenFrame && !sessionClientId && Boolean(sourceClientId);

  if (!clientId) {
    return {
      ok: false,
      errorCode: sessionObj ? 'MISSING_CLIENT_ID' : 'MISSING_SESSION',
      reason: sessionObj
        ? 'Thiếu session.clientId (và không có source.clientId hợp lệ).'
        : 'Thiếu object session (và không có source.clientId hợp lệ).',
      suggestedFix: 'Gán clientId bền vững (VD: machine GUID/hardware ID) trong session.clientId (hoặc dự phòng source.clientId).',
      packetType: type,
    };
  }

  if (!sourceObj && !isScreenFrame) {
    return {
      ok: false,
      errorCode: 'MISSING_SOURCE',
      reason: 'Thiếu object bắt buộc source trong MessageEnvelope.',
      suggestedFix: 'Truyền source: { role, id, machineName }.',
      packetType: type,
    };
  }

  const rawRole =
    typeof sourceObj?.role === 'string' ? sourceObj.role.trim().toLowerCase() : '';
  const sourceId = sanitizeIdentifier(sourceObj?.id) ?? clientId;
  const sourceRole: LanMessageSource['role'] =
    rawRole === 'server'
      ? 'server'
      : rawRole === 'bridge'
      ? 'bridge'
      : 'student-agent';

  const correlationId = sanitizeIdentifier(parsed.correlationId);
  const requestId = sanitizeIdentifier(parsed.requestId);

  const envelope: MessageEnvelope = {
    messageId,
    type,
    timestamp,
    session: {
      clientId,
      sessionId: sanitizeIdentifier(sessionObj?.sessionId),
      campusId: sanitizeIdentifier(sessionObj?.campusId),
      classId: sanitizeIdentifier(sessionObj?.classId),
      machineName: sanitizeIdentifier(sessionObj?.machineName, 100),
      seatId: sanitizeIdentifier(sessionObj?.seatId),
      studentId: sanitizeIdentifier(sessionObj?.studentId),
    },
    source: {
      role: sourceRole,
      id: sourceId,
      machineName: sanitizeIdentifier(sourceObj?.machineName, 100),
      ip: sanitizeIdentifier(sourceObj?.ip, 64) ?? options?.fallbackClientIp,
      version: sanitizeIdentifier(sourceObj?.version, 32),
    },
    ...(correlationId ? { correlationId } : {}),
    ...(requestId ? { requestId } : {}),
    payload: payloadObj,
  };

  return {
    ok: true,
    envelope,
    ...(usedSourceClientIdFallback ? { usedSourceClientIdFallback: true } : {}),
  };
}

export const DEFAULT_BRIDGE_SOURCE_ID = 'lapmanager-lan-bridge';
export const LEGACY_BRIDGE_SOURCE_IDS = ['dclab-lan-bridge', 'dcbab-lan-bridge'] as const;

export function isBridgeSourceId(id: string): boolean {
  const norm = id.trim().toLowerCase();
  return (
    norm === DEFAULT_BRIDGE_SOURCE_ID ||
    norm === 'dclab-lan-bridge' ||
    norm === 'dcbab-lan-bridge'
  );
}

/** Tạo gói tin chuẩn `MessageEnvelope` từ phía Máy chủ / Bridge. */
export function createEnvelope<TPayload extends Record<string, unknown>>(params: {
  type: LanMessageType | (string & {});
  session: LanSessionRef;
  payload: TPayload;
  correlationId?: string;
  requestId?: string;
  source?: Partial<LanMessageSource>;
  messageId?: string;
}): MessageEnvelope<TPayload> {
  return {
    messageId: params.messageId ?? generateMessageId('msg'),
    type: params.type,
    timestamp: new Date().toISOString(),
    session: { ...params.session },
    source: {
      role: params.source?.role ?? 'server',
      id: params.source?.id ?? DEFAULT_BRIDGE_SOURCE_ID,
      machineName: params.source?.machineName ?? 'SERVER',
      ip: params.source?.ip,
      version: params.source?.version ?? MESSAGE_PROTOCOL_VERSION,
    },
    ...(params.correlationId ? { correlationId: params.correlationId } : {}),
    ...(params.requestId ? { requestId: params.requestId } : {}),
    payload: params.payload,
  };
}

const UI_MODE_SET: ReadonlySet<string> = new Set(STUDENT_AGENT_UI_MODES);

export function isStudentAgentUiMode(value: unknown): value is StudentAgentUiMode {
  return typeof value === 'string' && UI_MODE_SET.has(value.trim());
}

/** Chuẩn hóa chế độ hiển thị máy con về 1 trong 3 giá trị: `top_bar | corner_widget | hidden`. */
export function normalizeUiMode(
  value: unknown,
  fallback: StudentAgentUiMode = 'top_bar'
): StudentAgentUiMode {
  if (typeof value !== 'string') return fallback;
  const key = value.trim().toLowerCase();
  if (key === 'top_bar' || key === 'topbar' || key === 'bar' || key === 'normal' || key === 'expanded') {
    return 'top_bar';
  }
  if (
    key === 'corner_widget' ||
    key === 'corner' ||
    key === 'widget' ||
    key === 'floating' ||
    key === 'compact' ||
    key === 'minimized'
  ) {
    return 'corner_widget';
  }
  if (key === 'hidden' || key === 'hide' || key === 'tray') {
    return 'hidden';
  }
  return fallback;
}

/** Chuẩn hóa payload gói tin `display.sync` chiều xuống (không gửi số ghế/vị trí ghế). */
export function normalizeDisplaySyncPayload(
  raw: Record<string, unknown>,
  fallbackUiMode?: StudentAgentUiMode
): DisplaySyncPayload {
  const unreadRaw = Number(raw.unreadFilesCount ?? 0);
  const hasExplicitUiMode =
    typeof raw.uiMode === 'string' && raw.uiMode.trim().length > 0;
  const studentNames = Array.isArray(raw.studentNames)
    ? raw.studentNames
        .filter((n): n is string => typeof n === 'string')
        .map((n) => n.trim())
        .filter(Boolean)
    : undefined;
  const studentName =
    typeof raw.studentName === 'string'
      ? raw.studentName.trim()
      : studentNames
      ? studentNames.join(', ')
      : undefined;
  return {
    uiMode: hasExplicitUiMode
      ? normalizeUiMode(raw.uiMode, fallbackUiMode ?? 'top_bar')
      : (fallbackUiMode ?? 'top_bar'),
    lockState:
      typeof raw.lockState === 'string' && raw.lockState.trim()
        ? raw.lockState.trim()
        : 'unlocked',
    noticeText: typeof raw.noticeText === 'string' ? raw.noticeText : '',
    unreadFilesCount: Number.isFinite(unreadRaw) && unreadRaw >= 0 ? Math.floor(unreadRaw) : 0,
    ...(typeof raw.hasPendingHelp === 'boolean' ? { hasPendingHelp: raw.hasPendingHelp } : {}),
    ...(typeof raw.helpResolved === 'boolean' ? { helpResolved: raw.helpResolved } : {}),
    ...(typeof raw.className === 'string' && raw.className.trim() ? { className: raw.className.trim() } : {}),
    ...(typeof raw.machineName === 'string' && raw.machineName.trim() ? { machineName: raw.machineName.trim() } : {}),
    ...(studentName !== undefined ? { studentName } : {}),
    ...(studentNames !== undefined ? { studentNames } : {}),
  };
}

export function isCommandAckError(payload: Record<string, unknown>): boolean {
  const status = typeof payload.status === 'string' ? payload.status.toLowerCase() : '';
  if (status === 'error' || status === 'failed' || status === 'timeout') {
    return true;
  }
  if (payload.ok === false || payload.success === false) {
    return true;
  }
  if (typeof payload.errorCode === 'string' && payload.errorCode.trim().length > 0) {
    return true;
  }
  return false;
}

export interface CursorStatePayload {
  clientId?: string;
  seq: number;
  visible: boolean;
  shape: string;
  win32Id?: string | number;
  hotspot?: { x: number; y: number };
  dpiScale?: number;
  timestamp?: number | string;
}

export type RemoteCssCursor =
  | 'default'
  | 'none'
  | 'text'
  | 'pointer'
  | 'wait'
  | 'progress'
  | 'crosshair'
  | 'move'
  | 'not-allowed'
  | 'grab'
  | 'grabbing'
  | 'help'
  | 'ew-resize'
  | 'ns-resize'
  | 'nesw-resize'
  | 'nwse-resize'
  | 'col-resize'
  | 'row-resize'
  | 'zoom-in'
  | 'zoom-out';

/** Ánh xạ shape từ cursor.state của máy con sang CSS cursor chuẩn (mặc định default, ẩn thì none). */
export function mapCursorShapeToCssCursor(
  shape: unknown,
  visible: boolean = true
): RemoteCssCursor {
  if (!visible) return 'none';
  if (typeof shape !== 'string') return 'default';
  const key = shape.trim().toLowerCase().replace(/[\s-]+/g, '_');
  switch (key) {
    case 'ibeam':
    case 'i_beam':
    case 'text':
    case 'caret':
      return 'text';
    case 'hand':
    case 'pointer':
    case 'link':
      return 'pointer';
    case 'wait':
    case 'hourglass':
    case 'busy':
      return 'wait';
    case 'appstarting':
    case 'progress':
    case 'wait_arrow':
      return 'progress';
    case 'cross':
    case 'crosshair':
      return 'crosshair';
    case 'sizeall':
    case 'size_all':
    case 'move':
      return 'move';
    case 'no':
    case 'not_allowed':
    case 'forbidden':
      return 'not-allowed';
    case 'sizewe':
    case 'size_we':
    case 'ew_resize':
    case 'horizontal_resize':
      return 'ew-resize';
    case 'sizens':
    case 'size_ns':
    case 'ns_resize':
    case 'vertical_resize':
      return 'ns-resize';
    case 'sizenesw':
    case 'size_nesw':
    case 'nesw_resize':
      return 'nesw-resize';
    case 'sizenwse':
    case 'size_nwse':
    case 'nwse_resize':
      return 'nwse-resize';
    case 'col_resize':
    case 'split_v':
      return 'col-resize';
    case 'row_resize':
    case 'split_h':
      return 'row-resize';
    case 'help':
      return 'help';
    case 'grab':
      return 'grab';
    case 'grabbing':
      return 'grabbing';
    case 'zoom_in':
      return 'zoom-in';
    case 'zoom_out':
      return 'zoom-out';
    case 'hidden':
    case 'none':
      return 'none';
    case 'arrow':
    case 'default':
    case 'normal':
    default:
      return 'default';
  }
}

export type LanNetworkProfile = 'lan_fast' | 'lan_100m' | 'wifi_or_routed';
export type RemoteTuningMode = 'auto' | 'smooth' | 'sharp';
export type RemoteQualityPresetKey = 'auto' | 'sd' | 'hd' | 'fhd' | '2k';

export interface LanLinkMetricsSnapshot {
  clientId: string;
  agentRttMs?: number;
  viewerRttMs?: number;
  ackRttMs?: number;
  effectiveRttMs?: number;
  inFlightFrames: number;
  viewerBufferedBytes: number;
  fps: number;
  kbps: number;
  framesRxCount?: number;
  profile: LanNetworkProfile;
  updatedAt: string;
}

export interface AdaptiveRemoteCapturePlan {
  profile: LanNetworkProfile;
  tuningMode: RemoteTuningMode;
  qualityPreset: RemoteQualityPresetKey;
  maxWidth: number;
  maxHeight: number;
  targetFps: number;
  quality: number;
  qualityHint: 'low' | 'medium' | 'high';
  preferDirtyTiles: boolean;
  effectiveIntervalMs: number;
  downshifted: boolean;
  summaryTag: string;
}

export const LAN_NETWORK_PROFILE_THRESHOLDS = {
  /** RTT < 25ms, inFlight <= 1, không tụt FPS -> LAN 1G */
  lanFastMaxRttMs: 25,
  /** Hạ bậc Hysteresis: cần RTT <= 18ms để tự nâng lại từ lan_100m / wifi_or_routed lên lan_fast */
  lanFastRecoverRttMs: 18,
  /** 25ms <= RTT < 80ms hoặc inFlight = 2 hoặc tụt FPS nhẹ ở FHD/2K -> LAN 100M */
  lan100mMaxRttMs: 80,
  /** Cooldown tối thiểu giữa 2 lần tự điều chỉnh capture.config */
  adaptiveCooldownMs: 4000,
  /** Chu kỳ thăm dò đường truyền 1-1 */
  probeIntervalMs: 6000,
} as const;

export function classifyLanNetworkProfile(params: {
  rttMs?: number;
  inFlightFrames?: number;
  viewerBufferedBytes?: number;
  fps?: number;
  targetFps?: number;
  currentProfile?: LanNetworkProfile;
}): LanNetworkProfile {
  const rtt =
    typeof params.rttMs === 'number' && Number.isFinite(params.rttMs) && params.rttMs >= 0
      ? params.rttMs
      : undefined;
  const inFlight = Math.max(0, Math.round(params.inFlightFrames ?? 0));
  const bufferedBytes = Math.max(0, Math.round(params.viewerBufferedBytes ?? 0));
  const fps =
    typeof params.fps === 'number' && Number.isFinite(params.fps) && params.fps > 0
      ? params.fps
      : 0;
  const targetFps =
    typeof params.targetFps === 'number' && Number.isFinite(params.targetFps) && params.targetFps > 0
      ? params.targetFps
      : 0;

  if (
    (rtt !== undefined && rtt >= LAN_NETWORK_PROFILE_THRESHOLDS.lan100mMaxRttMs) ||
    inFlight >= 3 ||
    bufferedBytes >= 512 * 1024 ||
    (fps > 0 && targetFps >= 12 && fps <= 6)
  ) {
    return 'wifi_or_routed';
  }

  if (
    (rtt !== undefined && rtt >= LAN_NETWORK_PROFILE_THRESHOLDS.lanFastMaxRttMs) ||
    inFlight >= 2 ||
    bufferedBytes >= 192 * 1024 ||
    (fps > 0 && targetFps >= 16 && fps < targetFps * 0.65)
  ) {
    return 'lan_100m';
  }

  // Hysteresis nhẹ: chỉ phục hồi lên lan_fast khi RTT thực sự ổn định (<= 18ms)
  if (
    params.currentProfile &&
    params.currentProfile !== 'lan_fast' &&
    rtt !== undefined &&
    rtt > LAN_NETWORK_PROFILE_THRESHOLDS.lanFastRecoverRttMs
  ) {
    return 'lan_100m';
  }

  return 'lan_fast';
}

const PRESET_SPECS: Record<
  RemoteQualityPresetKey,
  { maxWidth: number; maxHeight: number; fps: number; quality: number; label: string }
> = {
  auto: { maxWidth: 1920, maxHeight: 1080, fps: 24, quality: 76, label: 'FHD' },
  sd: { maxWidth: 854, maxHeight: 480, fps: 15, quality: 55, label: 'SD' },
  hd: { maxWidth: 1280, maxHeight: 720, fps: 20, quality: 68, label: 'HD' },
  fhd: { maxWidth: 1920, maxHeight: 1080, fps: 24, quality: 78, label: 'FHD' },
  '2k': { maxWidth: 2560, maxHeight: 1440, fps: 24, quality: 85, label: '2K' },
};

export function buildAdaptiveRemoteCapturePlan(
  profile: LanNetworkProfile,
  tuningMode: RemoteTuningMode,
  qualityPreset: RemoteQualityPresetKey
): AdaptiveRemoteCapturePlan {
  const base = PRESET_SPECS[qualityPreset] ?? PRESET_SPECS.auto;

  let maxWidth = base.maxWidth;
  let maxHeight = base.maxHeight;
  let targetFps = base.fps;
  let quality = base.quality;
  let downshifted = false;

  if (tuningMode === 'smooth') {
    if (profile === 'wifi_or_routed') {
      maxWidth = Math.min(base.maxWidth, 854);
      maxHeight = Math.min(base.maxHeight, 480);
      targetFps = 12;
      quality = 52;
    } else {
      maxWidth = Math.min(base.maxWidth, 1280);
      maxHeight = Math.min(base.maxHeight, 720);
      targetFps = 20;
      quality = 60;
    }
    downshifted = maxWidth < base.maxWidth || targetFps < base.fps;
  } else if (tuningMode === 'sharp') {
    maxWidth = Math.max(base.maxWidth, 1920);
    maxHeight = Math.max(base.maxHeight, 1080);
    targetFps = profile === 'wifi_or_routed' ? 15 : 24;
    quality = 86;
    downshifted = false;
  } else {
    // tuningMode === 'auto'
    if (profile === 'lan_fast') {
      maxWidth = base.maxWidth;
      maxHeight = base.maxHeight;
      targetFps = base.fps;
      quality = base.quality;
      downshifted = false;
    } else if (profile === 'lan_100m') {
      maxWidth = Math.min(base.maxWidth, 1280);
      maxHeight = Math.min(base.maxHeight, 720);
      targetFps = Math.min(base.fps, 15);
      quality = Math.min(base.quality, 66);
      downshifted = maxWidth < base.maxWidth || targetFps < base.fps;
    } else {
      // wifi_or_routed
      maxWidth = Math.min(base.maxWidth, 854);
      maxHeight = Math.min(base.maxHeight, 480);
      targetFps = Math.min(base.fps, 10);
      quality = Math.min(base.quality, 52);
      downshifted = maxWidth < base.maxWidth || targetFps < base.fps;
    }
  }

  const qualityHint: 'low' | 'medium' | 'high' =
    quality <= 56 ? 'low' : quality <= 72 ? 'medium' : 'high';
  const effectiveIntervalMs = Math.max(33, Math.round(1000 / Math.max(1, targetFps)));
  const resTag =
    maxWidth >= 2400 ? '2K' : maxWidth >= 1800 ? 'FHD' : maxWidth >= 1100 ? 'HD' : 'SD';
  const summaryTag = downshifted ? `hạ ${resTag}/${targetFps}fps` : `${resTag}/${targetFps}fps`;

  return {
    profile,
    tuningMode,
    qualityPreset,
    maxWidth,
    maxHeight,
    targetFps,
    quality,
    qualityHint,
    preferDirtyTiles: true,
    effectiveIntervalMs,
    downshifted,
    summaryTag,
  };
}


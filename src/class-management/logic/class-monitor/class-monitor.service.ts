import { eventBus } from '../../../core/event-bus/EventBus';
import { sqliteStorage } from '../../../core/storage-sqlite/SqliteStorage';
import { gradebookStore } from '../../../domain-logic/modules/gradebook-tt27/state/gradebookStore';
import {
  browserLanBridgeClient,
  LAN_SESSIONS_SYNCED_EVENT,
} from '../../../network-connector/lan-bridge/browserLanBridgeClient';
import {
  AdaptiveRemoteCapturePlan,
  CAPTURE_COMPAT_COMMANDS,
  CaptureCompatCommand,
  isPlaceholderCampusId,
  isImagePlaceholder,
  isImageUrlString,
  isSampleMachineId,
  isSimulatedClientId,
  LAN_NETWORK_PROFILE_THRESHOLDS,
  LanNetworkProfile,
  normalizeBase64ImageSrc,
  normalizeCommandDispatchPayload,
  RemoteTuningMode,
  resolveEffectiveCampusId,
  resolveEffectiveSessionId,
} from '../../../network-connector/lan-bridge/protocol';
import { LanClientSession } from '../../../network-connector/lan-bridge/sessionRegistry';
import { createCleanEmptyTables, createInitialMockTables } from '../mock-db';
import {
  ActiveLocksState,
  CaptureIntervalMode,
  ClassMonitorState,
  ClientAgentRealtimeSnapshot,
  ClientPowerState,
  CommandDispatchOutcome,
  CommandMachineResult,
  ConnectionType,
  HelpRequestState,
  MachineTopologyInfo,
  MonitorCommandPayload,
  MonitorCommandType,
  MonitorGridFilter,
  MonitorGridSettings,
  MonitorImageQuality,
  MonitorInspectorTab,
  MonitorMachineNode,
  MonitorPresetId,
  MonitorSeatSlot,
  MonitorSessionContext,
  MonitorSortMode,
  MonitorStudentRef,
  RemoteInputEventPayload,
  RemoteQualityPreset,
  SeatIndex,
  UndoableCommandAction,
} from './types';
import { remoteControlSessionManager } from '../../../network-connector/lan-bridge/remoteControlSession';

const PREFS_STORAGE_PREFIX = 'dclab_class_monitor_prefs_v2::';
const KNOWN_NAMES_STORAGE_KEY = 'dclab_class_monitor_known_names_v1';
const DEFAULT_LOCK_MESSAGE = 'Máy của bạn đang bị giáo viên khóa, bạn hãy chú ý nghe giảng';
const FRAME_BATCH_INTERVAL_MS = 180;

const DEFAULT_GRID_SETTINGS: MonitorGridSettings = {
  showStudentNames: true,
  showAppBar: true,
  showNetworkIndicators: true,
  pauseBackgroundDuringRemote: true,
  compactBadges: false,
};

const QUALITY_PRESETS: Record<MonitorImageQuality, { fps: number; maxWidth: number }> = {
  auto: { fps: 2, maxWidth: 720 },
  low: { fps: 1, maxWidth: 480 },
  medium: { fps: 3, maxWidth: 720 },
  high: { fps: 5, maxWidth: 960 },
};

const HOVER_BOOST_DEBOUNCE_MS = 500;
const HOVER_BOOST_TTL_MS = 9000;
const HOVER_BOOST_CLIENT_COOLDOWN_MS = 2500;
const HOVER_BOOST_GLOBAL_GAP_MS = 350;
const HOVER_BOOST_MAX_WIDTH = 1440;
const HOVER_BOOST_FPS = 4;

export const REMOTE_QUALITY_PRESETS: Record<
  string,
  {
    label: string;
    maxWidth: number;
    quality: 'auto' | number;
    fps: number;
    effectiveIntervalMs: number;
    qualityHint: MonitorImageQuality;
  }
> = {
  auto: {
    label: 'Tự động',
    maxWidth: 1280,
    quality: 'auto',
    fps: 8,
    effectiveIntervalMs: 125,
    qualityHint: 'auto',
  },
  sd: {
    label: 'SD',
    maxWidth: 854,
    quality: 55,
    fps: 6,
    effectiveIntervalMs: 167,
    qualityHint: 'low',
  },
  hd: {
    label: 'HD',
    maxWidth: 1280,
    quality: 68,
    fps: 10,
    effectiveIntervalMs: 100,
    qualityHint: 'high',
  },
  fhd: {
    label: 'Full HD',
    maxWidth: 1920,
    quality: 78,
    fps: 12,
    effectiveIntervalMs: 83,
    qualityHint: 'high',
  },
  '2k': {
    label: '2K / Native',
    maxWidth: 2560,
    quality: 85,
    fps: 14,
    effectiveIntervalMs: 71,
    qualityHint: 'high',
  },
};

export function mapRemoteInputToLapClientEvent(
  inputType: RemoteInputEventPayload['inputType']
): { eventName: 'input.mouse' | 'input.keyboard'; action: string } {
  switch (inputType) {
    case 'mouse_move':
      return { eventName: 'input.mouse', action: 'move' };
    case 'mouse_down':
      return { eventName: 'input.mouse', action: 'down' };
    case 'mouse_up':
      return { eventName: 'input.mouse', action: 'up' };
    case 'mouse_click':
      return { eventName: 'input.mouse', action: 'click' };
    case 'mouse_dblclick':
      return { eventName: 'input.mouse', action: 'dblclick' };
    case 'mouse_wheel':
      return { eventName: 'input.mouse', action: 'wheel' };
    case 'key_down':
      return { eventName: 'input.keyboard', action: 'down' };
    case 'key_up':
      return { eventName: 'input.keyboard', action: 'up' };
    case 'key_press':
      return { eventName: 'input.keyboard', action: 'press' };
    case 'text_input':
      return { eventName: 'input.keyboard', action: 'text' };
  }
}

/** Tương thích ngược với định danh cũ */
export const mapRemoteInputToDclapEvent = mapRemoteInputToLapClientEvent;

const isSilentStreamCorrelation = (corrId: string): boolean =>
  corrId.startsWith('hover_boost_') ||
  corrId.startsWith('hover_restore_') ||
  corrId.startsWith('solo_pause_') ||
  corrId.startsWith('solo_focus_') ||
  corrId.startsWith('solo_adapt_') ||
  corrId.startsWith('solo_restore_') ||
  corrId.startsWith('solo_preset_') ||
  corrId.startsWith('solo_stop_') ||
  corrId.startsWith('ime_sync_');

const COMMAND_LABELS: Partial<Record<MonitorCommandType, string>> = {
  lock_machine: 'khóa máy',
  unlock_machine: 'mở khóa',
  curtain_screen: 'che màn hình',
  uncurtain_screen: 'tắt che màn hình',
  lock_input: 'khóa chuột/phím',
  unlock_input: 'mở chuột/phím',
  mute_audio: 'tắt tiếng',
  unmute_audio: 'mở tiếng',
  set_mute: 'tắt tiếng',
  block_internet: 'chặn Net',
  allow_internet: 'mở Net',
  set_overlay_mode: 'đổi chế độ hiển thị',
  set_capture_interval: 'đặt chu kỳ ảnh màn hình',
  broadcast_from_machine: 'trình chiếu máy → lớp',
  send_message: 'gửi thông báo',
  transfer_file: 'gửi tệp',
  collect_file: 'thu bài',
  resolve_help: 'đã hỗ trợ',
  quick_launch_app_web: 'mở ứng dụng/web',
  cleanup_desktop_apps: 'dọn Desktop',
  rename_machine: 'đổi tên hiển thị',
  rename_machine_student: 'đổi tên/gán HS',
  assign_student_seat: 'gán học sinh',
  identify_machine: 'nhận diện máy',
  identify_machine_on_screen: 'nhận diện máy',
  request_self_selection: 'yêu cầu tự chọn chỗ',
  restart_machine: 'khởi động lại',
  shutdown_machine: 'tắt máy',
  wake_on_lan: 'Wake-on-LAN',
  remove_this_offline_tile: 'ẩn máy ngoại tuyến',
  remove_all_offline_tiles: 'ẩn tất cả ngoại tuyến',
  restore_removed_tiles: 'khôi phục ô máy đã ẩn',
};

const UNDO_MAP: Partial<
  Record<MonitorCommandType, { undoCommandType: MonitorCommandType; label: string }>
> = {
  lock_machine: { undoCommandType: 'unlock_machine', label: 'Mở khóa' },
  block_internet: { undoCommandType: 'allow_internet', label: 'Mở Net' },
  mute_audio: { undoCommandType: 'unmute_audio', label: 'Mở tiếng' },
  set_mute: { undoCommandType: 'unmute_audio', label: 'Mở tiếng' },
  curtain_screen: { undoCommandType: 'uncurtain_screen', label: 'Tắt che màn hình' },
  lock_input: { undoCommandType: 'unlock_input', label: 'Mở chuột/phím' },
};

const OFFLINE_ALLOWED_COMMANDS = new Set<MonitorCommandType>([
  'wake_on_lan',
  'remove_this_offline_tile',
  'remove_all_offline_tiles',
  'restore_removed_tiles',
  'rename_machine',
  'rename_machine_student',
  'assign_student_seat',
  'view_hardware_info',
  'view_app_history',
  'view_processes',
]);

interface BufferedFramePatch {
  imageData?: string;
  url?: string;
  mimeType?: string;
  width?: number;
  height?: number;
  framesRxCount?: number;
  bytesRx?: number;
  lastFrameBytes?: number;
  lastFrameAt?: string;
  lastFrameError?: string;
  activeApp?: string;
  windowTitle?: string;
  openApps?: string[];
  runningProcesses?: string[];
  cpuPct?: number;
  ramPct?: number;
  capturedAt: string;
}

function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function readJsonStorage<T>(key: string): T | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJsonStorage(key: string, value: unknown): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Bỏ qua nếu bộ nhớ trình duyệt đầy
  }
}

function getPrefsKey(ctx: MonitorSessionContext): string {
  return `${PREFS_STORAGE_PREFIX}${ctx.campusId}::${ctx.classId}::${ctx.sessionId}`;
}

export type ConfirmedLockState = 'locked' | 'unlocked';

export interface ClientLockAckEntry {
  state?: ConfirmedLockState;
  pendingState?: ConfirmedLockState;
  correlationId?: string;
  errorCode?: string;
  reason?: string;
  updatedAt: string;
}

export interface LockSyncSummary {
  isLockedMode: boolean;
  confirmedLockedCount: number;
  confirmedUnlockedCount: number;
  pendingCount: number;
  errorCount: number;
  errorCodes: string[];
  lockedClientIds: string[];
  onlineTargetCount: number;
  badgeNote: string | null;
}

export class ClassMonitorService {
  private state: ClassMonitorState;
  private listeners = new Set<() => void>();
  private lockSyncListeners = new Set<() => void>();
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private frameFlushRafId: number | null = null;
  private frameFlushTimer: ReturnType<typeof setTimeout> | null = null;
  private prevOnlineMachineIds = new Set<string>();
  /** Chỉ giữ frame mới nhất trong RAM theo từng clientId (không ghi SQLite/disk) */
  private latestFramesBuffer = new Map<string, BufferedFramePatch>();
  private latestFrameImageByClientId = new Map<string, string>();
  private frameArrivalHistory = new Map<string, number[]>();
  private ackOutcomeHistory = new Map<string, boolean[]>();
  private pendingLockByCorrelationId = new Map<
    string,
    { targetState: ConfirmedLockState; clientIds: string[] }
  >();
  private lockAckByClientId = new Map<string, ClientLockAckEntry>();
  private knownMachineNames: Record<string, string> = {};
  private unsupportedCaptureCommandsByClientId = new Map<string, Set<string>>();
  private attemptedCaptureByCorrelationClient = new Map<string, Set<string>>();
  private lastCaptureCmdByRequestId = new Map<string, CaptureCompatCommand>();
  private lastAutoStreamSyncAtByClientId = new Map<string, number>();
  private captureDispatchContextByCorrelation = new Map<
    string,
    {
      mode: CaptureIntervalMode;
      scope: 'selected' | 'all';
      qualityHint: MonitorImageQuality;
      visibleCount: number;
      campusId: string;
      classId: string;
      sessionId: string;
    }
  >();
  private hoverDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private hoverTtlTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingHoverTargetId: string | null = null;
  private activeHoverBaseline: {
    clientId: string;
    machineId: string;
    mode: CaptureIntervalMode;
    effectiveIntervalMs: number;
    qualityHint: MonitorImageQuality;
    maxWidth: number;
    fps: number;
    paused: boolean;
  } | null = null;
  private lastHoverBoostSentAtByClientId = new Map<string, number>();
  private lastHoverGlobalSentAtMs = 0;
  private remoteInputSeq = 0;
  private remoteControlReadyByClientId = new Map<string, boolean>();
  private lastSoloMetaSyncAtMs = 0;
  private lastAdaptiveRemoteConfigAtMs = 0;
  private lastAdaptivePlanKey = '';
  private soloStreamBaseline: {
    targetClientId: string;
    targetMachineId: string;
    pausedClientIds: string[];
    captureIntervalMode: CaptureIntervalMode;
    imageQuality: MonitorImageQuality;
    perClientConfig: Record<
      string,
      {
        mode: CaptureIntervalMode;
        effectiveIntervalMs: number;
        qualityHint: MonitorImageQuality;
        fps: number;
        maxWidth: number;
      }
    >;
  } | null = null;

  private isSoloRemoteActive(): boolean {
    return Boolean(
      (this.state.remoteViewer.isOpen && this.state.remoteViewer.soloStreamActive) ||
        remoteControlSessionManager.getCurrentSession()?.active
    );
  }

  private getSoloTargetClientIdLower(): string | null {
    const activeRc = remoteControlSessionManager.getCurrentSession();
    const raw =
      this.soloStreamBaseline?.targetClientId ??
      (activeRc?.active ? activeRc.clientId : undefined) ??
      (this.state.remoteViewer.isOpen ? this.state.remoteViewer.machineId ?? undefined : undefined);
    return raw ? raw.trim().toLowerCase() : null;
  }

  private cancelPendingScreenFrames(): void {
    if (this.frameFlushRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.frameFlushRafId);
      this.frameFlushRafId = null;
    }
    if (this.frameFlushTimer) {
      clearTimeout(this.frameFlushTimer);
      this.frameFlushTimer = null;
    }
    this.latestFramesBuffer.clear();
  }

  constructor() {
    this.knownMachineNames = readJsonStorage<Record<string, string>>(KNOWN_NAMES_STORAGE_KEY) ?? {};
    this.state = this.createInitialState();
    this.initPrevOnlineCache();
    this.setupEventListeners();
    this.syncFromLanSessions(browserLanBridgeClient.getSessions());
  }

  subscribeLockSync(listener: () => void): () => void {
    this.lockSyncListeners.add(listener);
    return () => {
      this.lockSyncListeners.delete(listener);
    };
  }

  private notifyLockSync(): void {
    for (const listener of this.lockSyncListeners) {
      listener();
    }
  }

  getClientLockAck(clientId: string): ClientLockAckEntry | undefined {
    const key = clientId.trim();
    if (!key) return undefined;
    return this.lockAckByClientId.get(key);
  }

  getLockSyncSummary(targetIds: string[], onlineIds?: string[]): LockSyncSummary {
    const uniqueTargets = Array.from(
      new Set(targetIds.map((id) => id.trim()).filter(Boolean))
    );
    const onlineSet = new Set(
      (onlineIds ?? [])
        .map((id) => id.trim())
        .filter(Boolean)
    );
    const hasOnlineList = Array.isArray(onlineIds);

    let confirmedLockedCount = 0;
    let confirmedUnlockedCount = 0;
    let pendingCount = 0;
    let errorCount = 0;
    let onlineTargetCount = 0;
    const errorCodeSet = new Set<string>();
    const lockedClientIds: string[] = [];

    for (const id of uniqueTargets) {
      if (hasOnlineList && onlineSet.has(id)) {
        onlineTargetCount += 1;
      }
      const entry = this.lockAckByClientId.get(id);
      if (entry?.state === 'locked') {
        confirmedLockedCount += 1;
        lockedClientIds.push(id);
      } else if (entry?.state === 'unlocked') {
        confirmedUnlockedCount += 1;
      }
      if (entry?.pendingState) {
        pendingCount += 1;
      }
      if (entry?.errorCode || entry?.reason) {
        errorCount += 1;
        if (entry.errorCode) {
          errorCodeSet.add(entry.errorCode);
        }
      }
    }

    const isLockedMode =
      confirmedLockedCount >= 1 ||
      (onlineTargetCount > 0 && confirmedLockedCount >= onlineTargetCount);

    const errorCodes = Array.from(errorCodeSet);
    const parts: string[] = [];
    if (confirmedLockedCount > 0) {
      parts.push(`${confirmedLockedCount} đã khóa`);
    } else if (pendingCount > 0) {
      parts.push(`đang chờ ACK (${pendingCount})`);
    }
    if (errorCount > 0) {
      const codeSuffix = errorCodes.length > 0 ? ` (${errorCodes.join(', ')})` : '';
      parts.push(`${errorCount} lỗi${codeSuffix}`);
    }

    return {
      isLockedMode,
      confirmedLockedCount,
      confirmedUnlockedCount,
      pendingCount,
      errorCount,
      errorCodes,
      lockedClientIds,
      onlineTargetCount,
      badgeNote: parts.length > 0 ? parts.join(' · ') : null,
    };
  }

  private initPrevOnlineCache(): void {
    this.prevOnlineMachineIds.clear();
    for (const m of this.state.machines) {
      if (m.realtime.isOnline) {
        this.prevOnlineMachineIds.add(m.topology.machineId);
      }
    }
  }

  private createInitialState(): ClassMonitorState {
    const gbState = gradebookStore.getState();
    const campuses = sqliteStorage.getAll('campuses');
    const defaultCampus = campuses[0] ?? {
      id: 'campus_default',
      name: 'Cơ sở Chính',
    };

    const targetCampusId = gbState.activeSession.campusId || defaultCampus.id;
    const targetCampus =
      campuses.find((c) => c.id === targetCampusId) ?? defaultCampus;

    const activeClass =
      gbState.classes.find(
        (c) => c.id === gbState.activeSession.classId && c.campus_id === targetCampusId
      ) ??
      gbState.classes.find((c) => c.campus_id === targetCampusId) ??
      gbState.classes[0];

    const context: MonitorSessionContext = {
      campusId: targetCampus.id,
      campusName: targetCampus.name || 'Cơ sở Chính',
      classId: activeClass?.id ?? 'class_demo',
      className: activeClass?.name ?? '5A',
      gradeLevel: activeClass?.grade_level ?? 5,
      sessionId: gbState.activeSession.sessionId || 'SES-DEMO',
      schoolYear: activeClass?.school_year ?? gbState.activeSession.schoolYear ?? '2026-2027',
    };

    const coreStudents = sqliteStorage
      .getAll('students')
      .filter((s) => !activeClass?.id || s.classId === activeClass.id);

    const students: MonitorStudentRef[] =
      coreStudents.length > 0
        ? coreStudents.map((s) => ({
            studentId: s.id,
            studentCode: s.studentCode || s.id,
            studentName: s.fullName,
            studentStatus: 'active',
            noteOrRecordRef: '',
          }))
        : gbState.students
            .filter((s) => !activeClass?.id || s.class_id === activeClass.id)
            .map((s) => ({
              studentId: s.id,
              studentCode: s.student_code,
              studentName: s.full_name,
              studentStatus: s.status === 'inactive' ? 'inactive' : 'active',
              noteOrRecordRef: '',
            }));

    const coreMachines = sqliteStorage.getAll('machines');
    const mockTables = createInitialMockTables();
    const sourceMachines =
      coreMachines.length > 0
        ? coreMachines
        : mockTables.machines.length > 0
        ? mockTables.machines
        : createCleanEmptyTables().machines;

    const machines: MonitorMachineNode[] = sourceMachines.map((m, idx) => {
      const seatCount = Math.min(5, Math.max(1, (m as any).seatCapacity || (m as any).seatCount || 2)) as SeatIndex;
      const mId = m.id || (m as any).machineId || `pc_${idx + 1}`;
      const mName = (m as any).code || (m as any).displayName || `PC-${String(idx + 1).padStart(2, '0')}`;
      const isOnline = (m as any).powerStatus === 'online' || (m as any).powerStatus === undefined;
      const isHelp = Boolean((m as any).helpRequested);

      const seats: MonitorSeatSlot[] = [];
      for (let sIdx = 1; sIdx <= seatCount; sIdx++) {
        const student = students[idx * 2 + (sIdx - 1)];
        seats.push({
          seatIndex: sIdx as SeatIndex,
          assignedStudentId: student ? student.studentId : null,
          student,
          selectionMode: 'drag-drop',
          updatedAt: new Date().toISOString(),
        });
      }

      return {
        campusId: (m as any).campusId || defaultCampus.id,
        topology: {
          machineId: mId,
          machineName: mName,
          accountOrHostName: `STUDENT-${mName}`,
          ipAddress: (m as any).ipAddress || `192.168.10.${101 + idx}`,
          connectionType: 'LAN',
          latencyMs: 3,
          seatCount,
          seats,
          hardwareInfo: {
            cpu: 'Intel Core i5-10400 @ 2.90GHz',
            ram: '8 GB DDR4',
            disk: 'SSD 256 GB NVMe',
            os: 'Windows 11 Pro 64-bit',
            macAddress: `00:1A:2B:3C:4D:${(idx + 1).toString(16).padStart(2, '0').toUpperCase()}`,
          },
        },
        realtime: {
          clientId: mId,
          machineId: mId,
          isOnline,
          powerState: isOnline ? 'on' : 'off',
          lastHeartbeatAt: new Date().toISOString(),
          screenshotFrame: {
            capturedAt: new Date().toISOString(),
            activeApp: (m as any).activeApp || 'Scratch 3.0',
            openApps: [(m as any).activeApp || 'Scratch 3.0', 'Google Chrome'],
            cpuPct: 15,
            ramPct: 42,
          },
          helpRequest: {
            hasHelp: isHelp,
            helpId: isHelp ? uid('help') : undefined,
            helpMessage: isHelp ? ((m as any).helpMessage || 'Em cần thầy cô hỗ trợ bài tập này') : undefined,
            helpStatus: isHelp ? 'pending' : undefined,
          },
          activeLocks: {
            screenLocked: Boolean((m as any).screenLocked),
            lockMessage: DEFAULT_LOCK_MESSAGE,
            screenCurtained: Boolean((m as any).blackScreen),
            inputLocked: Boolean((m as any).inputLocked),
            internetBlocked: Boolean((m as any).internetBlocked),
            lanConnected: true,
            muted: Boolean((m as any).muted),
          },
        },
        hiddenFromGrid: false,
        isSimulatedMock: coreMachines.length === 0,
        appHistory: [
          { appName: 'Scratch 3.0', openedAt: '08:00', durationMin: 45 },
          { appName: 'Google Chrome', openedAt: '08:45', durationMin: 15 },
        ],
      };
    });

    const prefs = readJsonStorage<{
      tileZoomPct?: number;
      gridSettings?: Partial<MonitorGridSettings>;
      imageQuality?: MonitorImageQuality;
      captureIntervalMode?: CaptureIntervalMode;
      sortMode?: MonitorSortMode;
    }>(getPrefsKey(context));

    const tileZoomPct = clamp(prefs?.tileZoomPct ?? 100, 70, 140);
    const gridSettings: MonitorGridSettings = {
      ...DEFAULT_GRID_SETTINGS,
      ...(prefs?.gridSettings ?? {}),
    };

    // Ghi nhận tên hiển thị đã biết lần đầu để phát hiện đổi tên ở các phiên sau
    let namesDirty = false;
    machines.forEach((m) => {
      const cId = m.realtime.clientId;
      const known = this.knownMachineNames[cId];
      if (!known) {
        this.knownMachineNames[cId] = m.topology.machineName;
        namesDirty = true;
      } else if (known !== m.topology.machineName) {
        m.previousMachineName = known;
        m.nameChangedWarning = true;
      }
    });
    if (namesDirty) {
      writeJsonStorage(KNOWN_NAMES_STORAGE_KEY, this.knownMachineNames);
    }

    return {
      context,
      students,
      machines,
      selectedMachineIds: [],
      applyToAllWhenEmpty: true,
      autoTickEnabled: true,
      tickIntervalMs: 1500,
      lastTickAt: new Date().toISOString(),
      filterMode: 'online',
      sortMode: prefs?.sortMode ?? 'name',
      imageQuality: prefs?.imageQuality ?? 'auto',
      captureIntervalMode: prefs?.captureIntervalMode ?? 'auto',
      tileZoomPct,
      gridSettings,
      remoteViewer: {
        isOpen: false,
        machineId: null,
        mode: 'view_only',
        qualityPreset: 'auto',
        tuningMode: 'auto',
        linkProfile: 'lan_fast',
        soloStreamActive: false,
        disconnectedNotice: null,
      },
      hoverPreview: null,
      lastToast: null,
      searchQuery: '',
      inspectedMachineId: null,
      inspectorTab: 'remote',
      commandLogs: [],
      lastStatusNotice: null,
    };
  }

  private setupEventListeners(): void {
    // 1. Nhận báo cáo trợ giúp từ máy con
    eventBus.on<any>('class-monitor', 'help.requested', (env) => {
      this.handleIncomingHelpRequest(env.payload);
    });
    eventBus.on<any>('class-monitor', 'HELP_REQUESTED', (env) => {
      this.handleIncomingHelpRequest(env.payload);
    });

    // 2. Giáo viên giải quyết trợ giúp
    eventBus.on<any>('class-monitor', 'help.resolved', (env) => {
      if (env.payload?.machineId || env.payload?.clientId) {
        this.resolveHelpRequest(env.payload.machineId || env.payload.clientId);
      }
    });

    // 3. Sự kiện máy con kết nối / hiện diện qua mạng LAN Bridge
    eventBus.on<any>('class-monitor', 'network.client_presence', (env) => {
      const p = env.payload || {};
      const {
        clientId,
        machineName,
        isOnline,
        status,
        ipAddress,
        latencyMs,
        connectionType,
        campusId,
        campusAssignedBy,
      } = p;
      const targetClientId =
        (typeof clientId === 'string' && clientId.trim()) ||
        (typeof p.session?.clientId === 'string' && p.session.clientId.trim()) ||
        env.targetMachineIds?.[0];
      if (!targetClientId) return;
      const resolvedOnline =
        typeof isOnline === 'boolean'
          ? isOnline
          : typeof status === 'string'
          ? status.toLowerCase() === 'online'
          : p.session?.status === 'online';
      this.updateClientPresence({
        clientId: targetClientId,
        machineName: machineName || p.session?.machineName,
        isOnline: resolvedOnline,
        ipAddress: ipAddress || p.session?.ipAddress,
        latencyMs,
        connectionType,
        campusId: campusId || p.session?.campusId,
        campusAssignedBy: campusAssignedBy || p.session?.campusAssignedBy,
      });
    });

    eventBus.on<any>('class-monitor', LAN_SESSIONS_SYNCED_EVENT, (env) => {
      const sessions = env.payload?.sessions ?? browserLanBridgeClient.getSessions();
      if (Array.isArray(sessions)) {
        this.syncFromLanSessions(sessions);
      }
    });

    eventBus.on<any>('class-monitor', 'client.heartbeat', (env) => {
      const p = env.payload || {};
      const cid =
        (typeof p.clientId === 'string' && p.clientId.trim()) ||
        (typeof p.session?.clientId === 'string' && p.session.clientId.trim()) ||
        env.targetMachineIds?.[0];
      if (!cid || cid === '*') return;
      this.updateClientPresence({
        clientId: cid,
        machineName: p.machineName || p.session?.machineName,
        isOnline: true,
        ipAddress: p.ipAddress || p.session?.ipAddress,
        campusId: p.session?.campusId,
      });
    });

    // 4. Lệnh gán chỗ ngồi từ seating-map
    eventBus.on<any>('class-monitor', 'seat.assigned', (env) => {
      const { machineId, seatIndex, studentId } = env.payload || {};
      if (machineId && seatIndex) {
        this.updateSeatAssignment(machineId, seatIndex, studentId);
      }
    });
    eventBus.on<any>('class-monitor', 'SEAT_ASSIGNED', (env) => {
      const { machineId, seatIndex, studentId } = env.payload || {};
      if (machineId && seatIndex) {
        this.updateSeatAssignment(machineId, seatIndex, studentId);
      }
    });

    // 4b. Tự đồng bộ ActiveSessionContext khi giáo viên đổi lớp/phân hiệu và đặt lọc mặc định 'online'
    eventBus.on<any>('class-monitor', 'classroom.active_changed', () => {
      this.syncFromGradebookContext();
    });
    eventBus.on<any>('class-monitor', 'campus.selected', () => {
      this.syncFromGradebookContext();
    });
    eventBus.on<any>('class-monitor', 'CLASS_MONITOR_RESET_FILTER_ONLINE', () => {
      this.setFilterMode('online');
    });
    eventBus.on<any>('class-monitor', 'UI_SELECT_CAMPUS', () => {
      this.syncFromGradebookContext();
    });
    eventBus.on<any>('class-monitor', 'CAMPUS_CHANGED', () => {
      this.syncFromGradebookContext();
    });
    eventBus.on<any>('class-monitor', 'ACTIVE_CLASS_CHANGED', () => {
      this.syncFromGradebookContext();
    });

    // 5. Nhận frame ảnh thu nhỏ/màn hình mới nhất (tách kênh, gom lô ~180ms, chỉ giữ trong RAM)
    eventBus.on<any>('class-monitor', 'screen.frame', (env) => {
      try {
        const rawPayload = env.payload || {};
        const nested =
          rawPayload.data && typeof rawPayload.data === 'object' && !Array.isArray(rawPayload.data)
            ? rawPayload.data
            : rawPayload.payload &&
              typeof rawPayload.payload === 'object' &&
              !Array.isArray(rawPayload.payload)
            ? rawPayload.payload
            : undefined;
        const payload = nested ? { ...nested, ...rawPayload } : rawPayload;
        const clientId = String(
          payload.clientId || payload.session?.clientId || env.targetMachineIds?.[0] || ''
        ).trim();
        if (!clientId) return;
        const mimeType =
          typeof payload.mimeType === 'string' && payload.mimeType.trim()
            ? payload.mimeType.trim()
            : 'image/jpeg';
        const rawCandidates = [
          payload.imageData,
          payload.dataUrl,
          payload.imageBase64,
          payload.frameBase64,
          payload.base64,
          payload.frame,
          payload.image,
          payload.screenshot,
          payload.thumbnail,
          payload.imageUrl,
          payload.frameUrl,
          payload.url,
        ];

        let imageData: string | undefined;
        let url: string | undefined;
        for (const cand of rawCandidates) {
          if (typeof cand !== 'string') continue;
          const trimmed = cand.trim();
          if (!trimmed || isImagePlaceholder(trimmed)) continue;
          if (isImageUrlString(trimmed)) {
            url = trimmed;
            imageData = trimmed;
            break;
          }
          const normalized = normalizeBase64ImageSrc(trimmed, mimeType);
          if (normalized) {
            imageData = normalized;
            break;
          }
        }
        const capturedAt =
          typeof payload.capturedAt === 'string' && payload.capturedAt.trim()
            ? payload.capturedAt
            : new Date().toISOString();
        this.enqueueScreenFrame(clientId, {
          imageData,
          url,
          mimeType,
          width: typeof payload.width === 'number' ? payload.width : undefined,
          height: typeof payload.height === 'number' ? payload.height : undefined,
          framesRxCount:
            typeof payload.framesRxCount === 'number' ? payload.framesRxCount : undefined,
          bytesRx: typeof payload.bytesRx === 'number' ? payload.bytesRx : undefined,
          lastFrameBytes:
            typeof payload.lastFrameBytes === 'number'
              ? payload.lastFrameBytes
              : typeof payload.sizeBytes === 'number'
              ? payload.sizeBytes
              : undefined,
          lastFrameAt:
            typeof payload.lastFrameAt === 'string' ? payload.lastFrameAt : capturedAt,
          lastFrameError:
            typeof payload.lastFrameError === 'string' ? payload.lastFrameError : undefined,
          activeApp: typeof payload.activeApp === 'string' ? payload.activeApp : undefined,
          windowTitle: typeof payload.windowTitle === 'string' ? payload.windowTitle : undefined,
          openApps: Array.isArray(payload.openApps) ? payload.openApps : undefined,
          runningProcesses: Array.isArray(payload.runningProcesses)
            ? payload.runningProcesses
            : undefined,
          cpuPct: typeof payload.cpuPct === 'number' ? payload.cpuPct : undefined,
          ramPct: typeof payload.ramPct === 'number' ? payload.ramPct : undefined,
          capturedAt,
        });
      } catch (err) {
        console.error('[class-monitor] Lỗi xử lý screen.frame:', err);
      }
    });

    // 6. Nhận command.ack đối chiếu theo correlationId / requestId / commandId (không chờ batch ảnh)
    eventBus.on<any>('class-monitor', 'command.ack', (env) => {
      const p = env.payload || {};
      const data = typeof p.data === 'object' && p.data !== null && !Array.isArray(p.data) ? p.data : {};
      const clientId = p.clientId || p.session?.clientId || env.targetMachineIds?.[0];
      const reqId =
        p.correlationId ||
        p.requestId ||
        p.commandId ||
        data.requestId ||
        data.commandId ||
        data.helpId ||
        env.correlationId;
      if (!clientId || !reqId) return;
      const rawStatus = String(data.status ?? p.status ?? p.result ?? 'ok').toLowerCase();
      const isError =
        rawStatus === 'error' ||
        rawStatus === 'failed' ||
        rawStatus === 'timeout' ||
        rawStatus === 'unsupported_command' ||
        rawStatus === 'nack' ||
        data.ok === false ||
        data.success === false ||
        p.ok === false ||
        p.success === false;
      const detail =
        (typeof data.reason === 'string' && data.reason.trim()) ||
        (typeof data.detail === 'string' && data.detail.trim()) ||
        (typeof data.errorCode === 'string' && data.errorCode.trim()) ||
        (typeof p.reason === 'string' && p.reason.trim()) ||
        (typeof p.detail === 'string' && p.detail.trim()) ||
        (typeof p.message === 'string' && p.message.trim()) ||
        (typeof p.error === 'string' && p.error.trim()) ||
        undefined;

      // Tỷ lệ ACK sẽ được cập nhật sau khi bóc ackErrorCode để không cộng UNSUPPORTED_COMMAND / REMOTE_CONTROL_DISABLED vào ackDropRate

      const ackEffectiveMs =
        typeof data.effectiveIntervalMs === 'number' && data.effectiveIntervalMs >= 0
          ? data.effectiveIntervalMs
          : typeof p.effectiveIntervalMs === 'number' && p.effectiveIntervalMs >= 0
          ? p.effectiveIntervalMs
          : undefined;
      const ackCaptureMode: CaptureIntervalMode | undefined =
        data.mode === '500ms' || data.mode === '1000ms' || data.mode === 'auto'
          ? data.mode
          : p.mode === '500ms' || p.mode === '1000ms' || p.mode === 'auto'
          ? p.mode
          : undefined;
      const baseReqCorrId = String(reqId).replace(/_fb_[a-z0-9_]+$/i, '');
      const ackForCmd =
        (typeof data.ackFor === 'string' && data.ackFor.trim()) ||
        (typeof p.ackFor === 'string' && p.ackFor.trim()) ||
        '';
      const isCaptureAck =
        ackEffectiveMs !== undefined ||
        CAPTURE_COMPAT_COMMANDS.includes(ackForCmd as CaptureCompatCommand) ||
        this.captureDispatchContextByCorrelation.has(baseReqCorrId) ||
        this.lastCaptureCmdByRequestId.has(String(reqId));

      // Đồng bộ lockState theo từng clientId khi nhận command.ack theo correlationId / requestId
      const pendingLock = this.pendingLockByCorrelationId.get(String(reqId));
      const ackRawControl = String(data.controlState ?? p.controlState ?? '').trim().toLowerCase();
      const ackLockState: ConfirmedLockState | undefined =
        ackRawControl === 'locked'
          ? 'locked'
          : ackRawControl === 'unlocked' || ackRawControl === 'normal'
          ? 'unlocked'
          : pendingLock?.targetState;
      const ackErrorCode =
        (typeof data.errorCode === 'string' && data.errorCode.trim().toUpperCase()) ||
        (typeof p.errorCode === 'string' && p.errorCode.trim().toUpperCase()) ||
        (isError ? rawStatus.toUpperCase() : undefined);
      const failedCommand =
        (typeof data.failedCommand === 'string' && data.failedCommand.trim()) ||
        (typeof data.commandType === 'string' && data.commandType.trim()) ||
        (typeof data.command === 'string' && data.command.trim()) ||
        (typeof p.failedCommand === 'string' && p.failedCommand.trim()) ||
        (typeof p.commandType === 'string' && p.commandType.trim()) ||
        this.lastCaptureCmdByRequestId.get(String(reqId)) ||
        '';
      const isRemoteControlDisabled =
        isError && ackErrorCode === 'REMOTE_CONTROL_DISABLED';
      const isUnsupportedCommand =
        isError &&
        (ackErrorCode === 'UNSUPPORTED_COMMAND' || rawStatus === 'unsupported_command');

      // Không cộng lỗi capability/chính sách điều khiển từ xa vào ackDropRate
      if (!isUnsupportedCommand && !isRemoteControlDisabled) {
        const hist = this.ackOutcomeHistory.get(clientId) ?? [];
        hist.push(!isError);
        if (hist.length > 10) hist.shift();
        this.ackOutcomeHistory.set(clientId, hist);
      }

      let unsupportedNoticeText: string | undefined;
      let fallbackCompatCmd: CaptureCompatCommand | undefined;

      if (isUnsupportedCommand) {
        if (failedCommand) {
          const set =
            this.unsupportedCaptureCommandsByClientId.get(clientId) ?? new Set<string>();
          set.add(failedCommand);
          this.unsupportedCaptureCommandsByClientId.set(clientId, set);
        }

        const isCaptureRelated =
          CAPTURE_COMPAT_COMMANDS.includes(failedCommand as CaptureCompatCommand) ||
          this.captureDispatchContextByCorrelation.has(baseReqCorrId) ||
          this.lastCaptureCmdByRequestId.has(String(reqId));

        if (isCaptureRelated) {
          const baseCorrId = baseReqCorrId;
          const attemptKey = `${baseCorrId}::${clientId}`;
          const tried =
            this.attemptedCaptureByCorrelationClient.get(attemptKey) ?? new Set<string>();
          if (failedCommand) tried.add(failedCommand);
          browserLanBridgeClient
            .getUnsupportedCommands(clientId)
            .forEach((cmd) => tried.add(cmd));

          const localUnsupported = this.unsupportedCaptureCommandsByClientId.get(clientId);
          fallbackCompatCmd = CAPTURE_COMPAT_COMMANDS.find(
            (candidate) => !tried.has(candidate) && !localUnsupported?.has(candidate)
          );

          unsupportedNoticeText = `Máy con chưa hỗ trợ '${failedCommand || 'capture.config'}' (UNSUPPORTED_COMMAND · bản LapClient/DclapClient cũ)${
            fallbackCompatCmd ? ` — đã tự động chuyển sang '${fallbackCompatCmd}'` : ''
          }.`;

          const isHoverOrGridReq =
            baseReqCorrId.startsWith('hover_boost_') ||
            baseReqCorrId.startsWith('hover_restore_') ||
            baseReqCorrId.startsWith('stream_grid_');

          if (fallbackCompatCmd && !(this.isSoloRemoteActive() && isHoverOrGridReq)) {
            tried.add(fallbackCompatCmd);
            this.attemptedCaptureByCorrelationClient.set(attemptKey, tried);

            const ctx = this.captureDispatchContextByCorrelation.get(baseCorrId);
            const node = this.state.machines.find(
              (m) => m.realtime.clientId === clientId || m.topology.machineId === clientId
            );
            const mode =
              ctx?.mode ?? node?.realtime.captureInterval?.mode ?? this.state.captureIntervalMode;
            const qualityHint =
              ctx?.qualityHint ??
              node?.realtime.captureInterval?.qualityHint ??
              this.state.imageQuality;
            const effectiveIntervalMs =
              node?.realtime.captureInterval?.effectiveIntervalMs ??
              (mode === '500ms' ? 500 : mode === '1000ms' ? 1000 : 1000);
            const fps =
              effectiveIntervalMs > 0
                ? Math.max(0.5, Math.round((1000 / effectiveIntervalMs) * 10) / 10)
                : QUALITY_PRESETS[qualityHint].fps;
            const maxWidth = QUALITY_PRESETS[qualityHint].maxWidth;
            const fallbackReqId = `${baseCorrId}_fb_${fallbackCompatCmd.replace(/[^a-z0-9]/gi, '')}`;

            this.emitCaptureCompatCommand({
              compatCmd: fallbackCompatCmd,
              clientId,
              correlationId: baseCorrId,
              requestId: fallbackReqId,
              campusId: ctx?.campusId || this.state.context.campusId,
              classId: ctx?.classId || this.state.context.classId,
              sessionId: ctx?.sessionId || this.state.context.sessionId,
              mode,
              effectiveIntervalMs,
              qualityHint,
              fps,
              maxWidth,
              paused: effectiveIntervalMs <= 0,
              priority: 'background',
              scope: ctx?.scope ?? 'selected',
              reason: `Tự động tương thích từ ${failedCommand || 'capture.config'} sang ${fallbackCompatCmd}`,
              latencyMs: node?.topology.latencyMs,
              routeType: node?.topology.connectionType,
              ackDropRate: this.getAckDropRate(clientId),
              visibleCount: ctx?.visibleCount,
            });
          } else {
            this.attemptedCaptureByCorrelationClient.set(attemptKey, tried);
          }
        } else {
          unsupportedNoticeText = `Máy con chưa hỗ trợ lệnh '${failedCommand || 'lệnh này'}' (UNSUPPORTED_COMMAND · bản LapClient/DclapClient cũ).`;
        }
      }

      // Xác nhận ACK thành công hoặc rc_ready cho capture.config (remote_control) để mở khóa gửi rinput
      if (!isError && (baseReqCorrId.startsWith('solo_focus_') || baseReqCorrId.startsWith('stream_focus_'))) {
        const activeRc = remoteControlSessionManager.getCurrentSession();
        if (activeRc && activeRc.clientId.toLowerCase() === clientId.toLowerCase()) {
          remoteControlSessionManager.setReady(clientId, activeRc.sessionEpoch, true);
        }
        this.remoteControlReadyByClientId.set(clientId.toLowerCase(), true);
      }

      if (isUnsupportedCommand || isRemoteControlDisabled) {
        const activeRc = remoteControlSessionManager.getCurrentSession();
        if (activeRc && activeRc.clientId.toLowerCase() === clientId.toLowerCase()) {
          remoteControlSessionManager.setUnsupportedPermanently(
            clientId,
            activeRc.sessionEpoch,
            ackErrorCode || 'UNSUPPORTED_COMMAND'
          );
        }
        if (isRemoteControlDisabled) {
          unsupportedNoticeText = `Máy con đang tắt quyền điều khiển từ xa (REMOTE_CONTROL_DISABLED) — đã khóa nút điều khiển.`;
        }
      }

      let lockChanged = false;
      if (ackLockState) {
        const prevEntry = this.lockAckByClientId.get(clientId);
        const nowAck = new Date().toISOString();
        if (!isError) {
          this.lockAckByClientId.set(clientId, {
            state: ackLockState,
            pendingState: undefined,
            correlationId: String(reqId),
            errorCode: undefined,
            reason: undefined,
            updatedAt: nowAck,
          });
          lockChanged = true;
        } else {
          this.lockAckByClientId.set(clientId, {
            ...prevEntry,
            pendingState: undefined,
            correlationId: String(reqId),
            errorCode: ackErrorCode,
            reason: detail ?? `Lỗi phản hồi (${rawStatus})`,
            updatedAt: nowAck,
          });
          lockChanged = true;
        }
      }

      this.setState((prev) => ({
        ...prev,
        machines: prev.machines.map((m) =>
          m.realtime.clientId === clientId ||
          m.topology.machineId === clientId ||
          m.topology.machineName === clientId
            ? {
                ...m,
                isSimulatedMock: false,
                realtime: {
                  ...m.realtime,
                  activeLocks:
                    ackLockState && !isError
                      ? {
                          ...m.realtime.activeLocks,
                          screenLocked: ackLockState === 'locked',
                          inputLocked: ackLockState === 'locked',
                        }
                      : m.realtime.activeLocks,
                  lastCommandAck: {
                    requestId: String(reqId),
                    commandType: m.realtime.lastCommandAck?.commandType,
                    commandPayload: m.realtime.lastCommandAck?.commandPayload,
                    status: isError ? 'error' : 'ok',
                    detail:
                      unsupportedNoticeText ??
                      detail ??
                      (isError ? `Lỗi phản hồi (${rawStatus})` : undefined),
                    updatedAt: new Date().toISOString(),
                  },
                  captureInterval:
                    isCaptureAck || isUnsupportedCommand
                      ? {
                          mode:
                            ackCaptureMode ??
                            m.realtime.captureInterval?.mode ??
                            prev.captureIntervalMode,
                          effectiveIntervalMs:
                            ackEffectiveMs ??
                            m.realtime.captureInterval?.effectiveIntervalMs ??
                            1000,
                          qualityHint:
                            m.realtime.captureInterval?.qualityHint ?? prev.imageQuality,
                          reason:
                            detail ??
                            m.realtime.captureInterval?.reason ??
                            'Máy con đã xác nhận chu kỳ gửi ảnh',
                          ackConfirmed: !isError,
                          compatCommand:
                            fallbackCompatCmd ?? m.realtime.captureInterval?.compatCommand,
                          unsupportedNotice: isUnsupportedCommand
                            ? unsupportedNoticeText
                            : undefined,
                          updatedAt: new Date().toISOString(),
                        }
                      : m.realtime.captureInterval,
                },
              }
            : m
        ),
        hoverPreview:
          prev.hoverPreview &&
          prev.hoverPreview.clientId.toLowerCase() === clientId.toLowerCase() &&
          (isUnsupportedCommand ||
            baseReqCorrId.startsWith('hover_boost_') ||
            baseReqCorrId.startsWith('hover_restore_')) &&
          isError
            ? {
                ...prev.hoverPreview,
                unsupportedFallback: true,
              }
            : prev.hoverPreview,
        lastStatusNotice: isSilentStreamCorrelation(baseReqCorrId)
          ? prev.lastStatusNotice
          : unsupportedNoticeText ?? prev.lastStatusNotice,
        lastToast:
          isError && !isSilentStreamCorrelation(baseReqCorrId)
            ? {
                id: uid('toast_ack'),
                message:
                  unsupportedNoticeText ??
                  `Lỗi lệnh trên ${clientId}: ${detail ?? rawStatus}`,
                tone: 'warning',
                createdAt: new Date().toISOString(),
              }
            : prev.lastToast,
      }));
      if (lockChanged) {
        this.notifyLockSync();
      }
    });

    // 7. Ghi nhận lỗi vận chuyển (thiếu clientId, SSE chưa sẵn sàng, socket chưa mở, HTTP lỗi)
    eventBus.on<any>('class-monitor', 'network.command_transport_result', (env) => {
      const p = env.payload || {};
      if (p.status !== 'error' && p.status !== 'partial') return;
      const clientId = typeof p.clientId === 'string' ? p.clientId : env.targetMachineIds?.[0] || '';
      const reqId = String(p.requestId || p.correlationId || env.correlationId || '');
      const errorCode =
        typeof p.errorCode === 'string' && p.errorCode.trim()
          ? p.errorCode.trim()
          : undefined;
      const reason =
        (typeof p.reason === 'string' && p.reason.trim()) ||
        errorCode ||
        'Không gửi được lệnh qua LAN-Bridge.';

      const skippedTargets: Array<{ clientId?: string; errorCode?: string; reason?: string }> =
        Array.isArray(p.skippedTargets) ? p.skippedTargets : [];
      let lockChanged = false;
      const nowErr = new Date().toISOString();
      const pendingLock = reqId ? this.pendingLockByCorrelationId.get(reqId) : undefined;

      if (skippedTargets.length > 0 && (pendingLock || p.type === 'command.dispatch')) {
        for (const sk of skippedTargets) {
          const cid = typeof sk.clientId === 'string' ? sk.clientId.trim() : '';
          if (!cid) continue;
          const prevEntry = this.lockAckByClientId.get(cid);
          this.lockAckByClientId.set(cid, {
            ...prevEntry,
            pendingState: undefined,
            correlationId: reqId || prevEntry?.correlationId,
            errorCode: sk.errorCode || errorCode || 'CLIENT_NOT_REGISTERED',
            reason: sk.reason || reason,
            updatedAt: nowErr,
          });
          lockChanged = true;
        }
      } else if (p.status === 'error' && pendingLock) {
        const errTargets = clientId && clientId !== '*' ? [clientId] : pendingLock.clientIds;
        for (const cid of errTargets) {
          if (!cid) continue;
          const prevEntry = this.lockAckByClientId.get(cid);
          this.lockAckByClientId.set(cid, {
            ...prevEntry,
            pendingState: undefined,
            correlationId: reqId || prevEntry?.correlationId,
            errorCode: errorCode || 'TRANSPORT_ERROR',
            reason,
            updatedAt: nowErr,
          });
          lockChanged = true;
        }
      }

      if (p.summaryOnly === true) {
        this.setState((prev) => ({
          ...prev,
          lastStatusNotice: reason,
          lastToast: {
            id: uid('toast_tx_summary'),
            message: reason,
            tone: 'warning',
            createdAt: nowErr,
          },
        }));
        if (lockChanged) this.notifyLockSync();
        return;
      }

      if (p.status === 'partial') {
        if (lockChanged) this.notifyLockSync();
        return;
      }

      this.setState((prev) => ({
        ...prev,
        machines: clientId
          ? prev.machines.map((m) =>
              m.realtime.clientId === clientId ||
              m.topology.machineId === clientId ||
              m.topology.machineName === clientId
                ? {
                    ...m,
                    realtime: {
                      ...m.realtime,
                      lastCommandAck: {
                        requestId: reqId || uid('tx_err'),
                        commandType: m.realtime.lastCommandAck?.commandType,
                        commandPayload: m.realtime.lastCommandAck?.commandPayload,
                        status: 'error',
                        detail: reason,
                        updatedAt: nowErr,
                      },
                    },
                  }
                : m
            )
          : prev.machines,
        lastStatusNotice: reason,
        lastToast: {
          id: uid('toast_tx_err'),
          message: reason,
          tone: 'warning',
          createdAt: new Date().toISOString(),
        },
      }));
      if (lockChanged) {
        this.notifyLockSync();
      }
    });
  }

  private enqueueScreenFrame(clientId: string, patch: BufferedFramePatch): void {
    // Theo dõi FPS thực tế trong cửa sổ 3 giây gần nhất (chỉ lưu trong RAM)
    const nowMs = Date.now();
    const prevTimes = this.frameArrivalHistory.get(clientId) ?? [];
    const recent = prevTimes.filter((t) => nowMs - t <= 3000);
    recent.push(nowMs);
    this.frameArrivalHistory.set(clientId, recent);

    const soloTargetLower = this.getSoloTargetClientIdLower();
    const isSoloTarget =
      this.isSoloRemoteActive() &&
      Boolean(soloTargetLower) &&
      clientId.trim().toLowerCase() === soloTargetLower;

    if (isSoloTarget) {
      // Phiên 1-1: không giữ imageBase64 trong store/state và tránh ép React re-render cả lưới theo từng frame
      this.latestFrameImageByClientId.delete(clientId);
      const { imageData: _omitImg, url: _omitUrl, ...metaOnly } = patch;
      if (nowMs - this.lastSoloMetaSyncAtMs < 1000) {
        return;
      }
      this.lastSoloMetaSyncAtMs = nowMs;
      this.latestFramesBuffer.set(clientId, metaOnly);
    } else {
      // Ghi đè giữ DUY NHẤT frame mới nhất cho mỗi clientId trong RAM (latest-frame-wins)
      this.latestFramesBuffer.set(clientId, patch);
      if (patch.imageData) {
        this.latestFrameImageByClientId.set(clientId, patch.imageData);
      }
    }

    if (this.frameFlushRafId !== null || this.frameFlushTimer) return;
    if (typeof requestAnimationFrame === 'function') {
      this.frameFlushRafId = requestAnimationFrame(() => {
        this.flushScreenFrames();
      });
    } else {
      this.frameFlushTimer = setTimeout(() => {
        this.flushScreenFrames();
      }, FRAME_BATCH_INTERVAL_MS);
    }
  }

  private computeLiveFps(clientId: string): number {
    const nowMs = Date.now();
    const times = (this.frameArrivalHistory.get(clientId) ?? []).filter(
      (t) => nowMs - t <= 3000
    );
    if (times.length < 2) return times.length;
    const spanSec = Math.max(0.5, (times[times.length - 1] - times[0]) / 1000);
    return Math.round(((times.length - 1) / spanSec) * 10) / 10;
  }

  private flushScreenFrames(): void {
    this.frameFlushRafId = null;
    this.frameFlushTimer = null;
    if (this.latestFramesBuffer.size === 0) return;

    const batch = new Map(this.latestFramesBuffer);
    this.latestFramesBuffer.clear();
    const batchLower = new Map<string, BufferedFramePatch>();
    for (const [k, v] of batch.entries()) {
      batchLower.set(k.toLowerCase(), v);
    }

    const soloTargetLower = this.isSoloRemoteActive()
      ? this.getSoloTargetClientIdLower()
      : null;
    let changed = false;
    this.setState((prev) => {
      const nextMachines = prev.machines.map((m) => {
        const patch =
          batch.get(m.realtime.clientId) ??
          batch.get(m.topology.machineId) ??
          batchLower.get(m.realtime.clientId.toLowerCase()) ??
          batchLower.get(m.topology.machineId.toLowerCase());
        if (!patch) return m;
        changed = true;
        const fps = this.computeLiveFps(m.realtime.clientId);
        const prevFrame = m.realtime.screenshotFrame;
        const isSoloMachine =
          Boolean(soloTargetLower) &&
          (m.realtime.clientId.toLowerCase() === soloTargetLower ||
            m.topology.machineId.toLowerCase() === soloTargetLower);
        const prevValidImage =
          !isSoloMachine &&
          prevFrame.imageData &&
          !isImagePlaceholder(prevFrame.imageData)
            ? prevFrame.imageData
            : !isSoloMachine
            ? this.latestFrameImageByClientId.get(m.realtime.clientId)
            : undefined;
        const effectiveImageData = isSoloMachine ? undefined : patch.imageData ?? prevValidImage;
        const effectiveUrl = isSoloMachine
          ? undefined
          : patch.url ?? (patch.imageData ? undefined : prevFrame.url);
        const effectiveLastFrameError =
          effectiveImageData || isSoloMachine
            ? patch.lastFrameError &&
              !patch.lastFrameError.startsWith('FRAME_EMPTY_IMAGE')
              ? patch.lastFrameError
              : undefined
            : patch.lastFrameError;
        const effectiveLastFrameBytes =
          patch.lastFrameBytes && patch.lastFrameBytes > 0
            ? patch.lastFrameBytes
            : prevFrame.lastFrameBytes ?? 0;
        return {
          ...m,
          isSimulatedMock: false,
          runningProcesses: patch.runningProcesses ?? m.runningProcesses,
          realtime: {
            ...m.realtime,
            isOnline: true,
            powerState: 'on' as ClientPowerState,
            lastHeartbeatAt: patch.capturedAt,
            fps,
            screenshotFrame: {
              ...prevFrame,
              imageData: effectiveImageData,
              url: effectiveUrl,
              mimeType: patch.imageData || !prevFrame.mimeType ? patch.mimeType : prevFrame.mimeType,
              width: patch.width ?? prevFrame.width,
              height: patch.height ?? prevFrame.height,
              lastFrameAt: patch.lastFrameAt ?? patch.capturedAt,
              framesRxCount:
                patch.framesRxCount ?? (prevFrame.framesRxCount ?? 0) + 1,
              bytesRx:
                patch.bytesRx ??
                (prevFrame.bytesRx ?? 0) + (patch.lastFrameBytes ?? 0),
              lastFrameBytes: effectiveLastFrameBytes,
              lastFrameError: effectiveLastFrameError,
              activeApp: patch.activeApp ?? prevFrame.activeApp,
              windowTitle: patch.windowTitle ?? prevFrame.windowTitle,
              openApps: patch.openApps ?? prevFrame.openApps,
              cpuPct: patch.cpuPct ?? prevFrame.cpuPct,
              ramPct: patch.ramPct ?? prevFrame.ramPct,
              capturedAt: patch.capturedAt,
            },
          },
        };
      });
      if (!changed) return prev;
      let nextHover = prev.hoverPreview ?? null;
      if (nextHover) {
        const hoveredNode = nextMachines.find(
          (m) =>
            m.realtime.clientId.toLowerCase() === nextHover!.clientId.toLowerCase() ||
            m.topology.machineId.toLowerCase() === nextHover!.machineId.toLowerCase()
        );
        if (!hoveredNode || !hoveredNode.realtime.isOnline) {
          nextHover = null;
        } else {
          const sf = hoveredNode.realtime.screenshotFrame;
          const gotNewFrame =
            (sf.framesRxCount ?? 0) > nextHover.baselineFrameCount ||
            (typeof sf.width === 'number' &&
              typeof nextHover.baselineWidth === 'number' &&
              sf.width > nextHover.baselineWidth);
          const nextUnsupported = Boolean(
            hoveredNode.realtime.captureInterval?.unsupportedNotice
          );
          if (
            (gotNewFrame && !nextHover.receivedHdFrame) ||
            nextUnsupported !== Boolean(nextHover.unsupportedFallback)
          ) {
            nextHover = {
              ...nextHover,
              receivedHdFrame: nextHover.receivedHdFrame || gotNewFrame,
              unsupportedFallback: nextUnsupported,
            };
          }
        }
      }
      return {
        ...prev,
        machines: nextMachines,
        hoverPreview: nextHover,
      };
    });
  }

  getLatestFrameInMemory(clientId: string): string | undefined {
    return this.latestFrameImageByClientId.get(clientId);
  }

  private persistPreferences(): void {
    writeJsonStorage(getPrefsKey(this.state.context), {
      tileZoomPct: this.state.tileZoomPct,
      gridSettings: this.state.gridSettings,
      imageQuality: this.state.imageQuality,
      captureIntervalMode: this.state.captureIntervalMode,
      sortMode: this.state.sortMode,
    });
  }

  private getAckDropRate(clientId: string): number {
    const hist = this.ackOutcomeHistory.get(clientId);
    if (!hist || hist.length === 0) return 0;
    const failed = hist.filter((ok) => !ok).length;
    return Math.round((failed / hist.length) * 100) / 100;
  }

  computeAutoCapturePolicy(
    node: MonitorMachineNode,
    opts?: { visibleCount?: number; isRemoteFocused?: boolean }
  ): {
    effectiveIntervalMs: number;
    paused: boolean;
    qualityHint: MonitorImageQuality;
    ackDropRate: number;
    reason: string;
  } {
    const ackDropRate = this.getAckDropRate(node.realtime.clientId);
    if (!node.realtime.isOnline) {
      return {
        effectiveIntervalMs: 0,
        paused: true,
        qualityHint: 'low',
        ackDropRate,
        reason: 'Máy mất kết nối — tạm dừng gửi ảnh, giữ heartbeat',
      };
    }

    const visibleCount =
      opts?.visibleCount ??
      this.state.machines.filter((m) => !m.hiddenFromGrid && m.realtime.isOnline).length;
    const isRemoteFocused =
      opts?.isRemoteFocused ??
      Boolean(
        this.state.remoteViewer.isOpen &&
          (this.state.remoteViewer.machineId === node.topology.machineId ||
            this.state.remoteViewer.machineId === node.realtime.clientId)
      );
    const latencyMs = node.topology.latencyMs;
    const routeType = node.topology.connectionType;

    if (
      latencyMs >= 80 ||
      ackDropRate >= 0.2 ||
      (routeType === 'Routed' && latencyMs >= 45)
    ) {
      const slowMs = latencyMs >= 150 || ackDropRate >= 0.35 ? 2000 : 1200;
      return {
        effectiveIntervalMs: slowMs,
        paused: false,
        qualityHint: 'low',
        ackDropRate,
        reason: `Mạng yếu (${routeType}, ${latencyMs}ms, rớt ACK ${Math.round(ackDropRate * 100)}%) — tự lùi về ${slowMs}ms`,
      };
    }

    if (isRemoteFocused && latencyMs < 50 && ackDropRate < 0.1) {
      return {
        effectiveIntervalMs: 500,
        paused: false,
        qualityHint: 'high',
        ackDropRate,
        reason: `Đang xem lớn 1 máy & mạng tốt (${routeType}, ${latencyMs}ms) — ưu tiên 0.5s`,
      };
    }

    if (
      (routeType === 'LAN' || latencyMs <= 25) &&
      ackDropRate < 0.05 &&
      visibleCount <= 8
    ) {
      return {
        effectiveIntervalMs: 500,
        paused: false,
        qualityHint: 'medium',
        ackDropRate,
        reason: `Mạng tốt (${routeType}, ${latencyMs}ms) & ${visibleCount} máy — ưu tiên 0.5s`,
      };
    }

    return {
      effectiveIntervalMs: 1000,
      paused: false,
      qualityHint: routeType === 'LAN' ? 'medium' : 'low',
      ackDropRate,
      reason:
        visibleCount > 8
          ? `Phòng đông (${visibleCount} máy, ${routeType}) — giữ 1s để tránh nghẽn`
          : `Mạng trung bình (${routeType}, ${latencyMs}ms) — giữ 1s`,
    };
  }

  getState(): ClassMonitorState {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    this.listeners.forEach((listener) => listener());
  }

  setState(updater: (prev: ClassMonitorState) => ClassMonitorState): void {
    this.state = updater(this.state);
    this.notify();
  }

  startRealtimeTick(): void {
    if (this.tickTimer) return;
    this.tickTimer = setInterval(() => {
      if (this.state.autoTickEnabled) {
        this.tickRealtimeStatus(false);
      }
    }, this.state.tickIntervalMs);
  }

  stopRealtimeTick(): void {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    this.cancelPendingScreenFrames();
    if (this.hoverDebounceTimer) {
      clearTimeout(this.hoverDebounceTimer);
      this.hoverDebounceTimer = null;
    }
    if (this.hoverTtlTimer) {
      clearTimeout(this.hoverTtlTimer);
      this.hoverTtlTimer = null;
    }
  }

  setAutoTickEnabled(enabled: boolean): void {
    this.setState((prev) => ({
      ...prev,
      autoTickEnabled: enabled,
    }));
  }

  tickRealtimeStatus(forceImmediate = false): void {
    const now = new Date().toISOString();
    const appsPool = [
      'Scratch 3.0',
      'Python IDLE',
      'Google Chrome — OLM',
      'Microsoft Word',
      'Code.org',
      'Paint',
    ];

    let hasReconnect = false;
    const currentOnlineIds = new Set<string>();

    this.setState((prev) => {
      const nextMachines = prev.machines.map((node, idx) => {
        if (!node.realtime.isOnline) {
          return node;
        }
        currentOnlineIds.add(node.topology.machineId);

        // Phát hiện máy vừa kết nối lại từ trạng thái ngoại tuyến trước đó
        if (!this.prevOnlineMachineIds.has(node.topology.machineId)) {
          hasReconnect = true;
        }

        // Không ghi đè dữ liệu ngẫu nhiên lên máy con kết nối LAN thật
        if (!node.isSimulatedMock) {
          return node;
        }

        const cpuRandom = Math.floor(10 + Math.random() * 35);
        const ramRandom = Math.floor(35 + Math.random() * 25);
        const randomApp = appsPool[(idx + Math.floor(Date.now() / 30000)) % appsPool.length];

        return {
          ...node,
          realtime: {
            ...node.realtime,
            lastHeartbeatAt: now,
            screenshotFrame: {
              ...node.realtime.screenshotFrame,
              capturedAt: now,
              activeApp: node.realtime.screenshotFrame.activeApp || randomApp,
              cpuPct: cpuRandom,
              ramPct: ramRandom,
            },
          },
        };
      });

      this.prevOnlineMachineIds = currentOnlineIds;

      // Khi có máy con kết nối lại, tự động chuyển về Tab 1 ('online') nếu đang ở tab ngoại tuyến
      const nextFilter =
        hasReconnect && prev.filterMode === 'offline' ? 'online' : prev.filterMode;

      return {
        ...prev,
        filterMode: nextFilter,
        lastTickAt: now,
        machines: nextMachines,
      };
    });
  }

  toggleMachineSelection(machineId: string): void {
    this.setState((prev) => {
      const exists = prev.selectedMachineIds.includes(machineId);
      const next = exists
        ? prev.selectedMachineIds.filter((id) => id !== machineId)
        : [...prev.selectedMachineIds, machineId];
      return {
        ...prev,
        selectedMachineIds: next,
      };
    });
  }

  selectAllVisible(): void {
    this.setState((prev) => {
      const visible = prev.machines.filter((m) => {
        if (m.hiddenFromGrid) return false;
        if (prev.filterMode === 'online') return m.realtime.isOnline;
        if (prev.filterMode === 'offline') return !m.realtime.isOnline;
        if (prev.filterMode === 'help_pending')
          return m.realtime.isOnline && m.realtime.helpRequest.hasHelp;
        if (prev.filterMode === 'locked')
          return (
            m.realtime.isOnline &&
            (m.realtime.activeLocks.screenLocked ||
              m.realtime.activeLocks.screenCurtained ||
              m.realtime.activeLocks.inputLocked)
          );
        return true;
      });
      return {
        ...prev,
        selectedMachineIds: visible.map((m) => m.topology.machineId),
      };
    });
  }

  selectMachines(ids: string[], mode: 'replace' | 'add' | 'toggle' = 'replace'): void {
    this.setState((prev) => {
      let next: string[];
      if (mode === 'replace') {
        next = Array.from(new Set(ids));
      } else if (mode === 'add') {
        next = Array.from(new Set([...prev.selectedMachineIds, ...ids]));
      } else {
        const set = new Set(prev.selectedMachineIds);
        ids.forEach((id) => {
          if (set.has(id)) set.delete(id);
          else set.add(id);
        });
        next = Array.from(set);
      }
      return {
        ...prev,
        selectedMachineIds: next,
      };
    });
  }

  clearSelection(): void {
    this.setState((prev) => ({
      ...prev,
      selectedMachineIds: [],
    }));
  }

  setApplyToAllWhenEmpty(val: boolean): void {
    this.setState((prev) => ({
      ...prev,
      applyToAllWhenEmpty: val,
    }));
  }

  setFilterMode(mode: MonitorGridFilter): void {
    this.setState((prev) => ({
      ...prev,
      filterMode: mode,
    }));
  }

  setSortMode(sortMode: MonitorSortMode): void {
    this.setState((prev) => ({
      ...prev,
      sortMode,
    }));
    this.persistPreferences();
  }

  setImageQuality(imageQuality: MonitorImageQuality): void {
    this.clearHoverBaselineWithoutRestore();
    this.setState((prev) => ({
      ...prev,
      imageQuality,
      hoverPreview: null,
    }));
    this.persistPreferences();
    if (this.isSoloRemoteActive()) {
      if (this.soloStreamBaseline) {
        this.soloStreamBaseline = {
          ...this.soloStreamBaseline,
          imageQuality,
        };
      }
      return;
    }
    this.emitStreamPolicy();
  }

  setCaptureIntervalMode(
    mode: CaptureIntervalMode,
    explicitTargetIds?: string[]
  ): CommandDispatchOutcome {
    if (this.isSoloRemoteActive()) {
      this.setState((prev) => ({
        ...prev,
        captureIntervalMode: mode,
      }));
      this.persistPreferences();
      if (this.soloStreamBaseline) {
        this.soloStreamBaseline = {
          ...this.soloStreamBaseline,
          captureIntervalMode: mode,
        };
      }
      return {
        commandId: uid('solo_deferred_cap'),
        commandType: 'set_capture_interval',
        commandLabel: COMMAND_LABELS.set_capture_interval ?? 'set_capture_interval',
        resolvedTargetIds: [],
        results: [],
        successCount: 0,
        errorCount: 0,
        dispatchedAt: new Date().toISOString(),
      };
    }
    const scope: 'selected' | 'all' =
      explicitTargetIds && explicitTargetIds.length > 0
        ? 'selected'
        : this.state.selectedMachineIds.length > 0
        ? 'selected'
        : 'all';
    const lanSessions = browserLanBridgeClient.getSessions();
    const lanClientIds = new Set(lanSessions.map((s) => s.clientId.toLowerCase()));
    const machineTargets = this.state.machines
      .filter(
        (m) =>
          !m.hiddenFromGrid &&
          !(
            isSampleMachineId(m.topology.machineId) &&
            !lanClientIds.has(m.realtime.clientId.toLowerCase())
          )
      )
      .map((m) => m.realtime.clientId || m.topology.machineId);
    const onlineLanTargets = lanSessions
      .filter((s) => s.status === 'online')
      .map((s) => s.clientId);
    const targetIds =
      explicitTargetIds && explicitTargetIds.length > 0
        ? explicitTargetIds
        : this.state.selectedMachineIds.length > 0
        ? this.state.selectedMachineIds
        : Array.from(new Set([...onlineLanTargets, ...machineTargets]));

    this.setState((prev) => ({
      ...prev,
      captureIntervalMode: mode,
    }));
    this.persistPreferences();
    return this.dispatchMonitorCommand('set_capture_interval', targetIds, {
      captureMode: mode,
      scope,
      qualityHint: this.state.imageQuality,
    });
  }

  private resolveCaptureCommandForClient(
    clientId: string,
    preferred: CaptureCompatCommand = 'capture.config'
  ): CaptureCompatCommand {
    const localUnsupported = this.unsupportedCaptureCommandsByClientId.get(clientId);
    const bridgePreferred = browserLanBridgeClient.getPreferredCaptureCommand(
      clientId,
      preferred
    );
    const bridgeUnsupported = new Set(
      browserLanBridgeClient.getUnsupportedCommands(clientId)
    );
    const isBlocked = (cmd: CaptureCompatCommand) =>
      Boolean(localUnsupported?.has(cmd) || bridgeUnsupported.has(cmd));

    if (!isBlocked(bridgePreferred)) {
      return bridgePreferred;
    }
    for (const candidate of CAPTURE_COMPAT_COMMANDS) {
      if (!isBlocked(candidate)) {
        return candidate;
      }
    }
    return bridgePreferred;
  }

  private partitionBackgroundLanTargets(ids: string[]): {
    eligible: string[];
    skippedCount: number;
    simulatedCount: number;
    unregisteredCount: number;
  } {
    const sessions = browserLanBridgeClient.getSessions();
    const hasLanCatalog = browserLanBridgeClient.isConnected() || sessions.length > 0;
    const sessionByKey = new Map<string, (typeof sessions)[number]>();
    for (const sess of sessions) {
      sessionByKey.set(sess.clientId, sess);
      sessionByKey.set(sess.clientId.toLowerCase(), sess);
      if (sess.machineName) {
        sessionByKey.set(sess.machineName.toLowerCase(), sess);
      }
    }

    const eligible: string[] = [];
    const seen = new Set<string>();
    let simulatedCount = 0;
    let unregisteredCount = 0;

    for (const rawId of ids) {
      const cid = rawId.trim();
      if (!cid || cid === '*') continue;
      const node = this.state.machines.find(
        (m) =>
          m.realtime.clientId === cid ||
          m.topology.machineId === cid ||
          m.topology.machineName === cid
      );
      if (isSimulatedClientId(cid)) {
        simulatedCount += 1;
        continue;
      }

      if (hasLanCatalog) {
        const sess = sessionByKey.get(cid) ?? sessionByKey.get(cid.toLowerCase());
        if (!sess || sess.status !== 'online') {
          if (node?.isSimulatedMock) {
            simulatedCount += 1;
          } else {
            unregisteredCount += 1;
          }
          continue;
        }
        if (!seen.has(sess.clientId)) {
          seen.add(sess.clientId);
          eligible.push(sess.clientId);
        }
      } else {
        if (!seen.has(cid)) {
          seen.add(cid);
          eligible.push(cid);
        }
      }
    }

    return {
      eligible,
      skippedCount: simulatedCount + unregisteredCount,
      simulatedCount,
      unregisteredCount,
    };
  }

  private emitCaptureCompatCommand(params: {
    compatCmd: CaptureCompatCommand;
    clientId: string;
    correlationId: string;
    requestId: string;
    campusId: string;
    classId: string;
    sessionId: string;
    mode: CaptureIntervalMode | 'thumbnail' | 'remote_control';
    effectiveIntervalMs: number;
    qualityHint: MonitorImageQuality;
    quality?: MonitorImageQuality | number;
    qualityPreset?: RemoteQualityPreset;
    fps: number;
    targetFps?: number;
    maxWidth: number;
    maxHeight?: number;
    profile?: LanNetworkProfile;
    tuningMode?: RemoteTuningMode;
    preferDirtyTiles?: boolean;
    paused: boolean;
    priority: 'background' | 'focused';
    scope: 'selected' | 'all';
    reason: string;
    latencyMs?: number;
    routeType?: 'LAN' | 'Wi-Fi' | 'Routed';
    ackDropRate?: number;
    visibleCount?: number;
    hoverPreview?: boolean;
    sessionEpoch?: number;
    disableLocalIme?: boolean;
    imeMode?: 'neutral' | 'restore';
    imeAction?: 'suspend' | 'restore';
  }): void {
    const basePayload: Record<string, unknown> = {
      commandId: params.requestId,
      requestId: params.requestId,
      correlationId: params.correlationId,
      campusId: params.campusId,
      classId: params.classId,
      sessionId: params.sessionId,
      clientId: params.clientId,
      ...(typeof params.sessionEpoch === 'number'
        ? { sessionEpoch: params.sessionEpoch }
        : {}),
      ...(typeof params.disableLocalIme === 'boolean'
        ? { disableLocalIme: params.disableLocalIme }
        : {}),
      ...(params.imeMode ? { imeMode: params.imeMode } : {}),
      ...(params.imeAction ? { imeAction: params.imeAction } : {}),
      mode: params.mode,
      effectiveIntervalMs: params.effectiveIntervalMs,
      quality: params.quality ?? params.qualityHint,
      qualityHint: params.qualityHint,
      ...(params.qualityPreset ? { qualityPreset: params.qualityPreset } : {}),
      ...(params.profile ? { profile: params.profile } : {}),
      ...(params.tuningMode ? { tuningMode: params.tuningMode } : {}),
      ...(typeof params.preferDirtyTiles === 'boolean'
        ? { preferDirtyTiles: params.preferDirtyTiles }
        : {}),
      fps: params.fps,
      ...(typeof params.targetFps === 'number' ? { targetFps: params.targetFps } : {}),
      maxWidth: params.maxWidth,
      ...(typeof params.maxHeight === 'number' ? { maxHeight: params.maxHeight } : {}),
      paused: params.paused,
      priority: params.priority,
      targetClientIds: [params.clientId],
      scope: params.scope,
      reason: params.reason,
      ...(typeof params.hoverPreview === 'boolean'
        ? { hoverPreview: params.hoverPreview }
        : {}),
      ...(typeof params.latencyMs === 'number' ? { latencyMs: params.latencyMs } : {}),
      ...(params.routeType ? { routeType: params.routeType } : {}),
      ...(typeof params.ackDropRate === 'number'
        ? { ackDropRate: params.ackDropRate }
        : {}),
      ...(typeof params.visibleCount === 'number'
        ? { visibleCount: params.visibleCount }
        : {}),
    };

    this.lastCaptureCmdByRequestId.set(params.requestId, params.compatCmd);
    if (params.compatCmd === 'set_stream_quality') {
      eventBus.emit({
        fromModule: 'class-management:class-monitor',
        channel: 'command',
        eventOrCommand: 'machine_control_command',
        targetMachineIds: [params.clientId],
        correlationId: params.correlationId,
        payload: {
          ...basePayload,
          commandType: 'set_stream_quality',
          action: 'set_stream_quality',
        },
      });
      return;
    }

    eventBus.emit({
      fromModule: 'class-management:class-monitor',
      channel: 'command',
      eventOrCommand: params.compatCmd,
      targetMachineIds: [params.clientId],
      correlationId: params.correlationId,
      payload: basePayload,
    });
  }

  setTileZoomPct(pct: number): void {
    const clamped = clamp(Math.round(pct), 70, 140);
    this.setState((prev) => ({
      ...prev,
      tileZoomPct: clamped,
    }));
    this.persistPreferences();
  }

  updateGridSettings(patch: Partial<MonitorGridSettings>): void {
    this.setState((prev) => ({
      ...prev,
      gridSettings: {
        ...prev.gridSettings,
        ...patch,
      },
    }));
    this.persistPreferences();
  }

  private emitStreamPolicy(): void {
    const { imageQuality, remoteViewer, gridSettings, machines, context } = this.state;
    const preset = QUALITY_PRESETS[imageQuality];
    const onlineIds = machines
      .filter((m) => m.realtime.isOnline)
      .map((m) => m.realtime.clientId);

    const { eligible } = this.partitionBackgroundLanTargets(onlineIds);
    if (eligible.length === 0) return;

    const effectiveMode = this.state.captureIntervalMode;
    const effectiveIntervalMs =
      effectiveMode === '500ms'
        ? 500
        : effectiveMode === '1000ms'
        ? 1000
        : Math.max(500, Math.round(1000 / Math.max(0.5, preset.fps)));

    if (remoteViewer.isOpen && remoteViewer.machineId) {
      const focusedNode = machines.find(
        (m) =>
          m.topology.machineId === remoteViewer.machineId ||
          m.realtime.clientId === remoteViewer.machineId
      );
      const focusedClientId = focusedNode?.realtime.clientId ?? remoteViewer.machineId;
      const focusedEligible = eligible.find(
        (id) => id === focusedClientId || id.toLowerCase() === focusedClientId.toLowerCase()
      );
      const bgIds = eligible.filter((id) => id !== focusedEligible);

      if (!this.isSoloRemoteActive() && focusedEligible) {
        const corrId = uid('stream_focus');
        const compatCmd = this.resolveCaptureCommandForClient(
          focusedEligible,
          'screen.stream_policy'
        );
        this.emitCaptureCompatCommand({
          compatCmd,
          clientId: focusedEligible,
          correlationId: corrId,
          requestId: corrId,
          campusId: context.campusId,
          classId: context.classId,
          sessionId: context.sessionId,
          mode: effectiveMode,
          effectiveIntervalMs: 500,
          qualityHint: imageQuality === 'low' ? 'medium' : 'high',
          fps: 12,
          maxWidth: 1280,
          paused: false,
          priority: 'focused',
          scope: 'selected',
          reason: 'Ưu tiên máy đang mở Xem & Điều khiển từ xa',
        });
      }

      for (const bgId of bgIds) {
        const corrId = uid('stream_bg');
        const compatCmd = this.resolveCaptureCommandForClient(
          bgId,
          'screen.stream_policy'
        );
        this.emitCaptureCompatCommand({
          compatCmd,
          clientId: bgId,
          correlationId: corrId,
          requestId: corrId,
          campusId: context.campusId,
          classId: context.classId,
          sessionId: context.sessionId,
          mode: effectiveMode,
          effectiveIntervalMs: gridSettings.pauseBackgroundDuringRemote ? 0 : 2000,
          qualityHint: 'low',
          fps: gridSettings.pauseBackgroundDuringRemote ? 0 : 0.5,
          maxWidth: 320,
          paused: gridSettings.pauseBackgroundDuringRemote,
          priority: 'background',
          scope: 'all',
          reason: 'Giảm tải ảnh nền khi đang mở 1 máy lớn',
        });
      }
      return;
    }

    const captureFps =
      effectiveMode === '500ms'
        ? 2
        : effectiveMode === '1000ms'
        ? 1
        : preset.fps;

    for (const cid of eligible) {
      const corrId = uid('stream_grid');
      const compatCmd = this.resolveCaptureCommandForClient(cid, 'screen.stream_policy');
      this.emitCaptureCompatCommand({
        compatCmd,
        clientId: cid,
        correlationId: corrId,
        requestId: corrId,
        campusId: context.campusId,
        classId: context.classId,
        sessionId: context.sessionId,
        mode: effectiveMode,
        effectiveIntervalMs,
        qualityHint: imageQuality,
        fps: captureFps,
        maxWidth: preset.maxWidth,
        paused: false,
        priority: 'background',
        scope: 'all',
        reason: 'Đồng bộ chính sách luồng ảnh nền',
      });
    }
  }

  private clearHoverBaselineWithoutRestore(): void {
    if (this.hoverDebounceTimer) {
      clearTimeout(this.hoverDebounceTimer);
      this.hoverDebounceTimer = null;
    }
    if (this.hoverTtlTimer) {
      clearTimeout(this.hoverTtlTimer);
      this.hoverTtlTimer = null;
    }
    this.pendingHoverTargetId = null;
    this.activeHoverBaseline = null;
  }

  /**
   * Hover-Boost preview: debounce 500ms, tuyệt đối KHÔNG mở RemoteViewerModal.
   * Khi kích hoạt chỉ nâng capture.config cho đúng 1 clientId (scope: 'selected'),
   * tự trả về cấu hình nền khi rời chuột hoặc sau TTL 9s.
   */
  startHoverPreview(machineOrClientId: string): void {
    const targetKey = machineOrClientId.trim();
    if (!targetKey || this.isSoloRemoteActive()) return;

    if (this.hoverDebounceTimer) {
      clearTimeout(this.hoverDebounceTimer);
      this.hoverDebounceTimer = null;
    }
    this.pendingHoverTargetId = targetKey;
    this.hoverDebounceTimer = setTimeout(() => {
      this.hoverDebounceTimer = null;
      this.activateHoverPreview(targetKey);
    }, HOVER_BOOST_DEBOUNCE_MS);
  }

  stopHoverPreview(machineOrClientId?: string): void {
    const targetLower = machineOrClientId?.trim().toLowerCase();
    if (
      this.hoverDebounceTimer &&
      (!targetLower || this.pendingHoverTargetId?.toLowerCase() === targetLower)
    ) {
      clearTimeout(this.hoverDebounceTimer);
      this.hoverDebounceTimer = null;
      this.pendingHoverTargetId = null;
    }

    const active = this.activeHoverBaseline;
    const currentPreview = this.state.hoverPreview;
    if (!active && !currentPreview) return;

    if (targetLower) {
      const matchesActive =
        active &&
        (active.clientId.toLowerCase() === targetLower ||
          active.machineId.toLowerCase() === targetLower);
      const matchesPreview =
        currentPreview &&
        (currentPreview.clientId.toLowerCase() === targetLower ||
          currentPreview.machineId.toLowerCase() === targetLower);
      if (!matchesActive && !matchesPreview) return;
    }

    this.restoreHoverPreview();
  }

  private activateHoverPreview(machineOrClientId: string): void {
    if (this.isSoloRemoteActive()) return;
    const lower = machineOrClientId.toLowerCase();
    const node = this.state.machines.find(
      (m) =>
        m.realtime.clientId.toLowerCase() === lower ||
        m.topology.machineId.toLowerCase() === lower
    );
    if (!node || !node.realtime.isOnline || node.isSimulatedMock) return;

    const cid = node.realtime.clientId?.trim();
    if (!cid || isSimulatedClientId(cid)) return;

    const cap = node.realtime.captureInterval;
    if (cap && cap.effectiveIntervalMs <= 0) return;

    // Nếu đang hover máy khác, hoàn nguyên máy cũ trước khi boost máy mới
    if (
      this.activeHoverBaseline &&
      this.activeHoverBaseline.clientId.toLowerCase() !== cid.toLowerCase()
    ) {
      this.restoreHoverPreview();
    }

    const nowMs = Date.now();
    const lastClientSent = this.lastHoverBoostSentAtByClientId.get(cid.toLowerCase()) ?? 0;
    const inCooldown =
      nowMs - lastClientSent < HOVER_BOOST_CLIENT_COOLDOWN_MS ||
      nowMs - this.lastHoverGlobalSentAtMs < HOVER_BOOST_GLOBAL_GAP_MS;

    const alreadyBoostedSame =
      this.activeHoverBaseline?.clientId.toLowerCase() === cid.toLowerCase();

    const sf = node.realtime.screenshotFrame;
    const startedAt = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + HOVER_BOOST_TTL_MS).toISOString();

    if (this.hoverTtlTimer) {
      clearTimeout(this.hoverTtlTimer);
      this.hoverTtlTimer = null;
    }

    if (!alreadyBoostedSame && !inCooldown) {
      const baseMode = cap?.mode ?? this.state.captureIntervalMode;
      const baseQuality = cap?.qualityHint ?? this.state.imageQuality;
      const baseIntervalMs =
        cap?.effectiveIntervalMs ??
        (baseMode === '500ms'
          ? 500
          : baseMode === '1000ms'
          ? 1000
          : Math.max(500, Math.round(1000 / Math.max(0.5, QUALITY_PRESETS[baseQuality].fps))));
      const basePreset = QUALITY_PRESETS[baseQuality] ?? QUALITY_PRESETS.auto;
      const baseFps =
        baseIntervalMs > 0
          ? Math.max(0.5, Math.round((1000 / baseIntervalMs) * 10) / 10)
          : basePreset.fps;

      this.activeHoverBaseline = {
        clientId: cid,
        machineId: node.topology.machineId,
        mode: baseMode,
        effectiveIntervalMs: baseIntervalMs,
        qualityHint: baseQuality,
        maxWidth: basePreset.maxWidth,
        fps: baseFps,
        paused: baseIntervalMs <= 0,
      };
      this.lastHoverBoostSentAtByClientId.set(cid.toLowerCase(), nowMs);
      this.lastHoverGlobalSentAtMs = nowMs;

      const corrId = uid('hover_boost');
      const compatCmd = this.resolveCaptureCommandForClient(cid, 'capture.config');
      const { context } = this.state;
      this.captureDispatchContextByCorrelation.set(corrId, {
        mode: '500ms',
        scope: 'selected',
        qualityHint: 'high',
        visibleCount: 1,
        campusId: context.campusId,
        classId: context.classId,
        sessionId: context.sessionId,
      });
      this.attemptedCaptureByCorrelationClient.set(
        `${corrId}::${cid}`,
        new Set([compatCmd])
      );
      this.emitCaptureCompatCommand({
        compatCmd,
        clientId: cid,
        correlationId: corrId,
        requestId: corrId,
        campusId: context.campusId,
        classId: context.classId,
        sessionId: context.sessionId,
        mode: '500ms',
        effectiveIntervalMs: 500,
        qualityHint: 'high',
        fps: HOVER_BOOST_FPS,
        maxWidth: HOVER_BOOST_MAX_WIDTH,
        paused: false,
        priority: 'focused',
        scope: 'selected',
        hoverPreview: true,
        reason: 'Nâng chất lượng xem trước tạm thời (Hover-Boost)',
        latencyMs: node.topology.latencyMs,
        routeType: node.topology.connectionType,
        ackDropRate: this.getAckDropRate(cid),
        visibleCount: 1,
      });
    }

    this.hoverTtlTimer = setTimeout(() => {
      this.hoverTtlTimer = null;
      this.restoreHoverPreview();
    }, HOVER_BOOST_TTL_MS);

    this.setState((prev) => ({
      ...prev,
      hoverPreview: {
        clientId: cid,
        machineId: node.topology.machineId,
        startedAt,
        expiresAt,
        baselineFrameCount: sf.framesRxCount ?? 0,
        baselineFrameBytes: sf.lastFrameBytes ?? 0,
        baselineWidth: sf.width,
        baselineHeight: sf.height,
        receivedHdFrame: false,
        unsupportedFallback: Boolean(cap?.unsupportedNotice),
      },
    }));
  }

  private restoreHoverPreview(opts?: { skipSend?: boolean }): void {
    if (this.hoverTtlTimer) {
      clearTimeout(this.hoverTtlTimer);
      this.hoverTtlTimer = null;
    }
    const baseline = this.activeHoverBaseline;
    this.activeHoverBaseline = null;

    if (this.state.hoverPreview) {
      this.setState((prev) => ({
        ...prev,
        hoverPreview: null,
      }));
    }

    if (!baseline || opts?.skipSend || this.isSoloRemoteActive()) return;

    const node = this.state.machines.find(
      (m) => m.realtime.clientId.toLowerCase() === baseline.clientId.toLowerCase()
    );
    if (!node || !node.realtime.isOnline || node.isSimulatedMock) return;

    const { context } = this.state;
    const corrId = uid('hover_restore');
    const compatCmd = this.resolveCaptureCommandForClient(
      baseline.clientId,
      'capture.config'
    );
    this.emitCaptureCompatCommand({
      compatCmd,
      clientId: baseline.clientId,
      correlationId: corrId,
      requestId: corrId,
      campusId: context.campusId,
      classId: context.classId,
      sessionId: context.sessionId,
      mode: baseline.mode,
      effectiveIntervalMs: baseline.effectiveIntervalMs,
      qualityHint: baseline.qualityHint,
      fps: baseline.fps,
      maxWidth: baseline.maxWidth,
      paused: baseline.paused,
      priority: 'background',
      scope: 'selected',
      hoverPreview: false,
      reason: 'Khôi phục cấu hình nền sau khi rời chuột (Hover-Boost)',
      latencyMs: node.topology.latencyMs,
      routeType: node.topology.connectionType,
      ackDropRate: this.getAckDropRate(baseline.clientId),
    });
  }

  private snapshotBaselineForSoloStream(
    targetClientId: string,
    targetMachineId: string
  ): void {
    const { captureIntervalMode, imageQuality, machines } = this.state;
    const presetFallback = QUALITY_PRESETS[imageQuality];
    const perClientConfig: Record<
      string,
      {
        mode: CaptureIntervalMode;
        effectiveIntervalMs: number;
        qualityHint: MonitorImageQuality;
        fps: number;
        maxWidth: number;
      }
    > = {};
    const pausedClientIds: string[] = [];

    for (const m of machines) {
      if (!m.realtime.isOnline || m.isSimulatedMock) continue;
      const cid = m.realtime.clientId?.trim();
      if (!cid) continue;
      const cap = m.realtime.captureInterval;
      const mode = cap?.mode ?? captureIntervalMode;
      const qualityHint = cap?.qualityHint ?? imageQuality;
      const basePreset = QUALITY_PRESETS[qualityHint] ?? presetFallback;
      const effectiveIntervalMs =
        cap && cap.effectiveIntervalMs > 0
          ? cap.effectiveIntervalMs
          : mode === '500ms'
          ? 500
          : mode === '1000ms'
          ? 1000
          : Math.max(500, Math.round(1000 / Math.max(0.5, basePreset.fps)));
      const fps =
        mode === '500ms'
          ? 2
          : mode === '1000ms'
          ? 1
          : Math.max(0.5, Math.round((1000 / effectiveIntervalMs) * 10) / 10);
      perClientConfig[cid.toLowerCase()] = {
        mode,
        effectiveIntervalMs,
        qualityHint,
        fps,
        maxWidth: basePreset.maxWidth,
      };
      if (cid.toLowerCase() !== targetClientId.toLowerCase()) {
        pausedClientIds.push(cid);
      }
    }

    this.soloStreamBaseline = {
      targetClientId,
      targetMachineId,
      pausedClientIds,
      captureIntervalMode,
      imageQuality,
      perClientConfig,
    };
  }

  private emitSoloFocusConfig(
    targetClientId: string,
    qualityPreset: RemoteQualityPreset,
    sessionEpoch: number
  ): void {
    const { context, machines, remoteViewer } = this.state;
    const node = machines.find(
      (m) => m.realtime.clientId.toLowerCase() === targetClientId.toLowerCase()
    );
    if (!node || !node.realtime.isOnline || node.isSimulatedMock) return;
    const cfg = REMOTE_QUALITY_PRESETS[qualityPreset] ?? REMOTE_QUALITY_PRESETS.auto;
    const maxHeight =
      cfg.maxWidth >= 2400
        ? 1440
        : cfg.maxWidth >= 1800
        ? 1080
        : cfg.maxWidth >= 1100
        ? 720
        : 480;
    const corrId = uid('solo_focus');
    this.remoteControlReadyByClientId.set(node.realtime.clientId.toLowerCase(), false);
    this.emitCaptureCompatCommand({
      compatCmd: 'capture.config',
      clientId: node.realtime.clientId,
      correlationId: corrId,
      requestId: corrId,
      campusId: context.campusId,
      classId: context.classId,
      sessionId: context.sessionId,
      mode: 'remote_control',
      effectiveIntervalMs: cfg.effectiveIntervalMs,
      quality: cfg.quality,
      qualityHint: cfg.qualityHint,
      qualityPreset,
      profile: remoteViewer.linkProfile ?? 'lan_fast',
      tuningMode: remoteViewer.tuningMode ?? 'auto',
      preferDirtyTiles: true,
      fps: cfg.fps,
      targetFps: cfg.fps,
      maxWidth: cfg.maxWidth,
      maxHeight,
      paused: false,
      priority: 'focused',
      scope: 'selected',
      reason: `Solo Stream điều khiển từ xa (${cfg.label}) [epoch:${sessionEpoch}]`,
      latencyMs: node.topology.latencyMs,
      routeType: node.topology.connectionType,
      ackDropRate: this.getAckDropRate(node.realtime.clientId),
      sessionEpoch,
      disableLocalIme: true,
      imeMode: 'neutral',
      imeAction: 'suspend',
    });
  }

  private emitSoloPauseForClient(clientId: string): void {
    const clean = clientId.trim();
    if (!clean || isSimulatedClientId(clean)) return;
    const { context, machines } = this.state;
    const node = machines.find(
      (m) => m.realtime.clientId.toLowerCase() === clean.toLowerCase()
    );
    if (node && (!node.realtime.isOnline || node.isSimulatedMock)) return;
    const targetCid = node?.realtime.clientId ?? clean;
    const corrId = uid('solo_pause');
    const compatCmd = this.resolveCaptureCommandForClient(targetCid, 'capture.config');
    this.emitCaptureCompatCommand({
      compatCmd,
      clientId: targetCid,
      correlationId: corrId,
      requestId: corrId,
      campusId: context.campusId,
      classId: context.classId,
      sessionId: context.sessionId,
      mode: 'thumbnail',
      effectiveIntervalMs: 0,
      qualityHint: 'low',
      fps: 0,
      maxWidth: 320,
      paused: true,
      priority: 'background',
      scope: 'selected',
      reason: 'Tạm dừng ảnh thu nhỏ khi đang Solo Stream máy khác',
      latencyMs: node?.topology.latencyMs,
      routeType: node?.topology.connectionType,
      ackDropRate: this.getAckDropRate(targetCid),
    });
  }

  /** Khôi phục thumbnail toàn lớp & gửi remote.stop an toàn (bọc try/finally chống kẹt trạng thái). */
  restoreClassThumbnailsFromSoloStream(opts?: { keepModalOpen?: boolean; disconnectNotice?: string }): void {
    const baseline = this.soloStreamBaseline;
    const targetMachineId = this.state.remoteViewer.machineId;
    const targetNode = targetMachineId
      ? this.state.machines.find(
          (m) =>
            m.topology.machineId === targetMachineId ||
            m.realtime.clientId.toLowerCase() === targetMachineId.toLowerCase()
        )
      : undefined;
    const targetClientId =
      baseline?.targetClientId ?? targetNode?.realtime.clientId ?? null;

    const { context, captureIntervalMode, imageQuality, machines } = this.state;

    try {
      // 0. Hủy mọi frame chờ vẽ & xóa sạch buffer 1-1 trước khi khôi phục lưới lớp
      this.cancelPendingScreenFrames();
      this.lastSoloMetaSyncAtMs = 0;

      // 1. Gửi remote.stop / release_all tới máy đang điều khiển
      const closedRc = remoteControlSessionManager.closeSession();
      const stopTargetId = targetClientId || closedRc?.clientId;
      if (stopTargetId) {
        this.latestFrameImageByClientId.delete(stopTargetId);
        browserLanBridgeClient.clearSoloRemoteBuffer(stopTargetId);
      } else {
        browserLanBridgeClient.clearSoloRemoteBuffer();
      }
      if (stopTargetId && !isSimulatedClientId(stopTargetId)) {
        const stopCorrId = uid('release_all');
        eventBus.emit({
          fromModule: 'class-management:class-monitor',
          channel: 'command',
          eventOrCommand: 'remote.stop',
          targetMachineIds: [stopTargetId],
          correlationId: stopCorrId,
          payload: {
            commandId: stopCorrId,
            requestId: stopCorrId,
            correlationId: stopCorrId,
            clientId: stopTargetId,
            releaseMouseButtons: true,
            releaseModifiers: true,
            releaseKeys: true,
            releaseAll: true,
            disableLocalIme: false,
            imeMode: 'restore',
            imeAction: 'restore',
            sessionEpoch: closedRc?.sessionEpoch ?? 0,
            campusId: context.campusId,
            classId: context.classId,
            sessionId: context.sessionId,
            reason: 'Giải phóng phiên điều khiển 1-1 (release_all)',
            timestamp: Date.now(),
          },
        });
      }

      // 2. Gửi capture.config (mode: thumbnail, paused: false) khôi phục toàn bộ máy con đang online
      const savedMode = baseline?.captureIntervalMode ?? captureIntervalMode;
      const savedQuality = baseline?.imageQuality ?? imageQuality;
      const defaultPreset = QUALITY_PRESETS[savedQuality] ?? QUALITY_PRESETS.auto;
      const defaultIntervalMs =
        savedMode === '500ms'
          ? 500
          : savedMode === '1000ms'
          ? 1000
          : Math.max(500, Math.round(1000 / Math.max(0.5, defaultPreset.fps)));

      const restoreCandidates = new Map<
        string,
        { clientId: string; node?: MonitorMachineNode }
      >();
      for (const m of machines) {
        if (!m.realtime.isOnline || m.isSimulatedMock || !m.realtime.clientId) continue;
        restoreCandidates.set(m.realtime.clientId.toLowerCase(), {
          clientId: m.realtime.clientId,
          node: m,
        });
      }
      for (const sess of browserLanBridgeClient.getSessions()) {
        if (sess.status !== 'online' || isSimulatedClientId(sess.clientId)) continue;
        const key = sess.clientId.toLowerCase();
        if (!restoreCandidates.has(key)) {
          restoreCandidates.set(key, { clientId: sess.clientId });
        }
      }
      if (stopTargetId && !isSimulatedClientId(stopTargetId)) {
        const stopKey = stopTargetId.toLowerCase();
        if (!restoreCandidates.has(stopKey)) {
          restoreCandidates.set(stopKey, { clientId: stopTargetId, node: targetNode });
        }
      }

      for (const { clientId: cid, node } of restoreCandidates.values()) {
        const per = baseline?.perClientConfig[cid.toLowerCase()];
        const corrId = uid('solo_restore');
        const compatCmd = this.resolveCaptureCommandForClient(cid, 'capture.config');
        this.emitCaptureCompatCommand({
          compatCmd,
          clientId: cid,
          correlationId: corrId,
          requestId: corrId,
          campusId: context.campusId,
          classId: context.classId,
          sessionId: context.sessionId,
          mode: 'thumbnail',
          effectiveIntervalMs: per?.effectiveIntervalMs ?? defaultIntervalMs,
          qualityHint: per?.qualityHint ?? savedQuality,
          fps: per?.fps ?? defaultPreset.fps,
          maxWidth: per?.maxWidth ?? defaultPreset.maxWidth,
          paused: false,
          priority: 'background',
          scope: 'all',
          reason: 'Khôi phục ảnh thu nhỏ toàn lớp sau khi thoát Solo Stream',
          latencyMs: node?.topology.latencyMs,
          routeType: node?.topology.connectionType,
          ackDropRate: this.getAckDropRate(cid),
        });
      }

      const stopTargetLower = stopTargetId?.toLowerCase();
      this.setState((prev) => ({
        ...prev,
        machines: stopTargetLower
          ? prev.machines.map((m) =>
              m.realtime.clientId.toLowerCase() === stopTargetLower ||
              m.topology.machineId.toLowerCase() === stopTargetLower
                ? {
                    ...m,
                    realtime: {
                      ...m.realtime,
                      screenshotFrame: {
                        ...m.realtime.screenshotFrame,
                        imageData: undefined,
                        url: undefined,
                      },
                    },
                  }
                : m
            )
          : prev.machines,
        remoteViewer: opts?.keepModalOpen
          ? {
              ...prev.remoteViewer,
              mode: 'view_only',
              soloStreamActive: false,
              disconnectedNotice:
                opts.disconnectNotice ?? prev.remoteViewer.disconnectedNotice,
            }
          : {
              isOpen: false,
              machineId: null,
              mode: 'view_only',
              qualityPreset: 'auto',
              tuningMode: 'auto',
              linkProfile: 'lan_fast',
              soloStreamActive: false,
              disconnectedNotice: null,
            },
      }));
    } finally {
      this.soloStreamBaseline = null;
      this.remoteInputSeq = 0;
      this.lastAdaptiveRemoteConfigAtMs = 0;
      this.lastAdaptivePlanKey = '';
      this.remoteControlReadyByClientId.clear();
    }
  }

  openRemoteViewer(
    machineId: string,
    opts?: {
      initialMode?: 'view_only' | 'control';
      qualityPreset?: RemoteQualityPreset;
    }
  ): void {
    this.clearHoverBaselineWithoutRestore();
    const target = this.state.machines.find(
      (m) =>
        m.topology.machineId === machineId ||
        m.realtime.clientId.toLowerCase() === machineId.toLowerCase()
    );
    const isOnline = Boolean(target?.realtime.isOnline);
    const requestedMode = opts?.initialMode ?? 'control';
    const effectiveMode: 'view_only' | 'control' =
      requestedMode === 'control' && isOnline ? 'control' : 'view_only';
    const nextPreset: RemoteQualityPreset =
      opts?.qualityPreset ??
      (this.state.remoteViewer.isOpen ? this.state.remoteViewer.qualityPreset : 'auto');

    // Nếu đang Solo Stream trên máy cũ, gửi release_all cho máy cũ trước khi chuyển sang máy mới
    const prevTargetClientId = this.soloStreamBaseline?.targetClientId;
    const nextClientId = target?.realtime.clientId ?? machineId;
    if (
      prevTargetClientId &&
      prevTargetClientId.toLowerCase() !== nextClientId.toLowerCase()
    ) {
      this.latestFrameImageByClientId.delete(prevTargetClientId);
      browserLanBridgeClient.clearSoloRemoteBuffer(prevTargetClientId);
      if (!isSimulatedClientId(prevTargetClientId)) {
        const closedRc = remoteControlSessionManager.closeSession();
        const stopCorrId = uid('release_all');
        eventBus.emit({
          fromModule: 'class-management:class-monitor',
          channel: 'command',
          eventOrCommand: 'remote.stop',
          targetMachineIds: [prevTargetClientId],
          correlationId: stopCorrId,
          payload: {
            commandId: stopCorrId,
            requestId: stopCorrId,
            correlationId: stopCorrId,
            clientId: prevTargetClientId,
            releaseMouseButtons: true,
            releaseModifiers: true,
            releaseKeys: true,
            releaseAll: true,
            disableLocalIme: false,
            imeMode: 'restore',
            imeAction: 'restore',
            sessionEpoch: closedRc?.sessionEpoch ?? 0,
            campusId: this.state.context.campusId,
            classId: this.state.context.classId,
            sessionId: this.state.context.sessionId,
            reason: 'Chuyển sang điều khiển máy khác (release_all)',
            timestamp: Date.now(),
          },
        });
      }
    }

    // Mở phiên 1-1 mới với sessionEpoch tăng dần
    const rcSession = remoteControlSessionManager.openSession(
      nextClientId,
      this.state.context.sessionId
    );
    if (isOnline) {
      browserLanBridgeClient.startSoloLinkProbe(nextClientId);
    }

    // Lưu cấu hình nền 1 lần khi bắt đầu Solo Stream
    if (!this.soloStreamBaseline && isOnline) {
      this.snapshotBaselineForSoloStream(nextClientId, target?.topology.machineId ?? machineId);
    } else if (this.soloStreamBaseline && isOnline) {
      this.soloStreamBaseline = {
        ...this.soloStreamBaseline,
        targetClientId: nextClientId,
        targetMachineId: target?.topology.machineId ?? machineId,
      };
    }

    this.remoteInputSeq = 0;
    this.lastSoloMetaSyncAtMs = 0;
    this.lastAdaptiveRemoteConfigAtMs = 0;
    this.lastAdaptivePlanKey = '';

    this.setState((prev) => ({
      ...prev,
      hoverPreview: null,
      remoteViewer: {
        isOpen: true,
        machineId: target?.topology.machineId ?? machineId,
        mode: effectiveMode,
        qualityPreset: nextPreset,
        tuningMode: prev.remoteViewer.isOpen ? (prev.remoteViewer.tuningMode ?? 'auto') : 'auto',
        linkProfile: 'lan_fast',
        soloStreamActive: isOnline,
        disconnectedNotice:
          target && !isOnline
            ? 'Máy trạm đang ngoại tuyến — chỉ có thể xem khung hình gần nhất.'
            : null,
      },
    }));

    if (isOnline && target) {
      // Độc quyền băng thông: tạm dừng toàn bộ máy con khác (cả danh sách grid lẫn session LAN)
      const targetLower = target.realtime.clientId.toLowerCase();
      const pauseCandidates = new Map<string, string>();
      for (const m of this.state.machines) {
        if (!m.realtime.isOnline || m.isSimulatedMock || !m.realtime.clientId) continue;
        const lower = m.realtime.clientId.toLowerCase();
        if (lower === targetLower) continue;
        pauseCandidates.set(lower, m.realtime.clientId);
      }
      for (const sess of browserLanBridgeClient.getSessions()) {
        if (sess.status !== 'online' || isSimulatedClientId(sess.clientId)) continue;
        const lower = sess.clientId.toLowerCase();
        if (lower === targetLower) continue;
        if (!pauseCandidates.has(lower)) {
          pauseCandidates.set(lower, sess.clientId);
        }
      }
      for (const cid of pauseCandidates.values()) {
        this.emitSoloPauseForClient(cid);
      }
      // Bật remote_control trên máy đích với sessionEpoch
      this.emitSoloFocusConfig(target.realtime.clientId, nextPreset, rcSession.sessionEpoch);
    }
  }

  setRemoteQualityPreset(preset: RemoteQualityPreset): void {
    if (!this.state.remoteViewer.isOpen) return;
    const machineId = this.state.remoteViewer.machineId;
    const target = machineId
      ? this.state.machines.find(
          (m) =>
            m.topology.machineId === machineId ||
            m.realtime.clientId.toLowerCase() === machineId.toLowerCase()
        )
      : undefined;

    this.setState((prev) => ({
      ...prev,
      remoteViewer: {
        ...prev.remoteViewer,
        qualityPreset: preset,
      },
    }));

    const activeRc = remoteControlSessionManager.getCurrentSession();
    this.lastAdaptiveRemoteConfigAtMs = Date.now();
    this.lastAdaptivePlanKey = '';
    if (target?.realtime.isOnline && !target.isSimulatedMock && activeRc) {
      this.emitSoloFocusConfig(target.realtime.clientId, preset, activeRc.sessionEpoch);
    }
  }

  setRemoteTuningMode(tuningMode: RemoteTuningMode): void {
    if (!this.state.remoteViewer.isOpen) return;
    this.lastAdaptivePlanKey = '';
    this.setState((prev) => ({
      ...prev,
      remoteViewer: {
        ...prev.remoteViewer,
        tuningMode,
      },
    }));
  }

  applyAdaptiveRemoteCapturePlan(
    plan: AdaptiveRemoteCapturePlan,
    opts?: { force?: boolean }
  ): void {
    if (!this.state.remoteViewer.isOpen || !this.state.remoteViewer.soloStreamActive) return;
    const machineId = this.state.remoteViewer.machineId;
    if (!machineId) return;
    const target = this.state.machines.find(
      (m) =>
        m.topology.machineId === machineId ||
        m.realtime.clientId.toLowerCase() === machineId.toLowerCase()
    );
    if (!target || !target.realtime.isOnline || target.isSimulatedMock) return;

    if (
      this.state.remoteViewer.linkProfile !== plan.profile ||
      this.state.remoteViewer.tuningMode !== plan.tuningMode
    ) {
      this.setState((prev) => ({
        ...prev,
        remoteViewer: {
          ...prev.remoteViewer,
          linkProfile: plan.profile,
          tuningMode: plan.tuningMode,
        },
      }));
    }

    const planKey = `${plan.profile}:${plan.tuningMode}:${plan.qualityPreset}:${plan.maxWidth}:${plan.targetFps}:${plan.quality}`;
    if (!opts?.force && planKey === this.lastAdaptivePlanKey) {
      return;
    }
    const nowMs = Date.now();
    if (
      !opts?.force &&
      this.lastAdaptiveRemoteConfigAtMs > 0 &&
      nowMs - this.lastAdaptiveRemoteConfigAtMs < LAN_NETWORK_PROFILE_THRESHOLDS.adaptiveCooldownMs
    ) {
      return;
    }

    this.lastAdaptiveRemoteConfigAtMs = nowMs;
    this.lastAdaptivePlanKey = planKey;
    const activeRc = remoteControlSessionManager.getCurrentSession();
    const corrId = uid('solo_adapt');
    const { context } = this.state;
    this.emitCaptureCompatCommand({
      compatCmd: 'capture.config',
      clientId: target.realtime.clientId,
      correlationId: corrId,
      requestId: corrId,
      campusId: context.campusId,
      classId: context.classId,
      sessionId: context.sessionId,
      mode: 'remote_control',
      effectiveIntervalMs: plan.effectiveIntervalMs,
      quality: plan.quality,
      qualityHint: plan.qualityHint,
      qualityPreset: plan.qualityPreset,
      profile: plan.profile,
      tuningMode: plan.tuningMode,
      preferDirtyTiles: plan.preferDirtyTiles,
      fps: plan.targetFps,
      targetFps: plan.targetFps,
      maxWidth: plan.maxWidth,
      maxHeight: plan.maxHeight,
      paused: false,
      priority: 'focused',
      scope: 'selected',
      reason: `Adaptive LAN (${plan.profile} / ${plan.tuningMode} -> ${plan.summaryTag})`,
      latencyMs: target.topology.latencyMs,
      routeType: target.topology.connectionType,
      ackDropRate: this.getAckDropRate(target.realtime.clientId),
      sessionEpoch: activeRc?.sessionEpoch,
      disableLocalIme: true,
      imeMode: 'neutral',
      imeAction: 'suspend',
    });
  }

  setRemoteViewerMode(mode: 'view_only' | 'control'): void {
    const { machineId } = this.state.remoteViewer;
    const target = machineId
      ? this.state.machines.find(
          (m) =>
            m.topology.machineId === machineId ||
            m.realtime.clientId.toLowerCase() === machineId.toLowerCase()
        )
      : undefined;

    if (mode === 'control' && (!target || !target.realtime.isOnline)) {
      this.setState((prev) => ({
        ...prev,
        remoteViewer: {
          ...prev.remoteViewer,
          mode: 'view_only',
          disconnectedNotice: 'Máy đang ngoại tuyến — không thể bật chế độ Điều khiển.',
        },
      }));
      return;
    }

    this.setState((prev) => ({
      ...prev,
      remoteViewer: {
        ...prev.remoteViewer,
        mode,
        disconnectedNotice: null,
      },
    }));

    if (target?.realtime.isOnline && !target.isSimulatedMock) {
      if (mode === 'control') {
        this.setRemoteImeDisabled(target.realtime.clientId, true, 'mode_control');
      } else {
        this.setRemoteImeDisabled(target.realtime.clientId, false, 'mode_view_only');
      }
    }
  }

  setRemoteImeDisabled(machineId: string, disableLocalIme: boolean, reason?: string): void {
    const target = this.state.machines.find(
      (m) =>
        m.topology.machineId === machineId ||
        m.realtime.clientId.toLowerCase() === machineId.toLowerCase()
    );
    if (!target || !target.realtime.isOnline || target.isSimulatedMock) return;
    if (isSimulatedClientId(target.realtime.clientId)) return;
    const { context, remoteViewer } = this.state;
    const preset = remoteViewer.qualityPreset ?? 'auto';
    const cfg = REMOTE_QUALITY_PRESETS[preset] ?? REMOTE_QUALITY_PRESETS.auto;
    const maxHeight =
      cfg.maxWidth >= 2400
        ? 1440
        : cfg.maxWidth >= 1800
        ? 1080
        : cfg.maxWidth >= 1100
        ? 720
        : 480;
    const activeRc = remoteControlSessionManager.getCurrentSession();
    const corrId = uid('ime_sync');
    this.emitCaptureCompatCommand({
      compatCmd: 'capture.config',
      clientId: target.realtime.clientId,
      correlationId: corrId,
      requestId: corrId,
      campusId: context.campusId,
      classId: context.classId,
      sessionId: context.sessionId,
      mode: 'remote_control',
      effectiveIntervalMs: cfg.effectiveIntervalMs,
      quality: cfg.quality,
      qualityHint: cfg.qualityHint,
      qualityPreset: preset,
      profile: remoteViewer.linkProfile ?? 'lan_fast',
      tuningMode: remoteViewer.tuningMode ?? 'auto',
      preferDirtyTiles: true,
      fps: cfg.fps,
      targetFps: cfg.fps,
      maxWidth: cfg.maxWidth,
      maxHeight,
      paused: false,
      priority: 'focused',
      scope: 'selected',
      reason:
        reason ||
        (disableLocalIme
          ? 'Tạm khóa bộ gõ máy con khi điều khiển từ xa'
          : 'Khôi phục bộ gõ máy con'),
      latencyMs: target.topology.latencyMs,
      routeType: target.topology.connectionType,
      ackDropRate: this.getAckDropRate(target.realtime.clientId),
      sessionEpoch: activeRc?.sessionEpoch,
      disableLocalIme,
      imeMode: disableLocalIme ? 'neutral' : 'restore',
      imeAction: disableLocalIme ? 'suspend' : 'restore',
    });
  }

  closeRemoteViewer(): void {
    if (!this.state.remoteViewer.isOpen && !this.soloStreamBaseline) return;
    this.restoreClassThumbnailsFromSoloStream({ keepModalOpen: false });
  }

  sendRemoteInput(machineId: string, event: Omit<RemoteInputEventPayload, 'sentAt'>): void {
    const target = this.state.machines.find(
      (m) =>
        m.topology.machineId === machineId ||
        m.realtime.clientId.toLowerCase() === machineId.toLowerCase()
    );
    const isReleaseAll = event.releaseAll === true;
    if (
      !target ||
      !target.realtime.isOnline ||
      (!isReleaseAll && this.state.remoteViewer.mode !== 'control')
    ) {
      return;
    }
    const cidLower = target.realtime.clientId.toLowerCase();
    const activeRc = remoteControlSessionManager.getCurrentSession();
    if (
      !activeRc ||
      !activeRc.active ||
      activeRc.clientId !== cidLower ||
      remoteControlSessionManager.isPermanentlyUnsupported(target.realtime.clientId) ||
      (!isReleaseAll &&
        !remoteControlSessionManager.isReady(target.realtime.clientId, activeRc.sessionEpoch))
    ) {
      return;
    }

    const seq = remoteControlSessionManager.nextSeq(
      target.realtime.clientId,
      activeRc.sessionEpoch,
      event.seq
    );
    if (seq === null) return;
    this.remoteInputSeq = seq;
    const ts = typeof event.timestamp === 'number' ? event.timestamp : Date.now();
    const rawX = typeof event.nx === 'number' ? event.nx : event.x;
    const rawY = typeof event.ny === 'number' ? event.ny : event.y;
    const nx =
      typeof rawX === 'number' && Number.isFinite(rawX)
        ? clamp(Number(rawX.toFixed(4)), 0, 1)
        : undefined;
    const ny =
      typeof rawY === 'number' && Number.isFinite(rawY)
        ? clamp(Number(rawY.toFixed(4)), 0, 1)
        : undefined;
    const isKeyboard =
      event.inputType === 'key_down' ||
      event.inputType === 'key_up' ||
      event.inputType === 'key_press' ||
      event.inputType === 'text_input';
    const ctrl = Boolean(event.ctrl ?? event.ctrlKey);
    const alt = Boolean(event.alt ?? event.altKey);
    const shift = Boolean(event.shift ?? event.shiftKey);
    const meta = Boolean(event.meta ?? event.metaKey);
    const payload: RemoteInputEventPayload = {
      ...event,
      type: event.type ?? event.inputType,
      clientId: target.realtime.clientId,
      sessionEpoch: activeRc.sessionEpoch,
      seq,
      timestamp: ts,
      x: nx,
      y: ny,
      nx,
      ny,
      nativeX:
        typeof event.nativeX === 'number' && Number.isFinite(event.nativeX)
          ? Math.max(0, Math.round(event.nativeX))
          : undefined,
      nativeY:
        typeof event.nativeY === 'number' && Number.isFinite(event.nativeY)
          ? Math.max(0, Math.round(event.nativeY))
          : undefined,
      sourceWidth:
        typeof event.sourceWidth === 'number' && Number.isFinite(event.sourceWidth)
          ? Math.round(event.sourceWidth)
          : undefined,
      sourceHeight:
        typeof event.sourceHeight === 'number' && Number.isFinite(event.sourceHeight)
          ? Math.round(event.sourceHeight)
          : undefined,
      ...(isKeyboard
        ? {
            ctrl,
            alt,
            shift,
            meta,
            ctrlKey: ctrl,
            altKey: alt,
            shiftKey: shift,
            metaKey: meta,
            ...(isReleaseAll
              ? {
                  releaseAll: true,
                  releaseModifiers: true,
                  releaseKeys: true,
                  disableLocalIme:
                    typeof event.disableLocalIme === 'boolean' ? event.disableLocalIme : false,
                  imeMode: event.disableLocalIme === true ? 'neutral' : 'restore',
                  imeAction: event.disableLocalIme === true ? 'suspend' : 'restore',
                }
              : {}),
            ...(event.inputType === 'text_input'
              ? (() => {
                  const rawText = event.text ?? event.char ?? event.key ?? '';
                  const normalizedText = rawText.normalize('NFC');
                  return {
                    key: normalizedText,
                    text: normalizedText,
                    char: normalizedText,
                    unicode: true,
                  };
                })()
              : {}),
          }
        : {}),
      sentAt: new Date(ts).toISOString(),
    };
    const { eventName, action } = mapRemoteInputToLapClientEvent(event.inputType);
    const commandId = `rinput_${activeRc.sessionEpoch}_${seq}_${ts}`;
    eventBus.emit({
      fromModule: 'class-management:class-monitor',
      channel: 'command',
      eventOrCommand: eventName,
      targetMachineIds: [target.realtime.clientId],
      correlationId: commandId,
      payload: {
        ...payload,
        commandId,
        correlationId: commandId,
        action,
      },
    });
  }

  dismissToast(): void {
    if (!this.state.lastToast) return;
    this.setState((prev) => ({
      ...prev,
      lastToast: null,
    }));
  }

  undoLastCommand(): void {
    const undo = this.state.lastToast?.undoAction;
    if (!undo || undo.targetIds.length === 0) return;
    this.dispatchMonitorCommand(undo.undoCommandType, undo.targetIds, undo.payload, {
      isUndoExecution: true,
    });
  }

  setSearchQuery(q: string): void {
    this.setState((prev) => ({
      ...prev,
      searchQuery: q,
    }));
  }

  openInspector(machineId: string | null, tab: MonitorInspectorTab = 'remote'): void {
    this.setState((prev) => ({
      ...prev,
      inspectedMachineId: machineId,
      inspectorTab: tab,
    }));
  }

  setInspectorTab(tab: MonitorInspectorTab): void {
    this.setState((prev) => ({
      ...prev,
      inspectorTab: tab,
    }));
  }

  resolveHelpRequest(machineId: string): void {
    this.setState((prev) => ({
      ...prev,
      machines: prev.machines.map((m) =>
        m.topology.machineId === machineId || m.realtime.clientId === machineId
          ? {
              ...m,
              realtime: {
                ...m.realtime,
                helpRequest: {
                  hasHelp: false,
                  helpStatus: 'resolved',
                  ackWarning: undefined,
                },
              },
            }
          : m
      ),
    }));

    eventBus.emit({
      fromModule: 'class-monitor',
      channel: 'command',
      eventOrCommand: 'help.resolved',
      targetMachineIds: [machineId],
      correlationId: uid('helpres'),
      payload: {
        machineId,
        resolvedBy: 'teacher',
        resolvedAt: new Date().toISOString(),
      },
    });
  }

  handleIncomingHelpRequest(payload: {
    machineId: string;
    clientId?: string;
    helpId?: string;
    helpMessage?: string;
    requestedAt?: string;
  }): void {
    const targetId = payload.machineId || payload.clientId;
    if (!targetId) return;

    this.setState((prev) => ({
      ...prev,
      machines: prev.machines.map((m) =>
        m.topology.machineId === targetId || m.realtime.clientId === targetId
          ? {
              ...m,
              realtime: {
                ...m.realtime,
                helpRequest: {
                  hasHelp: true,
                  helpId: payload.helpId || uid('help'),
                  helpMessage: payload.helpMessage || 'Em cần thầy cô hướng dẫn bài tập này',
                  helpStatus: 'pending',
                  requestedAt: payload.requestedAt || new Date().toISOString(),
                },
              },
            }
          : m
      ),
    }));
  }

  updateClientPresence(data: {
    clientId: string;
    machineName?: string;
    isOnline: boolean;
    ipAddress?: string;
    latencyMs?: number;
    connectionType?: ConnectionType;
    campusId?: string;
    campusAssignedBy?: 'client' | 'default' | 'teacher';
  }): void {
    let reconnected = false;
    this.setState((prev) => {
      const exists = prev.machines.some(
        (m) =>
          m.topology.machineId === data.clientId ||
          m.realtime.clientId === data.clientId
      );

      let nextMachines: MonitorMachineNode[];
      if (exists) {
        nextMachines = prev.machines.map((m) => {
          if (
            m.topology.machineId === data.clientId ||
            m.realtime.clientId === data.clientId
          ) {
            if (!m.realtime.isOnline && data.isOnline) {
              reconnected = true;
            }
            const nextName = data.machineName || m.topology.machineName;
            const prevKnown = this.knownMachineNames[m.realtime.clientId];
            const nameChangedWarning =
              Boolean(data.machineName) &&
              Boolean(prevKnown) &&
              prevKnown !== nextName;

            const resolvedIncomingCampus =
              data.campusAssignedBy === 'teacher' && data.campusId
                ? data.campusId
                : resolveEffectiveCampusId(data.campusId, prev.context.campusId) ||
                  prev.context.campusId;
            const nextCampusId: string =
              data.campusAssignedBy === 'teacher' && data.campusId
                ? data.campusId
                : !m.campusId || isPlaceholderCampusId(m.campusId, prev.context.campusId)
                ? resolvedIncomingCampus
                : m.campusId;

            return {
              ...m,
              campusId: nextCampusId,
              isSimulatedMock: false,
              previousMachineName: nameChangedWarning ? prevKnown : m.previousMachineName,
              nameChangedWarning: nameChangedWarning ? true : m.nameChangedWarning,
              topology: {
                ...m.topology,
                machineName: nextName,
                ipAddress: data.ipAddress || m.topology.ipAddress,
                connectionType: data.connectionType || m.topology.connectionType,
                latencyMs: data.latencyMs ?? m.topology.latencyMs,
              },
              realtime: {
                ...m.realtime,
                isOnline: data.isOnline,
                powerState: data.isOnline ? 'on' : 'off',
                lastHeartbeatAt: new Date().toISOString(),
              },
            };
          }
          return m;
        });
      } else {
        // Thêm mới máy con tự đăng ký (gán mềm campusId = activeCampusId nếu chưa khai báo hoặc là placeholder)
        const initialName = data.machineName || data.clientId;
        this.knownMachineNames[data.clientId] = initialName;
        writeJsonStorage(KNOWN_NAMES_STORAGE_KEY, this.knownMachineNames);

        const resolvedNewCampusId =
          data.campusAssignedBy === 'teacher' && data.campusId?.trim()
            ? data.campusId.trim()
            : resolveEffectiveCampusId(data.campusId, prev.context.campusId) || prev.context.campusId;

        const cachedFrame = browserLanBridgeClient.getLatestScreenFrame(data.clientId);
        const newMachine: MonitorMachineNode = {
          campusId: resolvedNewCampusId,
          topology: {
            machineId: data.clientId,
            machineName: initialName,
            accountOrHostName: `STUDENT-${initialName}`,
            ipAddress: data.ipAddress || '192.168.1.100',
            connectionType: data.connectionType || 'LAN',
            latencyMs: data.latencyMs ?? 5,
            seatCount: 1,
            seats: [
              {
                seatIndex: 1,
                assignedStudentId: null,
                selectionMode: 'drag-drop',
                updatedAt: new Date().toISOString(),
              },
            ],
            hardwareInfo: {
              cpu: 'Intel Core i5',
              ram: '8 GB',
              disk: 'SSD 256 GB',
              os: 'Windows 11',
              macAddress: '00:00:00:00:00:00',
            },
          },
          realtime: {
            clientId: data.clientId,
            machineId: data.clientId,
            isOnline: data.isOnline,
            powerState: data.isOnline ? 'on' : 'off',
            lastHeartbeatAt: new Date().toISOString(),
            screenshotFrame: {
              ...(cachedFrame?.imageData ? { imageData: cachedFrame.imageData } : {}),
              ...(cachedFrame?.url ? { url: cachedFrame.url } : {}),
              ...(cachedFrame?.lastFrameAt ? { lastFrameAt: cachedFrame.lastFrameAt } : {}),
              ...(cachedFrame?.framesRxCount !== undefined
                ? { framesRxCount: cachedFrame.framesRxCount }
                : {}),
              ...(cachedFrame?.lastFrameBytes !== undefined
                ? { lastFrameBytes: cachedFrame.lastFrameBytes }
                : {}),
              ...(cachedFrame?.lastFrameError
                ? { lastFrameError: cachedFrame.lastFrameError }
                : {}),
              capturedAt: cachedFrame?.capturedAt ?? new Date().toISOString(),
              activeApp: cachedFrame?.activeApp ?? 'Màn hình nền',
              openApps: cachedFrame?.openApps ?? [],
              cpuPct: cachedFrame?.cpuPct ?? 10,
              ramPct: cachedFrame?.ramPct ?? 40,
            },
            helpRequest: { hasHelp: false },
            activeLocks: {
              screenLocked: false,
              lockMessage: DEFAULT_LOCK_MESSAGE,
              screenCurtained: false,
              inputLocked: false,
              internetBlocked: false,
              lanConnected: true,
              muted: false,
            },
          },
          hiddenFromGrid: false,
          isSimulatedMock: false,
          appHistory: [],
        };
        nextMachines = [...prev.machines, newMachine];
        if (data.isOnline) reconnected = true;
      }

      const nextFilter =
        reconnected && prev.filterMode === 'offline' ? 'online' : prev.filterMode;

      // Tự hạ về Chỉ xem nếu máy đang điều khiển từ xa đột ngột mất kết nối
      const viewerLostConn =
        prev.remoteViewer.isOpen &&
        prev.remoteViewer.machineId === data.clientId &&
        !data.isOnline;

      return {
        ...prev,
        filterMode: nextFilter,
        machines: nextMachines,
        remoteViewer: viewerLostConn
          ? {
              ...prev.remoteViewer,
              mode: 'view_only',
              disconnectedNotice:
                'Máy trạm vừa mất kết nối — đã tự động hạ về chế độ Chỉ xem.',
            }
          : prev.remoteViewer,
      };
    });
    if (reconnected && data.isOnline && !isSimulatedClientId(data.clientId)) {
      this.syncCaptureForNewlyOnlineClients([data.clientId]);
    }
    // Tự khôi phục thumbnail toàn lớp nếu máy đang Solo Stream đột ngột mất kết nối
    if (
      !data.isOnline &&
      this.state.remoteViewer.isOpen &&
      this.state.remoteViewer.soloStreamActive &&
      this.soloStreamBaseline &&
      this.soloStreamBaseline.targetClientId.toLowerCase() === data.clientId.toLowerCase()
    ) {
      this.restoreClassThumbnailsFromSoloStream({
        keepModalOpen: true,
        disconnectNotice:
          'Máy trạm vừa mất kết nối — đã thoát Solo Stream và khôi phục ảnh thu nhỏ cho toàn lớp.',
      });
    }
  }

  private syncCaptureForNewlyOnlineClients(clientIds: string[]): void {
    const nowMs = Date.now();
    const dueIds = clientIds.filter((cid) => {
      const clean = cid.trim();
      if (!clean || isSimulatedClientId(clean)) return false;
      const last = this.lastAutoStreamSyncAtByClientId.get(clean) ?? 0;
      if (nowMs - last < 3000) return false;
      this.lastAutoStreamSyncAtByClientId.set(clean, nowMs);
      return true;
    });
    if (dueIds.length === 0) return;

    // Nếu đang Solo Stream, không mở lại thumbnail cho máy khác; máy đích sẽ tiếp tục remote_control
    if (this.state.remoteViewer.isOpen && this.state.remoteViewer.soloStreamActive) {
      const targetCidLower = (
        this.soloStreamBaseline?.targetClientId ??
        this.state.remoteViewer.machineId ??
        ''
      ).toLowerCase();
      for (const cid of dueIds) {
        if (cid.toLowerCase() === targetCidLower) {
          const activeRc = remoteControlSessionManager.getCurrentSession();
          const epoch = activeRc && activeRc.clientId.toLowerCase() === targetCidLower ? activeRc.sessionEpoch : 1;
          this.emitSoloFocusConfig(cid, this.state.remoteViewer.qualityPreset, epoch);
        } else {
          this.emitSoloPauseForClient(cid);
        }
      }
      return;
    }

    this.setCaptureIntervalMode(this.state.captureIntervalMode, dueIds);
  }

  syncFromLanSessions(sessions: LanClientSession[]): void {
    if (!Array.isArray(sessions) || sessions.length === 0) return;
    const newlyOnlineIds: string[] = [];
    this.setState((prev) => {
      let changed = false;
      let reconnected = false;
      let namesDirty = false;
      // Khử trùng sẵn các bản ghi cũ trùng clientId (ví dụ campus_default vs default-campus)
      const dedupedMap = new Map<string, MonitorMachineNode>();
      for (const node of prev.machines) {
        const key = (node.realtime.clientId || node.topology.machineId)
          .trim()
          .toLowerCase();
        const existingNode = dedupedMap.get(key);
        if (!existingNode) {
          dedupedMap.set(key, node);
          continue;
        }
        changed = true;
        const nodeBetterCampus =
          !isPlaceholderCampusId(node.campusId, prev.context.campusId) &&
          isPlaceholderCampusId(existingNode.campusId, prev.context.campusId);
        const keepPrimary =
          (node.realtime.isOnline && !existingNode.realtime.isOnline) ||
          nodeBetterCampus ||
          (!existingNode.realtime.screenshotFrame.imageData &&
            Boolean(node.realtime.screenshotFrame.imageData));
        const primary = keepPrimary ? node : existingNode;
        const secondary = keepPrimary ? existingNode : node;
        dedupedMap.set(key, {
          ...secondary,
          ...primary,
          campusId: !isPlaceholderCampusId(primary.campusId, prev.context.campusId)
            ? primary.campusId
            : secondary.campusId,
          realtime: {
            ...secondary.realtime,
            ...primary.realtime,
            screenshotFrame: {
              ...secondary.realtime.screenshotFrame,
              ...primary.realtime.screenshotFrame,
              imageData:
                primary.realtime.screenshotFrame.imageData ??
                secondary.realtime.screenshotFrame.imageData,
              url:
                primary.realtime.screenshotFrame.url ??
                secondary.realtime.screenshotFrame.url,
            },
          },
        });
      }
      let nextMachines = Array.from(dedupedMap.values());
      const nowIso = new Date().toISOString();

      for (const s of sessions) {
        if (!s?.clientId) continue;
        if (s.unsupportedCommands && s.unsupportedCommands.length === 0) {
          this.unsupportedCaptureCommandsByClientId.delete(s.clientId);
        }
        const isOnline = s.status === 'online';
        const cidLower = s.clientId.trim().toLowerCase();
        const idx = nextMachines.findIndex(
          (m) =>
            m.realtime.clientId === s.clientId ||
            m.topology.machineId === s.clientId ||
            m.realtime.clientId.trim().toLowerCase() === cidLower ||
            m.topology.machineId.trim().toLowerCase() === cidLower
        );
        const resolvedCampus =
          s.campusAssignedBy === 'teacher' && s.campusId?.trim()
            ? s.campusId.trim()
            : resolveEffectiveCampusId(s.campusId, prev.context.campusId) || prev.context.campusId;

        if (idx >= 0) {
          const existing = nextMachines[idx];
          if (!existing.realtime.isOnline && isOnline) {
            reconnected = true;
            newlyOnlineIds.push(s.clientId);
          }
          const nextName = s.machineName?.trim() || existing.topology.machineName;
          const nextIp = s.ipAddress?.trim() || existing.topology.ipAddress;
          const nextCampusId =
            s.campusAssignedBy === 'teacher' && s.campusId?.trim()
              ? s.campusId.trim()
              : !existing.campusId
              ? resolvedCampus
              : existing.campusId;
          if (
            existing.realtime.isOnline !== isOnline ||
            existing.topology.machineName !== nextName ||
            existing.topology.ipAddress !== nextIp ||
            existing.campusId !== nextCampusId ||
            existing.isSimulatedMock
          ) {
            nextMachines[idx] = {
              ...existing,
              campusId: nextCampusId,
              isSimulatedMock: false,
              topology: {
                ...existing.topology,
                machineName: nextName,
                ipAddress: nextIp,
              },
              realtime: {
                ...existing.realtime,
                clientId: s.clientId,
                isOnline,
                powerState: isOnline ? 'on' : 'off',
                lastHeartbeatAt: s.lastSeenAt || nowIso,
              },
            };
            changed = true;
          }
        } else {
          const initialName = s.machineName?.trim() || s.clientId;
          if (!this.knownMachineNames[s.clientId]) {
            this.knownMachineNames[s.clientId] = initialName;
            namesDirty = true;
          }
          const cachedFrame = browserLanBridgeClient.getLatestScreenFrame(s.clientId);
          const created: MonitorMachineNode = {
            campusId: resolvedCampus,
            topology: {
              machineId: s.clientId,
              machineName: initialName,
              accountOrHostName: `STUDENT-${initialName}`,
              ipAddress: s.ipAddress || 'unknown',
              connectionType: 'LAN',
              latencyMs: 5,
              seatCount: 1,
              seats: [
                {
                  seatIndex: 1,
                  assignedStudentId: null,
                  selectionMode: 'drag-drop',
                  updatedAt: nowIso,
                },
              ],
              hardwareInfo: {
                cpu: 'Intel Core i5',
                ram: '8 GB',
                disk: 'SSD 256 GB',
                os: 'Windows 11',
                macAddress: s.clientId,
              },
            },
            realtime: {
              clientId: s.clientId,
              machineId: s.clientId,
              isOnline,
              powerState: isOnline ? 'on' : 'off',
              lastHeartbeatAt: s.lastSeenAt || nowIso,
              screenshotFrame: {
                ...(cachedFrame?.imageData ? { imageData: cachedFrame.imageData } : {}),
                ...(cachedFrame?.url ? { url: cachedFrame.url } : {}),
                ...(cachedFrame?.lastFrameAt ? { lastFrameAt: cachedFrame.lastFrameAt } : {}),
                ...(cachedFrame?.framesRxCount !== undefined
                  ? { framesRxCount: cachedFrame.framesRxCount }
                  : {}),
                ...(cachedFrame?.lastFrameBytes !== undefined
                  ? { lastFrameBytes: cachedFrame.lastFrameBytes }
                  : {}),
                ...(cachedFrame?.lastFrameError
                  ? { lastFrameError: cachedFrame.lastFrameError }
                  : {}),
                capturedAt: cachedFrame?.capturedAt ?? nowIso,
                activeApp: cachedFrame?.activeApp ?? (isOnline ? 'Màn hình nền' : 'Ngoại tuyến'),
                openApps: cachedFrame?.openApps ?? [],
                cpuPct: cachedFrame?.cpuPct ?? 0,
                ramPct: cachedFrame?.ramPct ?? 0,
              },
              helpRequest: { hasHelp: false },
              activeLocks: {
                screenLocked: false,
                lockMessage: DEFAULT_LOCK_MESSAGE,
                screenCurtained: false,
                inputLocked: false,
                internetBlocked: false,
                lanConnected: isOnline,
                muted: false,
              },
            },
            hiddenFromGrid: false,
            isSimulatedMock: false,
            appHistory: [],
          };
          nextMachines = [...nextMachines, created];
          changed = true;
          if (isOnline) {
            reconnected = true;
            newlyOnlineIds.push(s.clientId);
          }
        }
      }

      if (namesDirty) {
        writeJsonStorage(KNOWN_NAMES_STORAGE_KEY, this.knownMachineNames);
      }
      if (!changed) return prev;
      return {
        ...prev,
        filterMode: reconnected && prev.filterMode === 'offline' ? 'online' : prev.filterMode,
        machines: nextMachines,
      };
    });
    if (newlyOnlineIds.length > 0) {
      this.syncCaptureForNewlyOnlineClients(newlyOnlineIds);
    }
    // Kiểm tra nếu máy đang Solo Stream chuyển sang offline trong batch session sync
    if (
      this.state.remoteViewer.isOpen &&
      this.state.remoteViewer.soloStreamActive &&
      this.soloStreamBaseline
    ) {
      const targetCidLower = this.soloStreamBaseline.targetClientId.toLowerCase();
      const targetSession = sessions.find(
        (s) => s.clientId?.trim().toLowerCase() === targetCidLower
      );
      if (targetSession && targetSession.status !== 'online') {
        this.restoreClassThumbnailsFromSoloStream({
          keepModalOpen: true,
          disconnectNotice:
            'Máy trạm vừa mất kết nối — đã thoát Solo Stream và khôi phục ảnh thu nhỏ cho toàn lớp.',
        });
      }
    }
  }

  simulateToggleOffline(machineId: string): void {
    let reconnected = false;
    let wentOffline = false;
    this.setState((prev) => {
      const nextMachines = prev.machines.map((m) => {
        if (m.topology.machineId === machineId) {
          const nextOnline = !m.realtime.isOnline;
          if (nextOnline) reconnected = true;
          else wentOffline = true;
          return {
            ...m,
            realtime: {
              ...m.realtime,
              isOnline: nextOnline,
              powerState: (nextOnline ? 'on' : 'off') as ClientPowerState,
            },
          };
        }
        return m;
      });

      const nextFilter =
        reconnected && prev.filterMode === 'offline' ? 'online' : prev.filterMode;

      const viewerLostConn =
        wentOffline &&
        prev.remoteViewer.isOpen &&
        prev.remoteViewer.machineId === machineId;

      return {
        ...prev,
        filterMode: nextFilter,
        machines: nextMachines,
        remoteViewer: viewerLostConn
          ? {
              ...prev.remoteViewer,
              mode: 'view_only',
              disconnectedNotice:
                'Máy trạm vừa mất kết nối — đã tự động hạ về chế độ Chỉ xem.',
            }
          : prev.remoteViewer,
      };
    });
  }

  simulateToggleAgentError(machineId: string): void {
    this.setState((prev) => ({
      ...prev,
      machines: prev.machines.map((m) => {
        if (m.topology.machineId === machineId) {
          const hasErr = Boolean(m.realtime.isolatedError);
          return {
            ...m,
            realtime: {
              ...m.realtime,
              isolatedError: hasErr
                ? undefined
                : 'Mô phỏng lỗi tiến trình LapManager Agent (cô lập trên máy này)',
            },
          };
        }
        return m;
      }),
    }));
  }

  simulateConnectionMedium(
    machineId: string,
    medium: ConnectionType
  ): void {
    this.setState((prev) => ({
      ...prev,
      machines: prev.machines.map((m) =>
        m.topology.machineId === machineId
          ? {
              ...m,
              topology: {
                ...m.topology,
                connectionType: medium,
              },
            }
          : m
      ),
    }));
  }

  simulateStudentSelfSelectSeat(
    machineId: string,
    seatIndex: SeatIndex,
    studentId: string
  ): void {
    this.updateSeatAssignment(machineId, seatIndex, studentId, 'student_self');
  }

  updateSeatAssignment(
    machineId: string,
    seatIndex: SeatIndex,
    studentId: string | null,
    mode: 'drag-drop' | 'student_self' = 'drag-drop'
  ): void {
    this.setState((prev) => {
      const student = studentId
        ? prev.students.find((s) => s.studentId === studentId)
        : undefined;

      return {
        ...prev,
        machines: prev.machines.map((m) => {
          if (m.topology.machineId === machineId) {
            const nextSeats = [...m.topology.seats];
            const slotIdx = nextSeats.findIndex((s) => s.seatIndex === seatIndex);
            const slot: MonitorSeatSlot = {
              seatIndex,
              assignedStudentId: studentId,
              student,
              selectionMode: mode,
              updatedAt: new Date().toISOString(),
            };
            if (slotIdx >= 0) {
              nextSeats[slotIdx] = slot;
            } else {
              nextSeats.push(slot);
            }
            return {
              ...m,
              topology: {
                ...m.topology,
                seats: nextSeats,
              },
            };
          }
          return m;
        }),
      };
    });
  }

  reassignMachineCampus(machineId: string, campusId: string): void {
    const cleanCampusId = campusId.trim();
    if (!cleanCampusId) return;
    this.setState((prev) => ({
      ...prev,
      machines: prev.machines.map((m) =>
        m.topology.machineId === machineId || m.realtime.clientId === machineId
          ? { ...m, campusId: cleanCampusId }
          : m
      ),
    }));
  }

  syncFromGradebookContext(): void {
    const gbState = gradebookStore.getState();
    const campuses = sqliteStorage.getAll('campuses');
    const targetCampusId =
      gbState.activeSession.campusId || campuses[0]?.id || this.state.context.campusId;
    const targetCampus = campuses.find((c) => c.id === targetCampusId);
    const activeClass =
      gbState.classes.find(
        (c) => c.id === gbState.activeSession.classId && c.campus_id === targetCampusId
      ) ?? gbState.classes.find((c) => c.campus_id === targetCampusId);

    const coreStudents = activeClass
      ? sqliteStorage.getAll('students').filter((s) => s.classId === activeClass.id)
      : [];

    const students: MonitorStudentRef[] = activeClass
      ? coreStudents.length > 0
        ? coreStudents.map((s) => ({
            studentId: s.id,
            studentCode: s.studentCode || s.id,
            studentName: s.fullName,
            studentStatus: 'active',
            noteOrRecordRef: '',
          }))
        : gbState.students
            .filter((s) => s.class_id === activeClass.id)
            .map((s) => ({
              studentId: s.id,
              studentCode: s.student_code,
              studentName: s.full_name,
              studentStatus: s.status === 'inactive' ? 'inactive' : 'active',
              noteOrRecordRef: '',
            }))
      : [];

    this.setState((prev) => ({
      ...prev,
      filterMode: 'online',
      selectedMachineIds: [],
      context: {
        ...prev.context,
        campusId: targetCampusId,
        campusName: targetCampus?.name ?? prev.context.campusName,
        classId: activeClass?.id ?? '',
        className: activeClass?.name ?? 'Chưa chọn lớp',
        gradeLevel: activeClass?.grade_level ?? prev.context.gradeLevel,
        sessionId: gbState.activeSession.sessionId || prev.context.sessionId,
      },
      students,
    }));
  }

  dispatchMonitorCommand(
    commandType: MonitorCommandType,
    explicitTargetIds?: string[],
    payload?: MonitorCommandPayload,
    options?: { isUndoExecution?: boolean }
  ): CommandDispatchOutcome {
    const now = new Date().toISOString();
    const requestId =
      typeof payload?.requestId === 'string' && payload.requestId.trim()
        ? payload.requestId.trim()
        : uid('cmd');
    const commandId = requestId;
    const lanSessionsSnapshot = browserLanBridgeClient.getSessions();
    const lanClientIds = new Set(lanSessionsSnapshot.map((s) => s.clientId.toLowerCase()));
    const resolvedTargets =
      explicitTargetIds && explicitTargetIds.length > 0
        ? explicitTargetIds.map((id) => id.trim()).filter(Boolean)
        : this.state.selectedMachineIds.length > 0
        ? this.state.selectedMachineIds
        : this.state.machines
            .filter(
              (m) =>
                !m.hiddenFromGrid &&
                !(
                  isSampleMachineId(m.topology.machineId) &&
                  !lanClientIds.has(m.realtime.clientId.toLowerCase())
                )
            )
            .map((m) => m.topology.machineId);

    const firstTarget = resolvedTargets[0];
    const firstTargetLower = firstTarget?.toLowerCase();
    const matchedLanSession = firstTarget
      ? lanSessionsSnapshot.find((s) => s.clientId === firstTarget) ??
        lanSessionsSnapshot.find(
          (s) =>
            s.clientId.toLowerCase() === firstTargetLower ||
            s.machineName.toLowerCase() === firstTargetLower
        )
      : lanSessionsSnapshot.find((s) => s.status === 'online');
    const gbSession = gradebookStore.getState().activeSession;
    const ribbonCtx = browserLanBridgeClient.getActiveContext();
    const fallbackCampus =
      (typeof payload?.campusId === 'string' && payload.campusId.trim()) ||
      this.state.context.campusId;
    const fallbackClass =
      (typeof payload?.classId === 'string' && payload.classId.trim()) ||
      this.state.context.classId;
    const fallbackSession =
      (typeof payload?.sessionId === 'string' && payload.sessionId.trim()) ||
      this.state.context.sessionId;
    // Ưu tiên ngữ cảnh: activeSession của clientId đang kết nối -> ngữ cảnh trên Ribbon -> giá trị dự phòng
    const sessionContext = {
      campusId:
        (matchedLanSession?.campusAssignedBy === 'teacher' && matchedLanSession.campusId
          ? matchedLanSession.campusId
          : resolveEffectiveCampusId(
              matchedLanSession?.campusId,
              ribbonCtx.campusId ?? gbSession.campusId ?? fallbackCampus
            )) ||
        ribbonCtx.campusId ||
        gbSession.campusId ||
        fallbackCampus,
      classId:
        matchedLanSession?.classId?.trim() ||
        ribbonCtx.classId?.trim() ||
        gbSession.classId?.trim() ||
        fallbackClass,
      sessionId:
        resolveEffectiveSessionId(
          matchedLanSession?.sessionId,
          ribbonCtx.sessionId,
          gbSession.sessionId,
          fallbackSession
        ) || fallbackSession,
    };

    // Các lệnh mở giao diện trực tiếp
    if (commandType === 'view_control_machine' && resolvedTargets[0]) {
      this.openRemoteViewer(resolvedTargets[0]);
    } else if (commandType === 'view_hardware_info' && resolvedTargets[0]) {
      this.openInspector(resolvedTargets[0], 'hardware');
    } else if (commandType === 'view_processes' && resolvedTargets[0]) {
      this.openInspector(resolvedTargets[0], 'processes');
    } else if (commandType === 'view_app_history' && resolvedTargets[0]) {
      this.openInspector(resolvedTargets[0], 'app_history');
    }

    const targetSet = new Set(resolvedTargets);
    const targetLowerSet = new Set(resolvedTargets.map((id) => id.toLowerCase()));
    const matchesTarget = (node: MonitorMachineNode): boolean =>
      targetSet.has(node.topology.machineId) ||
      targetSet.has(node.realtime.clientId) ||
      targetSet.has(node.topology.machineName) ||
      targetLowerSet.has(node.realtime.clientId.toLowerCase()) ||
      targetLowerSet.has(node.topology.machineName.toLowerCase());

    const results: CommandMachineResult[] = [];
    const executedOnlineIds: string[] = [];
    const matchedRawIds = new Set<string>();
    const targetClientIds: string[] = [];
    const seenClientIds = new Set<string>();
    const pushClientId = (cid: string | undefined) => {
      const clean = cid?.trim();
      if (!clean || seenClientIds.has(clean)) return;
      seenClientIds.add(clean);
      targetClientIds.push(clean);
    };
    let offlineSkippedCount = 0;

    this.setState((prev) => {
      const nextMachines = prev.machines.map((node) => {
        const mId = node.topology.machineId;
        if (!matchesTarget(node)) return node;

        matchedRawIds.add(mId);
        matchedRawIds.add(node.realtime.clientId);
        matchedRawIds.add(node.topology.machineName);
        pushClientId(node.realtime.clientId || mId);

        // Cô lập máy ngoại tuyến đối với các lệnh cần kết nối trực tiếp
        if (!node.realtime.isOnline && !OFFLINE_ALLOWED_COMMANDS.has(commandType)) {
          offlineSkippedCount += 1;
          results.push({
            machineId: mId,
            machineName: node.topology.machineName,
            success: false,
            message: 'Máy đang ngoại tuyến',
            error: 'OFFLINE',
            executedAt: now,
          });
          return node;
        }

        const updated: MonitorMachineNode = {
          ...node,
          topology: { ...node.topology },
          realtime: { ...node.realtime, screenshotFrame: { ...node.realtime.screenshotFrame } },
        };
        const updatedLocks: ActiveLocksState = { ...node.realtime.activeLocks };
        let msg = 'Thành công';

        switch (commandType) {
          case 'lock_machine':
            // Giữ trạng thái khóa chờ ACK thực tế từ máy con (không ép locked trước khi ACK OK)
            if (payload?.lockMessage) {
              updatedLocks.lockMessage = payload.lockMessage;
            }
            msg = 'Đã gửi lệnh khóa máy (chờ ACK)';
            break;
          case 'unlock_machine':
            // Giữ trạng thái chờ ACK thực tế từ máy con (chỉ trả về Mở xong khi ACK OK)
            msg = 'Đã gửi lệnh mở máy (chờ ACK)';
            break;
          case 'curtain_screen':
            updatedLocks.screenCurtained = true;
            msg = 'Đã che màn hình đen';
            break;
          case 'uncurtain_screen':
            updatedLocks.screenCurtained = false;
            msg = 'Đã tắt che màn hình';
            break;
          case 'lock_input':
            updatedLocks.inputLocked = true;
            msg = 'Đã khóa chuột & phím';
            break;
          case 'unlock_input':
            updatedLocks.inputLocked = false;
            msg = 'Đã mở khóa chuột & phím';
            break;
          case 'mute_audio':
          case 'set_mute':
            updatedLocks.muted = true;
            msg = 'Đã tắt tiếng';
            break;
          case 'unmute_audio':
            updatedLocks.muted = false;
            msg = 'Đã mở tiếng';
            break;
          case 'block_internet':
            updatedLocks.internetBlocked = true;
            msg = 'Đã chặn Internet (giữ LAN)';
            break;
          case 'allow_internet':
            updatedLocks.internetBlocked = false;
            msg = 'Đã mở Internet';
            break;
          case 'set_overlay_mode':
            msg = `Đã đổi chế độ hiển thị: ${payload?.uiMode ?? 'top_bar'}`;
            break;
          case 'broadcast_from_machine':
            msg = `Đang trình chiếu màn hình ${node.topology.machineName} ra cả lớp`;
            break;
          case 'resolve_help':
            updated.realtime.helpRequest = {
              hasHelp: false,
              helpStatus: 'resolved',
              ackWarning: undefined,
            };
            msg = 'Đã đánh dấu hỗ trợ xong';
            break;
          case 'send_message':
            updated.lastMessageFromTeacher = {
              text: payload?.messageText || '',
              sentAt: now,
            };
            msg = 'Đã gửi thông báo';
            break;
          case 'transfer_file':
            msg = `Đã gửi tệp: ${payload?.fileName || 'tai-lieu.pdf'}`;
            break;
          case 'collect_file':
            msg = `Đã yêu cầu thu bài: ${payload?.targetFolder || 'Desktop'}`;
            break;
          case 'restart_machine':
            updated.realtime.lastHeartbeatAt = now;
            msg = 'Đã phát lệnh khởi động lại';
            break;
          case 'shutdown_machine':
            updated.realtime.isOnline = false;
            updated.realtime.powerState = 'off';
            msg = 'Đã tắt nguồn máy';
            break;
          case 'wake_on_lan':
            updated.realtime.isOnline = true;
            updated.realtime.powerState = 'on';
            msg = 'Đã phát tín hiệu Wake-on-LAN';
            break;
          case 'rename_machine':
          case 'rename_machine_student':
            if (payload?.newMachineName) {
              updated.topology.machineName = payload.newMachineName;
              updated.previousMachineName = undefined;
              updated.nameChangedWarning = false;
              this.knownMachineNames[node.realtime.clientId] = payload.newMachineName;
              writeJsonStorage(KNOWN_NAMES_STORAGE_KEY, this.knownMachineNames);
              msg = `Đã đổi tên máy thành ${payload.newMachineName}`;
            }
            break;
          case 'identify_machine':
          case 'identify_machine_on_screen':
            updated.identifyingUntil = Date.now() + 5000;
            msg = 'Đang hiển thị nhận diện trên máy con';
            break;
          case 'request_self_selection':
            msg = 'Đã gửi yêu cầu học sinh tự chọn chỗ ngồi';
            break;
          case 'remove_this_offline_tile':
            if (!node.realtime.isOnline) {
              updated.hiddenFromGrid = true;
              msg = 'Đã ẩn ô máy ngoại tuyến (giữ nguyên dữ liệu ghế)';
            }
            break;
          case 'remove_all_offline_tiles':
            if (!node.realtime.isOnline) {
              updated.hiddenFromGrid = true;
              msg = 'Đã ẩn ô máy ngoại tuyến (giữ nguyên dữ liệu ghế)';
            }
            break;
          case 'remove_this_online_tile':
            updated.hiddenFromGrid = true;
            msg = 'Đã ẩn ô máy';
            break;
          case 'remove_all_online_tiles':
            if (node.realtime.isOnline) {
              updated.hiddenFromGrid = true;
              msg = 'Đã ẩn ô máy trực tuyến';
            }
            break;
          case 'restore_removed_tiles':
            updated.hiddenFromGrid = false;
            msg = 'Đã khôi phục ô máy';
            break;
          case 'quick_launch_app_web':
            if (payload?.launchTarget) {
              updated.realtime.screenshotFrame.activeApp = payload.launchTarget;
              msg = `Đã mở nhanh: ${payload.launchTarget}`;
            }
            break;
          case 'cleanup_desktop_apps':
            updated.realtime.screenshotFrame.openApps = ['Scratch 3.0'];
            msg = 'Đã đóng các ứng dụng rác';
            break;
          case 'assign_student_seat':
            if (payload?.seatIndex) {
              const sIdx = payload.seatIndex as SeatIndex;
              const student = payload.studentId
                ? prev.students.find((s) => s.studentId === payload.studentId)
                : undefined;
              const nextSeats = [...updated.topology.seats];
              const slotIdx = nextSeats.findIndex((s) => s.seatIndex === sIdx);
              const slot: MonitorSeatSlot = {
                seatIndex: sIdx,
                assignedStudentId: payload.studentId ?? null,
                student,
                selectionMode: 'drag-drop',
                updatedAt: now,
              };
              if (slotIdx >= 0) {
                nextSeats[slotIdx] = slot;
              } else {
                nextSeats.push(slot);
              }
              updated.topology.seats = nextSeats;
              msg = 'Đã gán học sinh';
            }
            break;
        }

        if (node.realtime.isOnline || commandType === 'wake_on_lan') {
          executedOnlineIds.push(mId);
        }

        results.push({
          machineId: mId,
          machineName: node.topology.machineName,
          success: true,
          message: msg,
          executedAt: now,
        });

        return {
          ...updated,
          realtime: {
            ...updated.realtime,
            activeLocks: updatedLocks,
            lastCommandAck: {
              requestId: commandId,
              commandType,
              commandPayload: payload,
              status: 'pending' as const,
              detail: msg,
              updatedAt: now,
            },
          },
        };
      });

      return {
        ...prev,
        machines: nextMachines,
      };
    });

    // Giữ lại các targetId từ view khác (như LabMonitorView/sqliteStorage/LAN session) chưa kịp nạp vào state.machines
    for (const rawId of resolvedTargets) {
      if (!matchedRawIds.has(rawId)) {
        const lower = rawId.toLowerCase();
        const lanMatch =
          lanSessionsSnapshot.find((s) => s.clientId === rawId) ??
          lanSessionsSnapshot.find(
            (s) =>
              s.clientId.toLowerCase() === lower || s.machineName.toLowerCase() === lower
          );
        const explicitClientId =
          typeof payload?.clientId === 'string' && payload.clientId.trim() && resolvedTargets.length === 1
            ? payload.clientId.trim()
            : lanMatch?.clientId || rawId;
        pushClientId(explicitClientId);
        results.push({
          machineId: rawId,
          machineName:
            (typeof payload?.machineName === 'string' && payload.machineName.trim()) ||
            lanMatch?.machineName ||
            rawId,
          success: true,
          message: `Đã chuyển tiếp lệnh qua LAN-Bridge (clientId=${explicitClientId})`,
          executedAt: now,
        });
      }
    }

    const successCount = results.filter((r) => r.success).length;
    const errorCount = results.length - successCount;
    const label = COMMAND_LABELS[commandType] ?? commandType;

    const summaryMessage =
      targetClientIds.length === 0
        ? `Không gửi được "${label}": thiếu clientId hợp lệ.`
        : offlineSkippedCount > 0
        ? `Đã ${label} ${successCount}/${results.length} máy · ${offlineSkippedCount} ngoại tuyến (đã ghi TX để kiểm tra)`
        : options?.isUndoExecution
        ? `Đã hoàn tác: ${label} ${successCount} máy`
        : `Đã ${label} ${successCount}/${results.length} máy`;

    const undoConfig = !options?.isUndoExecution ? UNDO_MAP[commandType] : undefined;
    const undoAction: UndoableCommandAction | undefined =
      undoConfig && executedOnlineIds.length > 0
        ? {
            undoCommandType: undoConfig.undoCommandType,
            targetIds: executedOnlineIds,
            label: undoConfig.label,
          }
        : undefined;

    const outcome: CommandDispatchOutcome = {
      commandId,
      commandType,
      commandLabel: label,
      summaryMessage,
      undoAction,
      resolvedTargetIds: resolvedTargets,
      results,
      successCount,
      errorCount,
      dispatchedAt: now,
    };

    this.setState((prev) => ({
      ...prev,
      commandLogs: [outcome, ...prev.commandLogs].slice(0, 50),
      lastStatusNotice: summaryMessage,
      lastToast: {
        id: uid('toast'),
        message: summaryMessage,
        tone: targetClientIds.length === 0 || offlineSkippedCount > 0 ? 'warning' : 'success',
        undoAction,
        createdAt: now,
      },
    }));

    const outboundTargets = targetClientIds.length > 0 ? targetClientIds : [];
    const baseSessionPayload = {
      commandId,
      requestId,
      correlationId: commandId,
      campusId: sessionContext.campusId,
      classId: sessionContext.classId,
      sessionId: sessionContext.sessionId,
    };

    // Định tuyến lệnh ra kênh chuẩn LAN-Bridge (giữ correlationId, requestId & session đối chiếu command.ack)
    if (commandType === 'set_overlay_mode') {
      const idsForSync = outboundTargets.length > 0 ? outboundTargets : [''];
      idsForSync.forEach((cid) => {
        const node = this.state.machines.find(
          (m) => m.realtime.clientId === cid || m.topology.machineId === cid
        );
        // KHÔNG gửi số ghế xuống giao diện học sinh/máy con
        const studentNames = node
          ? node.topology.seats
              .map((s) => s.student?.studentName)
              .filter((name): name is string => Boolean(name))
          : [];
        eventBus.emit({
          fromModule: 'class-management:class-monitor',
          channel: 'command',
          eventOrCommand: 'display.sync',
          targetMachineIds: cid ? [cid] : [],
          correlationId: commandId,
          payload: {
            ...baseSessionPayload,
            ...(cid ? { clientId: cid } : {}),
            uiMode: payload?.uiMode ?? 'top_bar',
            displayName:
              node?.topology.machineName ??
              (typeof payload?.machineName === 'string' ? payload.machineName : cid),
            studentNames,
            studentName: studentNames.join(', '),
          },
        });
      });
    } else if (commandType === 'broadcast_from_machine') {
      const srcClientId = outboundTargets[0] ?? '';
      eventBus.emit({
        fromModule: 'class-management:class-monitor',
        channel: 'command',
        eventOrCommand: 'screen.broadcast_client',
        targetMachineIds: srcClientId ? [srcClientId] : [],
        correlationId: commandId,
        payload: {
          ...baseSessionPayload,
          ...(srcClientId ? { clientId: srcClientId } : {}),
          sourceClientId: srcClientId,
          active: true,
        },
      });
    } else if (commandType === 'set_capture_interval') {
      const mode: CaptureIntervalMode =
        payload?.captureMode === '500ms' ||
        payload?.captureMode === '1000ms' ||
        payload?.captureMode === 'auto'
          ? payload.captureMode
          : this.state.captureIntervalMode;
      const scope: 'selected' | 'all' =
        payload?.scope === 'selected' || payload?.scope === 'all'
          ? payload.scope
          : explicitTargetIds && explicitTargetIds.length > 0 && explicitTargetIds.length < this.state.machines.length
          ? 'selected'
          : 'all';
      const visibleCount = this.state.machines.filter(
        (m) => !m.hiddenFromGrid && m.realtime.isOnline
      ).length;
      const qualityHint =
        (payload?.qualityHint as MonitorImageQuality) ?? this.state.imageQuality;

      const partition = this.partitionBackgroundLanTargets(outboundTargets);
      const idsForCapture = partition.eligible;

      this.captureDispatchContextByCorrelation.set(commandId, {
        mode,
        scope,
        qualityHint,
        visibleCount,
        campusId: sessionContext.campusId,
        classId: sessionContext.classId,
        sessionId: sessionContext.sessionId,
      });

      if (partition.skippedCount > 0) {
        const skipNotice =
          idsForCapture.length === 0
            ? `Bỏ qua ${partition.skippedCount} máy chưa đăng ký LAN / giả lập cho lệnh cấu hình chu kỳ ảnh (không lặp lỗi CLIENT_NOT_REGISTERED).`
            : `Đã gửi cấu hình chu kỳ ảnh tới ${idsForCapture.length} máy LAN · bỏ qua ${partition.skippedCount} máy chưa đăng ký / giả lập.`;
        this.setState((prev) => ({
          ...prev,
          lastStatusNotice: skipNotice,
          lastToast: {
            id: uid('toast_cap_skip'),
            message: skipNotice,
            tone: idsForCapture.length === 0 ? 'warning' : 'success',
            createdAt: now,
          },
        }));
      }

      if (idsForCapture.length === 0) {
        return outcome;
      }

      // Cập nhật trạng thái hiệu lực dự kiến trên từng node trước khi nhận command.ack
      const plannedByClientId = new Map<
        string,
        {
          effectiveIntervalMs: number;
          paused: boolean;
          qualityHint: MonitorImageQuality;
          reason: string;
          compatCmd: CaptureCompatCommand;
          latencyMs?: number;
          routeType?: 'LAN' | 'Wi-Fi' | 'Routed';
          ackDropRate?: number;
        }
      >();
      idsForCapture.forEach((cid) => {
        const node = this.state.machines.find(
          (m) => m.realtime.clientId === cid || m.topology.machineId === cid
        );
        const compatCmd = this.resolveCaptureCommandForClient(cid, 'capture.config');
        if (mode === '500ms') {
          plannedByClientId.set(cid, {
            effectiveIntervalMs: 500,
            paused: false,
            qualityHint,
            reason: 'Cố định 0.5 giây theo lựa chọn giáo viên',
            compatCmd,
            latencyMs: node?.topology.latencyMs,
            routeType: node?.topology.connectionType,
            ackDropRate: cid ? this.getAckDropRate(cid) : 0,
          });
        } else if (mode === '1000ms') {
          plannedByClientId.set(cid, {
            effectiveIntervalMs: 1000,
            paused: false,
            qualityHint,
            reason: 'Cố định 1 giây theo lựa chọn giáo viên',
            compatCmd,
            latencyMs: node?.topology.latencyMs,
            routeType: node?.topology.connectionType,
            ackDropRate: cid ? this.getAckDropRate(cid) : 0,
          });
        } else if (node) {
          const auto = this.computeAutoCapturePolicy(node, { visibleCount });
          plannedByClientId.set(cid, {
            effectiveIntervalMs: auto.effectiveIntervalMs,
            paused: auto.paused,
            qualityHint: auto.qualityHint,
            reason: auto.reason,
            compatCmd,
            latencyMs: node.topology.latencyMs,
            routeType: node.topology.connectionType,
            ackDropRate: auto.ackDropRate,
          });
        } else {
          plannedByClientId.set(cid, {
            effectiveIntervalMs: 1000,
            paused: false,
            qualityHint: 'auto',
            reason: 'Chế độ tự động mặc định 1s (chưa đủ dữ liệu đường truyền)',
            compatCmd,
            ackDropRate: cid ? this.getAckDropRate(cid) : 0,
          });
        }
      });

      this.clearHoverBaselineWithoutRestore();
      this.setState((prev) => ({
        ...prev,
        hoverPreview: null,
        machines: prev.machines.map((m) => {
          const plan = plannedByClientId.get(m.realtime.clientId);
          if (!plan) return m;
          return {
            ...m,
            realtime: {
              ...m.realtime,
              captureInterval: {
                mode,
                effectiveIntervalMs: plan.effectiveIntervalMs,
                qualityHint: plan.qualityHint,
                reason: plan.reason,
                ackConfirmed: false,
                compatCommand: plan.compatCmd,
                unsupportedNotice: m.realtime.captureInterval?.unsupportedNotice,
                updatedAt: now,
              },
            },
          };
        }),
      }));

      idsForCapture.forEach((cid) => {
        const plan = plannedByClientId.get(cid);
        if (!plan) return;
        this.attemptedCaptureByCorrelationClient.set(
          `${commandId}::${cid}`,
          new Set([plan.compatCmd])
        );
        const fps = plan.paused
          ? 0
          : plan.effectiveIntervalMs > 0
          ? Math.max(0.5, Math.round((1000 / plan.effectiveIntervalMs) * 10) / 10)
          : QUALITY_PRESETS[plan.qualityHint].fps;
        this.emitCaptureCompatCommand({
          compatCmd: plan.compatCmd,
          clientId: cid,
          correlationId: commandId,
          requestId,
          campusId: sessionContext.campusId,
          classId: sessionContext.classId,
          sessionId: sessionContext.sessionId,
          mode,
          effectiveIntervalMs: plan.effectiveIntervalMs,
          qualityHint: plan.qualityHint,
          fps,
          maxWidth: QUALITY_PRESETS[plan.qualityHint].maxWidth,
          paused: plan.paused,
          priority: 'background',
          scope,
          reason: plan.reason,
          latencyMs: plan.latencyMs,
          routeType: plan.routeType,
          ackDropRate: plan.ackDropRate ?? 0,
          visibleCount,
        });
      });
    } else if (commandType === 'request_self_selection') {
      const validClients = Array.from(
        new Set(
          outboundTargets
            .map((id) => id.trim())
            .filter(
              (id) =>
                id.length > 0 &&
                id !== '*' &&
                id.toLowerCase() !== '(missing-clientid)'
            )
        )
      );
      if (validClients.length === 0) {
        const lanSessions = browserLanBridgeClient.getSessions();
        for (const s of lanSessions) {
          if (
            s.status === 'online' &&
            s.clientId?.trim() &&
            (!sessionContext.campusId ||
              s.campusId === sessionContext.campusId ||
              s.campusAssignedBy !== 'teacher')
          ) {
            validClients.push(s.clientId.trim());
          }
        }
      }
      if (validClients.length === 0) {
        const warnMsg =
          'Chưa có máy con kết nối LAN hợp lệ (thiếu clientId) để gửi yêu cầu tự chọn chỗ.';
        this.setState((prev) => ({
          ...prev,
          lastStatusNotice: warnMsg,
          lastToast: {
            id: uid('toast_missing_cid'),
            message: warnMsg,
            tone: 'warning',
            createdAt: now,
          },
        }));
        return outcome;
      }
      validClients.forEach((cid) => {
        eventBus.emit({
          fromModule: 'class-management:class-monitor',
          channel: 'command',
          eventOrCommand: 'seat.self_selection_requested',
          targetMachineIds: [cid],
          correlationId: commandId,
          payload: {
            ...baseSessionPayload,
            clientId: cid,
          },
        });
      });
    } else if (commandType === 'resolve_help') {
      const idsForHelp = outboundTargets.length > 0 ? outboundTargets : [''];
      idsForHelp.forEach((cid) => {
        eventBus.emit({
          fromModule: 'class-management:class-monitor',
          channel: 'command',
          eventOrCommand: 'help.resolved',
          targetMachineIds: cid ? [cid] : [],
          correlationId: commandId,
          payload: {
            ...baseSessionPayload,
            ...(cid ? { clientId: cid } : {}),
            machineId: cid,
            resolvedBy: 'teacher',
            resolvedAt: now,
          },
        });
      });
    } else {
      const isLockCmd = commandType === 'lock_machine' || commandType === 'unlock_machine';
      const isCurtainCmd =
        commandType === 'curtain_screen' || commandType === 'uncurtain_screen';
      const targetLockState: ConfirmedLockState | undefined =
        commandType === 'lock_machine'
          ? 'locked'
          : commandType === 'unlock_machine'
          ? 'unlocked'
          : undefined;
      if (isLockCmd && targetLockState) {
        this.pendingLockByCorrelationId.set(commandId, {
          targetState: targetLockState,
          clientIds: outboundTargets,
        });
        if (requestId && requestId !== commandId) {
          this.pendingLockByCorrelationId.set(requestId, {
            targetState: targetLockState,
            clientIds: outboundTargets,
          });
        }
        const nowPending = new Date().toISOString();
        for (const cid of outboundTargets) {
          if (!cid) continue;
          const prevEntry = this.lockAckByClientId.get(cid);
          this.lockAckByClientId.set(cid, {
            ...prevEntry,
            pendingState: targetLockState,
            correlationId: commandId,
            errorCode: undefined,
            reason: undefined,
            updatedAt: nowPending,
          });
        }
        this.notifyLockSync();
      }

      const rawOutboundControl =
        commandType === 'lock_machine'
          ? { action: 'set_control', commandType: 'lock_machine', controlState: 'locked' }
          : commandType === 'unlock_machine'
          ? { action: 'set_control', commandType: 'unlock_machine', controlState: 'normal' }
          : commandType === 'curtain_screen'
          ? {
              action: 'set_control',
              commandType: 'lock_machine',
              controlState: 'locked',
              displayMode: 'screen_blanked',
            }
          : commandType === 'uncurtain_screen'
          ? { action: 'set_control', commandType: 'unlock_machine', controlState: 'normal' }
          : {
              action: isLockCmd || isCurtainCmd ? 'set_control' : commandType,
              commandType,
            };

      const normalizedDispatchPayload = normalizeCommandDispatchPayload(
        {
          ...(payload ?? {}),
          ...rawOutboundControl,
        },
        commandType
      );

      eventBus.emit({
        fromModule: 'class-management:class-monitor',
        channel: 'command',
        eventOrCommand: 'machine_control_command',
        targetMachineIds: outboundTargets,
        correlationId: commandId,
        payload: {
          ...baseSessionPayload,
          ...normalizedDispatchPayload,
          // Ghi đè đồng nhất ngữ cảnh & định danh đã chuẩn hóa lên payload
          ...(outboundTargets.length === 1 ? { clientId: outboundTargets[0] } : {}),
          commandId,
          requestId,
          correlationId: commandId,
          campusId: sessionContext.campusId,
          classId: sessionContext.classId,
          sessionId: sessionContext.sessionId,
        },
      });
    }

    return outcome;
  }

  undoCommandOutcome(commandId: string): boolean {
    const entry = this.state.commandLogs.find((c) => c.commandId === commandId);
    const undo = entry?.undoAction;
    if (!undo || undo.targetIds.length === 0) return false;
    this.dispatchMonitorCommand(undo.undoCommandType, undo.targetIds, undo.payload, {
      isUndoExecution: true,
    });
    return true;
  }

  applyPreset(presetId: MonitorPresetId, explicitTargetIds?: string[]): void {
    const targets =
      explicitTargetIds && explicitTargetIds.length > 0
        ? explicitTargetIds
        : this.state.selectedMachineIds.length > 0
        ? this.state.selectedMachineIds
        : this.state.machines
            .filter((m) => !m.hiddenFromGrid && m.realtime.isOnline)
            .map((m) => m.topology.machineId);

    if (targets.length === 0) return;

    if (presetId === 'start_class') {
      // Vào tiết: đưa các máy về trạng thái học tập bình thường (fail-safe)
      this.dispatchMonitorCommand('unlock_machine', targets);
      this.dispatchMonitorCommand('unlock_input', targets);
      this.dispatchMonitorCommand('uncurtain_screen', targets);
      this.dispatchMonitorCommand('unmute_audio', targets);
      this.dispatchMonitorCommand('allow_internet', targets);
      this.setState((prev) => ({
        ...prev,
        lastToast: {
          id: uid('toast_preset'),
          message: `Preset Vào tiết: đã mở sẵn sàng ${targets.length} máy`,
          tone: 'success',
          createdAt: new Date().toISOString(),
        },
      }));
    } else if (presetId === 'present_mode') {
      // Trình chiếu: khóa màn hình + khóa chuột/phím + tắt tiếng
      this.dispatchMonitorCommand('mute_audio', targets);
      this.dispatchMonitorCommand('lock_input', targets);
      this.dispatchMonitorCommand('lock_machine', targets, {
        lockMessage: 'Thầy cô đang trình chiếu, bạn hãy chú ý nghe giảng.',
      });
      this.setState((prev) => ({
        ...prev,
        lastToast: {
          id: uid('toast_preset'),
          message: `Preset Trình chiếu: đã khóa màn & tắt tiếng ${targets.length} máy`,
          tone: 'success',
          undoAction: {
            undoCommandType: 'unlock_machine',
            targetIds: targets,
            label: 'Mở khóa',
          },
          createdAt: new Date().toISOString(),
        },
      }));
    } else if (presetId === 'exam_block_net') {
      // Kiểm tra chặn Net: chặn Internet (giữ LAN) + dọn Desktop + tắt tiếng
      this.dispatchMonitorCommand('cleanup_desktop_apps', targets);
      this.dispatchMonitorCommand('mute_audio', targets);
      this.dispatchMonitorCommand('block_internet', targets);
      this.setState((prev) => ({
        ...prev,
        lastToast: {
          id: uid('toast_preset'),
          message: `Preset Chặn Net kiểm tra: đã chặn Net (giữ LAN) ${targets.length} máy`,
          tone: 'warning',
          undoAction: {
            undoCommandType: 'allow_internet',
            targetIds: targets,
            label: 'Mở Net',
          },
          createdAt: new Date().toISOString(),
        },
      }));
    }
  }

  retryLastFailedCommand(machineId: string): boolean {
    const target = this.state.machines.find(
      (m) => m.topology.machineId === machineId || m.realtime.clientId === machineId
    );
    const ack = target?.realtime.lastCommandAck;
    if (!target || !ack?.commandType) return false;
    this.dispatchMonitorCommand(
      ack.commandType as MonitorCommandType,
      [target.topology.machineId],
      ack.commandPayload
    );
    return true;
  }
}

export const classMonitorController = new ClassMonitorService();

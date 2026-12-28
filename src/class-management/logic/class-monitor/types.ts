/**
 * ============================================================================
 * ĐỊNH NGHĨA KIỂU DỮ LIỆU CHO MODULE QUẢN LÝ LỚP (`class-monitor`)
 * ============================================================================
 * Thuộc cụm `class-management`, tách bạch hoàn toàn khỏi tầng giao diện (`ui/`).
 * Tương thích khóa định danh chuẩn với `gradebook-tt27`, `seating-map` và `ActiveSessionContext`.
 */

import type {
  LanNetworkProfile,
  RemoteTuningMode,
} from '../../../network-connector/lan-bridge/protocol';

export type { LanNetworkProfile, RemoteTuningMode };

export type SeatIndex = 1 | 2 | 3 | 4 | 5;

export type ConnectionType = 'LAN' | 'Wi-Fi' | 'Routed';

export type SeatSelectionMode = 'drag-drop' | 'student_self';

export type ClientPowerState = 'on' | 'off' | 'sleep' | 'unknown';

export type HelpRequestStatus = 'pending' | 'resolved';

export type StudentEnrollmentStatus = 'active' | 'transferred' | 'inactive';

/** 1. Ngữ cảnh phiên & Lớp đang học (nhận từ ActiveSessionContext & gradebook-tt27) */
export interface MonitorSessionContext {
  campusId: string;
  campusName: string;
  classId: string;
  className: string;
  gradeLevel: number;
  sessionId: string;
  schoolYear: string;
}

/** Thông tin học sinh rút gọn đồng bộ từ gradebook-tt27 (không tự tính điểm TT27) */
export interface MonitorStudentRef {
  studentId: string;
  studentCode: string;
  studentName: string;
  studentStatus: StudentEnrollmentStatus;
  noteOrRecordRef: string;
}

/** 2. Ghế ngồi trên mỗi máy (từ 1 đến 5 ghế/máy) */
export interface MonitorSeatSlot {
  seatIndex: SeatIndex;
  assignedStudentId: string | null;
  student?: MonitorStudentRef;
  selectionMode: SeatSelectionMode;
  updatedAt?: string;
}

/** Thông số phần cứng máy trạm phục vụ tra cứu hệ thống */
export interface MachineHardwareInfo {
  cpu: string;
  ram: string;
  disk: string;
  os: string;
  macAddress: string;
}

/** Thông tin sơ đồ phòng máy & kết nối mạng (từ seating-map & network-connector) */
export interface MachineTopologyInfo {
  machineId: string;
  machineName: string;
  accountOrHostName: string;
  ipAddress: string;
  connectionType: ConnectionType;
  latencyMs: number;
  seatCount: SeatIndex;
  seats: MonitorSeatSlot[];
  hardwareInfo: MachineHardwareInfo;
}

/** 3. Dữ liệu thời gian thực từ Máy con (client-agent) */
export interface ScreenshotFrame {
  imageData?: string;
  url?: string;
  mimeType?: string;
  width?: number;
  height?: number;
  capturedAt: string;
  lastFrameAt?: string;
  framesRxCount?: number;
  bytesRx?: number;
  lastFrameBytes?: number;
  lastFrameError?: string;
  activeApp: string;
  windowTitle?: string;
  openApps: string[];
  cpuPct: number;
  ramPct: number;
}

export interface HelpRequestState {
  hasHelp: boolean;
  helpId?: string;
  helpMessage?: string;
  requestedAt?: string;
  helpStatus?: HelpRequestStatus;
  ackWarning?: string;
  ackWarningAt?: string;
}

export interface ActiveLocksState {
  screenLocked: boolean;
  lockMessage: string;
  screenCurtained: boolean;
  inputLocked: boolean;
  internetBlocked: boolean;
  lanConnected: boolean; // Luôn duy trì kết nối LAN nội bộ dù chặn Internet
  muted: boolean;
}

export interface CommandAckTrackState {
  requestId: string;
  commandType?: string;
  commandPayload?: MonitorCommandPayload;
  status: 'pending' | 'ok' | 'error';
  detail?: string;
  updatedAt: string;
}

export type CaptureIntervalMode = '500ms' | '1000ms' | 'auto';

export interface CaptureIntervalState {
  mode: CaptureIntervalMode;
  effectiveIntervalMs: number; // 0 = tạm dừng frame khi mất kết nối (giữ heartbeat)
  qualityHint: MonitorImageQuality;
  reason: string;
  compatCommand?: string;
  unsupportedNotice?: string;
  ackConfirmed?: boolean;
  updatedAt: string;
}

export interface ClientAgentRealtimeSnapshot {
  clientId: string;
  machineId: string;
  isOnline: boolean;
  powerState: ClientPowerState;
  lastHeartbeatAt: string;
  fps?: number;
  screenshotFrame: ScreenshotFrame;
  helpRequest: HelpRequestState;
  activeLocks: ActiveLocksState;
  lastCommandAck?: CommandAckTrackState;
  captureInterval?: CaptureIntervalState;
  isolatedError?: string;
}

/** Dữ liệu tổng hợp của một ô máy trên lưới giám sát */
export interface MonitorMachineNode {
  campusId: string;
  topology: MachineTopologyInfo;
  realtime: ClientAgentRealtimeSnapshot;
  hiddenFromGrid: boolean;
  isSimulatedMock?: boolean;
  identifyingUntil?: number; // Mốc thời gian (ms) hiển thị nhận diện trên màn hình
  previousMachineName?: string;
  nameChangedWarning?: boolean;
  runningProcesses?: string[];
  appHistory: Array<{ appName: string; openedAt: string; durationMin: number }>;
  lastMessageFromTeacher?: { text: string; sentAt: string };
}

/** Dữ liệu lưu trữ bền vững của class-monitor vào SQLite / localStorage */
export interface MonitorPersistedSnapshot {
  schemaVersion: string;
  hiddenMachineIds: string[];
  machineOverrides: Record<
    string,
    {
      machineName?: string;
      seatCount?: SeatIndex;
      isOnline?: boolean;
      powerState?: ClientPowerState;
      connectionType?: ConnectionType;
      activeApp?: string;
      isolatedError?: string;
      activeLocks?: ActiveLocksState;
      helpRequest?: HelpRequestState;
      lastMessageFromTeacher?: { text: string; sentAt: string };
    }
  >;
  seatOverridesByContext: Record<string, MonitorSeatSlot[]>;
  commandLogs: CommandDispatchOutcome[];
  updatedAt: string;
}

/** 4. Danh mục đầy đủ lệnh điều khiển qua Command Dispatcher */
export type StudentAgentUiMode = 'top_bar' | 'corner_widget' | 'hidden';

export type MonitorCommandType =
  // Nhóm 1: Màn hình & Chế độ hiển thị
  | 'mute_audio'
  | 'unmute_audio'
  | 'set_mute'
  | 'lock_machine'
  | 'unlock_machine'
  | 'lock_input'
  | 'unlock_input'
  | 'curtain_screen'
  | 'uncurtain_screen'
  | 'set_overlay_mode'
  | 'set_capture_interval'
  // Nhóm 2: Giám sát & Tương tác
  | 'view_control_machine'
  | 'broadcast_from_machine'
  | 'send_message'
  | 'transfer_file'
  | 'collect_file'
  | 'resolve_help'
  // Nhóm 3: Mạng & Ứng dụng
  | 'block_internet'
  | 'allow_internet'
  | 'quick_launch_app_web'
  | 'cleanup_desktop_apps'
  // Nhóm 4: Định danh & Chỗ ngồi
  | 'rename_machine_student'
  | 'rename_machine'
  | 'auto_name_machines'
  | 'assign_student_seat'
  | 'identify_machine_on_screen'
  | 'identify_machine'
  | 'request_self_selection'
  // Nhóm 5: Hệ thống & Nguồn điện
  | 'view_hardware_info'
  | 'view_processes'
  | 'view_app_history'
  | 'restart_machine'
  | 'shutdown_machine'
  | 'wake_on_lan'
  // Quản lý ô máy ngoại tuyến trên lưới (không xóa ánh xạ ghế SQLite)
  | 'remove_this_offline_tile'
  | 'remove_all_offline_tiles'
  | 'remove_this_online_tile'
  | 'remove_all_online_tiles'
  | 'restore_removed_tiles';

export interface MonitorCommandPayload {
  lockMessage?: string;
  messageText?: string;
  fileName?: string;
  targetFolder?: string;
  muted?: boolean;
  uiMode?: StudentAgentUiMode;
  captureMode?: CaptureIntervalMode;
  effectiveIntervalMs?: number;
  qualityHint?: MonitorImageQuality;
  scope?: 'selected' | 'all';
  launchType?: 'app' | 'url';
  launchTarget?: string;
  newMachineName?: string;
  seatIndex?: SeatIndex;
  studentId?: string | null;
  prefix?: string;
  [key: string]: unknown;
}

export interface MonitorCommandRequest {
  commandId: string;
  commandType: MonitorCommandType;
  targetMachineIds: string[];
  applyToAllWhenEmpty: boolean;
  payload?: MonitorCommandPayload;
  issuedAt: string;
  issuedBy: string;
}

export interface CommandMachineResult {
  machineId: string;
  machineName: string;
  success: boolean;
  message: string;
  error?: string;
  executedAt: string;
}

export type MonitorPresetId = 'start_class' | 'present_mode' | 'exam_block_net';

export interface CommandDispatchOutcome {
  commandId: string;
  commandType: MonitorCommandType;
  commandLabel: string;
  summaryMessage?: string;
  undoAction?: UndoableCommandAction;
  resolvedTargetIds: string[];
  results: CommandMachineResult[];
  successCount: number;
  errorCount: number;
  dispatchedAt: string;
}

/** 5. Bộ lọc & Trạng thái toàn cục của module class-monitor */
export type MonitorGridFilter =
  | 'all'
  | 'online'
  | 'offline'
  | 'help_pending'
  | 'locked';

export type MonitorSortMode = 'name' | 'status' | 'help';

export type MonitorImageQuality = 'auto' | 'low' | 'medium' | 'high';

export type MonitorInspectorTab = 'remote' | 'hardware' | 'app_history' | 'processes';

export interface MonitorGridSettings {
  showStudentNames: boolean;
  showAppBar: boolean;
  showNetworkIndicators: boolean;
  pauseBackgroundDuringRemote: boolean;
  compactBadges: boolean;
}

export type RemoteQualityPreset = 'auto' | 'sd' | 'hd' | 'fhd' | '2k';

export interface RemoteInputEventPayload {
  clientId?: string;
  sessionEpoch?: number;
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
    | 'key_up'
    | 'key_press'
    | 'text_input';
  type?: string;
  x?: number; // Chuẩn hóa 0..1
  y?: number; // Chuẩn hóa 0..1
  nx?: number; // Alias chuẩn hóa 0..1 cho hợp đồng rc
  ny?: number; // Alias chuẩn hóa 0..1 cho hợp đồng rc
  nativeX?: number;
  nativeY?: number;
  sourceWidth?: number;
  sourceHeight?: number;
  dpiScale?: number;
  button?: 'left' | 'right' | 'middle';
  deltaY?: number;
  key?: string;
  code?: string;
  keyCode?: number;
  char?: string;
  text?: string;
  unicode?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  metaKey?: boolean;
  ctrl?: boolean;
  alt?: boolean;
  shift?: boolean;
  meta?: boolean;
  repeat?: boolean;
  releaseAll?: boolean;
  releaseModifiers?: boolean;
  releaseKeys?: boolean;
  releaseMouseButtons?: boolean;
  disableLocalIme?: boolean;
  imeMode?: 'neutral' | 'restore';
  imeAction?: 'suspend' | 'restore';
  reason?: string;
  commandId?: string;
  correlationId?: string;
  sentAt: string;
}

export interface RemoteViewerState {
  isOpen: boolean;
  machineId: string | null;
  mode: 'view_only' | 'control';
  qualityPreset: RemoteQualityPreset;
  tuningMode?: RemoteTuningMode;
  linkProfile?: LanNetworkProfile;
  soloStreamActive: boolean;
  disconnectedNotice: string | null;
}

export interface UndoableCommandAction {
  undoCommandType: MonitorCommandType;
  targetIds: string[];
  label: string;
  payload?: MonitorCommandPayload;
}

export interface MonitorToastState {
  id: string;
  message: string;
  tone: 'info' | 'success' | 'warning';
  undoAction?: UndoableCommandAction;
  createdAt: string;
}

export interface HoverPreviewState {
  clientId: string;
  machineId: string;
  startedAt: string;
  expiresAt: string;
  baselineFrameCount: number;
  baselineFrameBytes: number;
  baselineWidth?: number;
  baselineHeight?: number;
  receivedHdFrame: boolean;
  unsupportedFallback?: boolean;
}

export interface ClassMonitorState {
  context: MonitorSessionContext;
  students: MonitorStudentRef[];
  machines: MonitorMachineNode[];
  selectedMachineIds: string[];
  applyToAllWhenEmpty: boolean;
  autoTickEnabled: boolean;
  tickIntervalMs: number;
  lastTickAt: string;
  filterMode: MonitorGridFilter;
  sortMode: MonitorSortMode;
  imageQuality: MonitorImageQuality;
  captureIntervalMode: CaptureIntervalMode;
  tileZoomPct: number;
  gridSettings: MonitorGridSettings;
  remoteViewer: RemoteViewerState;
  hoverPreview?: HoverPreviewState | null;
  lastToast: MonitorToastState | null;
  searchQuery: string;
  inspectedMachineId: string | null;
  inspectorTab: MonitorInspectorTab;
  commandLogs: CommandDispatchOutcome[];
  lastStatusNotice: string | null;
}

/** 6. Payload chuẩn cho các sự kiện EventBus của class-monitor */
export interface HelpRequestedEventPayload {
  machineId: string;
  clientId?: string;
  helpId?: string;
  requestId?: string;
  helpMessage?: string;
  requestedAt?: string;
}

export interface HelpResolvedEventPayload {
  machineId: string;
  helpId?: string;
  requestId?: string;
  clientId?: string;
  sessionId?: string;
  resolvedBy: string;
  resolvedAt: string;
}

export interface SeatAssignedEventPayload {
  campusId: string;
  classId: string;
  machineId: string;
  seatIndex: SeatIndex;
  studentId: string | null;
  selectionMode?: SeatSelectionMode;
  updatedAt?: string;
}

export interface ClientStatusTickPayload {
  campusId: string;
  classId: string;
  sessionId: string;
  onlineCount: number;
  offlineCount: number;
  pendingHelpCount: number;
  tickAt: string;
}

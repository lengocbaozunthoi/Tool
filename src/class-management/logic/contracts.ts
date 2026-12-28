/**
 * ============================================================================
 * HỢP ĐỒNG DỮ LIỆU & SỰ KIỆN GIAO TIẾP CHUẨN CHO MODULE `class-management`
 * ============================================================================
 * Ghi chú kiến trúc:
 * - Tệp này chỉ chứa các kiểu dữ liệu thuần TypeScript (không chứa code UI).
 * - Giữ nguyên cấu trúc `CampusClassContext` (cùng alias `ActiveSessionContext`)
 *   và tên các sự kiện chuẩn để các module con / module ngoài tiếp tục tương thích.
 */

export type SubModuleId =
  | 'campus-class'
  | 'seating-map'
  | 'class-monitor'
  | 'screen-broadcast'
  | 'phone-call';

/** 8 thao tác điều khiển nhanh tích hợp sẵn trong module chính */
export type QuickControlAction =
  | 'lock_screen'
  | 'black_screen'
  | 'lock_input'
  | 'toggle_internet'
  | 'toggle_mute'
  | 'quick_launch'
  | 'cleanup_apps'
  | 'refresh_state';

/** Ngữ cảnh Phân hiệu & Lớp đang học */
export interface CampusClassContext {
  campusId: string;
  classId: string;
  isolatedMachineIds: string[];
}

/** Alias giữ tương thích chuẩn ActiveSessionContext */
export type ActiveSessionContext = CampusClassContext;

export const DEFAULT_LOCK_MESSAGE =
  'Máy của bạn đang bị giáo viên khóa, bạn hãy chú ý nghe giảng';

export type CleanupConfirmMode = 'ask' | 'immediate';

export interface QuickLaunchEntry {
  id: string;
  type: 'app' | 'url';
  label: string;
  target: string; // Đường dẫn app hoặc URL đã chuẩn hóa https://
  status: 'success' | 'error';
  message: string;
  launchedAt: string;
}

export interface CleanupResultRecord {
  closedCount: number;
  cleanedApps: string[];
  cleanedAt: string;
  mode: CleanupConfirmMode;
}

/** Trạng thái bật/tắt & thông số điều khiển nhanh lưu riêng cho từng máy */
export interface MachineQuickControlState {
  machineId: string;
  screenLocked: boolean;
  lockMessage: string;
  blackScreen: boolean;
  inputLocked: boolean;
  internetBlocked: boolean;
  lanConnected: boolean; // Luôn duy trì kết nối LAN nội bộ khi máy online dù chặn Internet
  muted: boolean;
  volumeLevel: number; // 0..100
  previousVolume: number; // Mức âm lượng trước khi mute để khôi phục
  openApps: string[];
  launchedItems: QuickLaunchEntry[];
  lastCleanupResult?: CleanupResultRecord;
  lastSyncedAt: string;
  simulatedAgentError?: string;
}

/** Kết quả thực thi trên từng máy cho một lệnh điều khiển nhanh */
export interface QuickControlMachineOutcome {
  machineId: string;
  machineCode: string;
  status: 'success' | 'isolated_error';
  detail: string;
}

/** Bản ghi nhật ký chi tiết các thao tác điều khiển nhanh (`module_audit_logs`) */
export interface QuickControlAuditRecord {
  auditId: string;
  action: QuickControlAction;
  actionLabel: string;
  toggledTo?: boolean;
  paramsSummary: string;
  targetMachineIds: string[];
  targetMachineCodes: string[];
  successCount: number;
  errorCount: number;
  outcomes: QuickControlMachineOutcome[];
  timestamp: string;
}

/** Bản ghi xếp chỗ ngồi (mặc định 1 ghế, tối đa 5 ghế/máy) */
export interface SeatAssignmentRecord {
  id: string;
  campusId: string;
  classId: string;
  machineId: string;
  seatIndex: 1 | 2 | 3 | 4 | 5;
  studentId: string;
  mode: 'teacher_drag' | 'student_self';
  updatedAt: string;
}

/** Trạng thái phiên trình chiếu màn hình */
export interface BroadcastSessionState {
  status: 'idle' | 'streaming';
  sourceType: 'teacher' | 'student';
  sourceMachineId?: string;
  targetMachineIds: string[];
  cleanupMode: 'ask' | 'always' | 'never';
  fullscreenLock: boolean;
  fps: number;
  startedAt?: string;
}

/** Trạng thái phiên thoại / điện thoại hỗ trợ nhanh */
export interface PhoneCallSessionState {
  status: 'idle' | 'ringing' | 'connected';
  targetMachineIds: string[];
  initiatedBy: 'teacher' | 'student';
  note?: string;
  startedAt?: string;
}

/* ============================================================================
 * KHUNG BẢNG DỮ LIỆU LIÊN KẾT CHUẨN (SẴN SÀNG NỐI SQLITE)
 * ========================================================================== */

export interface CampusRecord {
  id: string;
  code: string;
  name: string;
  address: string;
  isolated: boolean; // Cô lập danh sách máy thuộc riêng phân hiệu này
}

export interface ClassRecord {
  id: string;
  campusId: string;
  name: string;
  grade: number;
  homeroomTeacher: string;
  academicYear: string;
  rosterPushedAt?: string;
}

export interface StudentRecord {
  id: string;
  studentCode: string;
  fullName: string;
  classId: string;
  campusId: string;
}

export interface MachineRecord {
  id: string;
  campusId: string;
  code: string; // VD: PC-01
  ipAddress: string;
  seatCapacity: 1 | 2 | 3 | 4 | 5;
  powerStatus: 'online' | 'offline';
  activeApp: string;
  thumbnailUpdatedAt: string;
  screenLocked: boolean;
  blackScreen: boolean;
  inputLocked: boolean;
  internetBlocked: boolean;
  muted: boolean;
  helpRequested: boolean;
  helpMessage?: string;
}

export interface ModuleEventLogRecord {
  eventId: string;
  sourceSubModule: SubModuleId | 'quick-controls';
  eventName: string;
  targetMachineIds: string[];
  payloadSummary: string;
  timestamp: string;
}

export interface ClassManagementTables {
  campuses: CampusRecord[];
  classes: ClassRecord[];
  students: StudentRecord[];
  machines: MachineRecord[];
  seat_assignments: SeatAssignmentRecord[];
  module_events_log: ModuleEventLogRecord[];
}

export interface QuickControlStatusMap {
  screenLockedCount: number;
  blackScreenCount: number;
  inputLockedCount: number;
  internetBlockedCount: number;
  mutedCount: number;
  errorMachineCount: number;
  lastLaunchedApp?: string;
  lastCleanupAt?: string;
  lastRefreshedAt?: string;
}

/** Toàn bộ trạng thái chung của module `class-management` */
export interface ClassManagementState {
  activeSubModule: SubModuleId;
  context: CampusClassContext;
  selectedMachineIds: string[];
  previewMachineId: string;
  defaultLockMessage: string;
  cleanupConfirmMode: CleanupConfirmMode;
  machineStates: Record<string, MachineQuickControlState>;
  quickControlAuditLogs: QuickControlAuditRecord[];
  autoRefreshSnapshots: boolean;
  refreshIntervalSec: number;
  broadcast: BroadcastSessionState;
  phoneCall: PhoneCallSessionState;
  tables: ClassManagementTables;
}

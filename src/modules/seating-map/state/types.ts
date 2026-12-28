export type SeatNumber = 1 | 2 | 3 | 4 | 5;

export type ClientConnectionState =
  | 'Đã kết nối với máy chủ'
  | 'Chưa kết nối với máy chủ';

export type NetworkMedium = 'LAN' | 'Wi-Fi' | 'Khác router';

export type SeatSourceMode = 'drag-drop' | 'random' | 'self-select';

export type AttendanceMark = 'present' | 'absent' | 'late';

export interface ActiveRosterStudent {
  studentId: string;
  studentCode: string;
  fullName: string;
  classId: string;
  className: string;
  campusId: string;
  status: 'active' | 'transferred' | 'inactive';
}

export interface ActiveSessionContextContract {
  campusId: string;
  campusName: string;
  classId: string;
  className: string;
  sessionId: string;
  schoolYear: string;
  roster: ActiveRosterStudent[];
}

export interface CampusClassOption {
  campusId: string;
  campusName: string;
  classId: string;
  className: string;
  sessionId: string;
  schoolYear: string;
}

export interface SeatingMachineRecord {
  machineId: string;
  campusId: string;
  machineCode: string; // VD: PC-01
  accountName: string; // VD: SV-PC01 (tên tài khoản máy học sinh)
  displayName: string; // VD: MÁY 01 (cho phép sửa trên máy chủ)
  ipAddress: string;
  networkMedium: NetworkMedium;
  connectionStatus: ClientConnectionState;
  seatCount: SeatNumber; // 1..5, mặc định 1
  row: number;
  col: number;
  isSelected: boolean;
  excludeNonContest: boolean;
  isLocked: boolean;
  lockReason: string;
  isCurtained?: boolean;
  isInputLocked?: boolean;
  isInternetBlocked?: boolean;
  isMuted?: boolean;
  activeApp: string;
  identifiedUntil?: number;
}

export interface SeatingAssignmentRecord {
  id: string;
  campusId: string;
  classId: string;
  sessionId: string;
  machineId: string;
  seatIndex: SeatNumber;
  studentId: string;
  source: SeatSourceMode;
  status: 'assigned' | 'pending_confirm';
  updatedAt: string;
}

export interface PendingSelfSelectClaim {
  campusId?: string;
  classId?: string;
  clientId?: string;
  machineId: string;
  seatIndex: SeatNumber;
  studentId: string;
  claimedAt: string;
}

export interface ClientNoticeItem {
  id: string;
  machineId: string; // '*' hoặc machineId cụ thể
  content: string;
  sentAt: string;
}

export interface ClientFileItem {
  id: string;
  machineId: string; // '*' hoặc machineId cụ thể
  fileName: string;
  fileSize: string;
  sentAt: string;
}

export interface AttendanceRecord {
  studentId: string;
  studentCode: string;
  fullName: string;
  machineId?: string;
  machineName?: string;
  seatIndex?: SeatNumber;
  status: AttendanceMark;
  markedAt: string;
}

export interface SeatingToolbarState {
  editLayoutMode: boolean;
  perspective: '2d' | 'perspective';
  classroomTheme: 'classroom' | 'compact';
  orientation: 'teacher_top' | 'teacher_bottom';
  zoomPercent: number; // 75 | 90 | 100 | 115 | 130
  filterOnlineOnly: boolean;
  filterExcludeNonContest: boolean;
  sortByOrderNumber: boolean;
  imageQuality: 'auto' | 'high' | 'low';
  applyScope: 'all' | 'selected';
  autoSync: boolean;
  showAppLabel: boolean;
  showStudentName: boolean;
  showClassroomName: boolean;
  touchMode: boolean;
}

export interface SeatingActionFeedback {
  ok: boolean;
  message: string;
  timestamp: string;
}

export interface StudentDuplicateWarning {
  studentId: string;
  studentName: string;
  studentCode?: string;
  keptMachineId: string;
  keptMachineName: string;
  keptSeatIndex: SeatNumber;
  removedMachineIds: string[];
  removedMachineNames: string[];
  reason: string;
  resolvedAt: string;
}

export interface SeatingModuleState {
  schemaVersion: string;
  moduleVersion: string;
  activeContext: ActiveSessionContextContract;
  availableContexts: CampusClassOption[];
  rostersByClass: Record<string, ActiveRosterStudent[]>;
  machines: SeatingMachineRecord[];
  assignments: SeatingAssignmentRecord[];
  pendingClaims: PendingSelfSelectClaim[];
  duplicateWarnings?: Record<string, StudentDuplicateWarning>;
  commandAckByMachineId?: Record<
    string,
    {
      requestId: string;
      commandType?: string;
      status: 'pending' | 'ok' | 'error';
      detail?: string;
      updatedAt: string;
    }
  >;
  selfSelectionMode: boolean;
  selectedMachineIds: string[];
  activeClientMachineId: string;
  notices: ClientNoticeItem[];
  files: ClientFileItem[];
  attendance: Record<string, AttendanceRecord>;
  attendanceUpdatedAt?: string;
  toolbar: SeatingToolbarState;
  savedTemplateCount: number;
  lastSyncedAt: string;
  lastFeedback?: SeatingActionFeedback;
}

/**
 * Gói dữ liệu hiển thị cho Máy con — CHỈ CHỨA ĐÚNG 6 MỤC theo đặc tả:
 * 1. Tên máy
 * 2. Trạng thái kết nối
 * 3. Tên học sinh + Tên lớp học sinh
 * 4. Các thông báo từ máy chủ
 * 5. Trạng thái & giao diện Khóa / Mở máy từ máy chủ
 * 6. Các file dữ liệu mà máy chủ gửi cho máy con
 */
export interface StrictClientSixItemPayload {
  machineId: string;
  machineName: string; // (1) Tên máy
  connectionStatus: ClientConnectionState; // (2) Trạng thái kết nối
  seatCount: SeatNumber;
  seatOccupants: Array<{
    seatIndex: SeatNumber;
    studentId?: string;
    studentName?: string;
    className?: string;
    source?: SeatSourceMode;
  }>;
  studentName: string; // (3a) Tên học sinh
  className: string; // (3b) Tên lớp học sinh
  serverNotices: ClientNoticeItem[]; // (4) Các thông báo từ máy chủ
  isLocked: boolean; // (5a) Trạng thái Khóa / Mở máy
  lockReason: string; // (5b) Giao diện Khóa máy
  serverFiles: ClientFileItem[]; // (6) Các file dữ liệu máy chủ gửi cho máy con
  selfSelectionRequested: boolean; // Hỗ trợ chọn chỗ khi Máy chủ bật yêu cầu
}

export interface ClientConfirmSeatPacket {
  clientId: string;
  machineId: string;
  machineName: string;
  seatIndex: SeatNumber;
  studentId: string;
  sessionId: string;
}

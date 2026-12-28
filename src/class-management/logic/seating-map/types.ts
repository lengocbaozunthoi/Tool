/**
 * ============================================================================
 * HỢP ĐỒNG DỮ LIỆU CHUẨN MODULE SƠ ĐỒ PHÒNG MÁY (`seating-map` / `seating-sync`)
 * ============================================================================
 * - Thuần TypeScript, tách biệt hoàn toàn lớp `logic/` khỏi lớp `ui/`.
 * - Khớp với `ActiveSessionContext`, `gradebook-tt27`, `network-connector`,
 *   `class-monitor` và cơ chế `Versions` / Snapshot của lõi LapManager Modular.
 */

export type SeatIndex = 1 | 2 | 3 | 4 | 5;

export type SeatingConnectionType = 'LAN' | 'Wi-Fi' | 'Routed';
export type SeatingNetworkStatus = 'connected' | 'disconnected' | 'reconnecting';
export type SeatAssignSource = 'drag-drop' | 'random' | 'self-select';
export type SeatSlotStatus = 'empty' | 'assigned' | 'pending_confirm';
export type AttendanceStatus = 'present' | 'absent' | 'late';

/** Ngữ cảnh phiên học dùng chung */
export interface SeatingSessionContext {
  campusId: string;
  campusName: string;
  classId: string;
  className: string;
  gradeLevel: number;
  sessionId: string;
  schoolYear: string;
}

/** Tham chiếu học sinh đọc từ module Danh sách & Sổ điểm (`gradebook-tt27`) */
export interface SeatingStudentRef {
  studentId: string;
  studentCode: string;
  fullName: string;
  classId: string;
  className: string;
  campusId: string;
  status: 'active' | 'transferred' | 'inactive';
}

/** Cấu hình và trạng thái một máy trạm trên sơ đồ */
export interface SeatingMachineNode {
  machineId: string;
  machineCode: string; // Mã gốc trên hệ thống (VD: PC-01)
  machineAccountName: string; // Tên lấy từ tài khoản máy học sinh, đồng bộ khi máy chủ sửa tên
  ipAddress: string;
  campusId: string;
  connectionStatus: SeatingNetworkStatus;
  connectionType: SeatingConnectionType;
  seatCount: SeatIndex; // Mặc định 1, tối đa 5 ghế/máy
  row: number;
  col: number;
  activeApp: string;
  isOnline: boolean;
  isSelected: boolean;
  excludeFromContest: boolean; // Bộ lọc "Ngoài cuộc thi"
  identifiedUntil?: number; // Timestamp hết hiệu lực nháy nhận diện máy
  screenLocked: boolean;
  blackScreen: boolean;
  inputLocked: boolean;
  internetBlocked: boolean;
  muted: boolean;
  lockMessage: string;
  selfSelectEnabled: boolean;
}

/** Bản ghi ánh xạ chỗ ngồi bền vững: machineId + seatIndex -> studentId */
export interface SeatingSlotRecord {
  id: string;
  campusId: string;
  classId: string;
  sessionId: string;
  machineId: string;
  seatIndex: SeatIndex;
  studentId: string;
  source: SeatAssignSource;
  status: SeatSlotStatus;
  updatedAt: string;
}

/** Gói xác nhận chỗ ngồi từ máy con gửi về máy chủ */
export interface ClientSelfSelectConfirmPacket {
  clientId?: string;
  machineId: string;
  machineName: string;
  seatIndex: SeatIndex;
  studentId: string;
  sessionId: string;
}

/** Bản ghi điểm danh theo sơ đồ phòng máy */
export interface SeatingAttendanceRecord {
  studentId: string;
  studentCode: string;
  fullName: string;
  machineId?: string;
  machineName?: string;
  seatIndex?: SeatIndex;
  status: AttendanceStatus;
  markedAt: string;
}

/** Thông báo máy chủ đẩy xuống máy con */
export interface ClientServerMessageItem {
  id: string;
  from: string;
  text: string;
  sentAt: string;
}

/** File dữ liệu máy chủ gửi cho máy con */
export interface ClientReceivedFileItem {
  id: string;
  title: string;
  targetPath: string;
  receivedAt: string;
}

/**
 * Gói hiển thị chuẩn đẩy xuống Máy con (chỉ gồm đúng 6 mục theo đặc tả):
 * 1. Tên máy
 * 2. Trạng thái kết nối (`Đã kết nối với máy chủ` | `Chưa kết nối với máy chủ`)
 * 3. Tên học sinh + Tên lớp học sinh (và bảng tự chọn khi máy chủ yêu cầu)
 * 4. Các thông báo từ máy chủ
 * 5. Trạng thái & giao diện Khóa / Mở máy từ máy chủ
 * 6. Các file dữ liệu mà máy chủ gửi cho máy con
 */
export interface ClientSeatingDisplayPackage {
  machineId: string;
  machineName: string;
  connectionLabel: 'Đã kết nối với máy chủ' | 'Chưa kết nối với máy chủ';
  isConnectedToServer: boolean;
  className: string;
  assignedSeats: Array<{
    seatIndex: SeatIndex;
    studentId: string;
    studentName: string;
    source: SeatAssignSource;
  }>;
  selfSelectRequested: boolean;
  seatCount: SeatIndex;
  serverMessages: ClientServerMessageItem[];
  lockState: {
    screenLocked: boolean;
    blackScreen: boolean;
    inputLocked: boolean;
    lockMessage: string;
  };
  receivedFiles: ClientReceivedFileItem[];
}

/** Cấu hình thanh công cụ, bộ lọc & hiển thị trên sơ đồ */
export interface SeatingToolbarSettings {
  editMode: boolean; // Sửa sơ đồ
  perspectiveMode: '2d' | 'perspective'; // Phối cảnh
  classroomUiMode: 'standard' | 'classroom'; // Giao diện Lớp học
  orientation: 'teacher_front' | 'top_down'; // Chiều sơ đồ
  zoomPercent: number; // Thu phóng (%)
  filterOnline: 'all' | 'online' | 'offline'; // Trực tuyến
  filterNonContest: 'all' | 'contest_only' | 'non_contest_only'; // Ngoài cuộc thi
  sortBy: 'name' | 'online_first' | 'seat_count'; // Sắp xếp
  imageQuality: 'auto' | 'hd' | 'low'; // Chất lượng ảnh
  applyScope: 'selected' | 'all'; // Áp dụng cho
  autoRefresh: boolean; // Tự động
  showAppLabel: boolean; // Ứng dụng
  showStudentName: boolean; // Tên học sinh
  showClassroomLabel: boolean; // Phòng học
  touchMode: boolean; // Tay chạm
}

export interface SeatingSyncFeedback {
  ok: boolean;
  message: string;
  timestamp: string;
}

export interface SeatingSyncState {
  schemaVersion: string;
  moduleVersion: string;
  context: SeatingSessionContext;
  students: SeatingStudentRef[];
  machines: SeatingMachineNode[];
  seatMap: SeatingSlotRecord[];
  selectedMachineIds: string[];
  previewMachineId: string;
  selfSelectActive: boolean;
  attendance: Record<string, SeatingAttendanceRecord>; // key: studentId
  attendanceUpdatedAt?: string;
  toolbar: SeatingToolbarSettings;
  savedPresetCount: number;
  lastFeedback?: SeatingSyncFeedback;
  lastSyncedAt: string;
}

/* ============================================================================
 * CÁC PAYLOAD SỰ KIỆN CHUẨN TRÊN EVENT BUS
 * ========================================================================== */

export interface SeatAssignedPayload {
  campusId: string;
  classId: string;
  sessionId: string;
  machineId: string;
  machineName: string;
  seatIndex: SeatIndex;
  studentId: string;
  studentName: string;
  className: string;
  source: SeatAssignSource;
  updatedAt: string;
}

export interface SeatUnassignedPayload {
  campusId: string;
  classId: string;
  sessionId: string;
  machineId: string;
  seatIndex: SeatIndex;
  previousStudentId?: string;
  updatedAt: string;
}

export interface AttendanceUpdatedPayload {
  campusId: string;
  classId: string;
  sessionId: string;
  presentCount: number;
  absentCount: number;
  lateCount: number;
  records: SeatingAttendanceRecord[];
  updatedAt: string;
}

export interface MachineIdentifiedPayload {
  campusId: string;
  machineIds: string[];
  machineNames: string[];
  durationSec: number;
  identifiedAt: string;
}

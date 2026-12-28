export const CORE_VERSION = '1.0.0';
export const ENVELOPE_SCHEMA_VERSION = '1.0';

export type ModuleStatus = 'ready' | 'error' | 'disabled';

export type EnvelopeChannel = 'event' | 'command' | 'telemetry' | 'audit';

export interface ModuleEnvelope<TPayload = Record<string, unknown>> {
  envelopeId: string;
  correlationId: string;
  schemaVersion: string;
  channel: EnvelopeChannel;
  fromModule: string;
  toModule: string; // '*' để phát quảng bá tới tất cả module lắng nghe
  eventOrCommand: string;
  targetMachineIds: string[]; // [] hoặc ['*'] cho toàn phòng máy
  timestamp: string;
  payload: TPayload;
}

export interface ModuleManifest {
  id: string;
  name: string;
  shortName: string;
  description: string;
  version: string;
  minCoreVersion: string;
  dependencies: string[];
  permissions: string[];
  entry: string; // Khóa ánh xạ tới View trong ui-layer/views/
  category: 'classroom' | 'teaching' | 'system';
  channels: {
    publishes: string[];
    subscribes: string[];
  };
}

export interface ModuleVersionEntry {
  version: string;
  releasedAt: string;
  changelog: string;
  source: 'builtin' | 'file' | 'github' | 'prompt';
  snapshotId?: string;
}

export interface ModuleSnapshot {
  snapshotId: string;
  moduleId: string;
  version: string;
  reason: string;
  createdAt: string;
  manifest: ModuleManifest;
  stateJson: string;
}

export type UserRole = 'admin' | 'teacher';

export interface AuthSession {
  userId: string;
  displayName: string;
  email: string;
  role: UserRole;
  allowedCampusIds: string[];
  allowedClassIds: string[];
  gradebookLocked: boolean;
}

export interface DriveSyncRecord {
  syncId: string;
  folderName: string;
  folderPath: string;
  syncedAt: string;
  itemCount: number;
  status: 'synced' | 'pending';
}

/* ============================================================================
 * LƯỢC ĐỒ BẢNG SQLITE GIAO TIẾP CHUẨN (9 BẢNG CỐT LÕI)
 * ========================================================================== */

export interface CampusRow {
  id: string;
  name: string;
  code: string;
  address: string;
  machinePrefix: string;
  isolated: boolean;
  createdAt: string;
}

export type MachinePowerState = 'online' | 'offline' | 'sleep';
export type MachineControlState = 'normal' | 'locked' | 'screen_blanked';

export interface MachineRow {
  id: string;
  campusId: string;
  code: string; // VD: PC-01
  ipAddress: string;
  macAddress: string;
  seatCount: number; // 1 đến 5 ghế/máy
  powerState: MachinePowerState;
  controlState: MachineControlState;
  internetBlocked: boolean;
  muted: boolean;
  activeApp: string;
  cpuUsage: number;
  ramUsage: number;
  networkOk: boolean;
  lastHeartbeat: string;
}

export interface ClassRow {
  id: string;
  campusId: string;
  name: string; // VD: 5A, 5B, 4A
  grade: number;
  academicYear: string; // VD: 2026-2027
  homeroomTeacher: string;
  isActiveSession: boolean;
}

export interface StudentRow {
  id: string;
  studentCode: string;
  fullName: string;
  classId: string;
  campusId: string;
  tt27Level: 'T' | 'H' | 'C'; // Hoàn thành tốt / Hoàn thành / Chưa hoàn thành
  averageScore: number;
  teacherComment: string;
}

export interface SeatAssignmentRow {
  id: string;
  campusId: string;
  classId: string;
  machineId: string;
  seatNumber: number; // 1..5
  studentId: string;
  assignedBy: 'teacher' | 'student';
  updatedAt: string;
}

export interface LearningResultRow {
  id: string;
  studentId: string;
  classId: string;
  machineId: string;
  sourceModule: string; // quiz-exam | activities-hub | interactive-lesson
  activityTitle: string;
  score: number;
  maxScore: number;
  durationSec: number;
  tt27Suggested: 'T' | 'H' | 'C';
  submittedAt: string;
}

export interface FileTransferJobRow {
  id: string;
  direction: 'send' | 'collect';
  jobName: string;
  sourcePath: string;
  targetPath: string;
  targetMachineIds: string[];
  includeSubfolders: boolean;
  openImmediately: boolean;
  extractZip: boolean;
  clearOldFiles: boolean;
  academicYear: string;
  semester: string;
  className: string;
  status: 'completed' | 'running' | 'queued';
  processedCount: number;
  createdAt: string;
}

export interface HelpRequestRow {
  id: string;
  machineId: string;
  machineCode: string;
  studentId: string;
  studentName: string;
  classId: string;
  message: string;
  status: 'pending' | 'in_progress' | 'resolved';
  createdAt: string;
  resolvedAt?: string;
}

export interface ModuleAuditLogRow {
  id: string;
  moduleId: string;
  action: string;
  actor: string;
  detail: string;
  snapshotId?: string;
  createdAt: string;
}

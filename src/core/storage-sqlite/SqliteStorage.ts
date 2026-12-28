import {
  CampusRow,
  ClassRow,
  FileTransferJobRow,
  HelpRequestRow,
  LearningResultRow,
  MachineRow,
  ModuleAuditLogRow,
  SeatAssignmentRow,
  StudentRow,
} from '../types';
import { SQLITE_CORE_DDL } from './schema.sql';

export interface SqliteDatabaseState {
  campuses: CampusRow[];
  machines: MachineRow[];
  classes: ClassRow[];
  students: StudentRow[];
  seat_assignments: SeatAssignmentRow[];
  learning_results: LearningResultRow[];
  file_transfer_jobs: FileTransferJobRow[];
  help_requests: HelpRequestRow[];
  module_audit_logs: ModuleAuditLogRow[];
}

export type SqliteTableName = keyof SqliteDatabaseState;

const STORAGE_KEY = 'dclab_modular_sqlite_v1';
const CLEAN_MIGRATION_FLAG = 'dclab_clean_sqlite_v1';

const LEGACY_SEED_CAMPUS_IDS = new Set(['CS1-Khu-A', 'campus_main', 'campus_sub']);
const LEGACY_SEED_CLASS_IDS = new Set([
  'cls_4a10',
  'cls_5a_cs1',
  'cls_5a',
  'cls_5b',
  'cls_4a',
  'cls_4a_sub',
  'class_5a',
  'class_5b',
  'class_4a_cs2',
]);
const LEGACY_SEED_MACHINE_IDS = new Set([
  'm_01',
  'm_02',
  'm_03',
  'm_04',
  'm_05',
  'm_06',
  'm_07',
  'm_08',
  'm_b01',
  'm_b02',
  'pc_01',
  'pc_02',
  'pc_03',
  'pc_04',
  'pc_05',
  'pc_06',
  'pc_m01',
  'pc_m02',
  'pc_b01',
  'pc_b02',
]);
const LEGACY_SEED_STUDENT_IDS = new Set([
  'st_01',
  'st_02',
  'st_03',
  'st_04',
  'st_05',
  'st_06',
  'st_07',
  'st_08',
  'st_09',
  'st_4a10_hs01',
  'st_4a10_hs02',
  'st_4a10_hs03',
  'st_4a10_hs04',
  'st_4a10_hs05',
  'st_5a_cs1_hs501',
  'st_5a_cs1_hs502',
  'st_5a_cs1_hs503',
]);
const LEGACY_SEED_SEAT_IDS = new Set([
  'seat_01',
  'seat_02',
  'seat_03',
  'seat_04',
  'seat_05',
  'seat_1',
  'seat_2',
  'seat_3',
  'seat_4',
  'seat_5',
  'seat_6',
]);
const LEGACY_SEED_RESULT_IDS = new Set(['res_01', 'res_02', 'res_03']);
const LEGACY_SEED_JOB_IDS = new Set(['job_01', 'job_02']);
const LEGACY_SEED_HELP_IDS = new Set(['help_01']);
const LEGACY_SEED_LOG_IDS = new Set(['log_01', 'log_02']);

export function createCleanEmptyDatabase(): SqliteDatabaseState {
  const now = new Date().toISOString();

  const campuses: CampusRow[] = [
    {
      id: 'campus_default',
      name: 'Cơ sở Chính',
      code: 'CS1',
      address: 'Phòng Tin học',
      machinePrefix: 'MAY',
      isolated: true,
      createdAt: now,
    },
  ];

  return {
    campuses,
    machines: [],
    classes: [],
    students: [],
    seat_assignments: [],
    learning_results: [],
    file_transfer_jobs: [],
    help_requests: [],
    module_audit_logs: [],
  };
}

class SqliteBrowserStorage {
  private state: SqliteDatabaseState;
  private listeners: Set<() => void> = new Set();

  constructor() {
    this.state = this.loadFromLocalStorage();
  }

  private loadFromLocalStorage(): SqliteDatabaseState {
    const cleanDefault = createCleanEmptyDatabase();
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<SqliteDatabaseState>;
        const needsCleanMigration =
          typeof window !== 'undefined' &&
          !window.localStorage.getItem(CLEAN_MIGRATION_FLAG);

        let campuses = Array.isArray(parsed.campuses) ? parsed.campuses : [];
        let machines = Array.isArray(parsed.machines) ? parsed.machines : [];
        let classes = Array.isArray(parsed.classes) ? parsed.classes : [];
        let students = Array.isArray(parsed.students) ? parsed.students : [];
        let seat_assignments = Array.isArray(parsed.seat_assignments)
          ? parsed.seat_assignments
          : [];
        let learning_results = Array.isArray(parsed.learning_results)
          ? parsed.learning_results
          : [];
        let file_transfer_jobs = Array.isArray(parsed.file_transfer_jobs)
          ? parsed.file_transfer_jobs
          : [];
        let help_requests = Array.isArray(parsed.help_requests)
          ? parsed.help_requests
          : [];
        let module_audit_logs = Array.isArray(parsed.module_audit_logs)
          ? parsed.module_audit_logs
          : [];

        if (needsCleanMigration) {
          classes = classes.filter((c) => !LEGACY_SEED_CLASS_IDS.has(c.id));
          students = students.filter(
            (s) =>
              !LEGACY_SEED_STUDENT_IDS.has(s.id) &&
              !LEGACY_SEED_CLASS_IDS.has(s.classId)
          );
          machines = machines.filter((m) => !LEGACY_SEED_MACHINE_IDS.has(m.id));
          seat_assignments = seat_assignments.filter(
            (sa) =>
              !LEGACY_SEED_SEAT_IDS.has(sa.id) &&
              !LEGACY_SEED_CLASS_IDS.has(sa.classId) &&
              !LEGACY_SEED_STUDENT_IDS.has(sa.studentId)
          );
          learning_results = learning_results.filter(
            (r) =>
              !LEGACY_SEED_RESULT_IDS.has(r.id) &&
              !LEGACY_SEED_CLASS_IDS.has(r.classId)
          );
          file_transfer_jobs = file_transfer_jobs.filter(
            (j) => !LEGACY_SEED_JOB_IDS.has(j.id)
          );
          help_requests = help_requests.filter(
            (h) => !LEGACY_SEED_HELP_IDS.has(h.id)
          );
          module_audit_logs = module_audit_logs.filter(
            (l) => !LEGACY_SEED_LOG_IDS.has(l.id)
          );

          // Chỉ xóa phân hiệu mẫu nếu không còn lớp/máy thật nào gắn vào phân hiệu đó
          const referencedCampusIds = new Set([
            ...classes.map((c) => c.campusId),
            ...machines.map((m) => m.campusId),
          ]);
          campuses = campuses.filter(
            (c) => !LEGACY_SEED_CAMPUS_IDS.has(c.id) || referencedCampusIds.has(c.id)
          );
          if (campuses.length === 0) {
            campuses = cleanDefault.campuses;
          }

          window.localStorage.setItem(CLEAN_MIGRATION_FLAG, '1');
        } else if (campuses.length === 0) {
          campuses = cleanDefault.campuses;
        }

        const loaded: SqliteDatabaseState = {
          campuses,
          machines,
          classes,
          students,
          seat_assignments,
          learning_results,
          file_transfer_jobs,
          help_requests,
          module_audit_logs,
        };
        if (needsCleanMigration) {
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(loaded));
        }
        return loaded;
      }
    } catch (e) {
      console.warn('[SqliteStorage] Không đọc được localStorage, khởi tạo CSDL sạch:', e);
    }

    try {
      window.localStorage.setItem(CLEAN_MIGRATION_FLAG, '1');
    } catch {
      // Bỏ qua
    }
    this.persist(cleanDefault);
    return cleanDefault;
  }

  private persist(nextState: SqliteDatabaseState): void {
    this.state = nextState;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState));
    } catch (e) {
      console.warn('[SqliteStorage] Không thể ghi localStorage:', e);
    }
    for (const listener of this.listeners) {
      listener();
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getDdlSchema(): string {
    return SQLITE_CORE_DDL;
  }

  getSnapshotState(): SqliteDatabaseState {
    return this.state;
  }

  getAll<T extends SqliteTableName>(table: T): SqliteDatabaseState[T] {
    return this.state[table];
  }

  insert<T extends SqliteTableName>(
    table: T,
    row: SqliteDatabaseState[T][number]
  ): void {
    const current = this.state[table] as Array<SqliteDatabaseState[T][number]>;
    this.persist({
      ...this.state,
      [table]: [row, ...current],
    });
  }

  update<T extends SqliteTableName>(
    table: T,
    id: string,
    patch: Partial<SqliteDatabaseState[T][number]>
  ): void {
    const current = this.state[table] as Array<SqliteDatabaseState[T][number] & { id: string }>;
    const updated = current.map((item) =>
      item.id === id ? { ...item, ...patch } : item
    );
    this.persist({
      ...this.state,
      [table]: updated,
    });
  }

  remove<T extends SqliteTableName>(table: T, id: string): void {
    const current = this.state[table] as Array<SqliteDatabaseState[T][number] & { id: string }>;
    this.persist({
      ...this.state,
      [table]: current.filter((item) => item.id !== id),
    });
  }

  replaceTable<T extends SqliteTableName>(
    table: T,
    rows: SqliteDatabaseState[T]
  ): void {
    this.persist({
      ...this.state,
      [table]: rows,
    });
  }

  exportJson(): string {
    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        schemaVersion: '1.0.0',
        engine: 'LapManager-SQLite-BrowserSim',
        tables: this.state,
      },
      null,
      2
    );
  }

  importJson(jsonText: string): { ok: boolean; message: string } {
    try {
      const parsed = JSON.parse(jsonText);
      const tables = parsed.tables ?? parsed;
      if (!tables.campuses || !tables.machines || !tables.students) {
        return {
          ok: false,
          message: 'Tệp JSON thiếu các bảng cốt lõi (campuses, machines, students).',
        };
      }
      this.persist(tables as SqliteDatabaseState);
      return { ok: true, message: 'Đã nhập dữ liệu SQLite/JSON thành công.' };
    } catch (err) {
      return {
        ok: false,
        message: `Lỗi phân tích JSON: ${err instanceof Error ? err.message : 'Không xác định'}`,
      };
    }
  }

  exportSqlDump(): string {
    const lines: string[] = [SQLITE_CORE_DDL, '\n-- DỮ LIỆU XUẤT TỪ LAPMANAGER MODULAR\n'];
    lines.push(`-- Số phân hiệu: ${this.state.campuses.length}`);
    lines.push(`-- Số máy trạm: ${this.state.machines.length}`);
    lines.push(`-- Số học sinh: ${this.state.students.length}`);
    lines.push(`-- Kết quả học tập: ${this.state.learning_results.length}`);
    return lines.join('\n');
  }

  syncToGoogleDriveFolder(folderName: string): {
    syncId: string;
    folderName: string;
    folderPath: string;
    syncedAt: string;
    itemCount: number;
    status: 'synced';
  } {
    const record = {
      syncId: `drv_${Date.now().toString(36)}`,
      folderName,
      folderPath: `Google Drive / LapManager_Backup / ${folderName}`,
      syncedAt: new Date().toISOString(),
      itemCount:
        this.state.students.length +
        this.state.learning_results.length +
        this.state.file_transfer_jobs.length,
      status: 'synced' as const,
    };

    try {
      const existingRaw = window.localStorage.getItem('dclab_drive_sync_v1');
      const existing = existingRaw ? (JSON.parse(existingRaw) as typeof record[]) : [];
      window.localStorage.setItem(
        'dclab_drive_sync_v1',
        JSON.stringify([record, ...existing].slice(0, 15))
      );
    } catch {
      // Bỏ qua lỗi ghi
    }

    this.insert('module_audit_logs', {
      id: `log_${Date.now().toString(36)}`,
      moduleId: 'storage-sqlite',
      action: 'GOOGLE_DRIVE_SYNC',
      actor: 'Hệ thống Lưu trữ',
      detail: `Đồng bộ ${record.itemCount} bản ghi lên thư mục "${record.folderPath}".`,
      createdAt: record.syncedAt,
    });

    return record;
  }

  getDriveSyncHistory(): Array<{
    syncId: string;
    folderName: string;
    folderPath: string;
    syncedAt: string;
    itemCount: number;
    status: 'synced' | 'pending';
  }> {
    try {
      const raw = window.localStorage.getItem('dclab_drive_sync_v1');
      if (raw) return JSON.parse(raw);
    } catch {
      // Bỏ qua
    }
    return [];
  }

  resetToCleanDatabase(): void {
    const clean = createCleanEmptyDatabase();
    try {
      window.localStorage.setItem(CLEAN_MIGRATION_FLAG, '1');
    } catch {
      // Bỏ qua
    }
    this.persist(clean);
  }

  resetMockData(): void {
    this.resetToCleanDatabase();
  }
}

export const sqliteStorage = new SqliteBrowserStorage();

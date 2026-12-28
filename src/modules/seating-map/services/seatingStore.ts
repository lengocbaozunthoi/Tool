import { backupManager } from '../../../core/backup-rollback/BackupManager';
import { eventBus } from '../../../core/event-bus/EventBus';
import { sqliteStorage } from '../../../core/storage-sqlite/SqliteStorage';
import { MachineRow } from '../../../core/types';
import { browserLanBridgeClient } from '../../../network-connector/lan-bridge/browserLanBridgeClient';
import {
  isInvalidSeatTargetToken,
  isPlaceholderCampusId,
  isSampleMachineId,
  isSameEffectiveCampus,
  resolveEffectiveCampusId,
  sanitizeSeatTargetToken,
} from '../../../network-connector/lan-bridge/protocol';
import { seatingMapManifest } from '../manifest';
import {
  createCleanSeatingModuleState,
  createDefaultToolbar,
} from '../state/seedData';
import {
  ActiveRosterStudent,
  ActiveSessionContextContract,
  AttendanceMark,
  AttendanceRecord,
  ClientConfirmSeatPacket,
  ClientConnectionState,
  ClientFileItem,
  ClientNoticeItem,
  PendingSelfSelectClaim,
  SeatNumber,
  SeatSourceMode,
  SeatingAssignmentRecord,
  SeatingMachineRecord,
  SeatingModuleState,
  SeatingToolbarState,
  StrictClientSixItemPayload,
  StudentDuplicateWarning,
} from '../state/types';

const STORAGE_KEY = 'dclab_module_seating_map_v1';
const SAVED_MAPPINGS_KEY = 'dclab_seating_saved_mappings_v1';
const CLEAN_MIGRATION_FLAG = 'dclab_clean_seating_map_v1';

interface SavedSeatMappingEntry {
  campusId: string;
  classId: string;
  machineId: string;
  seatIndex: SeatNumber;
  studentId: string;
  savedAt: string;
}

const LEGACY_SEED_CLASS_IDS = new Set([
  '4A10',
  '5A1',
  'cls_4a10',
  'cls_5a_cs1',
  'cls_5a',
  'cls_5b',
  'cls_4a',
  'cls_4a_sub',
]);
const LEGACY_SEED_MACHINE_IDS = new Set([
  'PC-01',
  'PC-02',
  'PC-03',
  'PC-04',
  'PC-05',
  'PC-06',
  'm_01',
  'm_02',
  'm_03',
  'm_04',
  'm_05',
  'm_06',
  'm_07',
  'm_08',
]);
const LEGACY_SEED_STUDENT_IDS = new Set([
  'HS01',
  'HS02',
  'HS03',
  'HS04',
  'HS05',
  'HS06',
  'HS07',
  'HS08',
  'HS501',
  'HS502',
  'HS503',
  'HS504',
]);

function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function parseMachineOrder(m?: {
  displayName?: string;
  machineCode?: string;
  accountName?: string;
  machineId?: string;
}): number {
  const candidates = [m?.displayName, m?.machineCode, m?.accountName, m?.machineId];
  for (const text of candidates) {
    if (!text) continue;
    const match = text.match(/(\d+)/);
    if (match) return Number(match[1]);
  }
  return Number.MAX_SAFE_INTEGER;
}

function getMachineLabel(
  m: SeatingMachineRecord | undefined,
  fallbackId: string
): string {
  const display = sanitizeSeatTargetToken(m?.displayName);
  const code = sanitizeSeatTargetToken(m?.machineCode);
  const acc = sanitizeSeatTargetToken(m?.accountName);
  return display || code || acc || sanitizeSeatTargetToken(fallbackId) || 'máy khác';
}

function campusClassKey(campusId: string | undefined, classId: string): string {
  return `${campusId?.trim() || 'campus_default'}::${classId.trim()}`;
}

function isSameCampusClass(
  item: { campusId?: string; classId?: string },
  campusId: string,
  classId: string
): boolean {
  const sameCampus = isSameEffectiveCampus(item.campusId, campusId, campusId);
  const sameClass = !item.classId || item.classId === classId;
  return sameCampus && sameClass;
}

class SeatingMapModuleStore {
  private state: SeatingModuleState;
  private listeners = new Set<() => void>();
  private wired = false;
  private savedMappingsByClass: Record<string, SavedSeatMappingEntry[]> = {};
  private knownUiModeByClientId = new Map<string, string>();

  constructor() {
    this.savedMappingsByClass = this.loadSavedMappings();
    this.state = this.load();
    this.syncFromCoreStorage();
    this.restoreSavedMappingsForActiveClass(false);
    this.wireEventBus();
  }

  private loadSavedMappings(): Record<string, SavedSeatMappingEntry[]> {
    try {
      const raw = window.localStorage.getItem(SAVED_MAPPINGS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, SavedSeatMappingEntry[]>;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed;
        }
      }
    } catch {
      // Bỏ qua lỗi đọc localStorage
    }
    return {};
  }

  private persistSavedMappings(): void {
    try {
      window.localStorage.setItem(
        SAVED_MAPPINGS_KEY,
        JSON.stringify(this.savedMappingsByClass)
      );
    } catch {
      // Bỏ qua lỗi ghi localStorage
    }
  }

  private getConnectedAndAssignedMachineIds(extraIds: string[] = []): string[] {
    const ids = new Set<string>(extraIds.filter(Boolean));
    for (const m of this.state.machines) {
      if (m.connectionStatus === 'Đã kết nối với máy chủ') {
        ids.add(m.machineId);
      }
    }
    for (const a of this.getClassAssignments()) {
      ids.add(a.machineId);
    }
    return Array.from(ids);
  }

  private persistCurrentClassMappings(): void {
    const { activeContext } = this.state;
    const classId = activeContext.classId;
    const campusId = activeContext.campusId || 'campus_default';
    if (!classId || LEGACY_SEED_CLASS_IDS.has(classId)) return;
    const now = new Date().toISOString();
    const classSeats = this.getClassAssignments();
    this.savedMappingsByClass[campusClassKey(campusId, classId)] = classSeats.map((a) => ({
      campusId: a.campusId,
      classId: a.classId,
      machineId: a.machineId,
      seatIndex: a.seatIndex,
      studentId: a.studentId,
      savedAt: a.updatedAt || now,
    }));
    this.persistSavedMappings();
  }

  private readSavedMappingsForContext(
    campusId: string,
    classId: string
  ): SavedSeatMappingEntry[] | undefined {
    const scopedKey = campusClassKey(campusId, classId);
    const scoped = this.savedMappingsByClass[scopedKey];
    if (Array.isArray(scoped)) {
      return scoped;
    }
    // Tương thích ngược với cache cũ chỉ lưu theo classId: chỉ đọc bản ghi khớp đúng campusId
    const legacy = this.savedMappingsByClass[classId];
    if (Array.isArray(legacy)) {
      return legacy.filter(
        (entry) => !entry.campusId || entry.campusId === campusId
      );
    }
    return undefined;
  }

  private restoreSavedMappingsForActiveClass(
    emitSync: boolean,
    syncAllConnected = false
  ): number {
    const { activeContext, machines } = this.state;
    const classId = activeContext.classId;
    const campusId = activeContext.campusId || 'campus_default';
    if (!classId || LEGACY_SEED_CLASS_IDS.has(classId)) return 0;
    const saved = this.readSavedMappingsForContext(campusId, classId);

    const restored: SeatingAssignmentRecord[] = [];
    if (Array.isArray(saved) && saved.length > 0) {
      const validStudentIds = new Set(activeContext.roster.map((s) => s.studentId));
      const machineMap = new Map(machines.map((m) => [m.machineId, m]));
      const usedSeats = new Set<string>();
      const usedStudents = new Set<string>();

      for (const entry of saved) {
        if (entry.campusId && entry.campusId !== campusId) {
          continue;
        }
        if (entry.classId && entry.classId !== classId) {
          continue;
        }
        if (!validStudentIds.has(entry.studentId)) continue;
        const machine = machineMap.get(entry.machineId);
        if (machine && (entry.seatIndex < 1 || entry.seatIndex > machine.seatCount)) {
          continue;
        }
        const seatKey = `${entry.machineId}::${entry.seatIndex}`;
        if (usedSeats.has(seatKey) || usedStudents.has(entry.studentId)) continue;
        usedSeats.add(seatKey);
        usedStudents.add(entry.studentId);
        restored.push({
          id: uid('seat'),
          campusId,
          classId,
          sessionId: activeContext.sessionId,
          machineId: entry.machineId,
          seatIndex: entry.seatIndex,
          studentId: entry.studentId,
          source: 'drag-drop',
          status: 'assigned',
          updatedAt: entry.savedAt || new Date().toISOString(),
        });
      }
    }

    if (Array.isArray(saved)) {
      this.commit((prev) => ({
        ...prev,
        assignments: [
          ...prev.assignments.filter(
            (a) => !(a.campusId === campusId && a.classId === classId)
          ),
          ...restored,
        ],
      }));
    }

    if (emitSync) {
      const restoredIds = Array.from(new Set(restored.map((r) => r.machineId)));
      const targetMachineIds = syncAllConnected
        ? this.getConnectedAndAssignedMachineIds(restoredIds)
        : restoredIds;
      if (targetMachineIds.length > 0) {
        this.pushSeatDisplaySyncForMachines(targetMachineIds);
      }
    }
    return restored.length;
  }

  /**
   * Khôi phục BỔ SUNG (không ghi đè) các ánh xạ chỗ ngồi đã lưu cho những máy vừa kết nối/reconnect
   * khi bảng `machines` chưa kịp có bản ghi trước đó trong phiên chạy hiện tại.
   */
  private restoreMissingSavedMappingsForMachines(machineIds: string[]): number {
    if (machineIds.length === 0) return 0;
    const { activeContext, machines } = this.state;
    const classId = activeContext.classId;
    const campusId = activeContext.campusId || 'campus_default';
    if (!classId || LEGACY_SEED_CLASS_IDS.has(classId)) return 0;

    const saved = this.readSavedMappingsForContext(campusId, classId);
    if (!Array.isArray(saved) || saved.length === 0) return 0;

    const targetSet = new Set(machineIds);
    const validStudentIds = new Set(activeContext.roster.map((s) => s.studentId));
    const currentClassSeats = this.getClassAssignments();
    const occupiedSeatKeys = new Set(
      currentClassSeats.map((a) => `${a.machineId}::${a.seatIndex}`)
    );
    const assignedStudentIds = new Set(currentClassSeats.map((a) => a.studentId));
    const machineMap = new Map(machines.map((m) => [m.machineId, m]));

    const additions: SeatingAssignmentRecord[] = [];
    for (const entry of saved) {
      if (!targetSet.has(entry.machineId)) continue;
      if (entry.campusId && entry.campusId !== campusId) continue;
      if (entry.classId && entry.classId !== classId) continue;
      if (!validStudentIds.has(entry.studentId)) continue;
      if (entry.seatIndex < 1 || entry.seatIndex > 5) continue;

      const machine = machineMap.get(entry.machineId);
      if (machine && entry.seatIndex > machine.seatCount) {
        sqliteStorage.update('machines', machine.machineId, {
          seatCount: Math.max(machine.seatCount, entry.seatIndex),
        });
      }

      const seatKey = `${entry.machineId}::${entry.seatIndex}`;
      if (occupiedSeatKeys.has(seatKey) || assignedStudentIds.has(entry.studentId)) {
        continue;
      }
      occupiedSeatKeys.add(seatKey);
      assignedStudentIds.add(entry.studentId);
      additions.push({
        id: uid('seat'),
        campusId,
        classId,
        sessionId: activeContext.sessionId,
        machineId: entry.machineId,
        seatIndex: entry.seatIndex,
        studentId: entry.studentId,
        source: 'drag-drop',
        status: 'assigned',
        updatedAt: entry.savedAt || new Date().toISOString(),
      });
    }

    if (additions.length === 0) return 0;

    this.commit((prev) => ({
      ...prev,
      assignments: [...prev.assignments, ...additions],
      machines: prev.machines.map((m) => {
        const maxRestoredSeat = additions
          .filter((a) => a.machineId === m.machineId)
          .reduce<number>((mx, a) => Math.max(mx, a.seatIndex), m.seatCount);
        return maxRestoredSeat > m.seatCount
          ? { ...m, seatCount: Math.min(5, maxRestoredSeat) as SeatNumber }
          : m;
      }),
    }));
    return additions.length;
  }

  private pushSeatDisplaySyncForMachines(
    machineIds: string[],
    customNotice?: string,
    options?: { explicitClear?: boolean }
  ): number {
    const { activeContext, machines, files } = this.state;
    const classSeats = this.getClassAssignments();
    let sent = 0;

    for (const machineId of machineIds) {
      const machine = machines.find((m) => m.machineId === machineId);
      if (!machine) continue;
      const activeNames: string[] = [];
      for (let i = 1; i <= machine.seatCount; i++) {
        const sIdx = i as SeatNumber;
        const rec = classSeats.find(
          (a) => a.machineId === machine.machineId && a.seatIndex === sIdx
        );
        let st = rec
          ? activeContext.roster.find((r) => r.studentId === rec.studentId)
          : undefined;
        if (!st && rec) {
          const sq = sqliteStorage
            .getAll('students')
            .find((row) => row.id === rec.studentId);
          if (sq) {
            st = {
              studentId: sq.id,
              studentCode: sq.studentCode,
              fullName: sq.fullName,
              classId: sq.classId,
              className: activeContext.className,
              campusId: sq.campusId,
              status: 'active',
            };
          }
        }
        if (st?.fullName?.trim()) {
          activeNames.push(st.fullName.trim());
        }
      }

      // Giữ nguyên ánh xạ ghế/học sinh đã lưu nếu không có chủ đích xóa ghế
      if (activeNames.length === 0) {
        const savedList = this.readSavedMappingsForContext(
          activeContext.campusId || 'campus_default',
          activeContext.classId
        );
        if (Array.isArray(savedList)) {
          const allCoreStudents = sqliteStorage.getAll('students');
          for (let i = 1; i <= machine.seatCount; i++) {
            const sIdx = i as SeatNumber;
            const entry = savedList.find(
              (e) => e.machineId === machine.machineId && e.seatIndex === sIdx
            );
            if (entry) {
              const st =
                activeContext.roster.find((r) => r.studentId === entry.studentId) ??
                allCoreStudents.find((row) => row.id === entry.studentId);
              const fullName = st?.fullName?.trim();
              if (fullName && !activeNames.includes(fullName)) {
                activeNames.push(fullName);
              }
            }
          }
        }
      }

      const studentNameSummary = activeNames.join(', ');
      const noticeText =
        customNotice ??
        (activeNames.length > 0
          ? `Lớp ${activeContext.className} · ${machine.displayName}: ${studentNameSummary}`
          : `Lớp ${activeContext.className} · ${machine.displayName}: Chưa gán học sinh`);
      const configuredUiMode = this.knownUiModeByClientId.get(machine.machineId);

      const syncRequestId = uid('sync');
      eventBus.emit({
        fromModule: 'seating-map',
        channel: 'command',
        eventOrCommand: 'display.sync',
        targetMachineIds: [machine.machineId],
        correlationId: syncRequestId,
        payload: {
          requestId: syncRequestId,
          correlationId: syncRequestId,
          commandId: syncRequestId,
          ...(configuredUiMode ? { uiMode: configuredUiMode } : {}),
          lockState: machine.isLocked ? 'locked' : 'unlocked',
          noticeText,
          unreadFilesCount: files.filter(
            (f) => f.machineId === '*' || f.machineId === machine.machineId
          ).length,
          campusId: activeContext.campusId,
          classId: activeContext.classId,
          className: activeContext.className,
          sessionId: activeContext.sessionId,
          machineName: machine.displayName,
          studentName: studentNameSummary,
          studentNames: activeNames,
          ...(options?.explicitClear ? { explicitClear: true } : {}),
        },
      });
      sent++;
    }
    return sent;
  }

  private load(): SeatingModuleState {
    const clean = createCleanSeatingModuleState();
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<SeatingModuleState>;
        if (
          parsed &&
          parsed.schemaVersion === '1.0.0' &&
          Array.isArray(parsed.machines) &&
          Array.isArray(parsed.assignments) &&
          parsed.activeContext
        ) {
          const needsCleanMigration = !window.localStorage.getItem(CLEAN_MIGRATION_FLAG);
          if (needsCleanMigration) {
            const assignments = parsed.assignments.filter(
              (a) =>
                !LEGACY_SEED_CLASS_IDS.has(a.classId) &&
                !LEGACY_SEED_MACHINE_IDS.has(a.machineId) &&
                !LEGACY_SEED_STUDENT_IDS.has(a.studentId)
            );
            const machines = parsed.machines.filter(
              (m) => !LEGACY_SEED_MACHINE_IDS.has(m.machineId)
            );
            const notices = (parsed.notices ?? []).filter((n) => !n.id.startsWith('notice_seed_'));
            const files = (parsed.files ?? []).filter((f) => !f.id.startsWith('file_seed_'));
            const cleaned: SeatingModuleState = {
              ...clean,
              ...parsed,
              machines,
              assignments,
              notices,
              files,
              availableContexts: (parsed.availableContexts ?? []).filter(
                (c) => !LEGACY_SEED_CLASS_IDS.has(c.classId)
              ),
              rostersByClass: Object.fromEntries(
                Object.entries(parsed.rostersByClass ?? {}).filter(
                  ([cid]) => !LEGACY_SEED_CLASS_IDS.has(cid)
                )
              ),
              activeContext: LEGACY_SEED_CLASS_IDS.has(parsed.activeContext.classId)
                ? clean.activeContext
                : parsed.activeContext,
              activeClientMachineId: LEGACY_SEED_MACHINE_IDS.has(
                parsed.activeClientMachineId ?? ''
              )
                ? ''
                : (parsed.activeClientMachineId ?? ''),
              toolbar: {
                ...createDefaultToolbar(),
                ...(parsed.toolbar ?? {}),
              },
            };
            window.localStorage.setItem(CLEAN_MIGRATION_FLAG, '1');
            this.persist(cleaned);
            return cleaned;
          }
          return {
            ...clean,
            ...parsed,
            toolbar: {
              ...createDefaultToolbar(),
              ...(parsed.toolbar ?? {}),
            },
          };
        }
      }
    } catch {
      // Bỏ qua lỗi đọc localStorage và khởi tạo trạng thái sạch
    }

    try {
      window.localStorage.setItem(CLEAN_MIGRATION_FLAG, '1');
    } catch {
      // Bỏ qua
    }
    this.persist(clean);
    return clean;
  }

  private persist(next: SeatingModuleState): void {
    this.state = next;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Bỏ qua nếu trình duyệt chặn ghi localStorage
    }
  }

  private commit(
    updater: (prev: SeatingModuleState) => SeatingModuleState,
    feedback?: { ok: boolean; message: string }
  ): void {
    const now = new Date().toISOString();
    const base = updater(this.state);
    const next: SeatingModuleState = {
      ...base,
      lastSyncedAt: now,
      lastFeedback: feedback
        ? { ok: feedback.ok, message: feedback.message, timestamp: now }
        : base.lastFeedback,
    };
    this.persist(next);
    this.listeners.forEach((fn) => fn());
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getState(): SeatingModuleState {
    return this.state;
  }

  /**
   * Đồng bộ trực tiếp danh sách phân hiệu, lớp học, học sinh và máy trạm thật từ SqliteStorage lõi.
   */
  private syncFromCoreStorage(
    preferredClassId?: string,
    preferredCampusId?: string,
    preferredSessionId?: string
  ): void {
    const campuses = sqliteStorage.getAll('campuses');
    const classes = sqliteStorage
      .getAll('classes')
      .filter((c) => !LEGACY_SEED_CLASS_IDS.has(c.id));
    const students = sqliteStorage
      .getAll('students')
      .filter((s) => !LEGACY_SEED_CLASS_IDS.has(s.classId));
    const coreMachines = sqliteStorage.getAll('machines');

    const campusMap = new Map(campuses.map((c) => [c.id, c]));
    const defaultCampus = campuses[0];

    const availableContexts = classes.map((cls) => ({
      campusId: cls.campusId,
      campusName: campusMap.get(cls.campusId)?.name ?? cls.campusId,
      classId: cls.id,
      className: cls.name,
      sessionId:
        this.state.activeContext.classId === cls.id &&
        (preferredSessionId || this.state.activeContext.sessionId)
          ? (preferredSessionId || this.state.activeContext.sessionId)
          : `SES-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
      schoolYear: cls.academicYear,
    }));

    const rostersByClass: Record<string, ActiveRosterStudent[]> = {};
    for (const cls of classes) {
      rostersByClass[cls.id] = students
        .filter((s) => s.classId === cls.id)
        .map((s) => ({
          studentId: s.id,
          studentCode: s.studentCode,
          fullName: s.fullName,
          classId: cls.id,
          className: cls.name,
          campusId: cls.campusId,
          status: 'active' as const,
        }));
    }

    const campusScopedClasses = preferredCampusId
      ? classes.filter((c) => c.campusId === preferredCampusId)
      : classes;

    const activeCls =
      preferredClassId === ''
        ? undefined
        : (preferredClassId
            ? classes.find((c) => c.id === preferredClassId)
            : undefined) ??
          campusScopedClasses.find((c) => c.id === this.state.activeContext.classId) ??
          campusScopedClasses.find((c) => c.isActiveSession) ??
          campusScopedClasses[0];

    const targetCampusId =
      preferredCampusId ??
      activeCls?.campusId ??
      (campusMap.has(this.state.activeContext.campusId)
        ? this.state.activeContext.campusId
        : defaultCampus?.id ?? 'campus_default');

    const targetCampus = campusMap.get(targetCampusId) ?? defaultCampus;

    const activeContext: ActiveSessionContextContract = activeCls
      ? {
          campusId: activeCls.campusId,
          campusName: campusMap.get(activeCls.campusId)?.name ?? activeCls.campusId,
          classId: activeCls.id,
          className: activeCls.name,
          sessionId:
            preferredSessionId ||
            this.state.activeContext.sessionId ||
            `SES-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
          schoolYear: activeCls.academicYear,
          roster: rostersByClass[activeCls.id] ?? [],
        }
      : {
          campusId: targetCampusId,
          campusName: targetCampus?.name ?? 'Cơ sở Chính',
          classId: '',
          className: 'Chưa chọn lớp',
          sessionId: '',
          schoolYear: this.state.activeContext.schoolYear || '2026-2027',
          roster: [],
        };

    // Đồng bộ danh sách máy trạm từ SqliteStorage, giữ nguyên layout cục bộ (row, col, displayName) nếu đã chỉnh
    const prevMachineMap = new Map(this.state.machines.map((m) => [m.machineId, m]));
    const mergedMachines: SeatingMachineRecord[] = coreMachines.map((cm, idx) => {
      const prev = prevMachineMap.get(cm.id);
      return {
        machineId: cm.id,
        campusId: cm.campusId,
        machineCode: cm.code,
        accountName: prev?.accountName ?? `SV-${cm.code}`,
        displayName: prev?.displayName ?? cm.code,
        ipAddress: cm.ipAddress,
        networkMedium: prev?.networkMedium ?? 'LAN',
        connectionStatus:
          cm.powerState === 'online'
            ? 'Đã kết nối với máy chủ'
            : 'Chưa kết nối với máy chủ',
        seatCount: (Math.max(1, Math.min(5, cm.seatCount)) as SeatNumber) || 1,
        row: prev?.row ?? Math.floor(idx / 3),
        col: prev?.col ?? idx % 3,
        isSelected: prev?.isSelected ?? false,
        excludeNonContest: prev?.excludeNonContest ?? false,
        isLocked: cm.controlState === 'locked' || Boolean(prev?.isLocked),
        lockReason:
          prev?.lockReason ??
          'Máy đang tạm khóa theo hiệu lệnh của giáo viên. Vui lòng chú ý lên bảng.',
        activeApp: cm.activeApp || 'Màn hình chờ',
        identifiedUntil: prev?.identifiedUntil,
      };
    });

    const validClassIds = new Set(classes.map((c) => c.id));
    const validStudentIds = new Set(students.map((s) => s.id));
    const validMachineIds = new Set(mergedMachines.map((m) => m.machineId));

    const cleanAssignments = this.state.assignments.filter(
      (a) =>
        validClassIds.has(a.classId) &&
        validStudentIds.has(a.studentId) &&
        validMachineIds.has(a.machineId)
    );

    const activeClientMachineId = validMachineIds.has(this.state.activeClientMachineId)
      ? this.state.activeClientMachineId
      : (mergedMachines[0]?.machineId ?? '');

    this.persist({
      ...this.state,
      activeContext,
      availableContexts,
      rostersByClass,
      machines: mergedMachines,
      assignments: cleanAssignments,
      activeClientMachineId,
    });
    this.listeners.forEach((fn) => fn());
  }

  /* ==========================================================================
   * 1. KẾT NỐI EVENT BUS & HỢP ĐỒNG ACTIVE SESSION CONTEXT / VERSIONS
   * ======================================================================== */

  private wireEventBus(): void {
    if (this.wired) return;
    this.wired = true;

    sqliteStorage.subscribe(() => {
      this.syncFromCoreStorage();
    });

    // Nhận cập nhật ngữ cảnh lớp/phân hiệu từ bên ngoài (không truy cập state nội bộ module khác)
    eventBus.on<{
      campusId?: string;
      campusName?: string;
      classId?: string;
      className?: string;
      sessionId?: string;
      schoolYear?: string;
      roster?: ActiveRosterStudent[];
    }>('seating-map', 'classroom.active_changed', (env) => {
      if (env.fromModule === 'seating-map') return;
      this.applyExternalContext(env.payload);
    });

    eventBus.on<{
      campusId?: string;
      campusName?: string;
      classId?: string;
      className?: string;
      sessionId?: string;
      roster?: ActiveRosterStudent[];
    }>('seating-map', 'ACTIVE_CLASS_CHANGED', (env) => {
      this.applyExternalContext(env.payload);
    });

    eventBus.on<{ campus?: { id: string } }>('seating-map', 'CAMPUS_CHANGED', (env) => {
      if (env.payload.campus?.id) {
        this.syncFromCoreStorage(undefined, env.payload.campus.id);
      } else {
        this.syncFromCoreStorage();
      }
    });

    eventBus.on<{
      campusId?: string;
      campusName?: string;
      classId?: string;
      sessionId?: string;
    }>('seating-map', 'campus.selected', (env) => {
      if (env.fromModule === 'seating-map') return;
      if (env.payload.campusId) {
        this.applyExternalContext({
          campusId: env.payload.campusId,
          campusName: env.payload.campusName,
          classId: env.payload.classId,
          sessionId: env.payload.sessionId,
        });
      }
    });

    eventBus.on<{ campusId?: string }>('seating-map', 'UI_SELECT_CAMPUS', (env) => {
      if (env.payload.campusId) {
        this.applyExternalContext({ campusId: env.payload.campusId });
      }
    });

    eventBus.on<{
      classId?: string;
      className?: string;
      campusId?: string;
      sessionId?: string;
      roster?: ActiveRosterStudent[];
    }>('seating-map', 'gradebook.roster_updated', (env) => {
      if (env.payload.classId && LEGACY_SEED_CLASS_IDS.has(env.payload.classId)) {
        return;
      }
      if (env.payload.classId && Array.isArray(env.payload.roster)) {
        this.applyExternalContext(env.payload);
      } else {
        this.syncFromCoreStorage(
          env.payload.classId,
          env.payload.campusId,
          env.payload.sessionId
        );
      }
    });

    eventBus.on('seating-map', 'gradebook.updated', () => {
      this.syncFromCoreStorage();
    });

    eventBus.on('seating-map', 'STUDENT_TRANSFERRED', () => {
      this.syncFromCoreStorage();
    });

    eventBus.on('seating-map', 'SYSTEM_DATA_RESET', () => {
      this.resetToCleanData();
    });

    // Nhận lệnh khóa/mở máy từ Bộ điều khiển nhanh (QuickControls) qua EventBus
    eventBus.on<{
      actionId?: string;
      active?: boolean;
      machineIds?: string[];
      lockMessage?: string;
    }>('seating-map', 'QUICK_CONTROL_EXECUTED', (env) => {
      const { actionId, active, machineIds, lockMessage } = env.payload;
      if (actionId === 'lock_machines' || actionId === 'black_screen') {
        const targets =
          machineIds && machineIds.length > 0
            ? machineIds
            : this.state.machines.map((m) => m.machineId);
        this.setMachinesLockState(targets, Boolean(active), lockMessage);
      }
    });

    // Lắng nghe máy con thật từ LAN-Bridge (giữ clientId cố định + gán mềm campusId)
    eventBus.on<{
      sessions?: Array<{
        clientId: string;
        machineName: string;
        ipAddress: string;
        campusId?: string;
        campusAssignedBy?: 'client' | 'default' | 'teacher';
        status: 'online' | 'offline';
        uiMode?: string;
      }>;
    }>('seating-map', 'network.lan_sessions_synced', (env) => {
      if (Array.isArray(env.payload.sessions)) {
        this.syncLiveLanSessions(env.payload.sessions);
      }
    });

    // Ghi nhận uiMode hiện tại của máy con (không ép top_bar khi đồng bộ lại chỗ ngồi)
    eventBus.on<{
      clientId?: string;
      uiMode?: string;
      session?: { clientId?: string; uiMode?: string };
    }>('seating-map', 'network.client_ui_state_changed', (env) => {
      const cid = env.payload.clientId || env.payload.session?.clientId;
      const mode = env.payload.uiMode || env.payload.session?.uiMode;
      if (cid && mode) {
        this.knownUiModeByClientId.set(cid, mode);
      }
    });

    // Cập nhật trạng thái command.ack từ Command Dispatcher lên sơ đồ ghế
    eventBus.on<{
      machineId?: string;
      requestId?: string;
      commandType?: string;
      status?: 'ok' | 'error';
      detail?: string;
      updatedAt?: string;
    }>('seating-map', 'control.command_ack_updated', (env) => {
      const { machineId, requestId, commandType, status, detail, updatedAt } = env.payload ?? {};
      if (!machineId || !requestId || !status) return;
      this.commit((prev) => ({
        ...prev,
        commandAckByMachineId: {
          ...(prev.commandAckByMachineId ?? {}),
          [machineId]: {
            requestId,
            commandType,
            status,
            detail,
            updatedAt: updatedAt || new Date().toISOString(),
          },
        },
      }));
    });

    // Khi nhận client.register từ máy con bật lại/reconnect -> tra cứu ánh xạ đã lưu và gửi ngay display.sync đầy đủ
    eventBus.on<Record<string, unknown>>(
      'seating-map',
      'client.register',
      (env) => {
        const raw = env.payload ?? {};
        const sessionObj =
          typeof raw.session === 'object' && raw.session !== null
            ? (raw.session as Record<string, unknown>)
            : undefined;
        const dataObj =
          typeof raw.data === 'object' && raw.data !== null
            ? (raw.data as Record<string, unknown>)
            : raw;
        const readStr = (v: unknown): string =>
          typeof v === 'string' && v.trim() ? v.trim() : '';
        const clientId =
          readStr(raw.clientId) ||
          readStr(sessionObj?.clientId) ||
          readStr(dataObj.clientId);
        const machineName =
          readStr(raw.machineName) ||
          readStr(sessionObj?.machineName) ||
          readStr(dataObj.machineName);
        const reportedUiMode =
          readStr(dataObj.uiMode) || readStr(raw.uiMode);

        if (clientId && reportedUiMode) {
          this.knownUiModeByClientId.set(clientId, reportedUiMode);
        }

        const machine = clientId
          ? this.state.machines.find((m) => m.machineId === clientId)
          : this.state.machines.find(
              (m) =>
                machineName &&
                (m.displayName.toLowerCase() === machineName.toLowerCase() ||
                  m.machineCode.toLowerCase() === machineName.toLowerCase())
            );
        const targetId = clientId || machine?.machineId;
        if (!targetId || !this.state.activeContext.classId) return;

        // Đảm bảo ánh xạ đã lưu của máy vừa reconnect / lớp hiện hành được nạp sẵn (không ghi đè) trước khi gửi display.sync
        const hasClassAssignments = this.getClassAssignments().length > 0;
        if (!hasClassAssignments) {
          this.restoreSavedMappingsForActiveClass(false);
        } else {
          this.restoreMissingSavedMappingsForMachines([targetId]);
        }
        this.pushSeatDisplaySyncForMachines([targetId]);
      }
    );

    // Nhận gói xác nhận chọn chỗ ngồi từ máy con qua EventBus (nội bộ & LAN Bridge)
    eventBus.on<ClientConfirmSeatPacket>(
      'seating-map',
      'CLIENT_SELF_SELECT_CONFIRM',
      (env) => {
        this.confirmClientSelfSelection(env.payload);
      }
    );

    eventBus.on<Record<string, unknown>>(
      'seating-map',
      'seat.self_selection_confirmed',
      (env) => {
        if (
          env.fromModule === 'seating-map' ||
          env.fromModule === 'class-management:seating-map'
        ) {
          return;
        }
        const packets = this.unwrapSeatConfirmPackets(env.payload);
        if (packets.length === 0) {
          // Luật 2: Không có lựa chọn học sinh mới -> giữ nguyên vị trí ngồi cũ
          return;
        }
        this.applyClientSeatSelectionBatch(packets);
      }
    );

    // Khôi phục dữ liệu module khi Versions thực hiện Rollback
    eventBus.on<{ snapshotId?: string }>(
      'seating-map',
      'CORE_ROLLBACK_COMPLETED',
      (env) => {
        if (!env.payload.snapshotId) return;
        const snap = backupManager.getSnapshotById(env.payload.snapshotId);
        if (snap && snap.moduleId === 'seating-map') {
          this.restoreFromSnapshotJson(snap.stateJson);
        }
      }
    );
  }

  private unwrapSeatConfirmPackets(
    raw: Record<string, unknown>
  ): Array<ClientConfirmSeatPacket & { campusId?: string; classId?: string }> {
    const nested =
      typeof raw.data === 'object' && raw.data !== null && !Array.isArray(raw.data)
        ? (raw.data as Record<string, unknown>)
        : raw;
    const session =
      typeof raw.session === 'object' && raw.session !== null && !Array.isArray(raw.session)
        ? (raw.session as Record<string, unknown>)
        : undefined;
    const readStr = (v: unknown): string =>
      typeof v === 'string' && v.trim() ? v.trim() : '';

    const clientId =
      sanitizeSeatTargetToken(nested.clientId) ||
      sanitizeSeatTargetToken(raw.clientId) ||
      sanitizeSeatTargetToken(session?.clientId);
    const rawMachineName =
      readStr(nested.machineName) ||
      readStr(raw.machineName) ||
      readStr(session?.machineName);
    const rawNestedMachineId = readStr(nested.machineId);
    if (
      (rawMachineName && isInvalidSeatTargetToken(rawMachineName)) ||
      (rawNestedMachineId && isInvalidSeatTargetToken(rawNestedMachineId))
    ) {
      console.warn('[seating-map] Đã chặn token sự kiện không hợp lệ trong seat.self_selection_confirmed:', {
        rawMachineName,
        rawNestedMachineId,
        clientId,
      });
    }
    const machineName = sanitizeSeatTargetToken(rawMachineName);
    const cleanNestedMachineId = sanitizeSeatTargetToken(rawNestedMachineId);
    // Ưu tiên clientId làm định danh gốc khi chạy nhiều máy con trên cùng 1 PC
    const machineId = clientId || cleanNestedMachineId || machineName;
    if (!machineId && !machineName) return [];

    const sessionId =
      readStr(nested.sessionId) || readStr(session?.sessionId);
    const campusId =
      readStr(nested.campusId) || readStr(session?.campusId) || undefined;
    const classId =
      readStr(nested.classId) || readStr(session?.classId) || undefined;

    const results: Array<ClientConfirmSeatPacket & { campusId?: string; classId?: string }> = [];

    // Hỗ trợ gói nhiều học sinh từ DclapClient (selectedStudents / seatAssignments / students / seats)
    const listCandidate =
      (Array.isArray(nested.selectedStudents) && nested.selectedStudents) ||
      (Array.isArray(nested.seatAssignments) && nested.seatAssignments) ||
      (Array.isArray(nested.students) && nested.students) ||
      (Array.isArray(nested.seats) && nested.seats) ||
      null;

    if (listCandidate) {
      listCandidate.forEach((item, idx) => {
        if (typeof item === 'string' && item.trim()) {
          results.push({
            clientId,
            machineId,
            machineName,
            seatIndex: (idx + 1) as SeatNumber,
            studentId: item.trim(),
            sessionId,
            campusId,
            classId,
          });
          return;
        }
        if (typeof item === 'object' && item !== null) {
          const rec = item as Record<string, unknown>;
          const sid = readStr(rec.studentId) || readStr(rec.id);
          if (!sid) return;
          const sIdx = Number(rec.seatIndex ?? rec.seatNumber ?? idx + 1);
          results.push({
            clientId,
            machineId,
            machineName,
            seatIndex: sIdx as SeatNumber,
            studentId: sid,
            sessionId,
            campusId,
            classId,
          });
        }
      });
      if (results.length > 0) return results;
    }

    // Hỗ trợ gói danh sách studentIds dạng string[]
    if (Array.isArray(nested.studentIds) && nested.studentIds.length > 0) {
      nested.studentIds.forEach((item, idx) => {
        const sid = readStr(item);
        if (!sid) return;
        results.push({
          clientId,
          machineId,
          machineName,
          seatIndex: (idx + 1) as SeatNumber,
          studentId: sid,
          sessionId,
          campusId,
          classId,
        });
      });
      if (results.length > 0) return results;
    }

    // Gói 1 học sinh truyền thống
    const rawSeat = Number(nested.seatIndex ?? nested.seatNumber ?? session?.seatIndex ?? 1);
    const studentId = readStr(nested.studentId) || readStr(session?.studentId);
    if (!studentId) return [];

    return [
      {
        clientId,
        machineId,
        machineName,
        seatIndex: rawSeat as SeatNumber,
        studentId,
        sessionId,
        campusId,
        classId,
      },
    ];
  }

  private applyExternalContext(payload: {
    campusId?: string;
    campusName?: string;
    classId?: string;
    className?: string;
    sessionId?: string;
    schoolYear?: string;
    roster?: ActiveRosterStudent[];
  }): void {
    if (payload.classId && LEGACY_SEED_CLASS_IDS.has(payload.classId)) {
      return;
    }
    const prevKey = this.state.activeContext.classId
      ? campusClassKey(
          this.state.activeContext.campusId,
          this.state.activeContext.classId
        )
      : '';
    this.syncFromCoreStorage(payload.classId, payload.campusId, payload.sessionId);

    if (payload.classId && Array.isArray(payload.roster)) {
      this.syncRosterForClass(
        payload.classId,
        payload.roster.filter((r) => !r.status || r.status === 'active')
      );
    }

    if (payload.sessionId && payload.sessionId.trim()) {
      const nextSessionId = payload.sessionId.trim();
      if (this.state.activeContext.sessionId !== nextSessionId) {
        this.commit((prev) => ({
          ...prev,
          activeContext: {
            ...prev.activeContext,
            sessionId: nextSessionId,
            ...(payload.campusName ? { campusName: payload.campusName } : {}),
            ...(payload.className && prev.activeContext.classId === payload.classId
              ? { className: payload.className }
              : {}),
            ...(payload.schoolYear ? { schoolYear: payload.schoolYear } : {}),
          },
        }));
      }
    }

    // Khi đổi phân hiệu hoặc lớp từ bên ngoài (ActiveSessionContext / classroom.active_changed):
    // nạp ngay sơ đồ ghế đã lưu theo khóa campusId + classId và phát display.sync cho toàn bộ máy con đang online
    const nextClassId = this.state.activeContext.classId;
    const nextKey = nextClassId
      ? campusClassKey(this.state.activeContext.campusId, nextClassId)
      : '';
    if (nextKey && nextKey !== prevKey) {
      this.restoreSavedMappingsForActiveClass(true, true);
    }
  }

  /**
   * Đổ danh sách máy con thật từ `LAN-Bridge` vào `seating-map` theo `clientId` cố định.
   */
  syncLiveLanSessions(
    sessions: Array<{
      clientId: string;
      machineName: string;
      ipAddress: string;
      campusId?: string;
      campusAssignedBy?: 'client' | 'default' | 'teacher';
      status: 'online' | 'offline';
      uiMode?: string;
    }>
  ): void {
    const activeCampusId = this.state.activeContext.campusId || 'campus_default';
    const existingRows = sqliteStorage.getAll('machines');
    let storageChanged = false;
    const newlyOnlineClientIds: string[] = [];
    const offlineClientIds = new Set<string>();
    const savedForActiveClass = this.state.activeContext.classId
      ? this.readSavedMappingsForContext(activeCampusId, this.state.activeContext.classId) ?? []
      : [];

    for (const s of sessions) {
      if (!s?.clientId) continue;
      if (s.uiMode) {
        this.knownUiModeByClientId.set(s.clientId, s.uiMode);
      }
      const powerState = s.status === 'online' ? 'online' : 'offline';
      if (powerState === 'offline') {
        offlineClientIds.add(s.clientId);
      }
      const found = existingRows.find((r) => r.id === s.clientId);
      if (found) {
        if (
          (found.powerState !== 'online' && powerState === 'online') ||
          (powerState === 'online' && s.ipAddress && found.ipAddress !== s.ipAddress)
        ) {
          newlyOnlineClientIds.push(s.clientId);
        }
        const shouldSyncTeacherCampus =
          s.campusAssignedBy === 'teacher' &&
          Boolean(s.campusId?.trim()) &&
          found.campusId !== s.campusId?.trim();
        const shouldSyncDefaultCampus =
          Boolean(s.campusId?.trim()) &&
          !isPlaceholderCampusId(s.campusId, activeCampusId) &&
          (s.campusAssignedBy === 'default' || isPlaceholderCampusId(found.campusId, activeCampusId)) &&
          found.campusId !== s.campusId?.trim();
        const shouldFillEmptyCampus = !found.campusId && Boolean(s.campusId?.trim() || activeCampusId);
        const nextCampusId =
          shouldSyncTeacherCampus || shouldSyncDefaultCampus
            ? s.campusId!.trim()
            : shouldFillEmptyCampus
            ? (s.campusId?.trim() || activeCampusId)
            : found.campusId;

        if (
          found.powerState !== powerState ||
          found.ipAddress !== s.ipAddress ||
          found.code !== (s.machineName || found.code) ||
          found.campusId !== nextCampusId
        ) {
          sqliteStorage.update('machines', found.id, {
            code: s.machineName?.trim() || found.code,
            ipAddress: s.ipAddress || found.ipAddress,
            campusId: nextCampusId,
            powerState,
            networkOk: s.status === 'online',
            lastHeartbeat: new Date().toISOString(),
          });
          storageChanged = true;
        }
      } else {
        if (powerState === 'online') {
          newlyOnlineClientIds.push(s.clientId);
        }
        const resolvedCampusId = s.campusId?.trim() || activeCampusId;
        const maxSavedSeat = savedForActiveClass
          .filter((entry) => entry.machineId === s.clientId)
          .reduce((mx, entry) => Math.max(mx, entry.seatIndex), 1);
        sqliteStorage.insert('machines', {
          id: s.clientId,
          campusId: resolvedCampusId,
          code: s.machineName?.trim() || s.clientId,
          ipAddress: s.ipAddress || 'unknown',
          macAddress: s.clientId,
          seatCount: Math.max(1, Math.min(5, maxSavedSeat)),
          powerState,
          controlState: 'normal',
          internetBlocked: false,
          muted: false,
          activeApp: s.status === 'online' ? 'Màn hình nền' : 'Ngoại tuyến',
          cpuUsage: 0,
          ramUsage: 0,
          networkOk: s.status === 'online',
          lastHeartbeat: new Date().toISOString(),
        });
        storageChanged = true;
      }
    }

    if (storageChanged) {
      this.syncFromCoreStorage();
    }

    // Bỏ chọn trên UI nếu máy vừa chuyển sang ngoại tuyến (tuyệt đối KHÔNG xóa ánh xạ chỗ ngồi đã lưu)
    if (
      offlineClientIds.size > 0 &&
      this.state.selectedMachineIds.some((id) => offlineClientIds.has(id))
    ) {
      this.commit((prev) => ({
        ...prev,
        selectedMachineIds: prev.selectedMachineIds.filter(
          (id) => !offlineClientIds.has(id)
        ),
        machines: prev.machines.map((m) =>
          offlineClientIds.has(m.machineId) ? { ...m, isSelected: false } : m
        ),
      }));
    }

    if (newlyOnlineClientIds.length > 0 && this.state.activeContext.classId) {
      // Khôi phục bổ sung vị trí ngồi đã lưu cho các máy vừa online lại (nếu có) trước khi phát display.sync
      this.restoreMissingSavedMappingsForMachines(newlyOnlineClientIds);
      // Đẩy ngay display.sync lớp hiện hành xuống máy con vừa online/reconnect (giữ uiMode cấu hình hiện tại)
      this.pushSeatDisplaySyncForMachines(newlyOnlineClientIds);
    }
  }

  private syncRosterForClass(classId: string, roster: ActiveRosterStudent[]): void {
    const validIds = new Set(roster.map((r) => r.studentId));
    this.commit((prev) => ({
      ...prev,
      rostersByClass: {
        ...prev.rostersByClass,
        [classId]: roster,
      },
      activeContext:
        prev.activeContext.classId === classId
          ? { ...prev.activeContext, roster }
          : prev.activeContext,
      assignments: prev.assignments.filter(
        (a) => a.classId !== classId || validIds.has(a.studentId)
      ),
    }));
  }

  switchContext(classId: string, campusId?: string): void {
    const option = this.state.availableContexts.find(
      (c) => c.classId === classId && (!campusId || c.campusId === campusId)
    );
    if (!option) return;
    const roster = this.state.rostersByClass[classId] ?? [];

    this.commit(
      (prev) => ({
        ...prev,
        activeContext: {
          ...option,
          roster,
        },
      }),
      {
        ok: true,
        message: `Đã chuyển ngữ cảnh sang ${option.campusName} · Lớp ${option.className} (${option.sessionId}).`,
      }
    );

    // Tự động nạp lại sơ đồ chỗ ngồi đã lưu cho lớp này và đẩy Tên HS + Tên lớp xuống TOÀN BỘ máy con đang kết nối (xóa HS lớp cũ nếu máy chưa có HS ở lớp mới)
    this.restoreSavedMappingsForActiveClass(true, true);

    eventBus.emit({
      fromModule: 'seating-map',
      channel: 'event',
      eventOrCommand: 'classroom.active_changed',
      payload: {
        campusId: option.campusId,
        campusName: option.campusName,
        classId: option.classId,
        className: option.className,
        sessionId: option.sessionId,
        schoolYear: option.schoolYear,
        roster,
      },
    });
  }

  addMachine(input: {
    code: string;
    ipAddress?: string;
    seatCount?: number;
  }): { ok: boolean; message: string } {
    const cleanCode = input.code.trim().toUpperCase();
    if (!cleanCode) {
      return { ok: false, message: 'Mã máy trạm không được để trống.' };
    }
    const campusId = this.state.activeContext.campusId || 'campus_default';
    const existing = sqliteStorage
      .getAll('machines')
      .some((m) => m.campusId === campusId && m.code.toUpperCase() === cleanCode);
    if (existing) {
      return { ok: false, message: `Máy "${cleanCode}" đã tồn tại trong phân hiệu này.` };
    }

    const row: MachineRow = {
      id: uid('m'),
      campusId,
      code: cleanCode,
      ipAddress: input.ipAddress?.trim() || '192.168.10.100',
      macAddress: '00:00:00:00:00:00',
      seatCount: Math.max(1, Math.min(5, Number(input.seatCount ?? 1) || 1)),
      powerState: 'online',
      controlState: 'normal',
      internetBlocked: false,
      muted: false,
      activeApp: 'Màn hình chờ',
      cpuUsage: 0,
      ramUsage: 0,
      networkOk: true,
      lastHeartbeat: new Date().toISOString(),
    };
    sqliteStorage.insert('machines', row);
    this.syncFromCoreStorage();
    return { ok: true, message: `Đã thêm máy trạm ${cleanCode} vào phòng máy.` };
  }

  removeMachine(machineId: string): void {
    sqliteStorage.remove('machines', machineId);
    this.syncFromCoreStorage();
  }

  /* ==========================================================================
   * 2. ĐỒNG BỘ TÊN MÁY, SỐ GHẾ (1-5) & CHỌN MÁY
   * ======================================================================== */

  getContextMachines(): SeatingMachineRecord[] {
    const activeCampusId = this.state.activeContext.campusId;
    return this.state.machines.filter(
      (m) =>
        m.campusId === activeCampusId ||
        isPlaceholderCampusId(m.campusId, activeCampusId)
    );
  }

  getClassAssignments(): SeatingAssignmentRecord[] {
    const { campusId, classId } = this.state.activeContext;
    return this.state.assignments.filter(
      (a) => a.campusId === campusId && a.classId === classId
    );
  }

  setActiveClientMachine(machineId: string): void {
    this.commit((prev) => ({ ...prev, activeClientMachineId: machineId }));
  }

  toggleMachineSelection(machineId: string): void {
    const exists = this.state.selectedMachineIds.includes(machineId);
    const nextIds = exists
      ? this.state.selectedMachineIds.filter((id) => id !== machineId)
      : [...this.state.selectedMachineIds, machineId];

    this.commit((prev) => ({
      ...prev,
      selectedMachineIds: nextIds,
      machines: prev.machines.map((m) =>
        m.machineId === machineId ? { ...m, isSelected: !exists } : m
      ),
    }));
  }

  selectAllMachines(): void {
    const ids = this.getContextMachines()
      .filter((m) => m.connectionStatus === 'Đã kết nối với máy chủ')
      .map((m) => m.machineId);
    this.commit((prev) => ({
      ...prev,
      selectedMachineIds: ids,
      machines: prev.machines.map((m) => ({
        ...m,
        isSelected: ids.includes(m.machineId),
      })),
    }));
  }

  clearMachineSelection(): void {
    this.commit((prev) => ({
      ...prev,
      selectedMachineIds: [],
      machines: prev.machines.map((m) => ({ ...m, isSelected: false })),
    }));
  }

  renameMachine(machineId: string, rawNewName: string): { ok: boolean; message: string } {
    const trimmed = rawNewName.trim();
    if (!trimmed) {
      return { ok: false, message: 'Tên máy không được để trống.' };
    }
    const target = this.state.machines.find((m) => m.machineId === machineId);
    if (!target) {
      return { ok: false, message: 'Không tìm thấy máy trạm cần đổi tên.' };
    }

    const oldName = target.displayName;
    this.commit(
      (prev) => ({
        ...prev,
        machines: prev.machines.map((m) =>
          m.machineId === machineId ? { ...m, displayName: trimmed } : m
        ),
      }),
      {
        ok: true,
        message: `Đã đổi tên ${oldName} (${target.accountName}) thành "${trimmed}" và đồng bộ xuống máy con.`,
      }
    );

    this.pushNoticeToMachine(
      machineId,
      `Máy chủ đã cập nhật tên hiển thị của máy này thành "${trimmed}".`
    );

    this.dispatchSeatCommand('rename_machine', [machineId], {
      newMachineName: trimmed,
      machineName: trimmed,
      previousName: oldName,
    });
    this.pushSeatDisplaySyncForMachines([machineId]);

    eventBus.emit({
      fromModule: 'seating-map',
      channel: 'event',
      eventOrCommand: 'machine.renamed',
      targetMachineIds: [machineId],
      payload: {
        machineId,
        accountName: target.accountName,
        previousName: oldName,
        machineName: trimmed,
      },
    });

    return { ok: true, message: `Đã cập nhật tên máy thành "${trimmed}".` };
  }

  setSeatCount(machineId: string, nextCount: number): void {
    const bounded = Math.max(1, Math.min(5, Math.round(nextCount))) as SeatNumber;
    const target = this.state.machines.find((m) => m.machineId === machineId);
    if (!target) return;

    try {
      sqliteStorage.update('machines', machineId, { seatCount: bounded });
    } catch {
      // Cô lập lỗi lưu cục bộ
    }

    const hadOverflowSeat = this.state.assignments.some(
      (a) => a.machineId === machineId && a.seatIndex > bounded
    );

    this.commit(
      (prev) => ({
        ...prev,
        machines: prev.machines.map((m) =>
          m.machineId === machineId ? { ...m, seatCount: bounded } : m
        ),
        assignments: prev.assignments.filter(
          (a) => !(a.machineId === machineId && a.seatIndex > bounded)
        ),
        pendingClaims: prev.pendingClaims.filter(
          (p) => !(p.machineId === machineId && p.seatIndex > bounded)
        ),
      }),
      {
        ok: true,
        message: `Đã cập nhật ${target.displayName} (${target.accountName}) thành ${bounded} ghế ngồi.`,
      }
    );
    if (hadOverflowSeat) {
      this.persistCurrentClassMappings();
      this.pushSeatDisplaySyncForMachines([machineId]);
    }
  }

  /* ==========================================================================
   * 3. HAI CÁCH PHÂN CÔNG CHỖ NGỒI (KÉO-THẢ & HỌC SINH TỰ CHỌN XÁC NHẬN)
   * ======================================================================== */

  assignStudentToSeat(params: {
    machineId: string;
    seatIndex: SeatNumber;
    studentId: string;
    source: SeatSourceMode;
  }): { ok: boolean; message: string } {
    const { activeContext, machines } = this.state;
    const machine = machines.find((m) => m.machineId === params.machineId);
    const student = activeContext.roster.find((s) => s.studentId === params.studentId);

    if (!machine || !student) {
      return { ok: false, message: 'Không tìm thấy máy hoặc học sinh hợp lệ.' };
    }
    if (machine.connectionStatus !== 'Đã kết nối với máy chủ') {
      return {
        ok: false,
        message: `Không thể xếp chỗ ngồi mới vào máy đang tắt nguồn (${machine.displayName}).`,
      };
    }
    if (params.seatIndex < 1 || params.seatIndex > machine.seatCount) {
      return {
        ok: false,
        message: `Ghế ${params.seatIndex} vượt quá số ghế (${machine.seatCount}) của ${machine.displayName}.`,
      };
    }

    const now = new Date().toISOString();
    const nextRecord: SeatingAssignmentRecord = {
      id: uid('seat'),
      campusId: activeContext.campusId,
      classId: activeContext.classId,
      sessionId: activeContext.sessionId,
      machineId: machine.machineId,
      seatIndex: params.seatIndex,
      studentId: student.studentId,
      source: params.source,
      status: 'assigned',
      updatedAt: now,
    };

    const previousStudentMachineIds = this.state.assignments
      .filter(
        (a) =>
          a.campusId === activeContext.campusId &&
          a.classId === activeContext.classId &&
          a.studentId === student.studentId &&
          a.machineId !== machine.machineId
      )
      .map((a) => a.machineId);

    this.commit(
      (prev) => {
        const cleaned = prev.assignments.filter(
          (a) =>
            !(
              a.campusId === activeContext.campusId &&
              a.classId === activeContext.classId &&
              a.studentId === student.studentId
            ) &&
            !(
              a.campusId === activeContext.campusId &&
              a.classId === activeContext.classId &&
              a.machineId === machine.machineId &&
              a.seatIndex === params.seatIndex
            )
        );
        const nextWarnings = { ...(prev.duplicateWarnings ?? {}) };
        delete nextWarnings[student.studentId];
        return {
          ...prev,
          assignments: [...cleaned, nextRecord],
          pendingClaims: prev.pendingClaims.filter(
            (p) =>
              !(
                isSameCampusClass(p, activeContext.campusId, activeContext.classId) &&
                ((p.machineId === machine.machineId && p.seatIndex === params.seatIndex) ||
                  p.studentId === student.studentId)
              )
          ),
          duplicateWarnings: nextWarnings,
        };
      },
      {
        ok: true,
        message: `Đã xếp ${student.fullName} vào ${machine.displayName} · Ghế ${params.seatIndex}.`,
      }
    );

    this.persistCurrentClassMappings();
    this.pushSeatDisplaySyncForMachines(
      Array.from(new Set([machine.machineId, ...previousStudentMachineIds]))
    );

    eventBus.emit({
      fromModule: 'seating-map',
      channel: 'event',
      eventOrCommand: 'seat.assigned',
      targetMachineIds: [machine.machineId],
      payload: {
        campusId: activeContext.campusId,
        classId: activeContext.classId,
        sessionId: activeContext.sessionId,
        machineId: machine.machineId,
        machineName: machine.displayName,
        accountName: machine.accountName,
        seatIndex: params.seatIndex,
        studentId: student.studentId,
        studentName: student.fullName,
        className: activeContext.className,
        source: params.source,
        updatedAt: now,
      },
    });

    return {
      ok: true,
      message: `Đã xếp ${student.fullName} vào ${machine.displayName} (Ghế ${params.seatIndex}).`,
    };
  }

  unassignSeat(machineId: string, seatIndex: SeatNumber): void {
    const { activeContext, machines } = this.state;
    const targetMachine = machines.find((m) => m.machineId === machineId);
    const existing = this.state.assignments.find(
      (a) =>
        a.campusId === activeContext.campusId &&
        a.classId === activeContext.classId &&
        a.machineId === machineId &&
        a.seatIndex === seatIndex
    );

    this.commit(
      (prev) => {
        const nextWarnings = { ...(prev.duplicateWarnings ?? {}) };
        if (existing?.studentId) {
          delete nextWarnings[existing.studentId];
        }
        return {
          ...prev,
          assignments: prev.assignments.filter(
            (a) =>
              !(
                a.campusId === activeContext.campusId &&
                a.classId === activeContext.classId &&
                a.machineId === machineId &&
                a.seatIndex === seatIndex
              )
          ),
          duplicateWarnings: nextWarnings,
        };
      },
      {
        ok: true,
        message: `Đã trả ghế trống cho ${targetMachine?.displayName ?? machineId} · Ghế ${seatIndex}.`,
      }
    );

    this.persistCurrentClassMappings();
    this.pushSeatDisplaySyncForMachines([machineId]);

    eventBus.emit({
      fromModule: 'seating-map',
      channel: 'event',
      eventOrCommand: 'seat.unassigned',
      targetMachineIds: [machineId],
      payload: {
        campusId: activeContext.campusId,
        classId: activeContext.classId,
        sessionId: activeContext.sessionId,
        machineId,
        seatIndex,
        previousStudentId: existing?.studentId,
        updatedAt: new Date().toISOString(),
      },
    });
  }

  dismissPendingClaim(machineId: string, seatIndex: SeatNumber): void {
    const { activeContext } = this.state;
    this.commit(
      (prev) => ({
        ...prev,
        pendingClaims: prev.pendingClaims.filter(
          (p) =>
            !(
              p.machineId === machineId &&
              p.seatIndex === seatIndex &&
              isSameCampusClass(p, activeContext.campusId, activeContext.classId)
            )
        ),
      }),
      {
        ok: true,
        message: `Đã bỏ yêu cầu chờ lưu tại ghế ${seatIndex}.`,
      }
    );
  }

  dismissDuplicateWarning(studentId: string): void {
    if (!this.state.duplicateWarnings?.[studentId]) return;
    this.commit((prev) => {
      const nextWarnings = { ...(prev.duplicateWarnings ?? {}) };
      delete nextWarnings[studentId];
      return {
        ...prev,
        duplicateWarnings: nextWarnings,
      };
    });
  }

  private resolveValidLanClientTargets(rawTargets: string[]): Array<{ clientId: string; machine?: SeatingMachineRecord }> {
    const { activeContext, machines, selectedMachineIds, activeClientMachineId } = this.state;
    const lanSessions = browserLanBridgeClient.getSessions();
    const isRealClientId = (id?: string): id is string =>
      Boolean(
        id &&
          id.trim().length > 0 &&
          id.trim() !== '*' &&
          id.trim().toLowerCase() !== '(missing-clientid)'
      );
    const findSessionForTarget = (targetId: string) => {
      const lower = targetId.trim().toLowerCase();
      const m = machines.find((item) => item.machineId === targetId);
      const codeLower = m?.machineCode?.trim().toLowerCase() || '';
      const nameLower = m?.displayName?.trim().toLowerCase() || '';
      return lanSessions.find(
        (s) =>
          s.clientId === targetId ||
          s.clientId.toLowerCase() === lower ||
          (codeLower && s.machineName.toLowerCase() === codeLower) ||
          (nameLower && s.machineName.toLowerCase() === nameLower)
      );
    };

    const candidateIds: string[] = [...rawTargets];
    if (candidateIds.length === 0) {
      for (const sid of selectedMachineIds) {
        if (isRealClientId(sid)) candidateIds.push(sid);
      }
    }
    if (candidateIds.length === 0 && isRealClientId(activeClientMachineId)) {
      const activeMachine = machines.find((m) => m.machineId === activeClientMachineId);
      const activeSess = findSessionForTarget(activeClientMachineId);
      if (
        activeSess?.status === 'online' ||
        activeMachine?.connectionStatus === 'Đã kết nối với máy chủ'
      ) {
        candidateIds.push(activeClientMachineId);
      }
    }
    if (candidateIds.length === 0) {
      const onlineSessions = lanSessions.filter((s) => s.status === 'online' && isRealClientId(s.clientId));
      const classMatched = activeContext.classId
        ? onlineSessions.filter((s) => s.classId === activeContext.classId)
        : [];
      const campusMatched =
        classMatched.length > 0
          ? classMatched
          : onlineSessions.filter(
              (s) =>
                !activeContext.campusId ||
                s.campusId === activeContext.campusId ||
                s.campusAssignedBy !== 'teacher' ||
                isPlaceholderCampusId(s.campusId, activeContext.campusId)
            );
      const picked = campusMatched.length > 0 ? campusMatched : onlineSessions;
      for (const s of picked) {
        candidateIds.push(s.clientId);
      }
    }

    const seen = new Set<string>();
    const resolved: Array<{ clientId: string; machine?: SeatingMachineRecord }> = [];
    for (const rawId of candidateIds) {
      if (!isRealClientId(rawId)) continue;
      const sess = findSessionForTarget(rawId);
      const clientId = isRealClientId(sess?.clientId) ? sess!.clientId.trim() : rawId.trim();
      if (isSampleMachineId(clientId) && !sess) continue;
      const key = clientId.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const machine =
        machines.find((m) => m.machineId === clientId) ??
        machines.find((m) => m.machineId === rawId) ??
        machines.find(
          (m) =>
            sess?.machineName &&
            (m.machineCode.toLowerCase() === sess.machineName.toLowerCase() ||
              m.displayName.toLowerCase() === sess.machineName.toLowerCase())
        );
      resolved.push({ clientId, machine });
    }
    return resolved;
  }

  requestStudentSelfSelection(enable?: boolean): void {
    const nextEnabled = enable ?? !this.state.selfSelectionMode;
    const rawTargets = this.resolveTargetMachineIds();
    const resolvedTargets = this.resolveValidLanClientTargets(rawTargets);
    const { activeContext } = this.state;

    // Luôn lấy danh sách học sinh THẬT mới nhất của lớp hiện hành từ ActiveSessionContext / gradebook-tt27 (không dùng dữ liệu mẫu)
    const coreClassStudents =
      activeContext.classId && !LEGACY_SEED_CLASS_IDS.has(activeContext.classId)
        ? sqliteStorage
            .getAll('students')
            .filter(
              (s) =>
                s.classId === activeContext.classId &&
                !LEGACY_SEED_CLASS_IDS.has(s.classId) &&
                !LEGACY_SEED_STUDENT_IDS.has(s.id)
            )
        : [];

    const effectiveRoster: ActiveRosterStudent[] =
      coreClassStudents.length > 0
        ? coreClassStudents.map((s) => ({
            studentId: s.id,
            studentCode: s.studentCode,
            fullName: s.fullName,
            classId: activeContext.classId,
            className: activeContext.className,
            campusId: activeContext.campusId,
            status: 'active' as const,
          }))
        : activeContext.roster.filter(
            (s) =>
              (!s.status || s.status === 'active') &&
              !LEGACY_SEED_CLASS_IDS.has(s.classId) &&
              !LEGACY_SEED_STUDENT_IDS.has(s.studentId)
          );

    const sessionId =
      activeContext.sessionId?.trim() ||
      `SES-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`;

    const rosterPayload = effectiveRoster.map((s) => ({
      studentId: s.studentId,
      studentCode: s.studentCode,
      fullName: s.fullName,
      classId: s.classId,
      className: s.className,
    }));

    // Chặn gửi seat.self_selection_requested khi thiếu clientId hợp lệ (tránh MISSING_CLIENT_ID / "(missing-clientId)")
    if (resolvedTargets.length === 0) {
      this.commit(
        (prev) => ({
          ...prev,
          selfSelectionMode: false,
          activeContext: {
            ...prev.activeContext,
            sessionId,
            roster: effectiveRoster,
          },
          ...(activeContext.classId
            ? {
                rostersByClass: {
                  ...prev.rostersByClass,
                  [activeContext.classId]: effectiveRoster,
                },
              }
            : {}),
        }),
        {
          ok: nextEnabled ? false : true,
          message: nextEnabled
            ? 'Chưa có máy con kết nối LAN hợp lệ (thiếu clientId) cho lớp hiện hành — chưa thể gửi yêu cầu tự chọn chỗ.'
            : 'Đã đóng chế độ Chọn chỗ ngồi.',
        }
      );
      return;
    }

    this.commit(
      (prev) => ({
        ...prev,
        selfSelectionMode: nextEnabled,
        activeContext: {
          ...prev.activeContext,
          sessionId,
          roster: effectiveRoster,
        },
        ...(activeContext.classId
          ? {
              rostersByClass: {
                ...prev.rostersByClass,
                [activeContext.classId]: effectiveRoster,
              },
            }
          : {}),
      }),
      {
        ok: true,
        message: nextEnabled
          ? `Đã mở chế độ "Chọn chỗ ngồi" kèm danh sách lớp thật (${rosterPayload.length} HS) xuống ${resolvedTargets.length} máy con.`
          : 'Đã đóng chế độ Chọn chỗ ngồi.',
      }
    );

    if (nextEnabled) {
      for (const t of resolvedTargets) {
        this.pushNoticeToMachine(
          t.clientId,
          'Thầy/Cô đã mở chế độ chọn chỗ ngồi, các em chọn đúng tên + ghế và bấm Xác nhận (chờ giáo viên lưu).'
        );
      }
    }

    const requestedAt = new Date().toISOString();
    const classAssignments = this.getClassAssignments();

    const computeFreeSeats = (machine: SeatingMachineRecord | undefined) => {
      const seatCount = Math.min(5, Math.max(1, machine?.seatCount ?? 1)) as SeatNumber;
      const occupiedSeats: SeatNumber[] = [];
      const availableSeats: SeatNumber[] = [];
      for (let i = 1; i <= seatCount; i++) {
        const sIdx = i as SeatNumber;
        const isTaken = machine
          ? classAssignments.some(
              (a) => a.machineId === machine.machineId && a.seatIndex === sIdx
            )
          : false;
        if (isTaken) {
          occupiedSeats.push(sIdx);
        } else {
          availableSeats.push(sIdx);
        }
      }
      return { seatCount, occupiedSeats, availableSeats };
    };

    for (const { clientId, machine } of resolvedTargets) {
      const { seatCount, occupiedSeats, availableSeats } = computeFreeSeats(machine);
      const requestId = uid('seatsel');
      eventBus.emit({
        fromModule: 'seating-map',
        channel: 'command',
        eventOrCommand: 'seat.self_selection_requested',
        targetMachineIds: [clientId],
        correlationId: requestId,
        payload: {
          enabled: nextEnabled,
          requestId,
          correlationId: requestId,
          campusId: activeContext.campusId,
          classId: activeContext.classId,
          className: activeContext.className,
          sessionId,
          machineId: machine?.machineId ?? clientId,
          clientId,
          machineName: machine?.displayName ?? clientId,
          seatCount,
          maxStudents: seatCount,
          availableSeats,
          occupiedSeats,
          availableSeatCount: availableSeats.length,
          roster: rosterPayload,
          requestedAt,
        },
      });
    }
  }

  /**
   * Tiếp nhận gói xác nhận chọn chỗ ngồi từ Máy con theo luật mới:
   * - Nếu danh sách học sinh rỗng / không hợp lệ -> GIỮ NGUYÊN dữ liệu ngồi cũ, không xóa trắng.
   * - Nếu có danh sách học sinh hợp lệ -> XÓA HẾT học sinh đang ngồi trên máy đó, gỡ trùng chỗ cũ
   *   của các học sinh này (kể cả bản ghi lệch/placeholder campusId), rồi LƯU toàn bộ danh sách mới.
   * - Chặn token sự kiện UI (như "MOUSEOVER") lọt vào machineId/machineName/seatTarget.
   */
  applyClientSeatSelectionBatch(
    packets: Array<ClientConfirmSeatPacket & { campusId?: string; classId?: string }>
  ): {
    ok: boolean;
    message: string;
    code?: string;
  } {
    if (!Array.isArray(packets) || packets.length === 0) {
      return {
        ok: true,
        message: 'Chưa có lựa chọn học sinh mới — giữ nguyên vị trí ngồi hiện tại.',
        code: 'EMPTY_SELECTION_KEPT',
      };
    }

    const { activeContext, machines } = this.state;
    const first = packets[0];
    const cleanClientId = sanitizeSeatTargetToken(first.clientId);
    const cleanMachineId = sanitizeSeatTargetToken(first.machineId);
    const cleanMachineName = sanitizeSeatTargetToken(first.machineName);

    if (
      (first.machineName && isInvalidSeatTargetToken(first.machineName)) ||
      (first.machineId && isInvalidSeatTargetToken(first.machineId))
    ) {
      console.warn('[seating-map] Bỏ qua nhãn máy/sự kiện không hợp lệ khi xác nhận chỗ ngồi:', {
        machineId: first.machineId,
        machineName: first.machineName,
        clientId: first.clientId,
      });
    }

    if (!cleanClientId && !cleanMachineId && !cleanMachineName) {
      return {
        ok: false,
        message: 'Không xác định được máy con gửi yêu cầu (đích ngồi không hợp lệ).',
        code: 'INVALID_MACHINE_TARGET',
      };
    }

    const activeCampusId = activeContext.campusId || 'campus_default';
    const classId = activeContext.classId;
    const incomingCampusIsPlaceholder =
      !first.campusId || isPlaceholderCampusId(first.campusId, activeCampusId);

    if (
      (!incomingCampusIsPlaceholder &&
        !isSameEffectiveCampus(first.campusId, activeCampusId, activeCampusId)) ||
      (first.classId && classId && first.classId !== classId)
    ) {
      const errMsg = 'Từ chối xác nhận: Gói chọn chỗ không khớp phân hiệu hoặc lớp đang học.';
      this.commit((p) => p, { ok: false, message: errMsg });
      eventBus.emit({
        fromModule: 'seating-map',
        channel: 'event',
        eventOrCommand: 'seat.self_selection_rejected',
        targetMachineIds: cleanClientId || cleanMachineId ? [cleanClientId || cleanMachineId] : [],
        payload: {
          clientId: cleanClientId,
          machineId: cleanMachineId,
          studentId: first.studentId,
          seatIndex: first.seatIndex,
          reasonCode: 'CONTEXT_MISMATCH',
          reason: errMsg,
        },
      });
      return { ok: false, message: errMsg, code: 'CONTEXT_MISMATCH' };
    }

    const effectiveCampusId = resolveEffectiveCampusId(activeCampusId, first.campusId) || activeCampusId;

    // Tách định danh CHẶT theo clientId trước; chỉ fallback theo machineName hợp lệ khi không có clientId
    const machine = cleanClientId
      ? machines.find(
          (m) =>
            m.machineId === cleanClientId ||
            (cleanMachineId && m.machineId === cleanMachineId)
        )
      : machines.find(
          (m) =>
            (cleanMachineId && m.machineId === cleanMachineId) ||
            (cleanMachineName &&
              (m.machineCode === cleanMachineName ||
                m.displayName === cleanMachineName ||
                m.accountName === cleanMachineName))
        );
    if (!machine) {
      return {
        ok: false,
        message: 'Không xác định được máy con gửi yêu cầu.',
        code: 'MACHINE_NOT_FOUND',
      };
    }
    if (machine.connectionStatus === 'Chưa kết nối với máy chủ') {
      const msg = `${machine.displayName} hiện đang "Chưa kết nối với máy chủ", không thể gửi xác nhận.`;
      this.commit((p) => p, { ok: false, message: msg });
      return { ok: false, message: msg, code: 'MACHINE_OFFLINE' };
    }

    // Lọc danh sách học sinh hợp lệ thuộc roster; loại trùng studentId
    const rosterById = new Map(activeContext.roster.map((s) => [s.studentId, s]));
    const seenStudentIds = new Set<string>();
    const usedSeatIndices = new Set<number>();
    const validEntries: Array<{ student: ActiveRosterStudent; seatIndex: SeatNumber }> = [];

    for (const pkt of packets) {
      const sid = typeof pkt.studentId === 'string' ? pkt.studentId.trim() : '';
      if (!sid || seenStudentIds.has(sid)) continue;
      const student = rosterById.get(sid);
      if (!student) continue;

      let sIdx = Number(pkt.seatIndex);
      if (!Number.isInteger(sIdx) || sIdx < 1 || sIdx > machine.seatCount || usedSeatIndices.has(sIdx)) {
        let nextFree = 0;
        for (let i = 1; i <= machine.seatCount; i++) {
          if (!usedSeatIndices.has(i)) {
            nextFree = i;
            break;
          }
        }
        if (nextFree === 0) continue; // vượt số ghế tối đa của máy
        sIdx = nextFree;
      }

      seenStudentIds.add(sid);
      usedSeatIndices.add(sIdx);
      validEntries.push({ student, seatIndex: sIdx as SeatNumber });
    }

    // Luật 2: Chưa chọn / không có học sinh hợp lệ -> giữ nguyên dữ liệu cũ, KHÔNG xóa trắng
    if (validEntries.length === 0) {
      return {
        ok: false,
        message: 'Vui lòng chọn tên học sinh trong lớp (giữ nguyên vị trí ngồi cũ).',
        code: 'STUDENT_NOT_IN_ROSTER',
      };
    }

    // Luật 1: Có danh sách hợp lệ -> XÓA HẾT HS đang ngồi trên máy này, gỡ trùng chỗ cũ
    // (kể cả lệch/placeholder campusId), rồi LƯU toàn bộ danh sách mới (KHÔNG từ chối vì trùng).
    const now = new Date().toISOString();
    const incomingStudentIdSet = new Set(validEntries.map((e) => e.student.studentId));
    const newRecords: SeatingAssignmentRecord[] = validEntries.map((e) => ({
      id: uid('seat'),
      campusId: effectiveCampusId,
      classId,
      sessionId: activeContext.sessionId,
      machineId: machine.machineId,
      seatIndex: e.seatIndex,
      studentId: e.student.studentId,
      source: 'self-select',
      status: 'assigned',
      updatedAt: now,
    }));

    const nextAttendanceMap: Record<string, AttendanceRecord> = { ...this.state.attendance };
    for (const e of validEntries) {
      nextAttendanceMap[e.student.studentId] = {
        studentId: e.student.studentId,
        studentCode: e.student.studentCode,
        fullName: e.student.fullName,
        machineId: machine.machineId,
        machineName: machine.displayName,
        seatIndex: e.seatIndex,
        status: 'present',
        markedAt: now,
      };
    }

    const displayNames = validEntries.map((e) => e.student.fullName).join(', ');
    const safeMachineLabel = getMachineLabel(machine, machine.machineId);
    const statusMsg = `Đã xác nhận chỗ ngồi: ${displayNames} → ${safeMachineLabel}.`;

    this.commit(
      (prev) => {
        const cleaned = prev.assignments.filter((a) => {
          if (!isSameCampusClass(a, effectiveCampusId, classId)) return true;
          // Xóa hết học sinh cũ trên máy này & xóa bản ghi cũ của các học sinh mới (mọi alias phân hiệu)
          if (a.machineId === machine.machineId) return false;
          if (incomingStudentIdSet.has(a.studentId)) return false;
          return true;
        });
        const nextWarnings = { ...(prev.duplicateWarnings ?? {}) };
        for (const sid of incomingStudentIdSet) {
          delete nextWarnings[sid];
        }
        return {
          ...prev,
          assignments: [...cleaned, ...newRecords],
          pendingClaims: prev.pendingClaims.filter((p) => {
            if (!isSameCampusClass(p, effectiveCampusId, classId)) return true;
            if (p.machineId === machine.machineId) return false;
            if (incomingStudentIdSet.has(p.studentId)) return false;
            return true;
          }),
          attendance: nextAttendanceMap,
          attendanceUpdatedAt: now,
          duplicateWarnings: nextWarnings,
        };
      },
      {
        ok: true,
        message: statusMsg,
      }
    );

    this.persistCurrentClassMappings();
    this.pushNoticeToMachine(
      machine.machineId,
      `Đã xác nhận: ${displayNames} (Lớp ${activeContext.className}) · ${safeMachineLabel}.`
    );

    const targets = Array.from(
      new Set([machine.machineId, cleanClientId].filter(Boolean))
    );

    for (const e of validEntries) {
      eventBus.emit({
        fromModule: 'seating-map',
        channel: 'event',
        eventOrCommand: 'seat.assigned',
        targetMachineIds: targets,
        payload: {
          clientId: cleanClientId || machine.machineId,
          campusId: effectiveCampusId,
          classId,
          sessionId: activeContext.sessionId,
          machineId: machine.machineId,
          machineName: safeMachineLabel,
          accountName: machine.accountName,
          seatIndex: e.seatIndex,
          studentId: e.student.studentId,
          studentName: e.student.fullName,
          className: activeContext.className,
          source: 'self-select',
          selectionMode: 'student_self',
          updatedAt: now,
        },
      });
    }

    const attendanceRecords = activeContext.roster.map(
      (s) =>
        nextAttendanceMap[s.studentId] ?? {
          studentId: s.studentId,
          studentCode: s.studentCode,
          fullName: s.fullName,
          status: 'absent',
          markedAt: now,
        }
    );
    this.emitAttendance(attendanceRecords);
    this.pushSeatDisplaySyncForMachines([machine.machineId]);

    for (const e of validEntries) {
      eventBus.emit({
        fromModule: 'seating-map',
        channel: 'event',
        eventOrCommand: 'seat.self_selection_confirmed',
        targetMachineIds: targets,
        payload: {
          clientId: cleanClientId || machine.machineId,
          campusId: effectiveCampusId,
          classId,
          machineId: machine.machineId,
          machineName: safeMachineLabel,
          seatIndex: e.seatIndex,
          studentId: e.student.studentId,
          studentName: e.student.fullName,
          className: activeContext.className,
          sessionId: activeContext.sessionId,
          status: 'assigned',
          confirmedAt: now,
        },
      });
    }

    return {
      ok: true,
      message: statusMsg,
    };
  }

  confirmClientSelfSelection(
    packet: ClientConfirmSeatPacket & { campusId?: string; classId?: string }
  ): {
    ok: boolean;
    message: string;
    code?: string;
  } {
    if (!packet || !packet.studentId || !String(packet.studentId).trim()) {
      return {
        ok: true,
        message: 'Chưa có lựa chọn học sinh mới — giữ nguyên vị trí ngồi hiện tại.',
        code: 'EMPTY_SELECTION_KEPT',
      };
    }
    return this.applyClientSeatSelectionBatch([packet]);
  }

  assignRandomSeats(includeSeated = false): void {
    const { activeContext } = this.state;
    const contextMachines = this.getContextMachines();
    const pool = contextMachines.filter(
      (m) => m.connectionStatus === 'Đã kết nối với máy chủ'
    );
    if (pool.length === 0) {
      this.commit((p) => p, {
        ok: false,
        message: 'Chưa có máy trạm nào đang kết nối với máy chủ để xếp chỗ ngẫu nhiên.',
      });
      return;
    }

    const currentAssignments = includeSeated
      ? this.state.assignments.filter(
          (a) =>
            !(
              a.campusId === activeContext.campusId &&
              a.classId === activeContext.classId
            )
        )
      : [...this.state.assignments];

    const seatedIds = new Set(
      currentAssignments
        .filter(
          (a) =>
            a.campusId === activeContext.campusId &&
            a.classId === activeContext.classId
        )
        .map((a) => a.studentId)
    );
    const waiting = activeContext.roster.filter((s) => !seatedIds.has(s.studentId));
    if (waiting.length === 0) {
      this.commit((p) => p, {
        ok: true,
        message: 'Tất cả học sinh lớp hiện tại đều đã có chỗ ngồi.',
      });
      return;
    }

    const shuffled = [...waiting];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }

    const freeSlots: Array<{ machine: SeatingMachineRecord; seatIndex: SeatNumber }> = [];
    for (const m of pool) {
      for (let i = 1; i <= m.seatCount; i++) {
        const sIdx = i as SeatNumber;
        const used = currentAssignments.some(
          (a) =>
            a.campusId === activeContext.campusId &&
            a.classId === activeContext.classId &&
            a.machineId === m.machineId &&
            a.seatIndex === sIdx
        );
        if (!used) freeSlots.push({ machine: m, seatIndex: sIdx });
      }
    }

    const now = new Date().toISOString();
    let placed = 0;
    for (let k = 0; k < Math.min(shuffled.length, freeSlots.length); k++) {
      const st = shuffled[k];
      const slot = freeSlots[k];
      currentAssignments.push({
        id: uid('seat'),
        campusId: activeContext.campusId,
        classId: activeContext.classId,
        sessionId: activeContext.sessionId,
        machineId: slot.machine.machineId,
        seatIndex: slot.seatIndex,
        studentId: st.studentId,
        source: 'random',
        status: 'assigned',
        updatedAt: now,
      });
      placed++;
    }

    this.commit(
      (prev) => ({ ...prev, assignments: currentAssignments }),
      {
        ok: true,
        message: `Đã xếp chỗ ngồi ngẫu nhiên cho ${placed} học sinh chưa có chỗ.`,
      }
    );
    this.persistCurrentClassMappings();
    this.pushSeatDisplaySyncForMachines(this.getConnectedAndAssignedMachineIds());
  }

  clearClassSeats(): void {
    const { activeContext } = this.state;
    const classId = activeContext.classId;
    const campusId = activeContext.campusId || 'campus_default';
    const previouslyAssignedIds = this.getClassAssignments().map((a) => a.machineId);
    if (classId) {
      this.savedMappingsByClass[campusClassKey(campusId, classId)] = [];
      if (Array.isArray(this.savedMappingsByClass[classId])) {
        const remainingLegacy = this.savedMappingsByClass[classId].filter(
          (e) => e.campusId && e.campusId !== campusId
        );
        if (remainingLegacy.length > 0) {
          this.savedMappingsByClass[classId] = remainingLegacy;
        } else {
          delete this.savedMappingsByClass[classId];
        }
      }
      this.persistSavedMappings();
    }
    const activeStudentIds = new Set(activeContext.roster.map((s) => s.studentId));
    this.commit(
      (prev) => {
        const nextWarnings = { ...(prev.duplicateWarnings ?? {}) };
        for (const sid of activeStudentIds) {
          delete nextWarnings[sid];
        }
        return {
          ...prev,
          assignments: prev.assignments.filter(
            (a) => !(a.campusId === campusId && a.classId === classId)
          ),
          pendingClaims: prev.pendingClaims.filter(
            (p) => !isSameCampusClass(p, campusId, classId)
          ),
          duplicateWarnings: nextWarnings,
        };
      },
      {
        ok: true,
        message: `Đã xóa toàn bộ chỗ ngồi hiện tại của lớp ${activeContext.className} và đồng bộ xuống máy con.`,
      }
    );
    this.pushSeatDisplaySyncForMachines(
      this.getConnectedAndAssignedMachineIds(previouslyAssignedIds),
      undefined,
      { explicitClear: true }
    );
  }

  saveSeatingPositions(): {
    ok: boolean;
    savedCount: number;
    syncedCount: number;
    conflictsResolved: StudentDuplicateWarning[];
    closedSelfSelection: boolean;
    closeRequestId?: string;
  } {
    const { activeContext, machines } = this.state;
    const now = new Date().toISOString();
    const classId = activeContext.classId;
    const campusId = activeContext.campusId;

    const currentAssignments = this.state.assignments.filter(
      (a) => a.campusId === campusId && a.classId === classId
    );
    const otherAssignments = this.state.assignments.filter(
      (a) => !(a.campusId === campusId && a.classId === classId)
    );
    const pendingForClass = this.state.pendingClaims.filter(
      (p) =>
        (!p.campusId || p.campusId === campusId) &&
        (!p.classId || p.classId === classId)
    );
    const remainingPending = this.state.pendingClaims.filter(
      (p) =>
        !(
          (!p.campusId || p.campusId === campusId) &&
          (!p.classId || p.classId === classId)
        )
    );

    const savedWithoutConfirm = pendingForClass.length === 0;
    const shouldCloseSelfSelection = Boolean(this.state.selfSelectionMode);

    const machineById = new Map(machines.map((m) => [m.machineId, m]));
    const rosterById = new Map(activeContext.roster.map((s) => [s.studentId, s]));

    // Khi lưu xác nhận mới từ máy con, xóa toàn bộ phân công cũ của máy đó trước khi ghi danh sách mới
    // (HS bị loại khỏi máy đó tự động trở về "Chưa có chỗ ngồi")
    const machinesWithNewPending = new Set(pendingForClass.map((p) => p.machineId));
    const candidates: SeatingAssignmentRecord[] = currentAssignments.filter(
      (a) => !machinesWithNewPending.has(a.machineId)
    );
    const dedupedPendingBySlot = new Map<string, PendingSelfSelectClaim>();
    for (const claim of pendingForClass) {
      dedupedPendingBySlot.set(`${claim.machineId}::${claim.seatIndex}`, claim);
    }
    for (const claim of dedupedPendingBySlot.values()) {
      candidates.push({
        id: uid('seat'),
        campusId,
        classId,
        sessionId: activeContext.sessionId,
        machineId: claim.machineId,
        seatIndex: claim.seatIndex,
        studentId: claim.studentId,
        source: 'self-select',
        status: 'assigned',
        updatedAt: now,
      });
    }

    // Nhóm theo studentId để xử lý trùng >= 2 máy: ưu tiên giữ máy có số thứ tự nhỏ hơn
    const groupedByStudent = new Map<string, SeatingAssignmentRecord[]>();
    for (const rec of candidates) {
      const list = groupedByStudent.get(rec.studentId) ?? [];
      list.push(rec);
      groupedByStudent.set(rec.studentId, list);
    }

    const merged: SeatingAssignmentRecord[] = [];
    const conflictsResolved: StudentDuplicateWarning[] = [];
    const nextDuplicateWarnings: Record<string, StudentDuplicateWarning> = {
      ...(this.state.duplicateWarnings ?? {}),
    };
    const affectedMachineIds = new Set<string>([
      ...this.getContextMachines().map((m) => m.machineId),
      ...machinesWithNewPending,
    ]);

    for (const [studentId, list] of groupedByStudent.entries()) {
      const distinctMachines = new Set(list.map((a) => a.machineId));
      if (list.length <= 1 || distinctMachines.size < 2) {
        // Nếu chỉ trùng ghế trên cùng 1 máy, giữ ghế nhỏ hơn
        const sortedSame = [...list].sort((a, b) => a.seatIndex - b.seatIndex);
        merged.push(sortedSame[0]);
        continue;
      }

      const sorted = [...list].sort((a, b) => {
        const ma = machineById.get(a.machineId);
        const mb = machineById.get(b.machineId);
        const orderDiff = parseMachineOrder(ma) - parseMachineOrder(mb);
        if (orderDiff !== 0) return orderDiff;
        const nameA = getMachineLabel(ma, a.machineId);
        const nameB = getMachineLabel(mb, b.machineId);
        const nameDiff = nameA.localeCompare(nameB, 'vi');
        if (nameDiff !== 0) return nameDiff;
        return a.seatIndex - b.seatIndex;
      });

      const winner = sorted[0];
      const losers = sorted.slice(1);
      merged.push(winner);

      const keptMachine = machineById.get(winner.machineId);
      const keptMachineName = getMachineLabel(keptMachine, winner.machineId);
      affectedMachineIds.add(winner.machineId);

      const removedMachineIds: string[] = [];
      const removedMachineNames: string[] = [];
      for (const loser of losers) {
        affectedMachineIds.add(loser.machineId);
        if (loser.machineId !== winner.machineId && !removedMachineIds.includes(loser.machineId)) {
          removedMachineIds.push(loser.machineId);
          removedMachineNames.push(
            getMachineLabel(machineById.get(loser.machineId), loser.machineId)
          );
        }
      }

      const student = rosterById.get(studentId);
      const warning: StudentDuplicateWarning = {
        studentId,
        studentName: student?.fullName ?? studentId,
        studentCode: student?.studentCode,
        keptMachineId: winner.machineId,
        keptMachineName,
        keptSeatIndex: winner.seatIndex,
        removedMachineIds,
        removedMachineNames,
        reason: `Trùng máy: đã giữ ${keptMachineName} (Ghế ${winner.seatIndex}), loại khỏi ${removedMachineNames.join(', ')}`,
        resolvedAt: now,
      };
      nextDuplicateWarnings[studentId] = warning;
      conflictsResolved.push(warning);
    }

    // Bảo toàn ánh xạ đã lưu từ các phiên trước nếu GV lưu trong lúc HS chưa xác nhận
    // và không có bản ghi mới (tránh ghi đè thành [] ngoài ý muốn)
    const key = campusClassKey(campusId, classId);
    const existingSaved = classId ? this.readSavedMappingsForContext(campusId, classId) : undefined;
    const preserveExistingSaved =
      savedWithoutConfirm && merged.length === 0 && Array.isArray(existingSaved) && existingSaved.length > 0;

    if (classId && !preserveExistingSaved) {
      this.savedMappingsByClass[key] = merged.map((a) => ({
        campusId: a.campusId,
        classId: a.classId,
        machineId: a.machineId,
        seatIndex: a.seatIndex,
        studentId: a.studentId,
        savedAt: now,
      }));
      this.persistSavedMappings();
    }

    let closeRequestId: string | undefined;
    let closedSelfSelection = false;

    const summaryMsg =
      shouldCloseSelfSelection && savedWithoutConfirm
        ? `Đã đóng màn hình tự chọn chỗ (chưa có xác nhận mới từ HS) và giữ nguyên vị trí đã lưu lớp ${activeContext.className} (${preserveExistingSaved ? existingSaved!.length : merged.length} HS).`
        : conflictsResolved.length > 0
          ? `Đã lưu vị trí ngồi lớp ${activeContext.className} (${merged.length} HS). Tự xử lý ${conflictsResolved.length} HS trùng máy (ưu tiên máy số nhỏ hơn) và đã gửi display.sync tới các máy liên quan.`
          : `Đã lưu vị trí ngồi lớp ${activeContext.className} (${preserveExistingSaved ? existingSaved!.length : merged.length} HS) và đồng bộ display.sync xuống máy con.`;

    this.commit(
      (prev) => ({
        ...prev,
        selfSelectionMode: false,
        assignments: preserveExistingSaved ? prev.assignments : [...otherAssignments, ...merged],
        pendingClaims: remainingPending,
        duplicateWarnings: nextDuplicateWarnings,
        savedTemplateCount: prev.savedTemplateCount + 1,
      }),
      {
        ok: true,
        message: summaryMsg,
      }
    );

    // Nếu giáo viên bấm Lưu khi màn hình tự chọn chỗ đang mở, phát lệnh đóng tới các máy con
    if (shouldCloseSelfSelection) {
      const resolvedCloseTargets = this.resolveValidLanClientTargets(
        Array.from(affectedMachineIds)
      );
      if (resolvedCloseTargets.length > 0) {
        closedSelfSelection = true;
        closeRequestId = uid('seatsel_close');
        const closeTargets = resolvedCloseTargets.map((t) => t.clientId);
        const reason = savedWithoutConfirm ? 'teacher_saved_without_confirm' : 'teacher_saved_positions';
        eventBus.emit({
          fromModule: 'seating-map',
          channel: 'command',
          eventOrCommand: 'seat.self_selection_closed',
          targetMachineIds: closeTargets,
          correlationId: closeRequestId,
          payload: {
            enabled: false,
            requestId: closeRequestId,
            correlationId: closeRequestId,
            commandId: closeRequestId,
            reason,
            keepExistingSeats: savedWithoutConfirm,
            campusId,
            classId,
            className: activeContext.className,
            sessionId: activeContext.sessionId,
            ...(closeTargets.length === 1 ? { clientId: closeTargets[0] } : {}),
            closedAt: now,
          },
        });
      }
    }

    // Gửi display.sync cập nhật tới TẤT CẢ máy bị ảnh hưởng (giữ nguyên tên HS đã lưu nếu không xóa)
    const syncedCount = this.pushSeatDisplaySyncForMachines(
      Array.from(affectedMachineIds)
    );
    return {
      ok: true,
      savedCount: preserveExistingSaved ? existingSaved!.length : merged.length,
      syncedCount,
      conflictsResolved,
      closedSelfSelection,
      ...(closeRequestId ? { closeRequestId } : {}),
    };
  }

  saveLayoutTemplate(): void {
    this.saveSeatingPositions();
  }

  /* ==========================================================================
   * 4. CÔNG CỤ SƠ ĐỒ, NHẬN DIỆN MÁY, ĐIỂM DANH & BỘ LỌC HIỂN THỊ
   * ======================================================================== */

  updateToolbar(patch: Partial<SeatingToolbarState>): void {
    this.commit((prev) => ({
      ...prev,
      toolbar: { ...prev.toolbar, ...patch },
    }));
  }

  autoArrangeLayout(): void {
    const sorted = [...this.getContextMachines()].sort((a, b) =>
      a.displayName.localeCompare(b.displayName, 'vi')
    );
    const pos = new Map<string, { row: number; col: number }>();
    sorted.forEach((m, idx) => {
      pos.set(m.machineId, { row: Math.floor(idx / 3), col: idx % 3 });
    });

    this.commit(
      (prev) => ({
        ...prev,
        machines: prev.machines.map((m) =>
          pos.has(m.machineId) ? { ...m, ...(pos.get(m.machineId) ?? {}) } : m
        ),
      }),
      {
        ok: true,
        message: 'Đã sắp xếp tự động các máy theo thứ tự gọn gàng.',
      }
    );
  }

  swapMachinePositions(srcId: string, dstId: string): void {
    if (srcId === dstId) return;
    const src = this.state.machines.find((m) => m.machineId === srcId);
    const dst = this.state.machines.find((m) => m.machineId === dstId);
    if (!src || !dst) return;

    this.commit(
      (prev) => ({
        ...prev,
        machines: prev.machines.map((m) => {
          if (m.machineId === srcId) return { ...m, row: dst.row, col: dst.col };
          if (m.machineId === dstId) return { ...m, row: src.row, col: src.col };
          return m;
        }),
      }),
      {
        ok: true,
        message: `Đã hoán đổi vị trí ${src.displayName} ↔ ${dst.displayName}.`,
      }
    );
  }

  toggleExcludeNonContest(machineId: string): void {
    this.commit((prev) => ({
      ...prev,
      machines: prev.machines.map((m) =>
        m.machineId === machineId
          ? { ...m, excludeNonContest: !m.excludeNonContest }
          : m
      ),
    }));
  }

  identifyMachines(explicitIds?: string[]): void {
    const targetIds = this.resolveTargetMachineIds(explicitIds);
    const until = Date.now() + 5000;
    const targets = this.state.machines.filter((m) => targetIds.includes(m.machineId));

    this.commit(
      (prev) => ({
        ...prev,
        machines: prev.machines.map((m) =>
          targetIds.includes(m.machineId) ? { ...m, identifiedUntil: until } : m
        ),
      }),
      {
        ok: true,
        message: `Đang phát tín hiệu Nhận diện máy tới ${targets.length} máy trạm.`,
      }
    );

    targets.forEach((m) => {
      this.pushNoticeToMachine(
        m.machineId,
        `[NHẬN DIỆN MÁY] Máy này là ${m.displayName} (Tài khoản ${m.accountName}).`
      );
    });

    this.dispatchSeatCommand('identify_machine', targetIds, {
      machineIds: targetIds,
      machineNames: targets.map((t) => t.displayName),
      durationSec: 5,
    });
  }

  runAttendanceCheck(): AttendanceRecord[] {
    const { activeContext, machines } = this.state;
    const classSeats = this.getClassAssignments();
    const now = new Date().toISOString();
    const nextMap: Record<string, AttendanceRecord> = { ...this.state.attendance };

    const records: AttendanceRecord[] = activeContext.roster.map((st) => {
      const seat = classSeats.find((a) => a.studentId === st.studentId);
      const machine = seat
        ? machines.find((m) => m.machineId === seat.machineId)
        : undefined;
      const prevRec = nextMap[st.studentId];
      const status: AttendanceMark = prevRec
        ? prevRec.status
        : seat
        ? 'present'
        : 'absent';

      const rec: AttendanceRecord = {
        studentId: st.studentId,
        studentCode: st.studentCode,
        fullName: st.fullName,
        machineId: machine?.machineId,
        machineName: machine?.displayName,
        seatIndex: seat?.seatIndex,
        status,
        markedAt: now,
      };
      nextMap[st.studentId] = rec;
      return rec;
    });

    this.commit(
      (prev) => ({
        ...prev,
        attendance: nextMap,
        attendanceUpdatedAt: now,
      }),
      {
        ok: true,
        message: `Đã cập nhật điểm danh lớp ${activeContext.className}: ${
          records.filter((r) => r.status === 'present').length
        }/${records.length} có mặt.`,
      }
    );

    this.emitAttendance(records);
    return records;
  }

  setStudentAttendance(studentId: string, status: AttendanceMark): void {
    const { activeContext, machines } = this.state;
    const st = activeContext.roster.find((s) => s.studentId === studentId);
    if (!st) return;

    const seat = this.getClassAssignments().find((a) => a.studentId === studentId);
    const machine = seat
      ? machines.find((m) => m.machineId === seat.machineId)
      : undefined;
    const now = new Date().toISOString();

    const nextMap: Record<string, AttendanceRecord> = {
      ...this.state.attendance,
      [studentId]: {
        studentId: st.studentId,
        studentCode: st.studentCode,
        fullName: st.fullName,
        machineId: machine?.machineId,
        machineName: machine?.displayName,
        seatIndex: seat?.seatIndex,
        status,
        markedAt: now,
      },
    };

    this.commit((prev) => ({
      ...prev,
      attendance: nextMap,
      attendanceUpdatedAt: now,
    }));

    const records = activeContext.roster.map(
      (s) =>
        nextMap[s.studentId] ?? {
          studentId: s.studentId,
          studentCode: s.studentCode,
          fullName: s.fullName,
          status: 'absent',
          markedAt: now,
        }
    );
    this.emitAttendance(records);
  }

  private emitAttendance(records: AttendanceRecord[]): void {
    const { activeContext } = this.state;
    eventBus.emit({
      fromModule: 'seating-map',
      channel: 'event',
      eventOrCommand: 'attendance.updated',
      payload: {
        campusId: activeContext.campusId,
        classId: activeContext.classId,
        sessionId: activeContext.sessionId,
        presentCount: records.filter((r) => r.status === 'present').length,
        absentCount: records.filter((r) => r.status === 'absent').length,
        lateCount: records.filter((r) => r.status === 'late').length,
        records,
        updatedAt: new Date().toISOString(),
      },
    });
  }

  /* ==========================================================================
   * 5. ĐIỀU KHIỂN MÁY CON (KẾT NỐI, KHÓA/MỞ, THÔNG BÁO, FILE) & GÓI 6 MỤC
   * ======================================================================== */

  toggleClientConnection(machineId: string): void {
    const target = this.state.machines.find((m) => m.machineId === machineId);
    if (!target) return;
    const nextStatus: ClientConnectionState =
      target.connectionStatus === 'Đã kết nối với máy chủ'
        ? 'Chưa kết nối với máy chủ'
        : 'Đã kết nối với máy chủ';

    this.commit(
      (prev) => ({
        ...prev,
        machines: prev.machines.map((m) =>
          m.machineId === machineId ? { ...m, connectionStatus: nextStatus } : m
        ),
      }),
      {
        ok: true,
        message: `${target.displayName} (${target.accountName}): ${nextStatus}.`,
      }
    );

    if (
      nextStatus === 'Đã kết nối với máy chủ' &&
      this.state.activeContext.classId
    ) {
      this.restoreMissingSavedMappingsForMachines([machineId]);
      this.pushSeatDisplaySyncForMachines([machineId]);
    }
  }

  dispatchSeatCommand(
    commandType:
      | 'lock_machine'
      | 'unlock_machine'
      | 'curtain_screen'
      | 'uncurtain_screen'
      | 'lock_input'
      | 'unlock_input'
      | 'block_internet'
      | 'allow_internet'
      | 'set_mute'
      | 'send_message'
      | 'transfer_file'
      | 'collect_file'
      | 'rename_machine'
      | 'identify_machine',
    explicitIds?: string[],
    extraPayload: Record<string, unknown> = {}
  ): string {
    const targets = this.resolveTargetMachineIds(explicitIds);
    const requestId = uid('cmd');
    const now = new Date().toISOString();
    const { activeContext } = this.state;

    if (targets.length > 0) {
      this.commit((prev) => {
        const nextAcks = { ...(prev.commandAckByMachineId ?? {}) };
        for (const id of targets) {
          nextAcks[id] = {
            requestId,
            commandType,
            status: 'pending',
            detail: `Đang chờ ACK (${commandType})`,
            updatedAt: now,
          };
        }
        return {
          ...prev,
          commandAckByMachineId: nextAcks,
        };
      });
    }

    eventBus.emit({
      fromModule: 'seating-map',
      channel: 'command',
      eventOrCommand: 'control.command_request',
      correlationId: requestId,
      targetMachineIds: targets.length > 0 ? targets : ['*'],
      payload: {
        commandType,
        requestId,
        targetMachineIds: targets,
        payload: {
          ...extraPayload,
          campusId: activeContext.campusId,
          classId: activeContext.classId,
          sessionId: activeContext.sessionId,
          requestId,
          correlationId: requestId,
          ...(targets.length === 1 ? { machineId: targets[0] } : {}),
        },
      },
    });
    return requestId;
  }

  setMachinesLockState(
    machineIds: string[],
    locked: boolean,
    customReason?: string
  ): void {
    const targets =
      machineIds.length > 0 ? machineIds : this.resolveTargetMachineIds();
    this.commit(
      (prev) => ({
        ...prev,
        machines: prev.machines.map((m) =>
          targets.includes(m.machineId)
            ? {
                ...m,
                isLocked: locked,
                lockReason: customReason?.trim() || m.lockReason,
              }
            : m
        ),
      }),
      {
        ok: true,
        message: locked
          ? `Đã khóa màn hình ${targets.length} máy con từ Máy chủ.`
          : `Đã mở khóa ${targets.length} máy con.`,
      }
    );

    this.dispatchSeatCommand(
      locked ? 'lock_machine' : 'unlock_machine',
      targets,
      { lockMessage: customReason?.trim() }
    );
    this.pushSeatDisplaySyncForMachines(targets);
  }

  setCurtainScreen(curtained: boolean, explicitIds?: string[]): void {
    const targets = this.resolveTargetMachineIds(explicitIds);
    this.commit(
      (prev) => ({
        ...prev,
        machines: prev.machines.map((m) =>
          targets.includes(m.machineId) ? { ...m, isCurtained: curtained } : m
        ),
      }),
      {
        ok: true,
        message: curtained
          ? `Đã gửi lệnh che màn ${targets.length} máy con.`
          : `Đã gửi lệnh hiện màn ${targets.length} máy con.`,
      }
    );
    this.dispatchSeatCommand(curtained ? 'curtain_screen' : 'uncurtain_screen', targets);
  }

  setInputLocked(locked: boolean, explicitIds?: string[]): void {
    const targets = this.resolveTargetMachineIds(explicitIds);
    this.commit(
      (prev) => ({
        ...prev,
        machines: prev.machines.map((m) =>
          targets.includes(m.machineId) ? { ...m, isInputLocked: locked } : m
        ),
      }),
      {
        ok: true,
        message: locked
          ? `Đã gửi lệnh khóa phím & chuột ${targets.length} máy con.`
          : `Đã gửi lệnh mở phím & chuột ${targets.length} máy con.`,
      }
    );
    this.dispatchSeatCommand(locked ? 'lock_input' : 'unlock_input', targets);
  }

  setInternetBlocked(blocked: boolean, explicitIds?: string[]): void {
    const targets = this.resolveTargetMachineIds(explicitIds);
    this.commit(
      (prev) => ({
        ...prev,
        machines: prev.machines.map((m) =>
          targets.includes(m.machineId) ? { ...m, isInternetBlocked: blocked } : m
        ),
      }),
      {
        ok: true,
        message: blocked
          ? `Đã gửi lệnh chặn Internet (giữ LAN) ${targets.length} máy con.`
          : `Đã gửi lệnh mở Internet ${targets.length} máy con.`,
      }
    );
    this.dispatchSeatCommand(blocked ? 'block_internet' : 'allow_internet', targets);
  }

  setMute(muted: boolean, explicitIds?: string[]): void {
    const targets = this.resolveTargetMachineIds(explicitIds);
    this.commit(
      (prev) => ({
        ...prev,
        machines: prev.machines.map((m) =>
          targets.includes(m.machineId) ? { ...m, isMuted: muted } : m
        ),
      }),
      {
        ok: true,
        message: muted
          ? `Đã gửi lệnh tắt tiếng ${targets.length} máy con.`
          : `Đã gửi lệnh mở tiếng ${targets.length} máy con.`,
      }
    );
    this.dispatchSeatCommand('set_mute', targets, { muted });
  }

  collectFilesFromTargets(targetFolder = 'C:/DCLab_NopBai/', explicitIds?: string[]): void {
    const targets = this.resolveTargetMachineIds(explicitIds);
    const cleanFolder = targetFolder.trim() || 'C:/DCLab_NopBai/';
    this.commit((p) => p, {
      ok: true,
      message: `Đã gửi lệnh thu tệp từ "${cleanFolder}" tới ${targets.length} máy con.`,
    });
    this.dispatchSeatCommand('collect_file', targets, { targetFolder: cleanFolder });
  }

  pushNoticeToMachine(machineId: string, content: string): void {
    const clean = content.trim();
    if (!clean) return;
    const item: ClientNoticeItem = {
      id: uid('notice'),
      machineId,
      content: clean,
      sentAt: new Date().toISOString(),
    };
    this.commit((prev) => ({
      ...prev,
      notices: [item, ...prev.notices].slice(0, 30),
    }));
  }

  sendNoticeToTargets(content: string, explicitIds?: string[]): void {
    const clean = content.trim();
    if (!clean) return;
    const targets = this.resolveTargetMachineIds(explicitIds);
    const allContextIds = this.getContextMachines().map((m) => m.machineId);
    const isAll =
      targets.length >= allContextIds.length &&
      allContextIds.every((id) => targets.includes(id));

    if (isAll) {
      this.pushNoticeToMachine('*', clean);
    } else {
      targets.forEach((id) => this.pushNoticeToMachine(id, clean));
    }

    this.commit((p) => p, {
      ok: true,
      message: `Đã gửi thông báo "${clean}" xuống ${targets.length} máy con.`,
    });
    this.dispatchSeatCommand('send_message', targets, { messageText: clean });
    this.pushSeatDisplaySyncForMachines(targets, clean);
  }

  sendFileToTargets(
    fileName: string,
    fileSize = '320 KB',
    explicitIds?: string[]
  ): void {
    const clean = fileName.trim();
    if (!clean) return;
    const targets = this.resolveTargetMachineIds(explicitIds);
    const allContextIds = this.getContextMachines().map((m) => m.machineId);
    const isAll =
      targets.length >= allContextIds.length &&
      allContextIds.every((id) => targets.includes(id));

    const now = new Date().toISOString();
    const newFiles: ClientFileItem[] = isAll
      ? [{ id: uid('file'), machineId: '*', fileName: clean, fileSize, sentAt: now }]
      : targets.map((id) => ({
          id: uid('file'),
          machineId: id,
          fileName: clean,
          fileSize,
          sentAt: now,
        }));

    this.commit(
      (prev) => ({
        ...prev,
        files: [...newFiles, ...prev.files].slice(0, 30),
      }),
      {
        ok: true,
        message: `Đã gửi tệp "${clean}" xuống ${targets.length} máy con.`,
      }
    );
    this.dispatchSeatCommand('transfer_file', targets, { fileName: clean, fileSize });
    this.pushSeatDisplaySyncForMachines(targets);
  }

  /**
   * Trả về gói dữ liệu CHỈ CHỨA ĐÚNG 6 MỤC theo yêu cầu hiển thị phía Máy con.
   */
  getStrictClientPayload(machineId: string): StrictClientSixItemPayload | null {
    const machine = this.state.machines.find((m) => m.machineId === machineId);
    if (!machine) return null;

    const { activeContext, notices, files, selfSelectionMode } = this.state;
    const classSeats = this.getClassAssignments().filter(
      (a) => a.machineId === machine.machineId
    );

    const seatOccupants: StrictClientSixItemPayload['seatOccupants'] = [];
    for (let i = 1; i <= machine.seatCount; i++) {
      const sIdx = i as SeatNumber;
      const rec = classSeats.find((a) => a.seatIndex === sIdx);
      const st = rec
        ? activeContext.roster.find((r) => r.studentId === rec.studentId)
        : undefined;
      seatOccupants.push({
        seatIndex: sIdx,
        studentId: st?.studentId,
        studentName: st?.fullName,
        className: st ? activeContext.className : undefined,
        source: rec?.source,
      });
    }

    const activeOccupants = seatOccupants.filter((s) => s.studentName);
    const primaryNames = activeOccupants.map((s) => s.studentName as string);

    return {
      machineId: machine.machineId,
      machineName: `${machine.displayName} (${machine.accountName})`,
      connectionStatus: machine.connectionStatus,
      seatCount: machine.seatCount,
      seatOccupants,
      studentName:
        primaryNames.length > 0 ? primaryNames.join(' · ') : 'Chưa gán học sinh',
      className:
        activeOccupants.length > 0 ? activeContext.className : `Chờ lớp ${activeContext.className}`,
      serverNotices: notices.filter(
        (n) => n.machineId === '*' || n.machineId === machine.machineId
      ),
      isLocked: machine.isLocked,
      lockReason: machine.lockReason,
      serverFiles: files.filter(
        (f) => f.machineId === '*' || f.machineId === machine.machineId
      ),
      selfSelectionRequested: selfSelectionMode,
    };
  }

  /* ==========================================================================
   * 6. VERSIONS SNAPSHOT / ROLLBACK & RESET DỮ LIỆU MẪU
   * ======================================================================== */

  createVersionsSnapshot(reason = 'Lưu điểm khôi phục Sơ đồ phòng máy'): string {
    const snap = backupManager.createSnapshot({
      moduleId: seatingMapManifest.id,
      manifest: seatingMapManifest,
      reason,
      stateData: this.state,
    });
    this.commit((p) => p, {
      ok: true,
      message: `Đã tạo bản sao lưu Versions (${snap.snapshotId}) cho module Sơ đồ phòng máy.`,
    });
    return snap.snapshotId;
  }

  restoreFromSnapshotJson(stateJson: string): boolean {
    try {
      const parsed = JSON.parse(stateJson) as Partial<SeatingModuleState>;
      if (parsed && Array.isArray(parsed.machines) && Array.isArray(parsed.assignments)) {
        this.commit(
          (prev) => ({
            ...prev,
            ...parsed,
            activeContext: parsed.activeContext ?? prev.activeContext,
            toolbar: {
              ...createDefaultToolbar(),
              ...(parsed.toolbar ?? {}),
            },
          }),
          {
            ok: true,
            message: 'Đã khôi phục an toàn trạng thái Sơ đồ phòng máy từ Versions.',
          }
        );
        return true;
      }
    } catch {
      // Bỏ qua nếu JSON snapshot không hợp lệ
    }
    return false;
  }

  resetToCleanData(): void {
    const fresh = createCleanSeatingModuleState();
    try {
      window.localStorage.setItem(CLEAN_MIGRATION_FLAG, '1');
    } catch {
      // Bỏ qua
    }
    this.persist(fresh);
    this.syncFromCoreStorage();
    this.commit((p) => p, {
      ok: true,
      message: 'Đã xóa dữ liệu mẫu sơ đồ chỗ ngồi và đồng bộ lại dữ liệu thực tế.',
    });
  }

  private resolveTargetMachineIds(explicitIds?: string[]): string[] {
    if (explicitIds && explicitIds.length > 0) return explicitIds;
    const onlineIds = this.getContextMachines()
      .filter((m) => m.connectionStatus === 'Đã kết nối với máy chủ')
      .map((m) => m.machineId);
    const onlineSet = new Set(onlineIds);
    if (
      this.state.toolbar.applyScope === 'selected' &&
      this.state.selectedMachineIds.length > 0
    ) {
      const selectedOnline = this.state.selectedMachineIds.filter((id) =>
        onlineSet.has(id)
      );
      if (selectedOnline.length > 0) return selectedOnline;
    }
    if (onlineIds.length > 0) return onlineIds;

    // Dự phòng lấy trực tiếp từ phiên LAN đang online nếu state.machines chưa kịp đồng bộ
    const { activeContext } = this.state;
    const lanOnline = browserLanBridgeClient
      .getSessions()
      .filter(
        (s) =>
          s.status === 'online' &&
          Boolean(s.clientId?.trim()) &&
          (!activeContext.campusId ||
            s.campusId === activeContext.campusId ||
            s.campusAssignedBy !== 'teacher' ||
            isPlaceholderCampusId(s.campusId, activeContext.campusId))
      )
      .map((s) => s.clientId);
    return lanOnline;
  }
}

export const seatingMapModuleStore = new SeatingMapModuleStore();

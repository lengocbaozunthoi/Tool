import { clientAgentManager } from '../../../client-agent/logic/client-agent.service';
import { backupManager } from '../../../core/backup-rollback/BackupManager';
import { eventBus } from '../../../core/event-bus/EventBus';
import { sqliteStorage } from '../../../core/storage-sqlite/SqliteStorage';
import { gradebookStore } from '../../../domain-logic/modules/gradebook-tt27/state/gradebookStore';
import { browserLanBridgeClient } from '../../../network-connector/lan-bridge/browserLanBridgeClient';
import {
  isInvalidSeatTargetToken,
  isPlaceholderCampusId,
  isSampleMachineId,
  isSameEffectiveCampus,
  resolveEffectiveCampusId,
  sanitizeSeatTargetToken,
} from '../../../network-connector/lan-bridge/protocol';
import { DEFAULT_LOCK_MESSAGE } from '../contracts';
import { classManagementStore } from '../state-store';
import {
  AttendanceStatus,
  AttendanceUpdatedPayload,
  ClientReceivedFileItem,
  ClientSeatingDisplayPackage,
  ClientSelfSelectConfirmPacket,
  ClientServerMessageItem,
  MachineIdentifiedPayload,
  SeatAssignSource,
  SeatAssignedPayload,
  SeatIndex,
  SeatUnassignedPayload,
  SeatingAttendanceRecord,
  SeatingConnectionType,
  SeatingMachineNode,
  SeatingNetworkStatus,
  SeatingSessionContext,
  SeatingSlotRecord,
  SeatingStudentRef,
  SeatingSyncState,
  SeatingToolbarSettings,
} from './types';

const STORAGE_KEY = 'dclab_seating_sync_v1';
const SEATING_MODULE_VERSION = '1.2.0';
const SCHEMA_VERSION = '1.2';

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function readGradebookSessionAndStudents(
  targetCampusId?: string,
  targetClassId?: string
): {
  context: SeatingSessionContext;
  students: SeatingStudentRef[];
} {
  const gbState = gradebookStore.getState();
  const campuses = sqliteStorage.getAll('campuses');

  const resolvedClass =
    (targetClassId ?? gbState.activeSession.classId
      ? gbState.classes.find((c) => c.id === (targetClassId ?? gbState.activeSession.classId))
      : undefined) ??
    gbState.classes.find((c) => c.campus_id === (targetCampusId ?? gbState.activeSession.campusId));

  const resolvedCampusId =
    targetCampusId ?? resolvedClass?.campus_id ?? gbState.activeSession.campusId ?? campuses[0]?.id ?? 'campus_default';
  const campus = campuses.find((c) => c.id === resolvedCampusId) ?? campuses[0];

  const context: SeatingSessionContext = {
    campusId: resolvedCampusId,
    campusName: campus?.name ?? 'Cơ sở Chính',
    classId: resolvedClass?.id ?? '',
    className: resolvedClass?.name ?? 'Chưa chọn lớp',
    gradeLevel: resolvedClass?.grade_level ?? 0,
    sessionId: gbState.activeSession.sessionId || '',
    schoolYear: resolvedClass?.school_year ?? gbState.activeSession.schoolYear ?? '',
  };

  const students: SeatingStudentRef[] = gbState.students
    .filter((s) => s.class_id === context.classId && s.status !== 'inactive')
    .sort((a, b) => a.order_index - b.order_index)
    .map((s) => ({
      studentId: s.id,
      studentCode: s.student_code,
      fullName: s.full_name,
      classId: s.class_id,
      className: context.className,
      campusId: resolvedCampusId,
      status: s.status,
    }));

  return { context, students };
}

function matchClientNodeForMachine(machineCode: string, machineId: string) {
  const clients = clientAgentManager.getClients();
  const normalizedCode = machineCode.replace(/[^A-Z0-9]/gi, '').toUpperCase();
  const numMatch = normalizedCode.match(/(\d+)$/);
  const numStr = numMatch ? numMatch[1].padStart(2, '0') : '';

  return (
    clients.find((c) => c.config.machineId === machineId) ??
    clients.find(
      (c) =>
        c.config.machineCode.replace(/[^A-Z0-9]/gi, '').toUpperCase() ===
        normalizedCode
    ) ??
    (numStr
      ? clients.find(
          (c) =>
            c.config.machineId.endsWith(`_${numStr}`) ||
            c.config.machineCode.endsWith(`-${numStr}`)
        )
      : undefined)
  );
}

function mapTransportToSeatingType(t?: string): SeatingConnectionType {
  if (t === 'Wi-Fi') return 'Wi-Fi';
  if (t === 'Khác router' || t === 'Routed') return 'Routed';
  return 'LAN';
}

function createDefaultToolbar(): SeatingToolbarSettings {
  return {
    editMode: false,
    perspectiveMode: '2d',
    classroomUiMode: 'classroom',
    orientation: 'teacher_front',
    zoomPercent: 100,
    filterOnline: 'all',
    filterNonContest: 'all',
    sortBy: 'name',
    imageQuality: 'auto',
    applyScope: 'selected',
    autoRefresh: true,
    showAppLabel: true,
    showStudentName: true,
    showClassroomLabel: true,
    touchMode: false,
  };
}

function buildInitialMachinesAndSeats(
  context: SeatingSessionContext,
  students: SeatingStudentRef[]
): {
  machines: SeatingMachineNode[];
  seatMap: SeatingSlotRecord[];
} {
  const now = new Date().toISOString();
  const cmState = classManagementStore.getState();

  const connProfiles: Array<{
    type: SeatingConnectionType;
    seatCount: SeatIndex;
    accountPrefix: string;
  }> = [
    { type: 'LAN', seatCount: 2, accountPrefix: 'HS-DAY1-M01' },
    { type: 'LAN', seatCount: 2, accountPrefix: 'HS-DAY1-M02' },
    { type: 'Wi-Fi', seatCount: 3, accountPrefix: 'HS-DAY1-M03' },
    { type: 'LAN', seatCount: 2, accountPrefix: 'HS-DAY1-M04' },
    { type: 'Routed', seatCount: 1, accountPrefix: 'HS-DAY2-M05' },
    { type: 'LAN', seatCount: 4, accountPrefix: 'HS-DAY2-M06' },
    { type: 'Routed', seatCount: 2, accountPrefix: 'HS-TL-M01' },
    { type: 'Wi-Fi', seatCount: 1, accountPrefix: 'HS-TL-M02' },
  ];

  const machines: SeatingMachineNode[] = cmState.tables.machines.map((m, idx) => {
    const profile = connProfiles[idx % connProfiles.length];
    const mappedCampusId = m.campusId === 'campus_branch' ? 'campus_sub' : m.campusId;
    const ms = cmState.machineStates[m.id];
    const clientNode = matchClientNodeForMachine(m.code, m.id);
    const isOnline = clientNode
      ? clientNode.connectionStatus === 'connected'
      : m.powerStatus === 'online';
    const connectionStatus: SeatingNetworkStatus = clientNode
      ? clientNode.connectionStatus
      : m.powerStatus === 'online'
      ? 'connected'
      : 'disconnected';

    return {
      machineId: m.id,
      machineCode: m.code,
      machineAccountName: clientNode?.config.machineCode || m.code,
      ipAddress: clientNode?.config.localIp || m.ipAddress,
      campusId: mappedCampusId,
      connectionStatus,
      connectionType: clientNode
        ? mapTransportToSeatingType(clientNode.config.transport)
        : profile.type,
      seatCount: Math.max(1, Math.min(5, m.seatCapacity || profile.seatCount)) as SeatIndex,
      row: Math.floor(idx / 3),
      col: idx % 3,
      activeApp: m.activeApp,
      isOnline,
      isSelected: false,
      excludeFromContest: false,
      screenLocked: ms?.screenLocked ?? m.screenLocked,
      blackScreen: ms?.blackScreen ?? m.blackScreen,
      inputLocked: ms?.inputLocked ?? m.inputLocked,
      internetBlocked: ms?.internetBlocked ?? m.internetBlocked,
      muted: ms?.muted ?? m.muted,
      lockMessage: ms?.lockMessage ?? DEFAULT_LOCK_MESSAGE,
      selfSelectEnabled: false,
    };
  });

  // Luồng vận hành thật khởi tạo sơ đồ trống — chỉ hiển thị ghế được xếp thật hoặc HS tự chọn xác nhận
  const seatMap: SeatingSlotRecord[] = [];

  return { machines, seatMap };
}

class SeatingSyncService {
  private state: SeatingSyncState;
  private listeners = new Set<() => void>();
  private initialized = false;
  private clientMessagesByMachine = new Map<string, ClientServerMessageItem[]>();

  constructor() {
    this.state = this.loadInitialState();
    this.wireSubscriptions();
  }

  private loadInitialState(): SeatingSyncState {
    const { context, students } = readGradebookSessionAndStudents();
    const fallback = buildInitialMachinesAndSeats(context, students);

    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<SeatingSyncState>;
        if (parsed && Array.isArray(parsed.machines) && Array.isArray(parsed.seatMap)) {
          return {
            schemaVersion: SCHEMA_VERSION,
            moduleVersion: SEATING_MODULE_VERSION,
            context,
            students,
            machines: parsed.machines,
            seatMap: parsed.seatMap,
            selectedMachineIds: parsed.selectedMachineIds ?? [],
            previewMachineId:
              parsed.previewMachineId ?? parsed.machines[0]?.machineId ?? 'pc_01',
            selfSelectActive: Boolean(parsed.selfSelectActive),
            attendance: parsed.attendance ?? {},
            attendanceUpdatedAt: parsed.attendanceUpdatedAt,
            toolbar: {
              ...createDefaultToolbar(),
              ...(parsed.toolbar ?? {}),
            },
            savedPresetCount: parsed.savedPresetCount ?? 1,
            lastSyncedAt: new Date().toISOString(),
          };
        }
      }
    } catch {
      // Dùng dữ liệu mẫu mặc định nếu chưa có bản lưu hợp lệ
    }

    const fresh: SeatingSyncState = {
      schemaVersion: SCHEMA_VERSION,
      moduleVersion: SEATING_MODULE_VERSION,
      context,
      students,
      machines: fallback.machines,
      seatMap: fallback.seatMap,
      selectedMachineIds: [],
      previewMachineId: fallback.machines[0]?.machineId ?? 'pc_01',
      selfSelectActive: false,
      attendance: {},
      toolbar: createDefaultToolbar(),
      savedPresetCount: 1,
      lastSyncedAt: new Date().toISOString(),
    };
    this.persist(fresh);
    return fresh;
  }

  private persist(next: SeatingSyncState): void {
    this.state = next;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Bỏ qua nếu bộ nhớ cục bộ bị giới hạn
    }
  }

  private commit(
    updater: (prev: SeatingSyncState) => SeatingSyncState,
    feedback?: { ok: boolean; message: string }
  ): void {
    const now = new Date().toISOString();
    const base = updater(this.state);
    const next: SeatingSyncState = {
      ...base,
      lastSyncedAt: now,
      lastFeedback: feedback
        ? { ok: feedback.ok, message: feedback.message, timestamp: now }
        : base.lastFeedback,
    };
    this.persist(next);
    this.listeners.forEach((l) => l());
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getState(): SeatingSyncState {
    return this.state;
  }

  /* ==========================================================================
   * 1. LIÊN KẾT EVENT BUS, GRADEBOOK-TT27, NETWORK-CONNECTOR & VERSIONS
   * ======================================================================== */

  private wireSubscriptions(): void {
    if (this.initialized) return;
    this.initialized = true;

    // 1. Đồng bộ danh sách HS khi gradebook-tt27 thay đổi (chuyển lớp, chuyển phân hiệu, sửa HS)
    eventBus.on('seating-map', 'gradebook.roster_updated', () => {
      this.syncContextFromGradebook();
    });
    eventBus.on('seating-map', 'gradebook.updated', () => {
      this.syncContextFromGradebook();
    });

    // 2. Đồng bộ ngữ cảnh phiên học (ActiveSessionContext)
    eventBus.on<{ campusId?: string; classId?: string }>(
      'seating-map',
      'classroom.active_changed',
      (env) => {
        this.syncContextFromGradebook(env.payload.campusId, env.payload.classId);
      }
    );
    eventBus.on<{ classId?: string; campusId?: string }>(
      'seating-map',
      'ACTIVE_CLASS_CHANGED',
      (env) => {
        this.syncContextFromGradebook(env.payload.campusId, env.payload.classId);
      }
    );
    eventBus.on<{ campus?: { id: string } }>('seating-map', 'CAMPUS_CHANGED', (env) => {
      if (env.payload.campus?.id) {
        this.syncContextFromGradebook(env.payload.campus.id);
      }
    });

    // 3. Lắng nghe phản hồi xác nhận chỗ ngồi từ máy con (nội bộ & LAN Bridge)
    eventBus.on<ClientSelfSelectConfirmPacket>(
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
          env.fromModule === 'class-management:seating-map' ||
          env.fromModule === 'seating-map'
        ) {
          return;
        }
        const raw = env.payload;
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
          readStr(nested.machineName) || readStr(raw.machineName) || readStr(session?.machineName);
        const rawMachineId = readStr(nested.machineId);
        if (
          (rawMachineName && isInvalidSeatTargetToken(rawMachineName)) ||
          (rawMachineId && isInvalidSeatTargetToken(rawMachineId))
        ) {
          console.warn('[seating-sync] Đã chặn token sự kiện không hợp lệ trong seat.self_selection_confirmed:', {
            rawMachineName,
            rawMachineId,
            clientId,
          });
        }
        const machineName = sanitizeSeatTargetToken(rawMachineName);
        const cleanMachineId = sanitizeSeatTargetToken(rawMachineId);
        const machineId = clientId || cleanMachineId || machineName;
        if (!machineId && !machineName) return;

        const sessionId = readStr(nested.sessionId) || readStr(session?.sessionId);
        const campusId = readStr(nested.campusId) || readStr(session?.campusId) || undefined;
        const classId = readStr(nested.classId) || readStr(session?.classId) || undefined;

        const packets: Array<ClientSelfSelectConfirmPacket & { campusId?: string; classId?: string }> = [];
        const listCandidate =
          (Array.isArray(nested.selectedStudents) && nested.selectedStudents) ||
          (Array.isArray(nested.seatAssignments) && nested.seatAssignments) ||
          (Array.isArray(nested.students) && nested.students) ||
          (Array.isArray(nested.seats) && nested.seats) ||
          null;
        if (listCandidate) {
          listCandidate.forEach((item, idx) => {
            if (typeof item === 'string' && item.trim()) {
              packets.push({
                clientId,
                machineId,
                machineName,
                seatIndex: (idx + 1) as SeatIndex,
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
              packets.push({
                clientId,
                machineId,
                machineName,
                seatIndex: Number(rec.seatIndex ?? rec.seatNumber ?? idx + 1) as SeatIndex,
                studentId: sid,
                sessionId,
                campusId,
                classId,
              });
            }
          });
        } else if (Array.isArray(nested.studentIds)) {
          nested.studentIds.forEach((item, idx) => {
            const sid = readStr(item);
            if (!sid) return;
            packets.push({
              clientId,
              machineId,
              machineName,
              seatIndex: (idx + 1) as SeatIndex,
              studentId: sid,
              sessionId,
              campusId,
              classId,
            });
          });
        } else {
          const studentId = readStr(nested.studentId) || readStr(session?.studentId);
          if (studentId) {
            packets.push({
              clientId,
              machineId,
              machineName,
              seatIndex: Number(nested.seatIndex ?? nested.seatNumber ?? 1) as SeatIndex,
              studentId,
              sessionId,
              campusId,
              classId,
            });
          }
        }

        if (packets.length === 0) return;
        this.applyClientSeatSelectionBatch(packets);
      }
    );

    // 4. Lắng nghe trạng thái khóa/mở từ QuickControlsBar & class-monitor
    classManagementStore.subscribe(() => {
      this.pullRuntimeLocksAndSelection();
    });

    clientAgentManager.subscribe(() => {
      this.pullClientNetworkStatus();
    });

    // 5. Khôi phục an toàn khi hệ thống Rollback hoặc Upgrade module qua Versions
    eventBus.on<{ snapshotId?: string }>(
      'seating-map',
      'CORE_ROLLBACK_COMPLETED',
      (env) => {
        if (!env.payload.snapshotId) return;
        const snap = backupManager.getSnapshotById(env.payload.snapshotId);
        if (snap && (snap.moduleId === 'class-management' || snap.moduleId === 'classroom-seating')) {
          this.restoreFromSnapshotJson(snap.stateJson);
        }
      }
    );
  }

  syncContextFromGradebook(campusId?: string, classId?: string): void {
    const targetCampus = campusId ?? this.state.context.campusId;
    const targetClass = classId ?? this.state.context.classId;
    const { context, students } = readGradebookSessionAndStudents(
      targetCampus,
      targetClass
    );
    const validStudentIds = new Set(students.map((s) => s.studentId));

    this.commit((prev) => ({
      ...prev,
      context,
      students,
      // Loại bỏ chỗ ngồi trong lớp hiện hành nếu học sinh đã chuyển lớp/nghỉ học
      seatMap: prev.seatMap.filter(
        (s) => s.classId !== context.classId || validStudentIds.has(s.studentId)
      ),
    }));
  }

  private pullRuntimeLocksAndSelection(): void {
    const cm = classManagementStore.getState();
    this.commit((prev) => {
      const nextMachines = prev.machines.map((m) => {
        const ms = cm.machineStates[m.machineId];
        if (!ms) return m;
        return {
          ...m,
          screenLocked: ms.screenLocked,
          blackScreen: ms.blackScreen,
          inputLocked: ms.inputLocked,
          internetBlocked: ms.internetBlocked,
          muted: ms.muted,
          lockMessage: ms.lockMessage,
          isSelected: cm.selectedMachineIds.includes(m.machineId),
        };
      });
      return {
        ...prev,
        machines: nextMachines,
        selectedMachineIds: cm.selectedMachineIds,
      };
    });
  }

  private pullClientNetworkStatus(): void {
    const clients = clientAgentManager.getClients();
    if (clients.length === 0) return;

    this.commit((prev) => ({
      ...prev,
      machines: prev.machines.map((m) => {
        const matched = matchClientNodeForMachine(m.machineCode, m.machineId);
        if (!matched) return m;
        const isConn = matched.connectionStatus === 'connected';
        return {
          ...m,
          connectionStatus: matched.connectionStatus,
          connectionType: mapTransportToSeatingType(matched.config.transport),
          isOnline: isConn,
          ipAddress: matched.config.localIp,
          screenLocked: matched.runtime.screenLocked,
          blackScreen: matched.runtime.blackScreen,
          inputLocked: matched.runtime.inputLocked,
          internetBlocked: matched.runtime.internetBlocked,
          muted: matched.runtime.muted,
          lockMessage: matched.runtime.lockMessage,
        };
      }),
    }));
  }

  /* ==========================================================================
   * 2. QUẢN LÝ TÊN MÁY, SỐ GHẾ (1-5) & CHỌN MÁY TRÊN SƠ ĐỒ
   * ======================================================================== */

  getContextMachines(): SeatingMachineNode[] {
    return this.state.machines.filter(
      (m) => m.campusId === this.state.context.campusId
    );
  }

  getClassSeatMap(): SeatingSlotRecord[] {
    return this.state.seatMap.filter(
      (s) =>
        s.campusId === this.state.context.campusId &&
        s.classId === this.state.context.classId
    );
  }

  setPreviewMachine(machineId: string): void {
    this.commit((prev) => ({ ...prev, previewMachineId: machineId }));
    classManagementStore.setPreviewMachineId(machineId);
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

    classManagementStore.setState((prev) => ({
      ...prev,
      selectedMachineIds: nextIds,
    }));
  }

  selectAllContextMachines(): void {
    const ids = this.getContextMachines().map((m) => m.machineId);
    this.commit((prev) => ({
      ...prev,
      selectedMachineIds: ids,
      machines: prev.machines.map((m) => ({
        ...m,
        isSelected: ids.includes(m.machineId),
      })),
    }));
    classManagementStore.setState((prev) => ({
      ...prev,
      selectedMachineIds: ids,
    }));
  }

  clearSelection(): void {
    this.commit((prev) => ({
      ...prev,
      selectedMachineIds: [],
      machines: prev.machines.map((m) => ({ ...m, isSelected: false })),
    }));
    classManagementStore.setState((prev) => ({
      ...prev,
      selectedMachineIds: [],
    }));
  }

  /**
   * Sửa tên máy trên Máy chủ và đồng bộ tức thời xuống tài khoản Máy con tương ứng.
   */
  renameMachine(machineId: string, rawNewName: string): { ok: boolean; message: string } {
    const trimmed = rawNewName.trim();
    if (!trimmed) {
      return { ok: false, message: 'Tên máy không được để trống.' };
    }
    const target = this.state.machines.find((m) => m.machineId === machineId);
    if (!target) {
      return { ok: false, message: 'Không tìm thấy máy trạm cần đổi tên.' };
    }

    const oldName = target.machineAccountName;

    this.commit(
      (prev) => ({
        ...prev,
        machines: prev.machines.map((m) =>
          m.machineId === machineId ? { ...m, machineAccountName: trimmed } : m
        ),
      }),
      {
        ok: true,
        message: `Đã đổi tên máy "${oldName}" thành "${trimmed}" và đồng bộ xuống máy con.`,
      }
    );

    // Đồng bộ sang classManagementStore
    classManagementStore.setState((prev) => ({
      ...prev,
      tables: {
        ...prev.tables,
        machines: prev.tables.machines.map((m) =>
          m.id === machineId ? { ...m, code: trimmed } : m
        ),
      },
    }));

    // Đồng bộ sang SqliteStorage lõi
    const coreMachines = sqliteStorage.getAll('machines');
    const matchedCore = coreMachines.find(
      (cm) => cm.id === machineId || cm.code === target.machineCode || cm.code === oldName
    );
    if (matchedCore) {
      sqliteStorage.update('machines', matchedCore.id, { code: trimmed });
    }

    // Đồng bộ trực tiếp xuống tài khoản Máy con (`client-agent`)
    const client = matchClientNodeForMachine(target.machineCode, machineId);
    if (client) {
      clientAgentManager.updateClientConfig(client.config.clientId, {
        machineCode: trimmed,
      });
    }

    this.pushMessageToClient(
      machineId,
      `Máy chủ đã cập nhật tên máy của em thành "${trimmed}".`
    );

    eventBus.emit({
      fromModule: 'class-management:seating-map',
      channel: 'event',
      eventOrCommand: 'machine.renamed',
      targetMachineIds: [machineId],
      payload: {
        machineId,
        previousName: oldName,
        machineName: trimmed,
      },
    });

    return { ok: true, message: `Đã đồng bộ tên máy "${trimmed}" xuống máy con.` };
  }

  /**
   * Cấu hình số ghế cho từng máy (mặc định 1, tối đa 5 ghế/máy).
   */
  setSeatCount(machineId: string, seatCount: number): void {
    const bounded = Math.max(1, Math.min(5, Math.round(seatCount))) as SeatIndex;
    const target = this.state.machines.find((m) => m.machineId === machineId);
    if (!target) return;

    this.commit(
      (prev) => ({
        ...prev,
        machines: prev.machines.map((m) =>
          m.machineId === machineId ? { ...m, seatCount: bounded } : m
        ),
        seatMap: prev.seatMap.filter(
          (s) => !(s.machineId === machineId && s.seatIndex > bounded)
        ),
      }),
      {
        ok: true,
        message: `Đã cập nhật máy ${target.machineAccountName} có ${bounded} ghế ngồi.`,
      }
    );

    classManagementStore.setState((prev) => ({
      ...prev,
      tables: {
        ...prev.tables,
        machines: prev.tables.machines.map((m) =>
          m.id === machineId ? { ...m, seatCapacity: bounded } : m
        ),
        seat_assignments: prev.tables.seat_assignments.filter(
          (s) => !(s.machineId === machineId && s.seatIndex > bounded)
        ),
      },
    }));

    const coreMatch = sqliteStorage
      .getAll('machines')
      .find((cm) => cm.id === machineId || cm.code === target.machineCode);
    if (coreMatch) {
      sqliteStorage.update('machines', coreMatch.id, { seatCount: bounded });
    }

    eventBus.emit({
      fromModule: 'class-management:seating-map',
      channel: 'event',
      eventOrCommand: 'CLASS_MGMT_SEAT_UPDATED',
      targetMachineIds: [machineId],
      payload: { machineId, seatCapacity: bounded },
    });
  }

  /* ==========================================================================
   * 3. HAI CÁCH PHÂN CÔNG CHỖ NGỒI (KÉO THẢ & HỌC SINH TỰ CHỌN XÁC NHẬN)
   * ======================================================================== */

  /**
   * Gán học sinh vào ghế cụ thể (dùng cho kéo thả, chuyển ghế, ngẫu nhiên hoặc HS tự chọn).
   * Đảm bảo không trùng học sinh trong cùng lớp và không ghi đè lỗi.
   */
  assignStudentToSeat(params: {
    machineId: string;
    seatIndex: SeatIndex;
    studentId: string;
    source: SeatAssignSource;
  }): { ok: boolean; message: string } {
    const { context, students, machines } = this.state;
    const machine = machines.find((m) => m.machineId === params.machineId);
    const student = students.find((s) => s.studentId === params.studentId);

    if (!machine || !student) {
      return { ok: false, message: 'Không tìm thấy máy hoặc học sinh hợp lệ.' };
    }
    if (params.seatIndex < 1 || params.seatIndex > machine.seatCount) {
      return {
        ok: false,
        message: `Ghế ${params.seatIndex} vượt quá số ghế (${machine.seatCount}) của máy ${machine.machineAccountName}.`,
      };
    }

    const now = new Date().toISOString();
    const record: SeatingSlotRecord = {
      id: makeId('seat'),
      campusId: context.campusId,
      classId: context.classId,
      sessionId: context.sessionId,
      machineId: params.machineId,
      seatIndex: params.seatIndex,
      studentId: params.studentId,
      source: params.source,
      status: 'assigned',
      updatedAt: now,
    };

    this.commit(
      (prev) => {
        // Xóa vị trí cũ của chính HS này trong lớp và giải phóng ghế đích nếu có HS khác
        const filtered = prev.seatMap.filter(
          (s) =>
            !(
              s.campusId === context.campusId &&
              s.classId === context.classId &&
              s.studentId === params.studentId
            ) &&
            !(
              s.campusId === context.campusId &&
              s.classId === context.classId &&
              s.machineId === params.machineId &&
              s.seatIndex === params.seatIndex
            )
        );
        return {
          ...prev,
          seatMap: [...filtered, record],
        };
      },
      {
        ok: true,
        message: `Đã xếp ${student.fullName} vào ${machine.machineAccountName} (Ghế ${params.seatIndex}).`,
      }
    );

    this.syncSeatToCoreAndClassManagement(record, machine, student);

    const payload: SeatAssignedPayload & {
      selectionMode: 'drag-drop' | 'student_self';
    } = {
      campusId: context.campusId,
      classId: context.classId,
      sessionId: context.sessionId,
      machineId: machine.machineId,
      machineName: machine.machineAccountName,
      seatIndex: params.seatIndex,
      studentId: student.studentId,
      studentName: student.fullName,
      className: context.className,
      source: params.source,
      selectionMode: params.source === 'self-select' ? 'student_self' : 'drag-drop',
      updatedAt: now,
    };

    eventBus.emit({
      fromModule: 'class-management:seating-map',
      channel: 'event',
      eventOrCommand: 'seat.assigned',
      targetMachineIds: [machine.machineId],
      payload,
    });

    this.pushMessageToClient(
      machine.machineId,
      `Ghế ${params.seatIndex} đã gán cho ${student.fullName} (Lớp ${context.className}).`
    );

    return {
      ok: true,
      message: `Đã xếp ${student.fullName} vào ${machine.machineAccountName} · Ghế ${params.seatIndex}.`,
    };
  }

  unassignSeat(machineId: string, seatIndex: SeatIndex): void {
    const { context, machines } = this.state;
    const existing = this.state.seatMap.find(
      (s) =>
        s.campusId === context.campusId &&
        s.classId === context.classId &&
        s.machineId === machineId &&
        s.seatIndex === seatIndex
    );
    const machine = machines.find((m) => m.machineId === machineId);

    this.commit(
      (prev) => ({
        ...prev,
        seatMap: prev.seatMap.filter(
          (s) =>
            !(
              s.campusId === context.campusId &&
              s.classId === context.classId &&
              s.machineId === machineId &&
              s.seatIndex === seatIndex
            )
        ),
      }),
      {
        ok: true,
        message: `Đã gỡ chỗ ngồi Ghế ${seatIndex} trên máy ${machine?.machineAccountName ?? machineId}.`,
      }
    );

    classManagementStore.setState((prev) => ({
      ...prev,
      tables: {
        ...prev.tables,
        seat_assignments: prev.tables.seat_assignments.filter(
          (s) => !(s.machineId === machineId && s.seatIndex === seatIndex)
        ),
      },
    }));

    const payload: SeatUnassignedPayload = {
      campusId: context.campusId,
      classId: context.classId,
      sessionId: context.sessionId,
      machineId,
      seatIndex,
      previousStudentId: existing?.studentId,
      updatedAt: new Date().toISOString(),
    };

    eventBus.emit({
      fromModule: 'class-management:seating-map',
      channel: 'event',
      eventOrCommand: 'seat.unassigned',
      targetMachineIds: [machineId],
      payload,
    });
  }

  /**
   * Máy chủ bật/tắt yêu cầu "Chỗ ngồi tự chọn" và đẩy thông báo xuống máy con.
   */
  toggleSelfSelectionMode(enable?: boolean): void {
    const nextEnabled = enable ?? !this.state.selfSelectActive;
    const targetIds = this.resolveTargetMachineIds();
    const lanSessions = browserLanBridgeClient.getSessions();
    const isRealClientId = (id?: string): id is string =>
      Boolean(
        id &&
          id.trim().length > 0 &&
          id.trim() !== '*' &&
          id.trim().toLowerCase() !== '(missing-clientid)'
      );
    const resolvedClientIds = Array.from(
      new Set(
        targetIds
          .map((id) => {
            const m = this.state.machines.find((item) => item.machineId === id);
            const sess = lanSessions.find(
              (s) =>
                s.clientId === id ||
                s.clientId.toLowerCase() === id.toLowerCase() ||
                (m?.machineCode && s.machineName.toLowerCase() === m.machineCode.toLowerCase())
            );
            const cid = isRealClientId(sess?.clientId) ? sess!.clientId.trim() : id.trim();
            if (!isRealClientId(cid) || (isSampleMachineId(cid) && !sess)) return '';
            return cid;
          })
          .filter(Boolean)
      )
    );
    if (resolvedClientIds.length === 0) {
      const ctx = this.state.context;
      for (const s of lanSessions) {
        if (
          s.status === 'online' &&
          isRealClientId(s.clientId) &&
          (!ctx.campusId ||
            s.campusId === ctx.campusId ||
            s.campusAssignedBy !== 'teacher' ||
            isPlaceholderCampusId(s.campusId, ctx.campusId))
        ) {
          resolvedClientIds.push(s.clientId);
        }
      }
    }

    if (resolvedClientIds.length === 0) {
      this.commit(
        (prev) => ({
          ...prev,
          selfSelectActive: false,
        }),
        {
          ok: nextEnabled ? false : true,
          message: nextEnabled
            ? 'Chưa có máy con kết nối LAN hợp lệ (thiếu clientId) để mở chọn chỗ ngồi.'
            : 'Đã tắt Chế độ Học sinh tự chọn chỗ ngồi.',
        }
      );
      return;
    }

    this.commit(
      (prev) => ({
        ...prev,
        selfSelectActive: nextEnabled,
        machines: prev.machines.map((m) =>
          targetIds.includes(m.machineId)
            ? { ...m, selfSelectEnabled: nextEnabled }
            : m
        ),
      }),
      {
        ok: true,
        message: nextEnabled
          ? `Đã bật Chế độ Học sinh tự chọn chỗ cho ${resolvedClientIds.length} máy trạm.`
          : 'Đã tắt Chế độ Học sinh tự chọn chỗ ngồi.',
      }
    );

    targetIds.forEach((id) => {
      if (nextEnabled) {
        this.pushMessageToClient(
          id,
          'Giáo viên yêu cầu các em chọn đúng tên và số ghế ngồi trên máy, sau đó bấm Xác nhận.'
        );
      }
    });

    for (const clientId of resolvedClientIds) {
      const requestId = makeId('seatsel');
      eventBus.emit({
        fromModule: 'class-management:seating-map',
        channel: 'command',
        eventOrCommand: 'seat.self_selection_requested',
        targetMachineIds: [clientId],
        correlationId: requestId,
        payload: {
          enabled: nextEnabled,
          requestId,
          correlationId: requestId,
          clientId,
          campusId: this.state.context.campusId,
          classId: this.state.context.classId,
          sessionId: this.state.context.sessionId,
          requestedAt: new Date().toISOString(),
        },
      });
    }
  }

  /**
   * Máy chủ tiếp nhận gói chọn chỗ ngồi từ Máy con theo luật mới:
   * - Không có lựa chọn học sinh mới -> giữ nguyên dữ liệu cũ, không xóa trắng.
   * - Có danh sách học sinh hợp lệ -> xóa hết HS đang ngồi tại máy đó, gỡ trùng chỗ cũ
   *   (kể cả lệch/placeholder campusId), rồi lưu toàn bộ danh sách mới.
   */
  applyClientSeatSelectionBatch(
    packets: Array<ClientSelfSelectConfirmPacket & { campusId?: string; classId?: string }>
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

    const { context, students, machines } = this.state;
    const first = packets[0];
    const cleanClientId = sanitizeSeatTargetToken(first.clientId);
    const cleanMachineId = sanitizeSeatTargetToken(first.machineId);
    const cleanMachineName = sanitizeSeatTargetToken(first.machineName);

    if (!cleanClientId && !cleanMachineId && !cleanMachineName) {
      return {
        ok: false,
        message: 'Không xác định được máy con gửi yêu cầu (đích ngồi không hợp lệ).',
        code: 'INVALID_MACHINE_TARGET',
      };
    }

    const activeCampusId = context.campusId || 'campus_default';
    const incomingCampusIsPlaceholder =
      !first.campusId || isPlaceholderCampusId(first.campusId, activeCampusId);
    if (
      (!incomingCampusIsPlaceholder &&
        !isSameEffectiveCampus(first.campusId, activeCampusId, activeCampusId)) ||
      (first.classId && context.classId && first.classId !== context.classId)
    ) {
      const errMsg = 'Từ chối xác nhận: Gói chọn chỗ không khớp phân hiệu hoặc lớp đang học.';
      this.commit((p) => p, { ok: false, message: errMsg });
      return { ok: false, message: errMsg, code: 'CONTEXT_MISMATCH' };
    }

    const effectiveCampusId = resolveEffectiveCampusId(activeCampusId, first.campusId) || activeCampusId;

    const machine = cleanClientId
      ? machines.find(
          (m) => m.machineId === cleanClientId || (cleanMachineId && m.machineId === cleanMachineId)
        )
      : machines.find(
          (m) =>
            (cleanMachineId && m.machineId === cleanMachineId) ||
            (cleanMachineName &&
              (m.machineAccountName === cleanMachineName || m.machineCode === cleanMachineName))
        );
    if (!machine) {
      return { ok: false, message: 'Không xác định được máy con gửi yêu cầu.', code: 'MACHINE_NOT_FOUND' };
    }
    if (machine.connectionStatus === 'disconnected') {
      const msg = `Máy ${machine.machineAccountName} chưa kết nối với máy chủ, không thể xác nhận chỗ ngồi.`;
      this.commit((p) => p, { ok: false, message: msg });
      return { ok: false, message: msg, code: 'MACHINE_OFFLINE' };
    }

    const studentById = new Map(students.map((s) => [s.studentId, s]));
    const seenIds = new Set<string>();
    const usedSeats = new Set<number>();
    const validEntries: Array<{ student: SeatingStudentRef; seatIndex: SeatIndex }> = [];

    for (const pkt of packets) {
      const sid = typeof pkt.studentId === 'string' ? pkt.studentId.trim() : '';
      if (!sid || seenIds.has(sid)) continue;
      const st = studentById.get(sid);
      if (!st) continue;
      let sIdx = Number(pkt.seatIndex);
      if (!Number.isInteger(sIdx) || sIdx < 1 || sIdx > machine.seatCount || usedSeats.has(sIdx)) {
        let free = 0;
        for (let i = 1; i <= machine.seatCount; i++) {
          if (!usedSeats.has(i)) {
            free = i;
            break;
          }
        }
        if (free === 0) continue;
        sIdx = free;
      }
      seenIds.add(sid);
      usedSeats.add(sIdx);
      validEntries.push({ student: st, seatIndex: sIdx as SeatIndex });
    }

    if (validEntries.length === 0) {
      return {
        ok: false,
        message: 'Vui lòng chọn tên học sinh trong danh sách lớp (giữ nguyên vị trí ngồi cũ).',
        code: 'STUDENT_NOT_IN_ROSTER',
      };
    }

    const now = new Date().toISOString();
    const incomingStudentIds = new Set(validEntries.map((e) => e.student.studentId));
    const newSlots: SeatingSlotRecord[] = validEntries.map((e) => ({
      id: makeId('seat'),
      campusId: effectiveCampusId,
      classId: context.classId,
      sessionId: context.sessionId,
      machineId: machine.machineId,
      seatIndex: e.seatIndex,
      studentId: e.student.studentId,
      source: 'self-select',
      status: 'assigned',
      updatedAt: now,
    }));

    const displayNames = validEntries.map((e) => e.student.fullName).join(', ');
    const safeLabel =
      sanitizeSeatTargetToken(machine.machineAccountName) ||
      sanitizeSeatTargetToken(machine.machineCode) ||
      machine.machineId;
    const msg = `Đã ghi nhận: ${displayNames} → ${safeLabel}.`;

    this.commit(
      (prev) => {
        const cleaned = prev.seatMap.filter((s) => {
          const sameCampus = isSameEffectiveCampus(s.campusId, effectiveCampusId, effectiveCampusId);
          const sameClass = !s.classId || s.classId === context.classId;
          if (!sameCampus || !sameClass) return true;
          if (s.machineId === machine.machineId) return false;
          if (incomingStudentIds.has(s.studentId)) return false;
          return true;
        });
        return {
          ...prev,
          seatMap: [...cleaned, ...newSlots],
        };
      },
      { ok: true, message: msg }
    );

    for (const e of validEntries) {
      eventBus.emit({
        fromModule: 'class-management:seating-map',
        channel: 'event',
        eventOrCommand: 'seat.self_selection_confirmed',
        targetMachineIds: [machine.machineId],
        payload: {
          clientId: cleanClientId || `cli_${machine.machineId}`,
          campusId: effectiveCampusId,
          classId: context.classId,
          machineId: machine.machineId,
          machineName: safeLabel,
          seatIndex: e.seatIndex,
          studentId: e.student.studentId,
          studentName: e.student.fullName,
          className: context.className,
          sessionId: context.sessionId,
          confirmedAt: now,
        },
      });
    }

    return { ok: true, message: msg };
  }

  confirmClientSelfSelection(
    packet: ClientSelfSelectConfirmPacket & { campusId?: string; classId?: string }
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

  /**
   * Chỗ ngồi ngẫu nhiên cho học sinh chưa có chỗ (hoặc toàn bộ lớp nếu yêu cầu).
   */
  assignRandomSeats(includeAlreadyAssigned = false): void {
    const { context, students } = this.state;
    const contextMachines = this.getContextMachines().filter(
      (m) => m.isOnline || m.connectionStatus !== 'disconnected'
    );
    const machinesPool =
      contextMachines.length > 0 ? contextMachines : this.getContextMachines();

    let currentMap = includeAlreadyAssigned
      ? this.state.seatMap.filter(
          (s) => !(s.campusId === context.campusId && s.classId === context.classId)
        )
      : [...this.state.seatMap];

    const assignedIds = new Set(
      currentMap
        .filter((s) => s.campusId === context.campusId && s.classId === context.classId)
        .map((s) => s.studentId)
    );
    const waitingStudents = students.filter((s) => !assignedIds.has(s.studentId));
    if (waitingStudents.length === 0) {
      this.commit((p) => p, {
        ok: true,
        message: 'Tất cả học sinh trong lớp đã có chỗ ngồi.',
      });
      return;
    }

    // Xáo trộn học sinh ngẫu nhiên (Fisher-Yates)
    const shuffled = [...waitingStudents];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }

    const freeSlots: Array<{ machine: SeatingMachineNode; seatIndex: SeatIndex }> = [];
    for (const m of machinesPool) {
      for (let i = 1; i <= m.seatCount; i++) {
        const sIdx = i as SeatIndex;
        const taken = currentMap.some(
          (s) =>
            s.campusId === context.campusId &&
            s.classId === context.classId &&
            s.machineId === m.machineId &&
            s.seatIndex === sIdx
        );
        if (!taken) {
          freeSlots.push({ machine: m, seatIndex: sIdx });
        }
      }
    }

    let placedCount = 0;
    const now = new Date().toISOString();
    for (let k = 0; k < Math.min(shuffled.length, freeSlots.length); k++) {
      const st = shuffled[k];
      const slot = freeSlots[k];
      const rec: SeatingSlotRecord = {
        id: makeId('seat'),
        campusId: context.campusId,
        classId: context.classId,
        sessionId: context.sessionId,
        machineId: slot.machine.machineId,
        seatIndex: slot.seatIndex,
        studentId: st.studentId,
        source: 'random',
        status: 'assigned',
        updatedAt: now,
      };
      currentMap.push(rec);
      this.syncSeatToCoreAndClassManagement(rec, slot.machine, st);
      placedCount++;
    }

    this.commit(
      (prev) => ({
        ...prev,
        seatMap: currentMap,
      }),
      {
        ok: true,
        message: `Đã xếp chỗ ngồi ngẫu nhiên cho ${placedCount} học sinh.`,
      }
    );
  }

  clearAllClassSeats(): void {
    const { context } = this.state;
    this.commit(
      (prev) => ({
        ...prev,
        seatMap: prev.seatMap.filter(
          (s) => !(s.campusId === context.campusId && s.classId === context.classId)
        ),
      }),
      {
        ok: true,
        message: `Đã xóa toàn bộ chỗ ngồi hiện tại của lớp ${context.className}.`,
      }
    );
  }

  saveLayoutForNextSessions(): void {
    this.commit(
      (prev) => ({
        ...prev,
        savedPresetCount: prev.savedPresetCount + 1,
      }),
      {
        ok: true,
        message: `Đã lưu sơ đồ chỗ ngồi lớp ${this.state.context.className} để dùng lại cho các buổi học sau.`,
      }
    );
  }

  /* ==========================================================================
   * 4. CÔNG CỤ SƠ ĐỒ: SẮP XẾP TỰ ĐỘNG, SỬA SƠ ĐỒ, NHẬN DIỆN MÁY, ĐIỂM DANH
   * ======================================================================== */

  updateToolbar(patch: Partial<SeatingToolbarSettings>): void {
    this.commit((prev) => ({
      ...prev,
      toolbar: {
        ...prev.toolbar,
        ...patch,
      },
    }));
  }

  autoArrangeLayout(): void {
    const contextIds = new Set(this.getContextMachines().map((m) => m.machineId));
    const sorted = [...this.getContextMachines()].sort((a, b) =>
      a.machineAccountName.localeCompare(b.machineAccountName, 'vi')
    );

    const posMap = new Map<string, { row: number; col: number }>();
    sorted.forEach((m, idx) => {
      posMap.set(m.machineId, { row: Math.floor(idx / 3), col: idx % 3 });
    });

    this.commit(
      (prev) => ({
        ...prev,
        machines: prev.machines.map((m) =>
          contextIds.has(m.machineId)
            ? { ...m, ...(posMap.get(m.machineId) ?? {}) }
            : m
        ),
      }),
      {
        ok: true,
        message: 'Đã sắp xếp tự động vị trí các máy trên sơ đồ theo hàng ngang gọn gàng.',
      }
    );
  }

  swapMachinePositions(sourceMachineId: string, targetMachineId: string): void {
    if (sourceMachineId === targetMachineId) return;
    const src = this.state.machines.find((m) => m.machineId === sourceMachineId);
    const dst = this.state.machines.find((m) => m.machineId === targetMachineId);
    if (!src || !dst) return;

    this.commit(
      (prev) => ({
        ...prev,
        machines: prev.machines.map((m) => {
          if (m.machineId === sourceMachineId) {
            return { ...m, row: dst.row, col: dst.col };
          }
          if (m.machineId === targetMachineId) {
            return { ...m, row: src.row, col: src.col };
          }
          return m;
        }),
      }),
      {
        ok: true,
        message: `Đã đổi vị trí ${src.machineAccountName} ↔ ${dst.machineAccountName} trên sơ đồ.`,
      }
    );
  }

  toggleExcludeNonContest(machineId: string): void {
    this.commit((prev) => ({
      ...prev,
      machines: prev.machines.map((m) =>
        m.machineId === machineId
          ? { ...m, excludeFromContest: !m.excludeFromContest }
          : m
      ),
    }));
  }

  /**
   * Nhận diện máy: nháy thẻ nhận diện trên sơ đồ & đẩy thông báo nhận diện xuống máy con.
   */
  identifyMachines(explicitIds?: string[]): void {
    const targetIds = this.resolveTargetMachineIds(explicitIds);
    const until = Date.now() + 6000;
    const targetMachines = this.state.machines.filter((m) =>
      targetIds.includes(m.machineId)
    );

    this.commit(
      (prev) => ({
        ...prev,
        machines: prev.machines.map((m) =>
          targetIds.includes(m.machineId) ? { ...m, identifiedUntil: until } : m
        ),
      }),
      {
        ok: true,
        message: `Đang phát tín hiệu Nhận diện máy tới ${targetMachines.length} máy trạm (6 giây).`,
      }
    );

    targetMachines.forEach((m) => {
      this.pushMessageToClient(
        m.machineId,
        `[NHẬN DIỆN MÁY] Máy này là ${m.machineAccountName} (${m.ipAddress}).`
      );
    });

    const payload: MachineIdentifiedPayload = {
      campusId: this.state.context.campusId,
      machineIds: targetIds,
      machineNames: targetMachines.map((m) => m.machineAccountName),
      durationSec: 6,
      identifiedAt: new Date().toISOString(),
    };

    eventBus.emit({
      fromModule: 'class-management:seating-map',
      channel: 'command',
      eventOrCommand: 'machine.identified',
      targetMachineIds: targetIds,
      payload,
    });
  }

  /**
   * Điểm danh tự động dựa trên ánh xạ chỗ ngồi và trạng thái trực tuyến, cho phép giáo viên chỉnh tay.
   */
  runAttendanceCheck(): SeatingAttendanceRecord[] {
    const { context, students, machines } = this.state;
    const classSeats = this.getClassSeatMap();
    const now = new Date().toISOString();
    const nextAttendance: Record<string, SeatingAttendanceRecord> = {
      ...this.state.attendance,
    };

    const records: SeatingAttendanceRecord[] = students.map((st) => {
      const seat = classSeats.find((s) => s.studentId === st.studentId);
      const machine = seat
        ? machines.find((m) => m.machineId === seat.machineId)
        : undefined;
      const existing = nextAttendance[st.studentId];
      const computedStatus: AttendanceStatus = existing
        ? existing.status
        : seat
        ? 'present'
        : 'absent';

      const rec: SeatingAttendanceRecord = {
        studentId: st.studentId,
        studentCode: st.studentCode,
        fullName: st.fullName,
        machineId: machine?.machineId,
        machineName: machine?.machineAccountName,
        seatIndex: seat?.seatIndex,
        status: computedStatus,
        markedAt: now,
      };
      nextAttendance[st.studentId] = rec;
      return rec;
    });

    this.commit(
      (prev) => ({
        ...prev,
        attendance: nextAttendance,
        attendanceUpdatedAt: now,
      }),
      {
        ok: true,
        message: `Đã cập nhật điểm danh lớp ${context.className}: ${
          records.filter((r) => r.status === 'present').length
        }/${records.length} có mặt.`,
      }
    );

    this.emitAttendanceUpdated(records);
    return records;
  }

  setStudentAttendance(studentId: string, status: AttendanceStatus): void {
    const { students, machines } = this.state;
    const st = students.find((s) => s.studentId === studentId);
    if (!st) return;

    const seat = this.getClassSeatMap().find((s) => s.studentId === studentId);
    const machine = seat
      ? machines.find((m) => m.machineId === seat.machineId)
      : undefined;
    const now = new Date().toISOString();

    const updatedRec: SeatingAttendanceRecord = {
      studentId: st.studentId,
      studentCode: st.studentCode,
      fullName: st.fullName,
      machineId: machine?.machineId,
      machineName: machine?.machineAccountName,
      seatIndex: seat?.seatIndex,
      status,
      markedAt: now,
    };

    const nextMap = {
      ...this.state.attendance,
      [studentId]: updatedRec,
    };

    this.commit((prev) => ({
      ...prev,
      attendance: nextMap,
      attendanceUpdatedAt: now,
    }));

    const records = students.map(
      (s) =>
        nextMap[s.studentId] ?? {
          studentId: s.studentId,
          studentCode: s.studentCode,
          fullName: s.fullName,
          status: 'absent',
          markedAt: now,
        }
    );
    this.emitAttendanceUpdated(records);
  }

  private emitAttendanceUpdated(records: SeatingAttendanceRecord[]): void {
    const { context } = this.state;
    const payload: AttendanceUpdatedPayload = {
      campusId: context.campusId,
      classId: context.classId,
      sessionId: context.sessionId,
      presentCount: records.filter((r) => r.status === 'present').length,
      absentCount: records.filter((r) => r.status === 'absent').length,
      lateCount: records.filter((r) => r.status === 'late').length,
      records,
      updatedAt: new Date().toISOString(),
    };

    eventBus.emit({
      fromModule: 'class-management:seating-map',
      channel: 'event',
      eventOrCommand: 'attendance.updated',
      payload,
    });
  }

  /* ==========================================================================
   * 5. ĐẦU MỐI ĐẨY DỮ LIỆU & MÔ PHỎNG MÀN HÌNH MÁY CON (ĐÚNG 6 MỤC)
   * ======================================================================== */

  sendServerNoticeToMachines(text: string, explicitIds?: string[]): void {
    const clean = text.trim();
    if (!clean) return;
    const targetIds = this.resolveTargetMachineIds(explicitIds);
    targetIds.forEach((id) => this.pushMessageToClient(id, clean));
    this.commit((p) => p, {
      ok: true,
      message: `Đã gửi thông báo "${clean}" tới ${targetIds.length} máy con.`,
    });
  }

  toggleMachineConnectionSimulation(machineId: string): void {
    const m = this.state.machines.find((node) => node.machineId === machineId);
    if (!m) return;
    const nextDisconnected = m.connectionStatus === 'connected';
    const nextStatus: SeatingNetworkStatus = nextDisconnected
      ? 'disconnected'
      : 'connected';

    this.commit(
      (prev) => ({
        ...prev,
        machines: prev.machines.map((node) =>
          node.machineId === machineId
            ? {
                ...node,
                connectionStatus: nextStatus,
                isOnline: !nextDisconnected,
              }
            : node
        ),
      }),
      {
        ok: true,
        message: nextDisconnected
          ? `${m.machineAccountName}: Đã ngắt kết nối với máy chủ.`
          : `${m.machineAccountName}: Đã kết nối lại với máy chủ.`,
      }
    );

    const client = matchClientNodeForMachine(m.machineCode, machineId);
    if (client) {
      clientAgentManager.toggleClientLink(client.config.clientId, nextDisconnected);
    }
  }

  /**
   * Trả về gói hiển thị chuẩn cho 1 máy con (chỉ chứa đúng 6 mục theo yêu cầu 2.B).
   */
  getClientDisplayPackage(machineId: string): ClientSeatingDisplayPackage | null {
    const machine = this.state.machines.find((m) => m.machineId === machineId);
    if (!machine) return null;

    const { context, students } = this.state;
    const classSeats = this.getClassSeatMap().filter(
      (s) => s.machineId === machine.machineId
    );
    const assignedSeats = classSeats
      .sort((a, b) => a.seatIndex - b.seatIndex)
      .map((s) => {
        const st = students.find((item) => item.studentId === s.studentId);
        return {
          seatIndex: s.seatIndex,
          studentId: s.studentId,
          studentName: st?.fullName ?? 'Học sinh',
          source: s.source,
        };
      });

    const isConnectedToServer = machine.connectionStatus === 'connected';
    const clientNode = matchClientNodeForMachine(
      machine.machineCode,
      machine.machineId
    );
    const localMsgs = this.clientMessagesByMachine.get(machine.machineId) ?? [];
    const transportMsgs: ClientServerMessageItem[] = (
      clientNode?.inboxMessages ?? []
    ).map((msg) => ({
      id: msg.id,
      from: msg.from,
      text: msg.text,
      sentAt: msg.receivedAt,
    }));
    const serverMessages = [...localMsgs, ...transportMsgs].slice(0, 8);

    // Lấy danh sách file máy chủ đã gửi cho máy con từ SqliteStorage + clientAgent
    const fileJobs = sqliteStorage
      .getAll('file_transfer_jobs')
      .filter(
        (j) =>
          j.direction === 'send' &&
          (j.targetMachineIds.includes('*') ||
            j.targetMachineIds.includes(machine.machineId) ||
            j.targetMachineIds.some((id) =>
              machine.machineCode.endsWith(id.replace('m_', ''))
            ))
      );

    const receivedFiles: ClientReceivedFileItem[] =
      fileJobs.length > 0
        ? fileJobs.map((j) => ({
            id: j.id,
            title: j.jobName,
            targetPath: j.targetPath,
            receivedAt: j.createdAt,
          }))
        : (clientNode?.syncedSession.receivedFiles ?? []).map((f, idx) => ({
            id: `file_${idx}`,
            title: f,
            targetPath: `C:/DCLab_NhanBai/${f}`,
            receivedAt: this.state.lastSyncedAt,
          }));

    return {
      machineId: machine.machineId,
      machineName: machine.machineAccountName,
      connectionLabel: isConnectedToServer
        ? 'Đã kết nối với máy chủ'
        : 'Chưa kết nối với máy chủ',
      isConnectedToServer,
      className: context.className,
      assignedSeats,
      selfSelectRequested: this.state.selfSelectActive || machine.selfSelectEnabled,
      seatCount: machine.seatCount,
      serverMessages,
      lockState: {
        screenLocked: machine.screenLocked,
        blackScreen: machine.blackScreen,
        inputLocked: machine.inputLocked,
        lockMessage: machine.lockMessage || DEFAULT_LOCK_MESSAGE,
      },
      receivedFiles,
    };
  }

  /* ==========================================================================
   * 6. TƯƠNG THÍCH VERSIONS / BACKUP & ROLLBACK AN TOÀN
   * ======================================================================== */

  exportSnapshotJson(): string {
    return JSON.stringify({
      schemaVersion: this.state.schemaVersion,
      moduleVersion: this.state.moduleVersion,
      context: this.state.context,
      machines: this.state.machines,
      seatMap: this.state.seatMap,
      toolbar: this.state.toolbar,
    });
  }

  restoreFromSnapshotJson(stateJson: string): boolean {
    try {
      const parsed = JSON.parse(stateJson) as Partial<SeatingSyncState>;
      if (Array.isArray(parsed.seatMap) && Array.isArray(parsed.machines)) {
        this.commit(
          (prev) => ({
            ...prev,
            machines: parsed.machines!,
            seatMap: parsed.seatMap!,
            toolbar: parsed.toolbar ?? prev.toolbar,
          }),
          {
            ok: true,
            message: 'Đã khôi phục an toàn sơ đồ phòng máy từ bản chụp Versions.',
          }
        );
        return true;
      }
    } catch {
      // Bản chụp không chứa dữ liệu sơ đồ riêng
    }
    return false;
  }

  createSafeVersionBackup(reason = 'Sao lưu thủ công sơ đồ phòng máy'): string {
    const snap = backupManager.createSnapshot({
      moduleId: 'class-management',
      manifest: {
        id: 'class-management',
        name: 'Quản lý lớp học & Sơ đồ phòng máy',
        shortName: 'Quản lý lớp',
        description: 'Bản chụp an toàn cấu hình sơ đồ phòng máy 1–5 ghế.',
        version: SEATING_MODULE_VERSION,
        minCoreVersion: '1.0.0',
        dependencies: [],
        permissions: ['seating.assign', 'campus.manage'],
        entry: 'ClassManagementShell',
        category: 'classroom',
        channels: {
          publishes: ['seat.assigned', 'seat.unassigned', 'attendance.updated'],
          subscribes: ['gradebook.roster_updated', 'classroom.active_changed'],
        },
      },
      reason,
      stateData: JSON.parse(this.exportSnapshotJson()),
    });
    this.commit((p) => p, {
      ok: true,
      message: `Đã tạo bản sao lưu Versions (${snap.snapshotId}) cho Sơ đồ phòng máy.`,
    });
    return snap.snapshotId;
  }

  private resolveTargetMachineIds(explicitIds?: string[]): string[] {
    if (explicitIds && explicitIds.length > 0) return explicitIds;
    const contextMachines = this.getContextMachines();
    if (
      this.state.toolbar.applyScope === 'selected' &&
      this.state.selectedMachineIds.length > 0
    ) {
      return this.state.selectedMachineIds;
    }
    return contextMachines.map((m) => m.machineId);
  }

  private pushMessageToClient(machineId: string, text: string): void {
    const list = this.clientMessagesByMachine.get(machineId) ?? [];
    const next: ClientServerMessageItem = {
      id: makeId('msg'),
      from: 'Máy chủ (Sơ đồ phòng máy)',
      text,
      sentAt: new Date().toISOString(),
    };
    this.clientMessagesByMachine.set(machineId, [next, ...list].slice(0, 8));

    // Đồng bộ tên máy & lớp sang clientAgentManager một cách bất biến
    const machine = this.state.machines.find((m) => m.machineId === machineId);
    const client = machine
      ? matchClientNodeForMachine(machine.machineCode, machineId)
      : undefined;
    if (client) {
      clientAgentManager.syncSessionDisplay(client.config.clientId, {
        className: this.state.context.className,
      });
    }
  }

  private syncSeatToCoreAndClassManagement(
    record: SeatingSlotRecord,
    machine: SeatingMachineNode,
    student: SeatingStudentRef
  ): void {
    // 1. Đồng bộ vào classManagementStore.tables.seat_assignments
    classManagementStore.setState((prev) => {
      const filtered = prev.tables.seat_assignments.filter(
        (s) =>
          !(s.classId === record.classId && s.studentId === record.studentId) &&
          !(
            s.classId === record.classId &&
            s.machineId === record.machineId &&
            s.seatIndex === record.seatIndex
          )
      );
      return {
        ...prev,
        tables: {
          ...prev.tables,
          seat_assignments: [
            ...filtered,
            {
              id: record.id,
              campusId: record.campusId,
              classId: record.classId,
              machineId: record.machineId,
              seatIndex: record.seatIndex,
              studentId: record.studentId,
              mode: record.source === 'self-select' ? 'student_self' : 'teacher_drag',
              updatedAt: record.updatedAt,
            },
          ],
        },
      };
    });

    // 2. Đồng bộ vào SqliteStorage `seat_assignments`
    const coreMachines = sqliteStorage.getAll('machines');
    const coreMachine = coreMachines.find(
      (cm) => cm.id === machine.machineId || cm.code === machine.machineCode
    );
    const coreMachineId = coreMachine?.id ?? machine.machineId;
    const currentCoreSeats = sqliteStorage.getAll('seat_assignments');
    const cleanedCore = currentCoreSeats.filter(
      (s) =>
        !(s.classId === record.classId && s.studentId === student.studentId) &&
        !(
          s.classId === record.classId &&
          s.machineId === coreMachineId &&
          s.seatNumber === record.seatIndex
        )
    );
    sqliteStorage.replaceTable('seat_assignments', [
      {
        id: record.id,
        campusId: record.campusId,
        classId: record.classId,
        machineId: coreMachineId,
        seatNumber: record.seatIndex,
        studentId: student.studentId,
        assignedBy: record.source === 'self-select' ? 'student' : 'teacher',
        updatedAt: record.updatedAt,
      },
      ...cleanedCore,
    ]);
  }
}

export const seatingSyncService = new SeatingSyncService();

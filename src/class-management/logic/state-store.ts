import { eventBus } from '../../core/event-bus/EventBus';
import {
  ClassManagementState,
  CleanupConfirmMode,
  DEFAULT_LOCK_MESSAGE,
  ModuleEventLogRecord,
  QuickControlAuditRecord,
  SubModuleId,
} from './contracts';
import {
  createCleanEmptyTables,
  createInitialMachineStates,
} from './mock-db';

type StoreListener = () => void;

/**
 * Kho lưu trữ trạng thái chung thuần TypeScript cho module `class-management`.
 * - Không chứa mã giao diện (React/JSX/CSS).
 * - Lưu trạng thái chi tiết từng máy (`machineStates[machineId]`) và nhật ký thao tác.
 */
class ClassManagementStateStore {
  private state: ClassManagementState;
  private listeners = new Set<StoreListener>();

  constructor() {
    const tables = createCleanEmptyTables();
    const defaultCampusId = tables.campuses[0]?.id ?? 'campus_default';
    const defaultClassId =
      tables.classes.find((c) => c.campusId === defaultCampusId)?.id ?? '';
    const isolatedMachineIds = tables.machines
      .filter((m) => m.campusId === defaultCampusId)
      .map((m) => m.id);

    this.state = {
      activeSubModule: 'class-monitor',
      context: {
        campusId: defaultCampusId,
        classId: defaultClassId,
        isolatedMachineIds,
      },
      selectedMachineIds: [],
      previewMachineId: tables.machines[0]?.id ?? '',
      defaultLockMessage: DEFAULT_LOCK_MESSAGE,
      cleanupConfirmMode: 'ask',
      machineStates: createInitialMachineStates(tables.machines),
      quickControlAuditLogs: [],
      autoRefreshSnapshots: true,
      refreshIntervalSec: 5,
      broadcast: {
        status: 'idle',
        sourceType: 'teacher',
        targetMachineIds: [],
        cleanupMode: 'ask',
        fullscreenLock: true,
        fps: 24,
      },
      phoneCall: {
        status: 'idle',
        targetMachineIds: [],
        initiatedBy: 'teacher',
      },
      tables,
    };
  }

  getState(): ClassManagementState {
    return this.state;
  }

  subscribe(listener: StoreListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setState(updater: (prev: ClassManagementState) => ClassManagementState): void {
    this.state = updater(this.state);
    this.listeners.forEach((listener) => listener());
  }

  setActiveSubModule(subModule: SubModuleId): void {
    this.setState((prev) => ({
      ...prev,
      activeSubModule: subModule,
    }));
  }

  setPreviewMachineId(machineId: string): void {
    this.setState((prev) => ({
      ...prev,
      previewMachineId: machineId,
    }));
  }

  setCleanupConfirmMode(mode: CleanupConfirmMode): void {
    this.setState((prev) => ({
      ...prev,
      cleanupConfirmMode: mode,
    }));
  }

  /**
   * Lấy danh sách máy thuộc phân hiệu đang chọn (có xét cô lập theo phân hiệu).
   */
  getContextMachines() {
    const { context, tables } = this.state;
    const campus = tables.campuses.find((c) => c.id === context.campusId);
    if (!campus?.isolated) {
      return tables.machines;
    }
    return tables.machines.filter((m) => m.campusId === context.campusId);
  }

  /**
   * Quy tắc phạm vi thống nhất:
   * - Nếu có ID chỉ định -> dùng danh sách chỉ định.
   * - Nếu giáo viên đã chọn >= 1 máy trên lưới/sơ đồ -> áp dụng cho các máy đang chọn.
   * - Nếu chưa chọn máy nào -> áp dụng cho toàn bộ máy đang hiển thị / trực tuyến trong ngữ cảnh.
   */
  resolveTargetMachineIds(
    explicitIds?: string[],
    scopeOverride?: 'context_selected' | 'all_online' | 'all_context'
  ): string[] {
    if (explicitIds && explicitIds.length > 0) {
      return explicitIds;
    }

    const contextMachines = this.getContextMachines();
    if (scopeOverride === 'all_online') {
      return contextMachines
        .filter((m) => m.powerStatus === 'online')
        .map((m) => m.id);
    }
    if (scopeOverride === 'all_context') {
      return contextMachines.map((m) => m.id);
    }

    if (this.state.selectedMachineIds.length > 0) {
      return this.state.selectedMachineIds;
    }
    // Mặc định khi chưa chọn máy: áp dụng cho toàn bộ máy đang hiển thị trong ngữ cảnh
    return contextMachines.map((m) => m.id);
  }

  appendQuickControlAudit(record: QuickControlAuditRecord): void {
    this.setState((prev) => ({
      ...prev,
      quickControlAuditLogs: [record, ...prev.quickControlAuditLogs].slice(0, 50),
    }));
  }

  /**
   * Ghi nhật ký sự kiện nội bộ (`module_events_log`) và đồng bộ ra `EventBus` trung tâm.
   */
  emitModuleEvent(params: {
    sourceSubModule: SubModuleId | 'quick-controls';
    eventName: string;
    targetMachineIds: string[];
    payloadSummary: string;
    payload?: Record<string, unknown>;
  }): void {
    const record: ModuleEventLogRecord = {
      eventId: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sourceSubModule: params.sourceSubModule,
      eventName: params.eventName,
      targetMachineIds: params.targetMachineIds,
      payloadSummary: params.payloadSummary,
      timestamp: new Date().toISOString(),
    };

    this.setState((prev) => ({
      ...prev,
      tables: {
        ...prev.tables,
        module_events_log: [record, ...prev.tables.module_events_log].slice(
          0,
          50
        ),
      },
    }));

    // Chuyển tiếp sang EventBus lõi để các module khác (VD: ClientAgent, Sổ điểm) lắng nghe
    eventBus.emit({
      fromModule: `class-management:${params.sourceSubModule}`,
      channel: 'event',
      eventOrCommand: params.eventName,
      targetMachineIds:
        params.targetMachineIds.length > 0 ? params.targetMachineIds : ['*'],
      payload: {
        summary: params.payloadSummary,
        ...(params.payload ?? {}),
      },
    });
  }
}

export const classManagementStore = new ClassManagementStateStore();

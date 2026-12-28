import { useEffect, useMemo, useSyncExternalStore } from 'react';
import {
  CleanupConfirmMode,
  QuickControlAction,
  QuickControlStatusMap,
  SubModuleId,
} from './contracts';
import {
  QuickControlOptions,
  quickControlsService,
} from './quick-controls.service';
import { classManagementStore } from './state-store';
import { classMonitorController } from './class-monitor/class-monitor.service';
import {
  AdaptiveRemoteCapturePlan,
  isPlaceholderCampusId,
  RemoteTuningMode,
} from '../../network-connector/lan-bridge/protocol';
import {
  CaptureIntervalMode,
  MonitorCommandPayload,
  MonitorCommandType,
  MonitorGridFilter,
  MonitorGridSettings,
  MonitorImageQuality,
  MonitorInspectorTab,
  MonitorPresetId,
  MonitorSortMode,
  RemoteInputEventPayload,
  RemoteQualityPreset,
} from './class-monitor/types';
import { campusClassService } from './sub-modules/campus-class/campusClass.service';
import { classMonitorService } from './sub-modules/class-monitor/classMonitor.service';
import { phoneCallService } from './sub-modules/phone-call/phoneCall.service';
import { screenBroadcastService } from './sub-modules/screen-broadcast/screenBroadcast.service';
import { seatingMapService } from './sub-modules/seating-map/seatingMap.service';
import { seatingSyncService } from './seating-map/seating-sync.service';
import {
  AttendanceStatus,
  ClientSelfSelectConfirmPacket,
  SeatAssignSource,
  SeatIndex,
  SeatingToolbarSettings,
} from './seating-map/types';

const subscribe = (cb: () => void) => classManagementStore.subscribe(cb);
const getSnapshot = () => classManagementStore.getState();

const subscribeMonitor = (cb: () => void) => classMonitorController.subscribe(cb);
const getMonitorSnapshot = () => classMonitorController.getState();

/**
 * Cầu nối chuẩn (UI Bridge / Adapter) giữa `class-management/logic/` và `class-management/ui/`.
 * Toàn bộ các View/Modal trong `ui/` chỉ đọc trạng thái và gửi lệnh thông qua hook này.
 */
export function useClassManagementBridge() {
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const activeCampus = useMemo(
    () =>
      state.tables.campuses.find((c) => c.id === state.context.campusId) ??
      state.tables.campuses[0],
    [state.tables.campuses, state.context.campusId]
  );

  const contextClasses = useMemo(
    () =>
      state.tables.classes.filter(
        (cl) => !activeCampus?.isolated || cl.campusId === activeCampus.id
      ),
    [state.tables.classes, activeCampus]
  );

  const activeClass = useMemo(
    () =>
      state.tables.classes.find((c) => c.id === state.context.classId) ??
      contextClasses[0],
    [state.tables.classes, state.context.classId, contextClasses]
  );

  const contextMachines = useMemo(
    () =>
      state.tables.machines.filter(
        (m) => !activeCampus?.isolated || m.campusId === activeCampus.id
      ),
    [state.tables.machines, activeCampus]
  );

  const contextStudents = useMemo(
    () =>
      state.tables.students.filter((st) => st.classId === activeClass?.id),
    [state.tables.students, activeClass]
  );

  const contextSeats = useMemo(
    () =>
      state.tables.seat_assignments.filter(
        (s) => s.classId === activeClass?.id
      ),
    [state.tables.seat_assignments, activeClass]
  );

  const targetMachineIds = useMemo(
    () =>
      state.selectedMachineIds.length > 0
        ? state.selectedMachineIds
        : contextMachines.map((m) => m.id),
    [state.selectedMachineIds, contextMachines]
  );

  const targetMachines = useMemo(
    () => contextMachines.filter((m) => targetMachineIds.includes(m.id)),
    [contextMachines, targetMachineIds]
  );

  const previewMachine = useMemo(
    () =>
      contextMachines.find((m) => m.id === state.previewMachineId) ??
      contextMachines[0],
    [contextMachines, state.previewMachineId]
  );

  const previewMachineState = previewMachine
    ? state.machineStates[previewMachine.id]
    : undefined;

  const quickSummary: QuickControlStatusMap = useMemo(
    () => ({
      screenLockedCount: contextMachines.filter(
        (m) => state.machineStates[m.id]?.screenLocked
      ).length,
      blackScreenCount: contextMachines.filter(
        (m) => state.machineStates[m.id]?.blackScreen
      ).length,
      inputLockedCount: contextMachines.filter(
        (m) => state.machineStates[m.id]?.inputLocked
      ).length,
      internetBlockedCount: contextMachines.filter(
        (m) => state.machineStates[m.id]?.internetBlocked
      ).length,
      mutedCount: contextMachines.filter(
        (m) => state.machineStates[m.id]?.muted
      ).length,
      errorMachineCount: contextMachines.filter(
        (m) =>
          m.powerStatus === 'offline' ||
          Boolean(state.machineStates[m.id]?.simulatedAgentError)
      ).length,
      lastRefreshedAt: contextMachines[0]?.thumbnailUpdatedAt,
    }),
    [contextMachines, state.machineStates]
  );

  const actions = useMemo(
    () => ({
      setActiveSubModule: (sub: SubModuleId) =>
        classManagementStore.setActiveSubModule(sub),
      setPreviewMachineId: (machineId: string) =>
        classManagementStore.setPreviewMachineId(machineId),
      setCleanupConfirmMode: (mode: CleanupConfirmMode) =>
        classManagementStore.setCleanupConfirmMode(mode),
      runQuickControl: (
        action: QuickControlAction,
        targetIds?: string[],
        options?: QuickControlOptions
      ) => quickControlsService.execute(action, targetIds, options),
      updateLockMessage: (message: string, applyToLocked = true) =>
        quickControlsService.updateLockMessage(message, applyToLocked),
      campusClass: campusClassService,
      seatingMap: seatingMapService,
      classMonitor: classMonitorService,
      screenBroadcast: screenBroadcastService,
      phoneCall: phoneCallService,
    }),
    []
  );

  return {
    state,
    activeCampus,
    contextClasses,
    activeClass,
    contextMachines,
    contextStudents,
    contextSeats,
    targetMachineIds,
    targetMachines,
    previewMachine,
    previewMachineState,
    quickSummary,
    actions,
  };
}

/**
 * Cầu nối chuyên biệt cho `ClassMonitorView` (tách biệt logic/ui).
 * Tự động kích hoạt chu kỳ cập nhật ~1 giây và đồng bộ phạm vi chọn với `QuickControlsBar`.
 */
export function useClassMonitorBridge() {
  const monitorState = useSyncExternalStore(
    subscribeMonitor,
    getMonitorSnapshot,
    getMonitorSnapshot
  );

  useEffect(() => {
    classMonitorController.startRealtimeTick();
    return () => {
      classMonitorController.stopRealtimeTick();
    };
  }, []);

  const hasRealLanClients = useMemo(
    () => monitorState.machines.some((m) => !m.isSimulatedMock),
    [monitorState.machines]
  );

  const contextMachines = useMemo(() => {
    const byClient = new Map<string, (typeof monitorState.machines)[number]>();
    for (const m of monitorState.machines) {
      if (m.hiddenFromGrid) continue;
      if (hasRealLanClients && m.isSimulatedMock) continue;
      const campusMatch =
        m.campusId === monitorState.context.campusId ||
        isPlaceholderCampusId(m.campusId, monitorState.context.campusId);
      if (!campusMatch) continue;
      const key = (m.realtime.clientId || m.topology.machineId)
        .trim()
        .toLowerCase();
      const prev = byClient.get(key);
      if (!prev) {
        byClient.set(key, m);
      } else {
        const preferM =
          (m.realtime.isOnline && !prev.realtime.isOnline) ||
          (!isPlaceholderCampusId(m.campusId, monitorState.context.campusId) &&
            isPlaceholderCampusId(prev.campusId, monitorState.context.campusId));
        if (preferM) byClient.set(key, m);
      }
    }
    return Array.from(byClient.values());
  }, [monitorState.machines, monitorState.context.campusId, hasRealLanClients]);

  const hiddenCount = useMemo(
    () =>
      monitorState.machines.filter(
        (m) =>
          (m.campusId === monitorState.context.campusId ||
            isPlaceholderCampusId(m.campusId, monitorState.context.campusId)) &&
          m.hiddenFromGrid &&
          (!hasRealLanClients || !m.isSimulatedMock)
      ).length,
    [monitorState.machines, monitorState.context.campusId, hasRealLanClients]
  );

  const filteredMachines = useMemo(() => {
    const q = monitorState.searchQuery.trim().toLowerCase();
    const list = contextMachines.filter((node) => {
      if (monitorState.filterMode === 'offline') {
        if (node.realtime.isOnline) return false;
      } else if (monitorState.filterMode === 'online') {
        if (!node.realtime.isOnline) return false;
      } else if (
        monitorState.filterMode === 'help_pending' ||
        monitorState.filterMode === 'locked'
      ) {
        if (!node.realtime.isOnline) return false;
      }
      if (
        monitorState.filterMode === 'help_pending' &&
        !(
          node.realtime.helpRequest.hasHelp &&
          node.realtime.helpRequest.helpStatus === 'pending'
        )
      ) {
        return false;
      }
      if (
        monitorState.filterMode === 'locked' &&
        !(
          node.realtime.activeLocks.screenLocked ||
          node.realtime.activeLocks.screenCurtained ||
          node.realtime.activeLocks.inputLocked
        )
      ) {
        return false;
      }
      if (!q) return true;
      const seatNames = node.topology.seats
        .map((s) => s.student?.studentName ?? '')
        .join(' ')
        .toLowerCase();
      return (
        node.topology.machineName.toLowerCase().includes(q) ||
        node.topology.ipAddress.toLowerCase().includes(q) ||
        seatNames.includes(q)
      );
    });

    const sorted = [...list].sort((a, b) => {
      if (monitorState.sortMode === 'help') {
        const aHelp =
          a.realtime.helpRequest.hasHelp && a.realtime.helpRequest.helpStatus === 'pending'
            ? 1
            : 0;
        const bHelp =
          b.realtime.helpRequest.hasHelp && b.realtime.helpRequest.helpStatus === 'pending'
            ? 1
            : 0;
        if (bHelp !== aHelp) return bHelp - aHelp;
      } else if (monitorState.sortMode === 'status') {
        const rank = (m: typeof a) => {
          if (!m.realtime.isOnline) return 3;
          if (
            m.realtime.helpRequest.hasHelp &&
            m.realtime.helpRequest.helpStatus === 'pending'
          )
            return 0;
          if (
            m.realtime.activeLocks.screenLocked ||
            m.realtime.activeLocks.screenCurtained ||
            m.realtime.activeLocks.inputLocked ||
            m.realtime.activeLocks.internetBlocked
          )
            return 1;
          return 2;
        };
        const diff = rank(a) - rank(b);
        if (diff !== 0) return diff;
      }
      return a.topology.machineName.localeCompare(b.topology.machineName, 'vi', {
        numeric: true,
      });
    });

    return sorted;
  }, [contextMachines, monitorState.filterMode, monitorState.searchQuery, monitorState.sortMode]);

  const counts = useMemo(() => {
    const online = contextMachines.filter((m) => m.realtime.isOnline).length;
    const offline = contextMachines.length - online;
    const helpPending = contextMachines.filter(
      (m) =>
        m.realtime.isOnline &&
        m.realtime.helpRequest.hasHelp &&
        m.realtime.helpRequest.helpStatus === 'pending'
    ).length;
    const locked = contextMachines.filter(
      (m) =>
        m.realtime.isOnline &&
        (m.realtime.activeLocks.screenLocked ||
          m.realtime.activeLocks.screenCurtained ||
          m.realtime.activeLocks.inputLocked)
    ).length;
    return {
      total: contextMachines.length,
      online,
      offline,
      helpPending,
      locked,
    };
  }, [contextMachines]);

  const pendingHelpMachines = useMemo(
    () =>
      contextMachines.filter(
        (m) =>
          m.realtime.helpRequest.hasHelp &&
          m.realtime.helpRequest.helpStatus === 'pending'
      ),
    [contextMachines]
  );

  const inspectedMachine = useMemo(
    () =>
      monitorState.machines.find(
        (m) => m.topology.machineId === monitorState.inspectedMachineId
      ) ?? null,
    [monitorState.machines, monitorState.inspectedMachineId]
  );

  const remoteViewerMachine = useMemo(
    () =>
      monitorState.remoteViewer.machineId
        ? monitorState.machines.find(
            (m) =>
              m.topology.machineId === monitorState.remoteViewer.machineId ||
              m.realtime.clientId === monitorState.remoteViewer.machineId
          ) ?? null
        : null,
    [monitorState.machines, monitorState.remoteViewer.machineId]
  );

  const syncSelectionToQuickControls = (ids: string[]) => {
    classManagementStore.setState((prev) => ({
      ...prev,
      selectedMachineIds: ids,
    }));
  };

  const actions = useMemo(
    () => ({
      toggleMachineSelection: (machineId: string) => {
        classMonitorController.toggleMachineSelection(machineId);
        syncSelectionToQuickControls(
          classMonitorController.getState().selectedMachineIds
        );
      },
      selectMachines: (ids: string[], mode: 'replace' | 'add' | 'toggle' = 'replace') => {
        classMonitorController.selectMachines(ids, mode);
        syncSelectionToQuickControls(
          classMonitorController.getState().selectedMachineIds
        );
      },
      selectAllVisible: () => {
        classMonitorController.selectAllVisible();
        syncSelectionToQuickControls(
          classMonitorController.getState().selectedMachineIds
        );
      },
      clearSelection: () => {
        classMonitorController.clearSelection();
        syncSelectionToQuickControls([]);
      },
      setApplyToAllWhenEmpty: (val: boolean) =>
        classMonitorController.setApplyToAllWhenEmpty(val),
      setAutoTickEnabled: (enabled: boolean) =>
        classMonitorController.setAutoTickEnabled(enabled),
      tickNow: () => classMonitorController.tickRealtimeStatus(true),
      setFilterMode: (mode: MonitorGridFilter) =>
        classMonitorController.setFilterMode(mode),
      setSortMode: (mode: MonitorSortMode) =>
        classMonitorController.setSortMode(mode),
      setImageQuality: (quality: MonitorImageQuality) =>
        classMonitorController.setImageQuality(quality),
      setCaptureIntervalMode: (
        mode: CaptureIntervalMode,
        explicitTargetIds?: string[]
      ) => classMonitorController.setCaptureIntervalMode(mode, explicitTargetIds),
      startHoverPreview: (machineId: string) =>
        classMonitorController.startHoverPreview(machineId),
      stopHoverPreview: (machineId?: string) =>
        classMonitorController.stopHoverPreview(machineId),
      setTileZoomPct: (pct: number) =>
        classMonitorController.setTileZoomPct(pct),
      updateGridSettings: (patch: Partial<MonitorGridSettings>) =>
        classMonitorController.updateGridSettings(patch),
      openRemoteViewer: (
        machineId: string,
        opts?: {
          initialMode?: 'view_only' | 'control';
          qualityPreset?: RemoteQualityPreset;
        }
      ) => classMonitorController.openRemoteViewer(machineId, opts),
      setRemoteQualityPreset: (preset: RemoteQualityPreset) =>
        classMonitorController.setRemoteQualityPreset(preset),
      setRemoteTuningMode: (mode: RemoteTuningMode) =>
        classMonitorController.setRemoteTuningMode(mode),
      applyAdaptiveRemoteCapturePlan: (
        plan: AdaptiveRemoteCapturePlan,
        opts?: { force?: boolean }
      ) => classMonitorController.applyAdaptiveRemoteCapturePlan(plan, opts),
      setRemoteViewerMode: (mode: 'view_only' | 'control') =>
        classMonitorController.setRemoteViewerMode(mode),
      setRemoteImeDisabled: (machineId: string, disabled: boolean, reason?: string) =>
        classMonitorController.setRemoteImeDisabled(machineId, disabled, reason),
      closeRemoteViewer: () => classMonitorController.closeRemoteViewer(),
      sendRemoteInput: (
        machineId: string,
        event: Omit<RemoteInputEventPayload, 'sentAt'>
      ) => classMonitorController.sendRemoteInput(machineId, event),
      undoLastCommand: () => classMonitorController.undoLastCommand(),
      undoCommandOutcome: (commandId: string) =>
        classMonitorController.undoCommandOutcome(commandId),
      applyPreset: (presetId: MonitorPresetId, explicitTargetIds?: string[]) =>
        classMonitorController.applyPreset(presetId, explicitTargetIds),
      dismissToast: () => classMonitorController.dismissToast(),
      retryLastFailedCommand: (machineId: string) =>
        classMonitorController.retryLastFailedCommand(machineId),
      setSearchQuery: (q: string) => classMonitorController.setSearchQuery(q),
      resolveHelp: (machineId: string) =>
        classMonitorController.resolveHelpRequest(machineId),
      simulateHelpRequest: (machineId: string, message?: string) =>
        classMonitorController.handleIncomingHelpRequest({
          machineId,
          helpMessage: message,
        }),
      simulateToggleOffline: (machineId: string) =>
        classMonitorController.simulateToggleOffline(machineId),
      simulateToggleAgentError: (machineId: string) =>
        classMonitorController.simulateToggleAgentError(machineId),
      simulateConnectionMedium: (
        machineId: string,
        medium: 'LAN' | 'Wi-Fi' | 'Routed'
      ) => classMonitorController.simulateConnectionMedium(machineId, medium),
      simulateStudentSelfSelectSeat: (
        machineId: string,
        seatIndex: 1 | 2 | 3 | 4 | 5,
        studentId: string
      ) =>
        classMonitorController.simulateStudentSelfSelectSeat(
          machineId,
          seatIndex,
          studentId
        ),
      dispatchCommand: (
        commandType: MonitorCommandType,
        explicitTargetIds?: string[],
        payload?: MonitorCommandPayload
      ) =>
        classMonitorController.dispatchMonitorCommand(
          commandType,
          explicitTargetIds,
          payload
        ),
      dispatchMonitorCommand: (
        commandType: MonitorCommandType,
        explicitTargetIds?: string[],
        payload?: MonitorCommandPayload
      ) =>
        classMonitorController.dispatchMonitorCommand(
          commandType,
          explicitTargetIds,
          payload
        ),
      openInspector: (
        machineId: string | null,
        tab: MonitorInspectorTab = 'remote'
      ) => classMonitorController.openInspector(machineId, tab),
      setInspectorTab: (tab: MonitorInspectorTab) =>
        classMonitorController.setInspectorTab(tab),
      syncGradebookRoster: () =>
        classMonitorController.syncFromGradebookContext(),
      previewOnStudentAgent: (machineId: string) =>
        classManagementStore.setPreviewMachineId(machineId),
    }),
    []
  );

  return {
    state: monitorState,
    hasRealLanClients,
    contextMachines,
    filteredMachines,
    pendingHelpMachines,
    hiddenCount,
    counts,
    inspectedMachine,
    remoteViewerMachine,
    actions,
  };
}

const subscribeSeating = (cb: () => void) => seatingSyncService.subscribe(cb);
const getSeatingSnapshot = () => seatingSyncService.getState();

/**
 * Cầu nối chuyên biệt cho Module Sơ đồ phòng máy (`seating-map` / `seating-sync`).
 * Giao tiếp hoàn toàn tách lớp với `ui/`: cung cấp dữ liệu lớp từ `gradebook-tt27`,
 * lưới máy 1–5 ghế, bộ lọc hiển thị và gói hiển thị 6 mục cho Máy con.
 */
export function useSeatingMapBridge() {
  const seatingState = useSyncExternalStore(
    subscribeSeating,
    getSeatingSnapshot,
    getSeatingSnapshot
  );

  const contextMachines = useMemo(
    () =>
      seatingState.machines.filter(
        (m) => m.campusId === seatingState.context.campusId
      ),
    [seatingState.machines, seatingState.context.campusId]
  );

  const classSeats = useMemo(
    () =>
      seatingState.seatMap.filter(
        (s) =>
          s.campusId === seatingState.context.campusId &&
          s.classId === seatingState.context.classId
      ),
    [
      seatingState.seatMap,
      seatingState.context.campusId,
      seatingState.context.classId,
    ]
  );

  const assignedStudentIds = useMemo(
    () => new Set(classSeats.map((s) => s.studentId)),
    [classSeats]
  );

  const unassignedStudents = useMemo(
    () =>
      seatingState.students.filter(
        (st) => !assignedStudentIds.has(st.studentId)
      ),
    [seatingState.students, assignedStudentIds]
  );

  const assignedStudents = useMemo(
    () =>
      seatingState.students.filter((st) => assignedStudentIds.has(st.studentId)),
    [seatingState.students, assignedStudentIds]
  );

  const visibleMachines = useMemo(() => {
    const { filterOnline, filterNonContest, sortBy, orientation } =
      seatingState.toolbar;

    const filtered = contextMachines.filter((m) => {
      if (m.connectionStatus !== 'connected') {
        return false;
      }
      if (filterNonContest === 'contest_only' && m.excludeFromContest) {
        return false;
      }
      if (filterNonContest === 'non_contest_only' && !m.excludeFromContest) {
        return false;
      }
      return true;
    });

    const sorted = [...filtered].sort((a, b) => {
      if (sortBy === 'online_first') {
        const diff =
          (b.connectionStatus === 'connected' ? 1 : 0) -
          (a.connectionStatus === 'connected' ? 1 : 0);
        if (diff !== 0) return diff;
      }
      if (sortBy === 'seat_count') {
        if (b.seatCount !== a.seatCount) return b.seatCount - a.seatCount;
      }
      if (a.row !== b.row) return a.row - b.row;
      if (a.col !== b.col) return a.col - b.col;
      return a.machineAccountName.localeCompare(b.machineAccountName, 'vi');
    });

    return orientation === 'top_down' ? [...sorted].reverse() : sorted;
  }, [contextMachines, seatingState.toolbar]);

  const previewClientPackage = useMemo(
    () =>
      seatingSyncService.getClientDisplayPackage(
        seatingState.previewMachineId
      ) ??
      (contextMachines[0]
        ? seatingSyncService.getClientDisplayPackage(contextMachines[0].machineId)
        : null),
    [seatingState.previewMachineId, seatingState.lastSyncedAt, contextMachines]
  );

  const actions = useMemo(
    () => ({
      syncFromGradebook: () => seatingSyncService.syncContextFromGradebook(),
      setPreviewMachine: (machineId: string) =>
        seatingSyncService.setPreviewMachine(machineId),
      toggleMachineSelection: (machineId: string) =>
        seatingSyncService.toggleMachineSelection(machineId),
      selectAllMachines: () => seatingSyncService.selectAllContextMachines(),
      clearSelection: () => seatingSyncService.clearSelection(),
      renameMachine: (machineId: string, nextName: string) =>
        seatingSyncService.renameMachine(machineId, nextName),
      setSeatCount: (machineId: string, seatCount: number) =>
        seatingSyncService.setSeatCount(machineId, seatCount),
      assignStudentToSeat: (params: {
        machineId: string;
        seatIndex: SeatIndex;
        studentId: string;
        source: SeatAssignSource;
      }) => seatingSyncService.assignStudentToSeat(params),
      unassignSeat: (machineId: string, seatIndex: SeatIndex) =>
        seatingSyncService.unassignSeat(machineId, seatIndex),
      toggleSelfSelectionMode: (enable?: boolean) =>
        seatingSyncService.toggleSelfSelectionMode(enable),
      confirmClientSelfSelection: (packet: ClientSelfSelectConfirmPacket) =>
        seatingSyncService.confirmClientSelfSelection(packet),
      assignRandomSeats: (includeAlreadyAssigned = false) =>
        seatingSyncService.assignRandomSeats(includeAlreadyAssigned),
      clearAllClassSeats: () => seatingSyncService.clearAllClassSeats(),
      saveLayoutForNextSessions: () =>
        seatingSyncService.saveLayoutForNextSessions(),
      updateToolbar: (patch: Partial<SeatingToolbarSettings>) =>
        seatingSyncService.updateToolbar(patch),
      autoArrangeLayout: () => seatingSyncService.autoArrangeLayout(),
      swapMachinePositions: (srcId: string, dstId: string) =>
        seatingSyncService.swapMachinePositions(srcId, dstId),
      toggleExcludeNonContest: (machineId: string) =>
        seatingSyncService.toggleExcludeNonContest(machineId),
      identifyMachines: (explicitIds?: string[]) =>
        seatingSyncService.identifyMachines(explicitIds),
      runAttendanceCheck: () => seatingSyncService.runAttendanceCheck(),
      setStudentAttendance: (studentId: string, status: AttendanceStatus) =>
        seatingSyncService.setStudentAttendance(studentId, status),
      sendServerNotice: (text: string, explicitIds?: string[]) =>
        seatingSyncService.sendServerNoticeToMachines(text, explicitIds),
      toggleMachineConnection: (machineId: string) =>
        seatingSyncService.toggleMachineConnectionSimulation(machineId),
      createSafeVersionBackup: (reason?: string) =>
        seatingSyncService.createSafeVersionBackup(reason),
      runQuickControl: (action: QuickControlAction, targetIds?: string[]) =>
        quickControlsService.execute(action, targetIds),
    }),
    []
  );

  return {
    state: seatingState,
    contextMachines,
    visibleMachines,
    classSeats,
    unassignedStudents,
    assignedStudents,
    previewClientPackage,
    actions,
  };
}

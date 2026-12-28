import { useMemo, useSyncExternalStore } from 'react';
import { seatingMapManifest } from '../manifest';
import { seatingMapModuleStore } from './seatingStore';
import {
  ActiveRosterStudent,
  AttendanceMark,
  ClientConfirmSeatPacket,
  PendingSelfSelectClaim,
  SeatNumber,
  SeatSourceMode,
  SeatingAssignmentRecord,
  SeatingMachineRecord,
  SeatingToolbarState,
  StudentDuplicateWarning,
} from '../state/types';

export interface PendingDuplicateConflict {
  studentId: string;
  machineIds: string[];
  machineNames: string[];
  slots: Array<{
    machineId: string;
    machineName: string;
    seatIndex: SeatNumber;
    isPending: boolean;
  }>;
}

export interface SeatSlotItem {
  seatIndex: SeatNumber;
  assignment?: SeatingAssignmentRecord;
  student?: ActiveRosterStudent;
  pendingClaim?: PendingSelfSelectClaim;
  pendingStudent?: ActiveRosterStudent;
  hasDuplicateConflict?: boolean;
}

export interface MachineWithSeatSlots {
  machine: SeatingMachineRecord;
  slots: SeatSlotItem[];
  occupiedCount: number;
}

/**
 * Adapter tách lớp UI khỏi lớp logic/state của module `seating-map`.
 */
export function useSeatingMapModule() {
  const state = useSyncExternalStore(
    (cb) => seatingMapModuleStore.subscribe(cb),
    () => seatingMapModuleStore.getState()
  );

  const computed = useMemo(() => {
    const { activeContext, machines, assignments, toolbar } = state;

    const contextMachines = machines.filter(
      (m) => m.campusId === activeContext.campusId
    );
    const classAssignments = assignments.filter(
      (a) =>
        a.campusId === activeContext.campusId &&
        a.classId === activeContext.classId
    );

    const classPendingClaims = (state.pendingClaims ?? []).filter(
      (p) =>
        (!p.campusId || p.campusId === activeContext.campusId) &&
        (!p.classId || p.classId === activeContext.classId)
    );

    const rosterMap = new Map(
      activeContext.roster.map((st) => [st.studentId, st])
    );
    const machineMap = new Map(machines.map((m) => [m.machineId, m]));

    // Phát hiện học sinh đang trùng >= 2 máy trong trạng thái chờ lưu (hoặc trùng giữa đã lưu và chờ lưu)
    const rawSlotsByStudent = new Map<
      string,
      Array<{
        machineId: string;
        machineName: string;
        seatIndex: SeatNumber;
        isPending: boolean;
      }>
    >();
    const pendingKeySet = new Set<string>();
    for (const p of classPendingClaims) {
      pendingKeySet.add(`${p.machineId}__${p.seatIndex}`);
      const m = machineMap.get(p.machineId);
      const list = rawSlotsByStudent.get(p.studentId) ?? [];
      list.push({
        machineId: p.machineId,
        machineName: m?.displayName || m?.machineCode || p.machineId,
        seatIndex: p.seatIndex,
        isPending: true,
      });
      rawSlotsByStudent.set(p.studentId, list);
    }
    for (const a of classAssignments) {
      if (pendingKeySet.has(`${a.machineId}__${a.seatIndex}`)) continue;
      const m = machineMap.get(a.machineId);
      const list = rawSlotsByStudent.get(a.studentId) ?? [];
      list.push({
        machineId: a.machineId,
        machineName: m?.displayName || m?.machineCode || a.machineId,
        seatIndex: a.seatIndex,
        isPending: false,
      });
      rawSlotsByStudent.set(a.studentId, list);
    }

    const pendingDuplicateConflicts: Record<string, PendingDuplicateConflict> = {};
    for (const [studentId, slotList] of rawSlotsByStudent.entries()) {
      const uniqueMachines = Array.from(new Set(slotList.map((s) => s.machineId)));
      if (uniqueMachines.length >= 2) {
        const machineNames = uniqueMachines.map((mid) => {
          const m = machineMap.get(mid);
          return m?.displayName || m?.machineCode || mid;
        });
        pendingDuplicateConflicts[studentId] = {
          studentId,
          machineIds: uniqueMachines,
          machineNames,
          slots: slotList,
        };
      }
    }

    const duplicateWarnings: Record<string, StudentDuplicateWarning> = {};
    const savedWarnings = state.duplicateWarnings ?? {};
    for (const st of activeContext.roster) {
      if (savedWarnings[st.studentId]) {
        duplicateWarnings[st.studentId] = savedWarnings[st.studentId];
      }
    }

    const assignedStudentIds = new Set(classAssignments.map((a) => a.studentId));
    const pendingStudentIds = new Set(
      classPendingClaims
        .map((p) => p.studentId)
        .filter((id) => !assignedStudentIds.has(id))
    );
    const unassignedStudents = activeContext.roster.filter(
      (s) => !assignedStudentIds.has(s.studentId) && !pendingStudentIds.has(s.studentId)
    );
    const assignedStudents = activeContext.roster.filter((s) =>
      assignedStudentIds.has(s.studentId)
    );
    const pendingStudents = activeContext.roster.filter((s) =>
      pendingStudentIds.has(s.studentId)
    );

    const sortMachines = (list: SeatingMachineRecord[]) => {
      const sorted = [...list].sort((a, b) => {
        if (toolbar.sortByOrderNumber) {
          const posA = a.row * 100 + a.col;
          const posB = b.row * 100 + b.col;
          return posA !== posB
            ? posA - posB
            : a.machineCode.localeCompare(b.machineCode, 'vi');
        }
        return a.displayName.localeCompare(b.displayName, 'vi');
      });
      return toolbar.orientation === 'teacher_bottom'
        ? [...sorted].reverse()
        : sorted;
    };

    const orderedMachines = sortMachines(
      contextMachines.filter((m) => {
        if (m.connectionStatus !== 'Đã kết nối với máy chủ') {
          return false;
        }
        if (toolbar.filterExcludeNonContest && m.excludeNonContest) {
          return false;
        }
        return true;
      })
    );

    const orderedOfflineMachines = sortMachines(
      contextMachines.filter((m) => {
        if (m.connectionStatus === 'Đã kết nối với máy chủ') {
          return false;
        }
        if (toolbar.filterExcludeNonContest && m.excludeNonContest) {
          return false;
        }
        return true;
      })
    );

    const buildMachineWithSlots = (
      m: SeatingMachineRecord
    ): MachineWithSeatSlots => {
      const slots: SeatSlotItem[] = [];
      let occupiedCount = 0;
      for (let i = 1; i <= m.seatCount; i++) {
        const seatIndex = i as SeatNumber;
        const assignment = classAssignments.find(
          (a) => a.machineId === m.machineId && a.seatIndex === seatIndex
        );
        const student = assignment
          ? rosterMap.get(assignment.studentId)
          : undefined;
        const pendingClaim = classPendingClaims.find(
          (p) => p.machineId === m.machineId && p.seatIndex === seatIndex
        );
        const pendingStudent = pendingClaim
          ? rosterMap.get(pendingClaim.studentId)
          : undefined;
        const effectiveStudent = pendingStudent ? undefined : student;
        const occupantId = pendingStudent?.studentId ?? effectiveStudent?.studentId;
        const hasDuplicateConflict = Boolean(
          occupantId && pendingDuplicateConflicts[occupantId]
        );
        if (effectiveStudent || pendingStudent) occupiedCount++;
        slots.push({
          seatIndex,
          assignment: pendingStudent ? undefined : assignment,
          student: effectiveStudent,
          pendingClaim,
          pendingStudent,
          hasDuplicateConflict,
        });
      }
      return { machine: m, slots, occupiedCount };
    };

    const machineCards: MachineWithSeatSlots[] =
      orderedMachines.map(buildMachineWithSlots);
    const offlineMachineCards: MachineWithSeatSlots[] =
      orderedOfflineMachines.map(buildMachineWithSlots);

    const unseatedMachines = machineCards
      .filter((mc) => mc.occupiedCount === 0)
      .map((mc) => mc.machine);

    const activeClientPayload = seatingMapModuleStore.getStrictClientPayload(
      state.activeClientMachineId
    );

    const connectedCount = contextMachines.filter(
      (m) => m.connectionStatus === 'Đã kết nối với máy chủ'
    ).length;
    const offlineHiddenCount = Math.max(0, contextMachines.length - connectedCount);

    const totalSeats = contextMachines.reduce((sum, m) => sum + m.seatCount, 0);
    const totalOnlineSeats = orderedMachines.reduce((sum, m) => sum + m.seatCount, 0);
    const totalOfflineSeats = orderedOfflineMachines.reduce(
      (sum, m) => sum + m.seatCount,
      0
    );

    return {
      contextMachines,
      classAssignments,
      classPendingClaims,
      pendingDuplicateConflicts,
      duplicateWarnings,
      unassignedStudents,
      assignedStudents,
      pendingStudents,
      unseatedMachines,
      machineCards,
      offlineMachineCards,
      activeClientPayload,
      connectedCount,
      offlineHiddenCount,
      totalSeats,
      totalOnlineSeats,
      totalOfflineSeats,
    };
  }, [state]);

  const actions = useMemo(
    () => ({
      switchContext: (classId: string) =>
        seatingMapModuleStore.switchContext(classId),
      setActiveClientMachine: (machineId: string) =>
        seatingMapModuleStore.setActiveClientMachine(machineId),
      toggleMachineSelection: (machineId: string) =>
        seatingMapModuleStore.toggleMachineSelection(machineId),
      selectAllMachines: () => seatingMapModuleStore.selectAllMachines(),
      clearMachineSelection: () => seatingMapModuleStore.clearMachineSelection(),
      renameMachine: (machineId: string, newName: string) =>
        seatingMapModuleStore.renameMachine(machineId, newName),
      setSeatCount: (machineId: string, count: number) =>
        seatingMapModuleStore.setSeatCount(machineId, count),
      assignStudentToSeat: (params: {
        machineId: string;
        seatIndex: SeatNumber;
        studentId: string;
        source: SeatSourceMode;
      }) => seatingMapModuleStore.assignStudentToSeat(params),
      unassignSeat: (machineId: string, seatIndex: SeatNumber) =>
        seatingMapModuleStore.unassignSeat(machineId, seatIndex),
      requestStudentSelfSelection: (enable?: boolean) =>
        seatingMapModuleStore.requestStudentSelfSelection(enable),
      confirmClientSelfSelection: (packet: ClientConfirmSeatPacket) =>
        seatingMapModuleStore.confirmClientSelfSelection(packet),
      dismissPendingClaim: (machineId: string, seatIndex: SeatNumber) =>
        seatingMapModuleStore.dismissPendingClaim(machineId, seatIndex),
      dismissDuplicateWarning: (studentId: string) =>
        seatingMapModuleStore.dismissDuplicateWarning(studentId),
      assignRandomSeats: (includeSeated?: boolean) =>
        seatingMapModuleStore.assignRandomSeats(includeSeated),
      clearClassSeats: () => seatingMapModuleStore.clearClassSeats(),
      saveSeatingPositions: () => seatingMapModuleStore.saveSeatingPositions(),
      saveLayoutTemplate: () => seatingMapModuleStore.saveLayoutTemplate(),
      updateToolbar: (patch: Partial<SeatingToolbarState>) =>
        seatingMapModuleStore.updateToolbar(patch),
      autoArrangeLayout: () => seatingMapModuleStore.autoArrangeLayout(),
      swapMachinePositions: (srcId: string, dstId: string) =>
        seatingMapModuleStore.swapMachinePositions(srcId, dstId),
      toggleExcludeNonContest: (machineId: string) =>
        seatingMapModuleStore.toggleExcludeNonContest(machineId),
      identifyMachines: (ids?: string[]) =>
        seatingMapModuleStore.identifyMachines(ids),
      runAttendanceCheck: () => seatingMapModuleStore.runAttendanceCheck(),
      setStudentAttendance: (studentId: string, status: AttendanceMark) =>
        seatingMapModuleStore.setStudentAttendance(studentId, status),
      toggleClientConnection: (machineId: string) =>
        seatingMapModuleStore.toggleClientConnection(machineId),
      setMachinesLockState: (
        machineIds: string[],
        locked: boolean,
        reason?: string
      ) => seatingMapModuleStore.setMachinesLockState(machineIds, locked, reason),
      setCurtainScreen: (curtained: boolean, ids?: string[]) =>
        seatingMapModuleStore.setCurtainScreen(curtained, ids),
      setInputLocked: (locked: boolean, ids?: string[]) =>
        seatingMapModuleStore.setInputLocked(locked, ids),
      setInternetBlocked: (blocked: boolean, ids?: string[]) =>
        seatingMapModuleStore.setInternetBlocked(blocked, ids),
      setMute: (muted: boolean, ids?: string[]) =>
        seatingMapModuleStore.setMute(muted, ids),
      collectFilesFromTargets: (folder?: string, ids?: string[]) =>
        seatingMapModuleStore.collectFilesFromTargets(folder, ids),
      sendNoticeToTargets: (content: string, ids?: string[]) =>
        seatingMapModuleStore.sendNoticeToTargets(content, ids),
      sendFileToTargets: (fileName: string, size?: string, ids?: string[]) =>
        seatingMapModuleStore.sendFileToTargets(fileName, size, ids),
      createVersionsSnapshot: (reason?: string) =>
        seatingMapModuleStore.createVersionsSnapshot(reason),
      addMachine: (input: { code: string; ipAddress?: string; seatCount?: number }) =>
        seatingMapModuleStore.addMachine(input),
      removeMachine: (machineId: string) =>
        seatingMapModuleStore.removeMachine(machineId),
      resetToCleanData: () => seatingMapModuleStore.resetToCleanData(),
    }),
    []
  );

  return {
    manifest: seatingMapManifest,
    state,
    ...computed,
    actions,
  };
}

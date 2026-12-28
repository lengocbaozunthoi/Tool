import { useMemo, useState } from 'react';
import { eventBus } from '../../../../core/event-bus/EventBus';
import { useSqliteData } from '../../../../core/hooks/useCoreStore';
import { sqliteStorage } from '../../../../core/storage-sqlite/SqliteStorage';
import { CampusRow, ModuleManifest, SeatAssignmentRow } from '../../../../core/types';
import { UiModuleAdapter } from '../../../adapters/types';
import manifestJson from '../manifest.json';

export const classroomSeatingManifest = manifestJson as ModuleManifest;

export const seatingDomainService = {
  addCampus(name: string, code: string, address: string, machinePrefix: string): CampusRow {
    const campus: CampusRow = {
      id: `campus_${Date.now().toString(36)}`,
      name,
      code: code.toUpperCase(),
      address,
      machinePrefix: machinePrefix.toUpperCase(),
      isolated: true,
      createdAt: new Date().toISOString(),
    };
    sqliteStorage.insert('campuses', campus);
    eventBus.emit({
      fromModule: 'classroom-seating',
      channel: 'event',
      eventOrCommand: 'CAMPUS_CHANGED',
      payload: { action: 'create', campus },
    });
    return campus;
  },

  toggleCampusIsolation(campusId: string, isolated: boolean): void {
    sqliteStorage.update('campuses', campusId, { isolated });
    eventBus.emit({
      fromModule: 'classroom-seating',
      channel: 'event',
      eventOrCommand: 'CAMPUS_CHANGED',
      payload: { action: 'toggle_isolation', campusId, isolated },
    });
  },

  removeCampus(campusId: string): void {
    sqliteStorage.remove('campuses', campusId);
    eventBus.emit({
      fromModule: 'classroom-seating',
      channel: 'event',
      eventOrCommand: 'CAMPUS_CHANGED',
      payload: { action: 'delete', campusId },
    });
  },

  setActiveClass(classId: string): void {
    const allClasses = sqliteStorage.getAll('classes');
    sqliteStorage.replaceTable(
      'classes',
      allClasses.map((c) => ({ ...c, isActiveSession: c.id === classId }))
    );
    eventBus.emit({
      fromModule: 'classroom-seating',
      channel: 'event',
      eventOrCommand: 'ACTIVE_CLASS_CHANGED',
      payload: { classId },
    });
  },

  setMachineSeatCount(machineId: string, seatCount: number): void {
    const bounded = Math.max(1, Math.min(5, seatCount));
    sqliteStorage.update('machines', machineId, { seatCount: bounded });
    const seats = sqliteStorage.getAll('seat_assignments');
    const filtered = seats.filter(
      (s) => !(s.machineId === machineId && s.seatNumber > bounded)
    );
    if (filtered.length !== seats.length) {
      sqliteStorage.replaceTable('seat_assignments', filtered);
    }
  },

  assignStudentToSeat(params: {
    campusId: string;
    classId: string;
    machineId: string;
    seatNumber: number;
    studentId: string;
    assignedBy?: 'teacher' | 'student';
  }): void {
    const current = sqliteStorage.getAll('seat_assignments');
    const cleaned = current.filter(
      (s) =>
        !(s.classId === params.classId && s.studentId === params.studentId) &&
        !(
          s.classId === params.classId &&
          s.machineId === params.machineId &&
          s.seatNumber === params.seatNumber
        )
    );

    const nextSeat: SeatAssignmentRow = {
      id: `seat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      campusId: params.campusId,
      classId: params.classId,
      machineId: params.machineId,
      seatNumber: params.seatNumber,
      studentId: params.studentId,
      assignedBy: params.assignedBy ?? 'teacher',
      updatedAt: new Date().toISOString(),
    };

    sqliteStorage.replaceTable('seat_assignments', [nextSeat, ...cleaned]);
    eventBus.emit({
      fromModule: 'classroom-seating',
      channel: 'event',
      eventOrCommand: 'SEAT_ASSIGNMENT_UPDATED',
      targetMachineIds: [params.machineId],
      payload: nextSeat,
    });
  },

  clearSeat(seatId: string): void {
    sqliteStorage.remove('seat_assignments', seatId);
    eventBus.emit({
      fromModule: 'classroom-seating',
      channel: 'event',
      eventOrCommand: 'SEAT_ASSIGNMENT_UPDATED',
      payload: { removedSeatId: seatId },
    });
  },
};

export function useClassroomSeatingAdapter() {
  const db = useSqliteData();
  const [selectedCampusId, setSelectedCampusId] = useState<string>(
    db.campuses[0]?.id ?? 'campus_main'
  );
  const [allowStudentSelfPick, setAllowStudentSelfPick] = useState<boolean>(true);
  const [draggingStudentId, setDraggingStudentId] = useState<string | null>(null);

  const activeCampus = useMemo(
    () => db.campuses.find((c) => c.id === selectedCampusId) ?? db.campuses[0],
    [db.campuses, selectedCampusId]
  );

  const campusClasses = useMemo(
    () => db.classes.filter((c) => !activeCampus?.isolated || c.campusId === activeCampus?.id),
    [db.classes, activeCampus]
  );

  const activeClass = useMemo(
    () => campusClasses.find((c) => c.isActiveSession) ?? campusClasses[0] ?? db.classes[0],
    [campusClasses, db.classes]
  );

  const campusMachines = useMemo(
    () => db.machines.filter((m) => !activeCampus?.isolated || m.campusId === activeCampus?.id),
    [db.machines, activeCampus]
  );

  const classStudents = useMemo(
    () => db.students.filter((s) => s.classId === activeClass?.id),
    [db.students, activeClass]
  );

  const classSeats = useMemo(
    () => db.seat_assignments.filter((s) => s.classId === activeClass?.id),
    [db.seat_assignments, activeClass]
  );

  const assignedStudentIds = useMemo(
    () => new Set(classSeats.map((s) => s.studentId)),
    [classSeats]
  );

  const unassignedStudents = useMemo(
    () => classStudents.filter((st) => !assignedStudentIds.has(st.id)),
    [classStudents, assignedStudentIds]
  );

  const viewModel = {
    campuses: db.campuses,
    activeCampus,
    campusClasses,
    activeClass,
    campusMachines,
    classStudents,
    classSeats,
    unassignedStudents,
    allowStudentSelfPick,
    draggingStudentId,
  };

  const actions = {
    selectCampus: setSelectedCampusId,
    setAllowStudentSelfPick,
    setDraggingStudentId,
    addCampus: (name: string, code: string, address: string, prefix: string) => {
      const created = seatingDomainService.addCampus(name, code, address, prefix);
      setSelectedCampusId(created.id);
      return created;
    },
    toggleCampusIsolation: seatingDomainService.toggleCampusIsolation,
    removeCampus: (campusId: string) => {
      const fallback = db.campuses.find((c) => c.id !== campusId);
      seatingDomainService.removeCampus(campusId);
      if (fallback) setSelectedCampusId(fallback.id);
    },
    setActiveClass: seatingDomainService.setActiveClass,
    setMachineSeatCount: seatingDomainService.setMachineSeatCount,
    assignStudentToSeat: (machineId: string, seatNumber: number, studentId: string) => {
      if (!activeCampus || !activeClass || !studentId) return;
      seatingDomainService.assignStudentToSeat({
        campusId: activeCampus.id,
        classId: activeClass.id,
        machineId,
        seatNumber,
        studentId,
        assignedBy: 'teacher',
      });
      setDraggingStudentId(null);
    },
    clearSeat: seatingDomainService.clearSeat,
  };

  return { viewModel, actions } satisfies UiModuleAdapter<typeof viewModel, typeof actions>;
}

import { SeatIndex } from '../../seating-map/types';
import { seatingSyncService } from '../../seating-map/seating-sync.service';

/**
 * Bộ chuyển tiếp tương thích ngược cho `seating-map` bên trong `class-management`.
 * Toàn bộ nghiệp vụ sơ đồ phòng máy hiện được xử lý tại `seating-map/seating-sync.service.ts`.
 */
export const seatingMapService = {
  setMachineSeatCapacity(
    machineId: string,
    seatCapacity: 1 | 2 | 3 | 4 | 5
  ): void {
    seatingSyncService.setSeatCount(machineId, seatCapacity);
  },

  assignStudentToSeat(params: {
    machineId: string;
    seatIndex: 1 | 2 | 3 | 4 | 5;
    studentId: string;
    mode: 'teacher_drag' | 'student_self';
  }): void {
    seatingSyncService.assignStudentToSeat({
      machineId: params.machineId,
      seatIndex: params.seatIndex as SeatIndex,
      studentId: params.studentId,
      source: params.mode === 'student_self' ? 'self-select' : 'drag-drop',
    });
  },

  clearSeat(machineId: string, seatIndex: 1 | 2 | 3 | 4 | 5): void {
    seatingSyncService.unassignSeat(machineId, seatIndex as SeatIndex);
  },

  simulateStudentSelfSelect(machineId: string): void {
    const state = seatingSyncService.getState();
    const machine = state.machines.find((m) => m.machineId === machineId);
    if (!machine) return;

    const assignedIds = new Set(
      seatingSyncService.getClassSeatMap().map((s) => s.studentId)
    );
    const waiting = state.students.find((s) => !assignedIds.has(s.studentId));
    if (!waiting) return;

    const occupied = new Set(
      seatingSyncService
        .getClassSeatMap()
        .filter((s) => s.machineId === machineId)
        .map((s) => s.seatIndex)
    );
    const freeSeat = ([1, 2, 3, 4, 5] as const).find(
      (idx) => idx <= machine.seatCount && !occupied.has(idx)
    );
    if (!freeSeat) return;

    seatingSyncService.confirmClientSelfSelection({
      machineId,
      machineName: machine.machineAccountName,
      seatIndex: freeSeat,
      studentId: waiting.studentId,
      sessionId: state.context.sessionId,
    });
  },
};

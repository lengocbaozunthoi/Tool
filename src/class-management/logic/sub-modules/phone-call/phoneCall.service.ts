import { classManagementStore } from '../../state-store';

/**
 * Module con 5: Điện thoại / Thoại hỗ trợ nhanh (`phone-call`).
 * Trao đổi thoại nội bộ LAN hai chiều giữa giáo viên và học sinh trên máy trạm.
 */
export const phoneCallService = {
  startTeacherCall(explicitTargetIds?: string[], note?: string): void {
    const targetIds = classManagementStore.resolveTargetMachineIds(explicitTargetIds);
    const now = new Date().toISOString();

    classManagementStore.setState((prev) => ({
      ...prev,
      phoneCall: {
        status: 'ringing',
        targetMachineIds: targetIds,
        initiatedBy: 'teacher',
        note: note ?? 'Giáo viên gọi hỗ trợ trực tiếp qua micro nội bộ.',
        startedAt: now,
      },
    }));

    classManagementStore.emitModuleEvent({
      sourceSubModule: 'phone-call',
      eventName: 'CLASS_MGMT_PHONE_CALL_CHANGED',
      targetMachineIds: targetIds,
      payloadSummary: `Đang đổ chuông gọi tới ${targetIds.length} máy trạm`,
    });
  },

  simulateIncomingStudentCall(machineId: string): void {
    const state = classManagementStore.getState();
    const machine = state.tables.machines.find((m) => m.id === machineId);
    const now = new Date().toISOString();

    classManagementStore.setState((prev) => ({
      ...prev,
      phoneCall: {
        status: 'ringing',
        targetMachineIds: [machineId],
        initiatedBy: 'student',
        note: `Học sinh tại máy ${machine?.code ?? machineId} đang gọi giáo viên.`,
        startedAt: now,
      },
    }));

    classManagementStore.emitModuleEvent({
      sourceSubModule: 'phone-call',
      eventName: 'CLASS_MGMT_PHONE_CALL_CHANGED',
      targetMachineIds: [machineId],
      payloadSummary: `Nhận cuộc gọi đến từ ${machine?.code ?? machineId}`,
    });
  },

  acceptCall(): void {
    const current = classManagementStore.getState().phoneCall;
    if (current.status === 'idle') return;

    classManagementStore.setState((prev) => ({
      ...prev,
      phoneCall: {
        ...prev.phoneCall,
        status: 'connected',
      },
    }));

    classManagementStore.emitModuleEvent({
      sourceSubModule: 'phone-call',
      eventName: 'CLASS_MGMT_PHONE_CALL_CHANGED',
      targetMachineIds: current.targetMachineIds,
      payloadSummary: 'Đã kết nối kênh thoại hai chiều',
    });
  },

  endCall(): void {
    const prevTargets = classManagementStore.getState().phoneCall.targetMachineIds;

    classManagementStore.setState((prev) => ({
      ...prev,
      phoneCall: {
        status: 'idle',
        targetMachineIds: [],
        initiatedBy: 'teacher',
        note: undefined,
        startedAt: undefined,
      },
    }));

    classManagementStore.emitModuleEvent({
      sourceSubModule: 'phone-call',
      eventName: 'CLASS_MGMT_PHONE_CALL_CHANGED',
      targetMachineIds: prevTargets,
      payloadSummary: 'Đã kết thúc cuộc gọi hỗ trợ',
    });
  },
};

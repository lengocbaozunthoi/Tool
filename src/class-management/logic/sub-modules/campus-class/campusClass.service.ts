import { classManagementStore } from '../../state-store';

/**
 * Module con 1: Phân hiệu & Lớp đang học (`campus-class`).
 * Quản lý chọn phân hiệu, bật/tắt cô lập máy theo phân hiệu, chọn lớp đang học
 * và đẩy danh sách/hồ sơ học sinh xuống các máy trạm.
 */
export const campusClassService = {
  selectCampus(campusId: string): void {
    const state = classManagementStore.getState();
    const firstClass =
      state.tables.classes.find((c) => c.campusId === campusId)?.id ??
      state.context.classId;
    const campus = state.tables.campuses.find((c) => c.id === campusId);
    const isolatedMachineIds = state.tables.machines
      .filter((m) => !campus?.isolated || m.campusId === campusId)
      .map((m) => m.id);

    classManagementStore.setState((prev) => ({
      ...prev,
      selectedMachineIds: [],
      context: {
        campusId,
        classId: firstClass,
        isolatedMachineIds,
      },
    }));

    classManagementStore.emitModuleEvent({
      sourceSubModule: 'campus-class',
      eventName: 'CLASS_MGMT_CONTEXT_CHANGED',
      targetMachineIds: isolatedMachineIds,
      payloadSummary: `Chuyển phân hiệu ${campus?.name ?? campusId} (${isolatedMachineIds.length} máy)`,
      payload: { campusId, classId: firstClass },
    });
  },

  toggleCampusIsolation(campusId: string): void {
    const state = classManagementStore.getState();
    const nextCampuses = state.tables.campuses.map((c) =>
      c.id === campusId ? { ...c, isolated: !c.isolated } : c
    );
    const updatedCampus = nextCampuses.find((c) => c.id === campusId);
    const isolatedMachineIds = state.tables.machines
      .filter((m) => !updatedCampus?.isolated || m.campusId === campusId)
      .map((m) => m.id);

    classManagementStore.setState((prev) => ({
      ...prev,
      context:
        prev.context.campusId === campusId
          ? { ...prev.context, isolatedMachineIds }
          : prev.context,
      tables: {
        ...prev.tables,
        campuses: nextCampuses,
      },
    }));

    classManagementStore.emitModuleEvent({
      sourceSubModule: 'campus-class',
      eventName: 'CLASS_MGMT_CONTEXT_CHANGED',
      targetMachineIds: isolatedMachineIds,
      payloadSummary: `${
        updatedCampus?.isolated ? 'Bật cô lập' : 'Tắt cô lập'
      } phân hiệu ${updatedCampus?.name ?? campusId}`,
    });
  },

  selectActiveClass(classId: string): void {
    const state = classManagementStore.getState();
    const targetClass = state.tables.classes.find((c) => c.id === classId);
    if (!targetClass) return;

    classManagementStore.setState((prev) => ({
      ...prev,
      context: {
        ...prev.context,
        classId,
      },
    }));

    classManagementStore.emitModuleEvent({
      sourceSubModule: 'campus-class',
      eventName: 'CLASS_MGMT_CONTEXT_CHANGED',
      targetMachineIds: state.context.isolatedMachineIds,
      payloadSummary: `Chọn lớp đang học: Lớp ${targetClass.name}`,
      payload: { classId },
    });
  },

  pushRosterToClients(): void {
    const state = classManagementStore.getState();
    const now = new Date().toISOString();
    const activeClass = state.tables.classes.find(
      (c) => c.id === state.context.classId
    );
    const studentCount = state.tables.students.filter(
      (s) => s.classId === state.context.classId
    ).length;
    const targetIds = classManagementStore
      .getContextMachines()
      .map((m) => m.id);

    classManagementStore.setState((prev) => ({
      ...prev,
      tables: {
        ...prev.tables,
        classes: prev.tables.classes.map((c) =>
          c.id === prev.context.classId ? { ...c, rosterPushedAt: now } : c
        ),
      },
    }));

    classManagementStore.emitModuleEvent({
      sourceSubModule: 'campus-class',
      eventName: 'CLASS_MGMT_ROSTER_PUSHED',
      targetMachineIds: targetIds,
      payloadSummary: `Đẩy danh sách ${studentCount} HS (Lớp ${
        activeClass?.name ?? ''
      }) xuống ${targetIds.length} máy con`,
      payload: { classId: state.context.classId, studentCount, pushedAt: now },
    });
  },
};

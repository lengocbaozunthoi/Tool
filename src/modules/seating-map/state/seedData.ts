import {
  ActiveSessionContextContract,
  SeatingModuleState,
  SeatingToolbarState,
} from './types';

export function createDefaultToolbar(): SeatingToolbarState {
  return {
    editLayoutMode: false,
    perspective: '2d',
    classroomTheme: 'classroom',
    orientation: 'teacher_top',
    zoomPercent: 100,
    filterOnlineOnly: true,
    filterExcludeNonContest: false,
    sortByOrderNumber: true,
    imageQuality: 'auto',
    applyScope: 'all',
    autoSync: true,
    showAppLabel: true,
    showStudentName: true,
    showClassroomName: true,
    touchMode: false,
  };
}

export function createCleanSeatingModuleState(): SeatingModuleState {
  const nowIso = new Date().toISOString();
  const activeContext: ActiveSessionContextContract = {
    campusId: 'campus_default',
    campusName: 'Cơ sở Chính',
    classId: '',
    className: 'Chưa chọn lớp',
    sessionId: '',
    schoolYear: '2026-2027',
    roster: [],
  };

  return {
    schemaVersion: '1.0.0',
    moduleVersion: '1.0.0',
    activeContext,
    availableContexts: [],
    rostersByClass: {},
    machines: [],
    assignments: [],
    pendingClaims: [],
    selfSelectionMode: false,
    selectedMachineIds: [],
    activeClientMachineId: '',
    notices: [],
    files: [],
    attendance: {},
    toolbar: createDefaultToolbar(),
    savedTemplateCount: 0,
    lastSyncedAt: nowIso,
  };
}

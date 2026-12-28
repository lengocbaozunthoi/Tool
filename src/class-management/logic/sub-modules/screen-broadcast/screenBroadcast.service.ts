import { BroadcastSessionState } from '../../contracts';
import { classManagementStore } from '../../state-store';

/**
 * Module con 4: Trình chiếu (`screen-broadcast`).
 * Chiếu màn hình Giáo viên hoặc 1 máy Học sinh tới các máy chọn/toàn phòng,
 * kèm tùy chọn nâng cao và chế độ dọn ứng dụng: Hỏi – Luôn dọn – Không dọn.
 */
export const screenBroadcastService = {
  startBroadcast(params: {
    sourceType: 'teacher' | 'student';
    sourceMachineId?: string;
    targetMachineIds?: string[];
  }): void {
    const targetIds = classManagementStore.resolveTargetMachineIds(
      params.targetMachineIds
    );
    const now = new Date().toISOString();

    classManagementStore.setState((prev) => ({
      ...prev,
      broadcast: {
        ...prev.broadcast,
        status: 'streaming',
        sourceType: params.sourceType,
        sourceMachineId:
          params.sourceType === 'student' ? params.sourceMachineId : undefined,
        targetMachineIds: targetIds,
        startedAt: now,
      },
    }));

    classManagementStore.emitModuleEvent({
      sourceSubModule: 'screen-broadcast',
      eventName: 'CLASS_MGMT_BROADCAST_CHANGED',
      targetMachineIds: targetIds,
      payloadSummary: `Bắt đầu trình chiếu từ ${
        params.sourceType === 'teacher'
          ? 'Màn hình Giáo viên'
          : `Máy HS (${params.sourceMachineId ?? ''})`
      } tới ${targetIds.length} máy`,
      payload: { ...params, startedAt: now },
    });
  },

  stopBroadcast(): void {
    const prevTargets = classManagementStore.getState().broadcast.targetMachineIds;

    classManagementStore.setState((prev) => ({
      ...prev,
      broadcast: {
        ...prev.broadcast,
        status: 'idle',
        startedAt: undefined,
      },
    }));

    classManagementStore.emitModuleEvent({
      sourceSubModule: 'screen-broadcast',
      eventName: 'CLASS_MGMT_BROADCAST_CHANGED',
      targetMachineIds: prevTargets,
      payloadSummary: 'Đã dừng phiên trình chiếu màn hình',
    });
  },

  setCleanupMode(cleanupMode: BroadcastSessionState['cleanupMode']): void {
    classManagementStore.setState((prev) => ({
      ...prev,
      broadcast: {
        ...prev.broadcast,
        cleanupMode,
      },
    }));
  },

  setAdvancedOptions(patch: { fullscreenLock?: boolean; fps?: number }): void {
    classManagementStore.setState((prev) => ({
      ...prev,
      broadcast: {
        ...prev.broadcast,
        ...patch,
      },
    }));
  },
};

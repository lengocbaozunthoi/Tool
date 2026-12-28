import { classMonitorController } from '../../class-monitor/class-monitor.service';
import { quickControlsService } from '../../quick-controls.service';
import { classManagementStore } from '../../state-store';

/**
 * Module con 3: Quản lý lớp (`class-monitor`).
 * Bộ chuyển tiếp tương thích ngược ủy quyền trực tiếp về `classMonitorController`
 * để đảm bảo toàn hệ thống chỉ có 1 nguồn trạng thái & bộ điều phối lệnh duy nhất.
 */
export const classMonitorService = {
  toggleAutoRefresh(enabled: boolean): void {
    classMonitorController.setAutoTickEnabled(enabled);
    classManagementStore.setState((prev) => ({
      ...prev,
      autoRefreshSnapshots: enabled,
    }));
  },

  refreshSnapshots(): void {
    classMonitorController.tickRealtimeStatus(true);
    quickControlsService.execute('refresh_state');
  },

  toggleMachinePower(machineId: string): void {
    const node = classMonitorController
      .getState()
      .machines.find((m) => m.topology.machineId === machineId);
    if (!node) return;
    classMonitorController.dispatchMonitorCommand(
      node.realtime.isOnline ? 'shutdown_machine' : 'wake_on_lan',
      [machineId]
    );
  },

  toggleSimulatedAgentError(machineId: string): void {
    classMonitorController.simulateToggleAgentError(machineId);
  },

  toggleMachineSelection(machineId: string): void {
    classMonitorController.toggleMachineSelection(machineId);
    classManagementStore.setState((prev) => ({
      ...prev,
      selectedMachineIds: classMonitorController.getState().selectedMachineIds,
    }));
  },

  selectAllContextMachines(): void {
    classMonitorController.selectAllVisible();
    classManagementStore.setState((prev) => ({
      ...prev,
      selectedMachineIds: classMonitorController.getState().selectedMachineIds,
    }));
  },

  clearMachineSelection(): void {
    classMonitorController.clearSelection();
    classManagementStore.setState((prev) => ({
      ...prev,
      selectedMachineIds: [],
    }));
  },

  toggleHelpFlag(machineId: string, active: boolean, message?: string): void {
    if (active) {
      classMonitorController.handleIncomingHelpRequest({
        machineId,
        helpMessage: message,
      });
    } else {
      classMonitorController.resolveHelpRequest(machineId);
    }
  },

  runContextGroupAction(
    group: 'control' | 'network_audio' | 'power',
    actionKey: string,
    machineId: string
  ): void {
    const state = classMonitorController.getState();
    const targets = state.selectedMachineIds.includes(machineId)
      ? state.selectedMachineIds
      : [machineId];

    if (group === 'control') {
      if (actionKey === 'lock_screen')
        classMonitorController.dispatchMonitorCommand('lock_machine', targets);
      if (actionKey === 'black_screen')
        classMonitorController.dispatchMonitorCommand('curtain_screen', targets);
      if (actionKey === 'lock_input')
        classMonitorController.dispatchMonitorCommand('lock_input', targets);
      if (actionKey === 'cleanup_apps')
        classMonitorController.dispatchMonitorCommand('cleanup_desktop_apps', targets);
      return;
    }

    if (group === 'network_audio') {
      if (actionKey === 'toggle_internet')
        classMonitorController.dispatchMonitorCommand('block_internet', targets);
      if (actionKey === 'toggle_mute')
        classMonitorController.dispatchMonitorCommand('mute_audio', targets);
      return;
    }

    if (group === 'power') {
      targets.forEach((id) => this.toggleMachinePower(id));
    }
  },
};

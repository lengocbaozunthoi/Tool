import { useEffect, useMemo, useState } from 'react';
import { eventBus } from '../../../../core/event-bus/EventBus';
import { useSqliteData } from '../../../../core/hooks/useCoreStore';
import { sqliteStorage } from '../../../../core/storage-sqlite/SqliteStorage';
import {
  MachineControlState,
  MachinePowerState,
  ModuleManifest,
} from '../../../../core/types';
import { UiModuleAdapter } from '../../../adapters/types';
import { browserLanBridgeClient } from '../../../../network-connector/lan-bridge/browserLanBridgeClient';
import {
  normalizeAgentControlState,
  resolveEffectiveCampusId,
  resolveEffectiveSessionId,
} from '../../../../network-connector/lan-bridge/protocol';
import { gradebookStore } from '../../gradebook-tt27/state/gradebookStore';
import manifestJson from '../manifest.json';

function normalizeToken(value?: string): string {
  return (value ?? '').trim().toLowerCase();
}

function createCmdId(): string {
  return `cmd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function resolveLanCommandContext(machineIds: string[]) {
  const sessions = browserLanBridgeClient.getSessions();
  const ribbonCtx = browserLanBridgeClient.getActiveContext();
  const gbSession = gradebookStore.getState().activeSession;
  const resolvedTargetIds = machineIds.map((rawId) => {
    const token = normalizeToken(rawId);
    const matched =
      sessions.find((s) => s.clientId === rawId) ??
      sessions.find(
        (s) =>
          normalizeToken(s.clientId) === token ||
          normalizeToken(s.machineName) === token
      );
    return matched?.clientId || rawId;
  });
  const firstClientId = resolvedTargetIds[0];
  const matchedSess = firstClientId
    ? sessions.find((s) => s.clientId === firstClientId)
    : undefined;
  const campusId =
    matchedSess?.campusAssignedBy === 'teacher' && matchedSess.campusId
      ? matchedSess.campusId
      : resolveEffectiveCampusId(
          matchedSess?.campusId,
          ribbonCtx.campusId ?? gbSession.campusId
        ) ?? gbSession.campusId;
  const classId =
    matchedSess?.classId?.trim() ||
    ribbonCtx.classId?.trim() ||
    gbSession.classId?.trim() ||
    undefined;
  const sessionId = resolveEffectiveSessionId(
    matchedSess?.sessionId,
    ribbonCtx.sessionId,
    gbSession.sessionId
  );
  return { resolvedTargetIds, campusId, classId, sessionId };
}

export const labMonitorManifest = manifestJson as ModuleManifest;

export const monitorDomainService = {
  setControlState(machineIds: string[], controlState: MachineControlState): void {
    for (const id of machineIds) {
      sqliteStorage.update('machines', id, {
        controlState,
        activeApp:
          controlState === 'locked'
            ? 'Màn hình khóa'
            : controlState === 'screen_blanked'
            ? 'Đã che màn hình'
            : 'Scratch 3.0',
      });
    }
    const normalized = normalizeAgentControlState(controlState, 'normal');
    const requestId = createCmdId();
    const ctx = resolveLanCommandContext(machineIds);
    eventBus.emit({
      fromModule: 'lab-monitor-control',
      channel: 'command',
      eventOrCommand: 'MACHINE_CONTROL_COMMAND',
      targetMachineIds: ctx.resolvedTargetIds,
      correlationId: requestId,
      payload: {
        command: 'machine_control_command',
        action: 'set_control',
        commandType: normalized.controlState === 'locked' ? 'lock_machine' : 'unlock_machine',
        controlState: normalized.controlState,
        ...(normalized.displayMode ? { displayMode: normalized.displayMode } : {}),
        ...(ctx.resolvedTargetIds.length === 1 ? { clientId: ctx.resolvedTargetIds[0] } : {}),
        ...(ctx.campusId ? { campusId: ctx.campusId } : {}),
        ...(ctx.classId ? { classId: ctx.classId } : {}),
        ...(ctx.sessionId ? { sessionId: ctx.sessionId } : {}),
        requestId,
        correlationId: requestId,
      },
    });
  },

  setInternetBlocked(machineIds: string[], blocked: boolean): void {
    for (const id of machineIds) {
      sqliteStorage.update('machines', id, { internetBlocked: blocked });
    }
    const requestId = createCmdId();
    const ctx = resolveLanCommandContext(machineIds);
    eventBus.emit({
      fromModule: 'lab-monitor-control',
      channel: 'command',
      eventOrCommand: 'NETWORK_POLICY_UPDATED',
      targetMachineIds: ctx.resolvedTargetIds,
      correlationId: requestId,
      payload: {
        action: blocked ? 'block_internet' : 'allow_internet',
        commandType: blocked ? 'block_internet' : 'allow_internet',
        internetBlocked: blocked,
        ...(ctx.resolvedTargetIds.length === 1 ? { clientId: ctx.resolvedTargetIds[0] } : {}),
        ...(ctx.campusId ? { campusId: ctx.campusId } : {}),
        ...(ctx.classId ? { classId: ctx.classId } : {}),
        ...(ctx.sessionId ? { sessionId: ctx.sessionId } : {}),
        requestId,
        correlationId: requestId,
      },
    });
  },

  setMuted(machineIds: string[], muted: boolean): void {
    for (const id of machineIds) {
      sqliteStorage.update('machines', id, { muted });
    }
    const requestId = createCmdId();
    const ctx = resolveLanCommandContext(machineIds);
    eventBus.emit({
      fromModule: 'lab-monitor-control',
      channel: 'command',
      eventOrCommand: 'MACHINE_CONTROL_COMMAND',
      targetMachineIds: ctx.resolvedTargetIds,
      correlationId: requestId,
      payload: {
        action: 'set_muted',
        commandType: muted ? 'mute_audio' : 'unmute_audio',
        muted,
        ...(ctx.resolvedTargetIds.length === 1 ? { clientId: ctx.resolvedTargetIds[0] } : {}),
        ...(ctx.campusId ? { campusId: ctx.campusId } : {}),
        ...(ctx.classId ? { classId: ctx.classId } : {}),
        ...(ctx.sessionId ? { sessionId: ctx.sessionId } : {}),
        requestId,
        correlationId: requestId,
      },
    });
  },

  sendPowerCommand(
    machineIds: string[],
    powerCommand: 'wol' | 'shutdown' | 'restart'
  ): void {
    const nextPower: MachinePowerState =
      powerCommand === 'shutdown' ? 'offline' : 'online';
    for (const id of machineIds) {
      sqliteStorage.update('machines', id, {
        powerState: nextPower,
        networkOk: nextPower === 'online',
        activeApp: nextPower === 'offline' ? 'Đã tắt nguồn' : 'Màn hình nền',
      });
    }
    const requestId = createCmdId();
    const ctx = resolveLanCommandContext(machineIds);
    eventBus.emit({
      fromModule: 'lab-monitor-control',
      channel: 'command',
      eventOrCommand: 'MACHINE_CONTROL_COMMAND',
      targetMachineIds: ctx.resolvedTargetIds,
      correlationId: requestId,
      payload: {
        action: 'power',
        commandType:
          powerCommand === 'wol'
            ? 'wake_on_lan'
            : powerCommand === 'shutdown'
            ? 'shutdown_machine'
            : 'restart_machine',
        powerCommand,
        ...(ctx.resolvedTargetIds.length === 1 ? { clientId: ctx.resolvedTargetIds[0] } : {}),
        ...(ctx.campusId ? { campusId: ctx.campusId } : {}),
        ...(ctx.classId ? { classId: ctx.classId } : {}),
        ...(ctx.sessionId ? { sessionId: ctx.sessionId } : {}),
        requestId,
        correlationId: requestId,
      },
    });
  },

  updateHelpRequestStatus(
    requestId: string,
    status: 'in_progress' | 'resolved'
  ): void {
    const existingRow = sqliteStorage
      .getAll('help_requests')
      .find((r) => r.id === requestId);

    if (status === 'resolved') {
      const helpId = (existingRow?.id ?? requestId).trim();
      const sessions = browserLanBridgeClient.getSessions();
      const machineIdToken = normalizeToken(existingRow?.machineId);
      const machineCodeToken = normalizeToken(existingRow?.machineCode);
      const matchedSession =
        sessions.find(
          (s) =>
            machineIdToken && normalizeToken(s.clientId) === machineIdToken
        ) ??
        sessions.find(
          (s) =>
            (machineCodeToken &&
              normalizeToken(s.machineName) === machineCodeToken) ||
            (machineIdToken &&
              normalizeToken(s.machineName) === machineIdToken)
        );
      const clientId =
        matchedSession?.clientId?.trim() ||
        existingRow?.machineId?.trim() ||
        existingRow?.machineCode?.trim() ||
        '';
      const candidateSessionId = matchedSession?.sessionId?.trim();
      const sessionId =
        candidateSessionId && candidateSessionId !== 'default'
          ? candidateSessionId
          : 'default';

      if (clientId && helpId) {
        eventBus.emit({
          fromModule: 'lab-monitor-control',
          channel: 'command',
          eventOrCommand: 'help.resolved',
          targetMachineIds: [clientId],
          correlationId: helpId,
          payload: {
            helpId,
            requestId: helpId,
            clientId,
            sessionId,
            resolvedBy: 'teacher',
            hasPendingHelp: false,
            helpResolved: true,
          },
        });
      }
    }

    sqliteStorage.update('help_requests', requestId, {
      status,
      resolvedAt: status === 'resolved' ? new Date().toISOString() : undefined,
    });
    eventBus.emit({
      fromModule: 'lab-monitor-control',
      channel: 'event',
      eventOrCommand: 'HELP_REQUEST_UPDATED',
      payload: { requestId, status },
    });
  },

  refreshThumbnails(): void {
    const all = sqliteStorage.getAll('machines');
    const now = new Date().toISOString();
    sqliteStorage.replaceTable(
      'machines',
      all.map((m) =>
        m.powerState === 'online'
          ? {
              ...m,
              cpuUsage: Math.max(
                8,
                Math.min(72, m.cpuUsage + Math.floor(Math.random() * 9) - 4)
              ),
              lastHeartbeat: now,
            }
          : m
      )
    );
  },
};

export function useLabMonitorAdapter() {
  const db = useSqliteData();
  const [selectedMachineIds, setSelectedMachineIds] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | 'online' | 'offline' | 'locked'>(
    'online'
  );

  useEffect(() => {
    const resetToOnline = () => setStatusFilter('online');
    const offReset = eventBus.on('lab-monitor-logic', 'CLASS_MONITOR_RESET_FILTER_ONLINE', resetToOnline);
    const offCampus = eventBus.on('lab-monitor-logic', 'UI_SELECT_CAMPUS', resetToOnline);
    const offCampusChanged = eventBus.on('lab-monitor-logic', 'CAMPUS_CHANGED', resetToOnline);
    const offClass = eventBus.on('lab-monitor-logic', 'ACTIVE_CLASS_CHANGED', resetToOnline);
    const offGbClass = eventBus.on('lab-monitor-logic', 'classroom.active_changed', resetToOnline);
    return () => {
      offReset();
      offCampus();
      offCampusChanged();
      offClass();
      offGbClass();
    };
  }, []);
  const [blockedDomains, setBlockedDomains] = useState<string[]>([
    'youtube.com',
    'tiktok.com',
    'poki.com',
  ]);
  const [blockedApps, setBlockedApps] = useState<string[]>([
    'Steam.exe',
    'RobloxPlayer.exe',
  ]);

  const filteredMachines = useMemo(() => {
    return db.machines.filter((m) => {
      if (statusFilter === 'online') return m.powerState === 'online';
      if (statusFilter === 'offline') return m.powerState === 'offline';
      if (statusFilter === 'locked') return m.controlState !== 'normal';
      return true;
    });
  }, [db.machines, statusFilter]);

  const targetIds = useMemo(
    () =>
      selectedMachineIds.length > 0
        ? selectedMachineIds
        : filteredMachines.map((m) => m.id),
    [selectedMachineIds, filteredMachines]
  );

  const activeHelpRequests = useMemo(
    () => db.help_requests.filter((h) => h.status !== 'resolved'),
    [db.help_requests]
  );

  const viewModel = {
    totalMachines: db.machines.length,
    allMachines: db.machines,
    filteredMachines,
    helpRequests: activeHelpRequests,
    pendingHelpCount: activeHelpRequests.length,
    students: db.students,
    seats: db.seat_assignments,
    selectedMachineIds,
    statusFilter,
    blockedDomains,
    blockedApps,
  };

  const actions = {
    setStatusFilter,
    toggleMachineSelect: (machineId: string) => {
      setSelectedMachineIds((prev) =>
        prev.includes(machineId)
          ? prev.filter((id) => id !== machineId)
          : [...prev, machineId]
      );
    },
    selectAllVisible: () => setSelectedMachineIds(filteredMachines.map((m) => m.id)),
    clearSelection: () => setSelectedMachineIds([]),
    setControlState: (state: MachineControlState) =>
      monitorDomainService.setControlState(targetIds, state),
    setInternetBlocked: (blocked: boolean) =>
      monitorDomainService.setInternetBlocked(targetIds, blocked),
    setMuted: (muted: boolean) => monitorDomainService.setMuted(targetIds, muted),
    sendPowerCommand: (cmd: 'wol' | 'shutdown' | 'restart') =>
      monitorDomainService.sendPowerCommand(targetIds, cmd),
    refreshThumbnails: () => monitorDomainService.refreshThumbnails(),
    updateHelpRequestStatus: monitorDomainService.updateHelpRequestStatus,
    addBlockedRule: (type: 'domain' | 'app', value: string) => {
      const trimmed = value.trim();
      if (!trimmed) return;
      if (type === 'domain') setBlockedDomains((p) => [trimmed, ...p]);
      else setBlockedApps((p) => [trimmed, ...p]);
    },
    removeBlockedRule: (type: 'domain' | 'app', value: string) => {
      if (type === 'domain') setBlockedDomains((p) => p.filter((x) => x !== value));
      else setBlockedApps((p) => p.filter((x) => x !== value));
    },
  };

  return { viewModel, actions } satisfies UiModuleAdapter<typeof viewModel, typeof actions>;
}

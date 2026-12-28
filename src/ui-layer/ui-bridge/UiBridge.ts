import { useEffect, useMemo, useState } from 'react';
import { eventBus } from '../../core/event-bus/EventBus';
import { useModuleRegistryList, useSqliteData } from '../../core/hooks/useCoreStore';
import { moduleRegistry } from '../../core/module-registry/ModuleRegistry';
import { sqliteStorage } from '../../core/storage-sqlite/SqliteStorage';
import {
  MachineControlState,
  ModuleEnvelope,
} from '../../core/types';
import { classMonitorController } from '../../class-management/logic/class-monitor/class-monitor.service';
import { seatingDomainService } from '../../domain-logic/modules/classroom-seating/logic/seatingLogic';
import { gradebookStore } from '../../domain-logic/modules/gradebook-tt27/state/gradebookStore';
import { monitorDomainService } from '../../domain-logic/modules/lab-monitor-control/logic/monitorLogic';
import { broadcastDomainService } from '../../domain-logic/modules/screen-broadcast/logic/broadcastLogic';
import { quizDomainService } from '../../domain-logic/modules/quiz-exam/logic/quizLogic';
import {
  browserLanBridgeClient,
  LAN_SESSIONS_SYNCED_EVENT,
} from '../../network-connector/lan-bridge/browserLanBridgeClient';
import {
  isPlaceholderCampusId,
  isSampleMachineId,
  resolveEffectiveCampusId,
} from '../../network-connector/lan-bridge/protocol';

export type ImageQualityMode = 'auto' | 'hd' | 'low_bandwidth';
export type MachineSortMode = 'code' | 'online_first' | 'cpu_desc';
export type TargetScopeMode = 'all' | 'selected';

/**
 * Cầu nối giao tiếp chuẩn (UI Bridge) đặt tại `ui-layer/ui-bridge/`.
 * Ribbon, MenuBar, ContextBar và Footer chỉ gọi `uiBridge` để đọc trạng thái tổng hợp
 * và phát lệnh ModuleEnvelope tới `domain-logic/` — tuyệt đối không truy vấn SQLite trực tiếp trong UI.
 */
export const uiBridge = {
  dispatchEnvelope<TPayload = Record<string, unknown>>(params: {
    toModule: string;
    eventOrCommand: string;
    targetMachineIds?: string[];
    payload: TPayload;
  }): ModuleEnvelope<TPayload> {
    return eventBus.emit({
      fromModule: 'ui-shell',
      toModule: params.toModule,
      channel: 'command',
      eventOrCommand: params.eventOrCommand,
      targetMachineIds: params.targetMachineIds ?? ['*'],
      payload: params.payload,
    });
  },

  selectCampusAndIsolate(campusId: string): void {
    gradebookStore.setActiveSession({ campusId });
    this.dispatchEnvelope({
      toModule: 'classroom-seating',
      eventOrCommand: 'UI_SELECT_CAMPUS',
      payload: { campusId },
    });
  },

  setActiveClass(classId: string): void {
    const clsGb = gradebookStore.getState().classes.find((c) => c.id === classId);
    const clsCore = sqliteStorage.getAll('classes').find((c) => c.id === classId);
    const campusId =
      clsGb?.campus_id ??
      clsCore?.campusId ??
      gradebookStore.getState().activeSession.campusId;
    gradebookStore.setActiveSession({
      campusId,
      classId,
      ...(clsGb?.school_year ? { schoolYear: clsGb.school_year } : {}),
    });
    seatingDomainService.setActiveClass(classId);
  },

  reassignMachineCampus(machineId: string, campusId: string): void {
    const cleanCampusId = campusId.trim();
    if (!cleanCampusId) return;
    const row = sqliteStorage.getAll('machines').find((m) => m.id === machineId);
    if (row) {
      sqliteStorage.update('machines', machineId, { campusId: cleanCampusId });
    }
    const sessions = browserLanBridgeClient.getSessions();
    const idLower = machineId.trim().toLowerCase();
    const codeLower = (row?.code ?? '').trim().toLowerCase();
    const session =
      sessions.find((s) => s.clientId === machineId) ??
      sessions.find((s) => s.clientId.toLowerCase() === idLower) ??
      sessions.find(
        (s) =>
          (codeLower && s.clientId.toLowerCase() === codeLower) ||
          (codeLower && s.machineName.toLowerCase() === codeLower) ||
          s.machineName.toLowerCase() === idLower
      );
    const targetClientId = session?.clientId || machineId;
    void browserLanBridgeClient.reassignClientCampus(targetClientId, cleanCampusId);
    classMonitorController.reassignMachineCampus(targetClientId, cleanCampusId);
    if (targetClientId !== machineId) {
      classMonitorController.reassignMachineCampus(machineId, cleanCampusId);
    }
  },

  controlMachines(machineIds: string[], controlState: MachineControlState): void {
    monitorDomainService.setControlState(machineIds, controlState);
  },

  toggleInternet(machineIds: string[], blocked: boolean): void {
    monitorDomainService.setInternetBlocked(machineIds, blocked);
  },

  toggleMute(machineIds: string[], muted: boolean): void {
    monitorDomainService.setMuted(machineIds, muted);
  },

  powerMachines(machineIds: string[], powerCommand: 'wol' | 'shutdown' | 'restart'): void {
    monitorDomainService.sendPowerCommand(machineIds, powerCommand);
  },

  refreshLabGrid(): void {
    monitorDomainService.refreshThumbnails();
    this.dispatchEnvelope({
      toModule: 'lab-monitor-control',
      eventOrCommand: 'LAB_GRID_REFRESHED',
      payload: { refreshedAt: new Date().toISOString() },
    });
  },

  quickLaunchApp(machineIds: string[], appName: string): void {
    this.dispatchEnvelope({
      toModule: 'lab-monitor-control',
      eventOrCommand: 'QUICK_LAUNCH_APP',
      targetMachineIds: machineIds,
      payload: { appName },
    });
  },

  cleanupStudentApps(machineIds: string[]): void {
    this.dispatchEnvelope({
      toModule: 'screen-broadcast',
      eventOrCommand: 'CLEANUP_STUDENT_APPS',
      targetMachineIds: machineIds,
      payload: { mode: 'always' },
    });
  },

  quickStartBroadcast(machineIds: string[]): void {
    const cfg = broadcastDomainService.getConfig();
    if (cfg.active) {
      broadcastDomainService.stopBroadcast();
    } else {
      broadcastDomainService.startBroadcast({
        sourceMachineId: 'TEACHER_SERVER',
        sourceLabel: 'Máy chủ Giáo viên (Màn hình chính)',
        targetMode: machineIds.includes('*') ? 'all' : 'selected',
        targetMachineIds: machineIds,
        cleanupMode: cfg.cleanupMode,
        fps: cfg.fps,
        quality: cfg.quality,
        fullscreenLock: cfg.fullscreenLock,
      });
    }
  },

  jumpToQuizStep(step: 1 | 2 | 3 | 4): void {
    quizDomainService.setStep(step);
  },

  getModuleStatus(moduleId: string) {
    return moduleRegistry.getById(moduleId)?.status ?? 'ready';
  },
};

export function useUiBridgeContext() {
  const db = useSqliteData();
  const modules = useModuleRegistryList();

  const [gbSession, setGbSession] = useState(() => gradebookStore.getState().activeSession);
  const [lanSessions, setLanSessions] = useState(() => browserLanBridgeClient.getSessions());
  const [viewAllCampuses, setViewAllCampuses] = useState<boolean>(false);
  const [sortMode, setSortMode] = useState<MachineSortMode>('code');
  const [imageQuality, setImageQuality] = useState<ImageQualityMode>('auto');
  const [targetScope, setTargetScope] = useState<TargetScopeMode>('all');
  const [selectedMachineIds, setSelectedMachineIds] = useState<string[]>([]);

  useEffect(() => {
    const unsubGb = gradebookStore.subscribe(() => {
      setGbSession(gradebookStore.getState().activeSession);
    });
    const unsubLan = eventBus.on<{
      sessions?: ReturnType<typeof browserLanBridgeClient.getSessions>;
    }>('ui-bridge', LAN_SESSIONS_SYNCED_EVENT, (env) => {
      setLanSessions(env.payload?.sessions ?? browserLanBridgeClient.getSessions());
    });
    return () => {
      unsubGb();
      unsubLan();
    };
  }, []);

  const selectedCampusId = useMemo(() => {
    if (gbSession.campusId && db.campuses.some((c) => c.id === gbSession.campusId)) {
      return gbSession.campusId;
    }
    return db.campuses[0]?.id ?? 'campus_default';
  }, [gbSession.campusId, db.campuses]);

  const activeCampus = useMemo(
    () => db.campuses.find((c) => c.id === selectedCampusId) ?? db.campuses[0],
    [db.campuses, selectedCampusId]
  );

  // Lọc lớp học chặt chẽ theo phân hiệu đang chọn (tránh lộ lớp của phân hiệu khác)
  const campusClasses = useMemo(() => {
    if (!activeCampus) return db.classes;
    return db.classes.filter((c) => c.campusId === activeCampus.id);
  }, [db.classes, activeCampus]);

  const activeClass = useMemo(() => {
    if (campusClasses.length === 0) return undefined;
    if (gbSession.classId) {
      const matched = campusClasses.find((c) => c.id === gbSession.classId);
      if (matched) return matched;
    }
    return campusClasses.find((c) => c.isActiveSession) ?? campusClasses[0];
  }, [campusClasses, gbSession.classId]);

  // Đặt lại danh sách máy đang chọn và đồng bộ ngữ cảnh sang LAN-Bridge + class-monitor khi chuyển phân hiệu/lớp
  useEffect(() => {
    setSelectedMachineIds([]);
    if (activeCampus?.id || activeClass?.id) {
      void browserLanBridgeClient.syncActiveContext({
        campusId: activeCampus?.id,
        classId: activeClass?.id,
        className: activeClass?.name,
        sessionId: gbSession.sessionId,
      });
      const cmCtx = classMonitorController.getState().context;
      if (
        (activeCampus?.id && cmCtx.campusId !== activeCampus.id) ||
        (activeClass?.id && cmCtx.classId !== activeClass.id)
      ) {
        classMonitorController.syncFromGradebookContext();
      }
    }
  }, [activeCampus?.id, activeClass?.id, activeClass?.name, gbSession.sessionId]);

  const validCampusIds = useMemo(
    () => new Set(db.campuses.map((c) => c.id)),
    [db.campuses]
  );

  // Hợp nhất máy trong SQLite với phiên LAN thật (đảm bảo máy mới đăng ký chưa gán ghế luôn xuất hiện ngay và không bao giờ bị trùng thẻ theo clientId)
  const mergedMachines = useMemo(() => {
    const sessionByClientId = new Map(
      lanSessions
        .filter((s) => Boolean(s.clientId))
        .map((s) => [s.clientId.trim().toLowerCase(), s] as const)
    );
    const dedupedByKey = new Map<string, (typeof db.machines)[number]>();

    const pickBetterCampus = (
      aCampus: string | undefined,
      bCampus: string | undefined
    ): string => {
      const aPh = !aCampus || isPlaceholderCampusId(aCampus, activeCampus?.id);
      const bPh = !bCampus || isPlaceholderCampusId(bCampus, activeCampus?.id);
      if (!aPh && bPh) return aCampus!;
      if (aPh && !bPh) return bCampus!;
      return aCampus || bCampus || activeCampus?.id || 'campus_default';
    };

    for (const m of db.machines) {
      const rawIdLower = m.id.trim().toLowerCase();
      const macLower = (m.macAddress ?? '').trim().toLowerCase();
      const sess =
        sessionByClientId.get(rawIdLower) ??
        (macLower ? sessionByClientId.get(macLower) : undefined);
      const canonicalKey = (sess?.clientId ?? m.id).trim().toLowerCase();

      const resolvedCampus = sess
        ? sess.campusAssignedBy === 'teacher' && sess.campusId
          ? sess.campusId
          : !m.campusId || isPlaceholderCampusId(m.campusId, activeCampus?.id)
          ? resolveEffectiveCampusId(sess.campusId, activeCampus?.id) ?? m.campusId
          : m.campusId
        : m.campusId;

      const candidate = sess
        ? {
            ...m,
            id: sess.clientId,
            code: sess.machineName || m.code,
            ipAddress: sess.ipAddress || m.ipAddress,
            macAddress: m.macAddress || sess.clientId,
            campusId: resolvedCampus,
            powerState: (sess.status === 'online' ? 'online' : 'offline') as
              | 'online'
              | 'offline',
            networkOk: sess.status === 'online',
          }
        : m;

      const existing = dedupedByKey.get(canonicalKey);
      if (!existing) {
        dedupedByKey.set(canonicalKey, candidate);
      } else {
        const preferCandidateOnline =
          candidate.powerState === 'online' && existing.powerState !== 'online';
        const base = preferCandidateOnline ? candidate : existing;
        const other = preferCandidateOnline ? existing : candidate;
        dedupedByKey.set(canonicalKey, {
          ...other,
          ...base,
          campusId: pickBetterCampus(base.campusId, other.campusId),
          code:
            base.code && !base.code.includes('-')
              ? base.code
              : other.code || base.code,
        });
      }
    }

    for (const s of lanSessions) {
      if (!s.clientId) continue;
      const cidLower = s.clientId.trim().toLowerCase();
      if (dedupedByKey.has(cidLower)) continue;
      const candidateCampus =
        s.campusAssignedBy === 'teacher' && s.campusId
          ? s.campusId
          : resolveEffectiveCampusId(s.campusId, activeCampus?.id);
      const resolvedCampusId =
        candidateCampus && validCampusIds.has(candidateCampus)
          ? candidateCampus
          : activeCampus?.id ?? 'campus_default';
      dedupedByKey.set(cidLower, {
        id: s.clientId,
        campusId: resolvedCampusId,
        code: s.machineName || s.clientId,
        ipAddress: s.ipAddress || 'unknown',
        macAddress: s.clientId,
        seatCount: 1,
        powerState: s.status === 'online' ? 'online' : 'offline',
        controlState: 'normal',
        internetBlocked: false,
        muted: false,
        activeApp: s.status === 'online' ? 'Màn hình nền' : 'Ngoại tuyến',
        cpuUsage: 0,
        ramUsage: 0,
        networkOk: s.status === 'online',
        lastHeartbeat: s.lastSeenAt || new Date().toISOString(),
      });
    }

    return Array.from(dedupedByKey.values());
  }, [db.machines, lanSessions, activeCampus?.id, validCampusIds]);

  // Bộ lọc mềm cho máy con: mặc định theo activeCampus.id (kèm xử lý default-campus), nhưng có tùy chọn "Xem tất cả phân hiệu"
  const campusMachines = useMemo(() => {
    const filtered = viewAllCampuses
      ? mergedMachines
      : mergedMachines.filter(
          (m) =>
            !activeCampus?.id ||
            !m.campusId ||
            m.campusId === activeCampus.id ||
            isPlaceholderCampusId(m.campusId, activeCampus.id) ||
            !validCampusIds.has(m.campusId)
        );
    return [...filtered].sort((a, b) => {
      if (sortMode === 'online_first') {
        return (b.powerState === 'online' ? 1 : 0) - (a.powerState === 'online' ? 1 : 0);
      }
      if (sortMode === 'cpu_desc') {
        return b.cpuUsage - a.cpuUsage;
      }
      return a.code.localeCompare(b.code);
    });
  }, [mergedMachines, activeCampus?.id, viewAllCampuses, sortMode, validCampusIds]);

  const crossCampusOnlineCount = useMemo(() => {
    if (!activeCampus?.id) return 0;
    const isMachineOnline = (id: string, code: string, fallbackOnline: boolean) => {
      const idLower = id.trim().toLowerCase();
      const codeLower = code.trim().toLowerCase();
      const sess =
        lanSessions.find((s) => s.clientId === id) ??
        lanSessions.find((s) => s.clientId.toLowerCase() === idLower) ??
        lanSessions.find(
          (s) =>
            (codeLower && s.clientId.toLowerCase() === codeLower) ||
            (codeLower && s.machineName.toLowerCase() === codeLower) ||
            s.machineName.toLowerCase() === idLower
        );
      return sess ? sess.status === 'online' : fallbackOnline;
    };

    const countedIds = new Set<string>();
    let count = 0;
    for (const m of mergedMachines) {
      if (
        m.campusId &&
        validCampusIds.has(m.campusId) &&
        m.campusId !== activeCampus.id &&
        !isPlaceholderCampusId(m.campusId, activeCampus.id)
      ) {
        if (isMachineOnline(m.id, m.code, m.powerState === 'online')) {
          count += 1;
          countedIds.add(m.id.toLowerCase());
          countedIds.add(m.code.toLowerCase());
        }
      }
    }
    return count;
  }, [mergedMachines, lanSessions, activeCampus?.id, validCampusIds]);

  const activeClassStudentCount = useMemo(
    () => (activeClass ? db.students.filter((s) => s.classId === activeClass.id).length : 0),
    [db.students, activeClass]
  );

  const onlineCount = useMemo(() => {
    return campusMachines.filter((m) => {
      const idLower = m.id.trim().toLowerCase();
      const codeLower = m.code.trim().toLowerCase();
      const sess =
        lanSessions.find((s) => s.clientId === m.id) ??
        lanSessions.find((s) => s.clientId.toLowerCase() === idLower) ??
        lanSessions.find(
          (s) =>
            (codeLower && s.clientId.toLowerCase() === codeLower) ||
            (codeLower && s.machineName.toLowerCase() === codeLower) ||
            s.machineName.toLowerCase() === idLower
        );
      return sess ? sess.status === 'online' : m.powerState === 'online';
    }).length;
  }, [campusMachines, lanSessions]);

  const offlineCount = campusMachines.length - onlineCount;
  const pendingHelpCount = useMemo(
    () => db.help_requests.filter((h) => h.status !== 'resolved').length,
    [db.help_requests]
  );

  const effectiveTargetIds = useMemo(() => {
    if (targetScope === 'selected' && selectedMachineIds.length > 0) {
      return selectedMachineIds;
    }
    // Tách máy mẫu (sample_pc_*) chưa kết nối LAN khỏi phạm vi gửi lệnh toàn phòng
    const registeredLanIds = new Set(lanSessions.map((s) => s.clientId.toLowerCase()));
    return campusMachines
      .filter((m) => !(isSampleMachineId(m.id) && !registeredLanIds.has(m.id.toLowerCase())))
      .map((m) => m.id);
  }, [targetScope, selectedMachineIds, campusMachines, lanSessions]);

  const toggleMachineSelection = (machineId: string) => {
    setSelectedMachineIds((prev) =>
      prev.includes(machineId)
        ? prev.filter((id) => id !== machineId)
        : [...prev, machineId]
    );
  };

  return {
    modules,
    campuses: db.campuses,
    activeCampus,
    selectedCampusId,
    setSelectedCampusId: (id: string) => {
      uiBridge.selectCampusAndIsolate(id);
    },
    campusClasses,
    activeClass,
    activeClassStudentCount,
    campusMachines,
    allMachinesRaw: db.machines,
    viewAllCampuses,
    setViewAllCampuses,
    crossCampusOnlineCount,
    onlineCount,
    offlineCount,
    pendingHelpCount,
    sortMode,
    setSortMode,
    imageQuality,
    setImageQuality,
    targetScope,
    setTargetScope,
    selectedMachineIds,
    setSelectedMachineIds,
    toggleMachineSelection,
    effectiveTargetIds,
  };
}


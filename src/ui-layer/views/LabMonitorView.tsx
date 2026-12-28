import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  AppWindow,
  BellRing,
  Building2,
  Cast,
  Cpu,
  Eraser,
  Eye,
  EyeOff,
  FileInput,
  FileOutput,
  Globe,
  GlobeLock,
  Hand,
  Keyboard,
  Lock,
  MessageSquare,
  Monitor,
  Power,
  RefreshCw,
  RotateCw,
  Trash2,
  Unlock,
  UserCheck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { eventBus } from '../../core/event-bus/EventBus';
import { sqliteStorage } from '../../core/storage-sqlite/SqliteStorage';
import { MachineRow } from '../../core/types';
import { useLabMonitorAdapter } from '../../domain-logic/modules/lab-monitor-control/logic/monitorLogic';
import { classMonitorController } from '../../class-management/logic/class-monitor/class-monitor.service';
import {
  CaptureIntervalMode,
  MonitorCommandType,
  MonitorMachineNode,
  StudentAgentUiMode,
} from '../../class-management/logic/class-monitor/types';
import { RemoteViewerModal } from '../../class-management/ui/views/RemoteViewerModal';
import {
  browserLanBridgeClient,
  LAN_COMMAND_TRANSPORT_EVENT,
  LAN_CURSOR_STATE_EVENT,
  LAN_SESSIONS_SYNCED_EVENT,
  LanCommandTransportResult,
  LanCursorStateSnapshot,
  LanScreenFrameSnapshot,
} from '../../network-connector/lan-bridge/browserLanBridgeClient';
import {
  isSampleMachineId,
  RemoteCssCursor,
  resolveEffectiveSessionId,
} from '../../network-connector/lan-bridge/protocol';
import { ActionButton } from '../components/ActionButton';
import { MachineCard } from '../components/MachineCard';
import { useUiTheme } from '../themes/ThemeContext';
import { uiBridge, useOptionalSharedUiBridge } from '../ui-bridge/UiBridgeProvider';

export const LabMonitorView: React.FC = () => {
  const { viewModel, actions } = useLabMonitorAdapter();
  const { sectionGap, settings } = useUiTheme();
  const sharedBridge = useOptionalSharedUiBridge();

  const [ackWarnings, setAckWarnings] = useState<Record<string, string>>({});
  const [contextMenu, setContextMenu] = useState<{
    machine: MachineRow;
    x: number;
    y: number;
  } | null>(null);
  const [menuFeedback, setMenuFeedback] = useState<{
    message: string;
    tone: 'success' | 'warning' | 'error';
  } | null>(null);
  const [liveFrames, setLiveFrames] = useState<Map<string, LanScreenFrameSnapshot>>(
    () => browserLanBridgeClient.getAllLatestScreenFrames()
  );
  const [lanSessions, setLanSessions] = useState(() =>
    browserLanBridgeClient.getSessions()
  );
  const [unsupportedWarnings, setUnsupportedWarnings] = useState<Record<string, string>>({});
  const [monitorSnap, setMonitorSnap] = useState(() => classMonitorController.getState());
  const [viewerState, setViewerState] = useState<{
    machineId: string;
    mode: 'view_only' | 'control';
    disconnectedNotice: string | null;
  } | null>(null);
  const [remoteCursorCss, setRemoteCursorCss] = useState<RemoteCssCursor>('default');
  const [remoteDpiScale, setRemoteDpiScale] = useState<number | undefined>(undefined);

  useEffect(() => {
    const unsubFrames = browserLanBridgeClient.subscribeScreenFrames((frames) => {
      setLiveFrames(frames);
    });
    const offSessions = eventBus.on<{
      sessions?: ReturnType<typeof browserLanBridgeClient.getSessions>;
    }>('lab-monitor-view', LAN_SESSIONS_SYNCED_EVENT, (env) => {
      setLanSessions(env.payload?.sessions ?? browserLanBridgeClient.getSessions());
    });
    const unsubMonitor = classMonitorController.subscribe(() => {
      setMonitorSnap(classMonitorController.getState());
    });
    const unsubLockSync = classMonitorController.subscribeLockSync(() => {
      const allRows = sqliteStorage.getAll('machines');
      for (const row of allRows) {
        const entry =
          classMonitorController.getClientLockAck(row.id) ??
          classMonitorController.getClientLockAck(row.code);
        if (!entry?.state) continue;
        const nextCtrl = entry.state === 'locked' ? 'locked' : 'normal';
        if (row.controlState !== nextCtrl) {
          sqliteStorage.update('machines', row.id, {
            controlState: nextCtrl,
            activeApp: nextCtrl === 'locked' ? 'Màn hình khóa' : 'Scratch 3.0',
          });
        }
      }
    });
    return () => {
      unsubFrames();
      offSessions();
      unsubMonitor();
      unsubLockSync();
    };
  }, []);

  useEffect(() => {
    const offAck = eventBus.on<Record<string, unknown>>('lab-monitor-view', 'command.ack', (env) => {
      const raw = env.payload ?? {};
      const nested =
        typeof raw.data === 'object' && raw.data !== null && !Array.isArray(raw.data)
          ? (raw.data as Record<string, unknown>)
          : raw;
      const status = typeof nested.status === 'string' ? nested.status.trim().toLowerCase() : '';
      const ackErrorCode =
        (typeof nested.errorCode === 'string' && nested.errorCode.trim().toUpperCase()) ||
        (typeof raw.errorCode === 'string' && raw.errorCode.trim().toUpperCase()) ||
        '';
      const isError =
        status === 'error' ||
        status === 'failed' ||
        status === 'timeout' ||
        status === 'unsupported_command' ||
        ackErrorCode === 'UNSUPPORTED_COMMAND' ||
        nested.ok === false ||
        nested.success === false;
      const isOk =
        !isError &&
        (status === 'ok' || status === 'success' || nested.ok === true || nested.success === true);
      if (!isError && !isOk) return;
      const reqId =
        (typeof raw.requestId === 'string' && raw.requestId.trim()) ||
        (typeof nested.requestId === 'string' && nested.requestId.trim()) ||
        (typeof env.correlationId === 'string' && env.correlationId.trim()) ||
        (typeof raw.correlationId === 'string' && raw.correlationId.trim()) ||
        (typeof nested.helpId === 'string' && nested.helpId.trim()) ||
        '';
      if (!reqId) return;
      const ackClientId =
        (typeof raw.clientId === 'string' && raw.clientId.trim()) ||
        (typeof env.targetMachineIds?.[0] === 'string' && env.targetMachineIds[0].trim()) ||
        '';
      if (isOk) {
        const ackLockEntry = ackClientId
          ? classMonitorController.getClientLockAck(ackClientId)
          : undefined;
        if (ackClientId && ackLockEntry?.state) {
          const allRows = sqliteStorage.getAll('machines');
          const matched =
            allRows.find((r) => r.id === ackClientId) ??
            allRows.find((r) => r.code.toLowerCase() === ackClientId.toLowerCase());
          if (matched) {
            sqliteStorage.update('machines', matched.id, {
              controlState: ackLockEntry.state === 'locked' ? 'locked' : 'normal',
              activeApp: ackLockEntry.state === 'locked' ? 'Màn hình khóa' : 'Scratch 3.0',
            });
          }
        }
        setAckWarnings((prev) => {
          if (!(reqId in prev)) return prev;
          const next = { ...prev };
          delete next[reqId];
          return next;
        });
        setMenuFeedback({
          message: `ACK OK (${reqId})`,
          tone: 'success',
        });
        return;
      }
      const failedCommand =
        (typeof nested.failedCommand === 'string' && nested.failedCommand.trim()) ||
        (typeof nested.commandType === 'string' && nested.commandType.trim()) ||
        (typeof nested.command === 'string' && nested.command.trim()) ||
        '';
      const reason =
        (typeof nested.reason === 'string' && nested.reason.trim()) ||
        (typeof nested.detail === 'string' && nested.detail.trim()) ||
        ackErrorCode ||
        'Máy con phản hồi lỗi ACK';
      const isHoverReq =
        reqId.startsWith('hover_boost_') || reqId.startsWith('hover_restore_');
      if (isHoverReq) {
        if (ackErrorCode === 'UNSUPPORTED_COMMAND' || status === 'unsupported_command') {
          if (ackClientId) {
            setUnsupportedWarnings((prev) => ({
              ...prev,
              [ackClientId]: `Bản LapClient/DclapClient cũ chưa hỗ trợ '${failedCommand || 'capture.config'}' — giữ khung ảnh thường khi hover.`,
            }));
          }
        }
        return;
      }
      if (ackErrorCode === 'REMOTE_CONTROL_DISABLED') {
        const warnText =
          'Máy con đang tắt quyền điều khiển từ xa (REMOTE_CONTROL_DISABLED) — đã khóa gửi thao tác.';
        if (ackClientId) {
          setUnsupportedWarnings((prev) => ({
            ...prev,
            [ackClientId]: warnText,
          }));
        }
        setMenuFeedback({
          message: `${ackClientId || reqId}: ${warnText}`,
          tone: 'warning',
        });
        return;
      }
      if (ackErrorCode === 'UNSUPPORTED_COMMAND' || status === 'unsupported_command') {
        const warnText = `Bản LapClient/DclapClient cũ chưa hỗ trợ '${failedCommand || 'capture.config'}' — đã chuyển sang lệnh tương thích.`;
        if (ackClientId) {
          setUnsupportedWarnings((prev) => ({
            ...prev,
            [ackClientId]: warnText,
          }));
        }
        setMenuFeedback({
          message: `${ackClientId || reqId}: ${warnText}`,
          tone: 'warning',
        });
        return;
      }
      setAckWarnings((prev) => ({
        ...prev,
        [reqId]: `ACK lỗi (${reqId}): ${reason}`,
      }));
      setMenuFeedback({
        message: `ACK lỗi (${reqId}): ${reason}`,
        tone: 'error',
      });
    });

    const onWindowBlur = () => {
      classMonitorController.stopHoverPreview();
    };
    window.addEventListener('blur', onWindowBlur);

    const offTransport = eventBus.on<LanCommandTransportResult>(
      'lab-monitor-view',
      LAN_COMMAND_TRANSPORT_EVENT,
      (env) => {
        const res = env.payload;
        if (!res) return;
        if (res.summaryOnly) {
          setMenuFeedback({
            message: res.reason || 'Đã bỏ qua máy giả lập / chưa đăng ký LAN.',
            tone: 'warning',
          });
          return;
        }
        const key = res.requestId || res.correlationId || env.correlationId || 'tx';
        if (res.status === 'error') {
          const reason = res.reason || res.errorCode || 'Lỗi vận chuyển tới máy con.';
          setAckWarnings((prev) => ({
            ...prev,
            [key]: `Lỗi gửi (${key}): ${reason}`,
          }));
          setMenuFeedback({
            message: `Không gửi được (${res.clientId}): ${reason}`,
            tone: 'error',
          });
        } else if (res.status === 'sent') {
          setAckWarnings((prev) => {
            if (!(key in prev)) return prev;
            const next = { ...prev };
            delete next[key];
            return next;
          });
        }
      }
    );

    return () => {
      window.removeEventListener('blur', onWindowBlur);
      classMonitorController.stopHoverPreview();
      offAck();
      offTransport();
    };
  }, []);

  useEffect(() => {
    const closeMenu = () => setContextMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    window.addEventListener('click', closeMenu);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('click', closeMenu);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    if (!menuFeedback) return;
    const t = setTimeout(() => setMenuFeedback(null), 4000);
    return () => clearTimeout(t);
  }, [menuFeedback]);

  useEffect(() => {
    actions.setStatusFilter('online');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedBridge?.activeCampus?.id, sharedBridge?.activeClass?.id]);

  const allCampusMachines = React.useMemo(
    () => (sharedBridge ? sharedBridge.campusMachines : viewModel.allMachines),
    [sharedBridge, viewModel.allMachines]
  );

  const totalCampusMachinesCount = allCampusMachines.length;

  // Kết hợp bộ lọc trạng thái tại view (tính cả phiên LAN) với bộ lọc Phân hiệu & Sắp xếp từ ContextControlBar
  const displayedMachines = React.useMemo(() => {
    const sessions =
      lanSessions.length > 0 ? lanSessions : browserLanBridgeClient.getSessions();
    const filtered = allCampusMachines.filter((m) => {
      const idLower = m.id.trim().toLowerCase();
      const codeLower = m.code.trim().toLowerCase();
      const session =
        sessions.find((s) => s.clientId === m.id) ??
        sessions.find((s) => s.clientId.toLowerCase() === idLower) ??
        sessions.find(
          (s) =>
            (codeLower && s.clientId.toLowerCase() === codeLower) ||
            (codeLower && s.machineName.toLowerCase() === codeLower) ||
            s.machineName.toLowerCase() === idLower
        );
      const isOnline = session ? session.status === 'online' : m.powerState === 'online';
      if (viewModel.statusFilter === 'online') return isOnline;
      if (viewModel.statusFilter === 'offline') return !isOnline;
      if (viewModel.statusFilter === 'locked') return m.controlState !== 'normal';
      return true;
    });
    const deduped = new Map<string, MachineRow>();
    for (const m of filtered) {
      const idLower = m.id.trim().toLowerCase();
      const codeLower = m.code.trim().toLowerCase();
      const session =
        sessions.find((s) => s.clientId === m.id) ??
        sessions.find((s) => s.clientId.toLowerCase() === idLower) ??
        sessions.find(
          (s) =>
            (codeLower && s.clientId.toLowerCase() === codeLower) ||
            (codeLower && s.machineName.toLowerCase() === codeLower) ||
            s.machineName.toLowerCase() === idLower
        );
      const key = (session?.clientId ?? m.id).trim().toLowerCase();
      const existing = deduped.get(key);
      if (!existing) {
        deduped.set(key, m);
      } else {
        const mOnline = session ? session.status === 'online' : m.powerState === 'online';
        const exOnline = existing.powerState === 'online';
        if (mOnline && !exOnline) {
          deduped.set(key, m);
        }
      }
    }
    const uniqueFiltered = Array.from(deduped.values());
    if (!sharedBridge) return uniqueFiltered;
    return [...uniqueFiltered].sort((a, b) => {
      if (sharedBridge.sortMode === 'online_first') {
        return (b.powerState === 'online' ? 1 : 0) - (a.powerState === 'online' ? 1 : 0);
      }
      if (sharedBridge.sortMode === 'cpu_desc') {
        return b.cpuUsage - a.cpuUsage;
      }
      return a.code.localeCompare(b.code);
    });
  }, [allCampusMachines, viewModel.statusFilter, lanSessions, sharedBridge]);

  const activeSelectedIds = sharedBridge
    ? sharedBridge.selectedMachineIds
    : viewModel.selectedMachineIds;

  const menuTargetIds =
    contextMenu && activeSelectedIds.includes(contextMenu.machine.id)
      ? activeSelectedIds
      : contextMenu
      ? [contextMenu.machine.id]
      : [];
  const isMultiMenu = menuTargetIds.length > 1;

  const handleCardContextMenu = (
    machine: MachineRow,
    e: React.MouseEvent<HTMLDivElement>
  ) => {
    e.preventDefault();
    e.stopPropagation();
    if (!activeSelectedIds.includes(machine.id)) {
      if (sharedBridge) {
        sharedBridge.setSelectedMachineIds([machine.id]);
      }
      actions.clearSelection();
      actions.toggleMachineSelect(machine.id);
    }
    const menuWidth = 264;
    const menuHeight = 520;
    const x = Math.min(e.clientX, Math.max(8, window.innerWidth - menuWidth - 8));
    const y = Math.min(e.clientY, Math.max(8, window.innerHeight - menuHeight - 8));
    setContextMenu({ machine, x, y });
  };

  const formatIntervalLabel = (ms?: number, paused?: boolean) => {
    if (paused || (typeof ms === 'number' && ms <= 0)) return 'Tạm dừng';
    if (typeof ms !== 'number') return undefined;
    return ms >= 1000
      ? `${(ms / 1000).toFixed(ms % 1000 === 0 ? 0 : 1)}s`
      : `${(ms / 1000).toFixed(1)}s`;
  };

  const resolveClientForMachine = (machine: MachineRow) => {
    const sessions =
      lanSessions.length > 0 ? lanSessions : browserLanBridgeClient.getSessions();
    const idLower = machine.id.trim().toLowerCase();
    const codeLower = machine.code.trim().toLowerCase();
    const session =
      sessions.find((s) => s.clientId === machine.id) ??
      sessions.find((s) => s.clientId.toLowerCase() === idLower) ??
      sessions.find(
        (s) =>
          (codeLower && s.clientId.toLowerCase() === codeLower) ||
          (codeLower && s.machineName.toLowerCase() === codeLower) ||
          s.machineName.toLowerCase() === idLower
      );
    const clientId = session?.clientId?.trim() || machine.id.trim();
    const clientLower = clientId.toLowerCase();
    let frame =
      liveFrames.get(clientId) ??
      liveFrames.get(machine.id) ??
      liveFrames.get(machine.code) ??
      browserLanBridgeClient.getLatestScreenFrame(clientId);
    if (!frame) {
      for (const [k, v] of liveFrames.entries()) {
        if (k.toLowerCase() === clientLower || k.toLowerCase() === idLower) {
          frame = v;
          break;
        }
      }
    }
    const frameDiagnostics =
      browserLanBridgeClient.getScreenFrameDiagnostics(clientId) ??
      browserLanBridgeClient.getScreenFrameDiagnostics(machine.id);
    const monitorNode = monitorSnap.machines.find(
      (n) =>
        n.realtime.clientId === clientId ||
        n.realtime.clientId.toLowerCase() === clientLower ||
        n.topology.machineId === machine.id ||
        n.topology.machineName === machine.code
    );
    return { clientId, session, frame, frameDiagnostics, monitorNode };
  };

  const handleOpenRemoteViewer = (machine: MachineRow) => {
    const { clientId, session } = resolveClientForMachine(machine);
    const isOnline = session ? session.status === 'online' : machine.powerState === 'online';
    const targetId = clientId || machine.id;
    // Mở trực tiếp RemoteViewerModal full-screen trong cùng cửa sổ để ẩn thanh địa chỉ localhost & tab trình duyệt
    classMonitorController.stopHoverPreview(machine.id);
    classMonitorController.openRemoteViewer(targetId, {
      initialMode: isOnline ? 'control' : 'view_only',
      qualityPreset: 'auto',
    });
    setRemoteCursorCss('default');
    setRemoteDpiScale(undefined);
    setViewerState({
      machineId: machine.id,
      mode: isOnline ? 'control' : 'view_only',
      disconnectedNotice: !isOnline
        ? 'Máy con đang ngoại tuyến — chỉ xem ảnh cuối cùng (nếu có).'
        : null,
    });
  };

  const viewerMachineNode: MonitorMachineNode | null = React.useMemo(() => {
    if (!viewerState) return null;
    const row =
      allCampusMachines.find((m) => m.id === viewerState.machineId) ??
      viewModel.filteredMachines.find((m) => m.id === viewerState.machineId) ??
      sqliteStorage.getAll('machines').find((m) => m.id === viewerState.machineId);
    if (!row) return null;
    const { clientId, session, frame, monitorNode } = resolveClientForMachine(row);
    const isOnline = session ? session.status === 'online' : row.powerState === 'online';
    if (monitorNode) {
      return {
        ...monitorNode,
        realtime: {
          ...monitorNode.realtime,
          clientId,
          isOnline,
          screenshotFrame:
            frame?.imageData || frame?.url
              ? {
                  ...monitorNode.realtime.screenshotFrame,
                  imageData: frame.imageData || frame.url,
                  url: frame.url,
                  mimeType: frame.mimeType ?? monitorNode.realtime.screenshotFrame.mimeType,
                  width: frame.width ?? monitorNode.realtime.screenshotFrame.width,
                  height: frame.height ?? monitorNode.realtime.screenshotFrame.height,
                  activeApp: frame.activeApp || monitorNode.realtime.screenshotFrame.activeApp,
                  windowTitle: frame.windowTitle ?? monitorNode.realtime.screenshotFrame.windowTitle,
                  openApps: frame.openApps ?? monitorNode.realtime.screenshotFrame.openApps,
                  cpuPct: frame.cpuPct ?? monitorNode.realtime.screenshotFrame.cpuPct,
                  ramPct: frame.ramPct ?? monitorNode.realtime.screenshotFrame.ramPct,
                  capturedAt: frame.capturedAt,
                  lastFrameAt: frame.lastFrameAt || frame.capturedAt,
                  framesRxCount: frame.framesRxCount,
                  bytesRx: frame.bytesRx,
                  lastFrameBytes: frame.lastFrameBytes,
                  lastFrameError: frame.lastFrameError,
                }
              : monitorNode.realtime.screenshotFrame,
        },
      };
    }
    const seatStudentIds = viewModel.seats
      .filter((s) => s.machineId === row.id)
      .map((s) => s.studentId);
    const seatStudents = viewModel.students.filter((st) => seatStudentIds.includes(st.id));
    const seatCount = (Math.min(5, Math.max(1, seatStudents.length || 1))) as 1 | 2 | 3 | 4 | 5;
    const seats = seatStudents.slice(0, 5).map((st, idx) => ({
      seatIndex: (idx + 1) as 1 | 2 | 3 | 4 | 5,
      assignedStudentId: st.id,
      student: {
        studentId: st.id,
        studentCode: st.studentCode,
        studentName: st.fullName,
        studentStatus: 'active' as const,
        noteOrRecordRef: '',
      },
      selectionMode: 'drag-drop' as const,
    }));
    const nowIso = new Date().toISOString();
    return {
      campusId: sharedBridge?.activeCampus?.id || monitorSnap.context.campusId,
      hiddenFromGrid: false,
      appHistory: [],
      topology: {
        machineId: row.id,
        machineName: row.code,
        accountOrHostName: row.code,
        ipAddress: session?.ipAddress || row.ipAddress,
        connectionType: 'LAN',
        latencyMs: 12,
        seatCount,
        seats,
        hardwareInfo: {
          cpu: '-',
          ram: '-',
          disk: '-',
          os: 'Windows',
          macAddress: row.macAddress || '00:00:00:00:00:00',
        },
      },
      realtime: {
        clientId,
        machineId: row.id,
        isOnline,
        powerState: isOnline ? 'on' : 'off',
        lastHeartbeatAt: session?.lastSeenAt || frame?.capturedAt || nowIso,
        fps: frame ? 1 : 0,
        screenshotFrame: {
          imageData: frame?.imageData || frame?.url,
          url: frame?.url,
          mimeType: frame?.mimeType,
          width: frame?.width,
          height: frame?.height,
          activeApp: frame?.activeApp || row.activeApp,
          windowTitle: frame?.windowTitle,
          openApps: frame?.openApps || [],
          cpuPct: frame?.cpuPct ?? row.cpuUsage,
          ramPct: frame?.ramPct ?? row.ramUsage,
          capturedAt: frame?.capturedAt || nowIso,
          lastFrameAt: frame?.lastFrameAt || frame?.capturedAt,
          framesRxCount: frame?.framesRxCount,
          bytesRx: frame?.bytesRx,
          lastFrameBytes: frame?.lastFrameBytes,
          lastFrameError: frame?.lastFrameError,
        },
        helpRequest: {
          hasHelp: false,
        },
        activeLocks: {
          screenLocked: row.controlState === 'locked',
          lockMessage: '',
          screenCurtained: row.controlState === 'screen_blanked',
          inputLocked: row.controlState === 'locked',
          internetBlocked: row.internetBlocked,
          lanConnected: isOnline,
          muted: row.muted,
        },
      },
    };
  }, [viewerState, allCampusMachines, viewModel.filteredMachines, viewModel.seats, viewModel.students, liveFrames, monitorSnap, sharedBridge]);

  useEffect(() => {
    if (!viewerState || !viewerMachineNode) return;
    if (!viewerMachineNode.realtime.isOnline && viewerState.mode === 'control') {
      classMonitorController.restoreClassThumbnailsFromSoloStream({
        keepModalOpen: true,
        disconnectNotice:
          'Mất kết nối tới máy con — đã thoát Solo Stream và khôi phục ảnh thu nhỏ cho toàn lớp.',
      });
      setViewerState((prev) =>
        prev
          ? {
              ...prev,
              mode: 'view_only',
              disconnectedNotice:
                'Mất kết nối tới máy con — đã thoát Solo Stream và khôi phục ảnh thu nhỏ cho toàn lớp.',
            }
          : null
      );
    }
  }, [viewerState, viewerMachineNode]);

  useEffect(() => {
    const targetCid =
      viewerMachineNode?.realtime.clientId || viewerMachineNode?.topology.machineId || '';
    if (!viewerState || !viewerMachineNode?.realtime.isOnline || !targetCid) {
      setRemoteCursorCss('default');
      setRemoteDpiScale(undefined);
      return;
    }
    const existing = browserLanBridgeClient.getLatestCursorState(targetCid);
    setRemoteCursorCss(existing ? existing.cssCursor : 'default');
    setRemoteDpiScale(existing ? existing.dpiScale : undefined);
    const offCursor = eventBus.on<LanCursorStateSnapshot>(
      'lab-monitor-view-cursor',
      LAN_CURSOR_STATE_EVENT,
      (env) => {
        const snap = env.payload;
        if (!snap?.clientId) return;
        if (snap.clientId.trim().toLowerCase() !== targetCid.toLowerCase()) return;
        setRemoteCursorCss(snap.cssCursor ?? 'default');
        setRemoteDpiScale(typeof snap.dpiScale === 'number' ? snap.dpiScale : undefined);
      }
    );
    return () => offCursor();
  }, [viewerState, viewerMachineNode?.realtime.clientId, viewerMachineNode?.topology.machineId, viewerMachineNode?.realtime.isOnline]);

  const isSampleOfflineMachine = (machineId: string): boolean => {
    if (!isSampleMachineId(machineId)) return false;
    const sessions =
      lanSessions.length > 0 ? lanSessions : browserLanBridgeClient.getSessions();
    return !sessions.some((s) => s.clientId.toLowerCase() === machineId.toLowerCase());
  };

  const handleCaptureIntervalChange = (mode: CaptureIntervalMode) => {
    const scopeIds =
      activeSelectedIds.length > 0
        ? activeSelectedIds
        : displayedMachines
            .filter((m) => !isSampleOfflineMachine(m.id))
            .map((m) => m.id);
    const resolvedFromMachines = scopeIds
      .map((id) => {
        const row =
          allCampusMachines.find((m) => m.id === id) ??
          displayedMachines.find((m) => m.id === id) ??
          sqliteStorage.getAll('machines').find((m) => m.id === id);
        return row ? resolveClientForMachine(row).clientId : id;
      })
      .filter(Boolean);
    const onlineSessions = (
      lanSessions.length > 0 ? lanSessions : browserLanBridgeClient.getSessions()
    )
      .filter((s) => s.status === 'online')
      .map((s) => s.clientId);
    const resolvedTargets =
      resolvedFromMachines.length > 0
        ? Array.from(new Set(resolvedFromMachines))
        : Array.from(new Set(onlineSessions));
    const outcome = classMonitorController.setCaptureIntervalMode(mode, resolvedTargets);
    const latestSnap = classMonitorController.getState();
    const modeLabel =
      mode === '500ms'
        ? '0.5 giây'
        : mode === '1000ms'
        ? '1 giây'
        : 'Tự động (theo mạng)';
    if (resolvedTargets.length === 0) {
      setMenuFeedback({
        message: `Đã lưu chu kỳ ảnh (${modeLabel}) — sẽ tự áp dụng ngay khi máy con kết nối LAN.`,
        tone: 'warning',
      });
      return;
    }
    setMenuFeedback({
      message:
        latestSnap.lastToast?.message ??
        outcome.summaryMessage ??
        `Đã cấu hình chu kỳ ảnh (${modeLabel}) cho ${resolvedTargets.length} máy LAN`,
      tone: latestSnap.lastToast?.tone === 'warning' ? 'warning' : 'success',
    });
  };

  const runDispatchCommand = (
    commandType: MonitorCommandType,
    payload?: Record<string, unknown>,
    explicitIds?: string[]
  ) => {
    const ids = explicitIds ?? menuTargetIds;
    setContextMenu(null);
    if (commandType === 'view_control_machine' && ids.length === 1) {
      const targetRow =
        allCampusMachines.find((m) => m.id === ids[0]) ??
        viewModel.filteredMachines.find((m) => m.id === ids[0]) ??
        sqliteStorage.getAll('machines').find((m) => m.id === ids[0]);
      if (targetRow) handleOpenRemoteViewer(targetRow);
    }
    if (ids.length === 0) {
      setMenuFeedback({
        message: 'Không có máy mục tiêu để gửi lệnh (thiếu clientId hợp lệ).',
        tone: 'error',
      });
      return;
    }

    const monitorCtx = classMonitorController.getState().context;
    const currentLanSessions = browserLanBridgeClient.getSessions();
    const resolveMachineAndClient = (id: string) => {
      const row =
        allCampusMachines.find((m) => m.id === id) ??
        viewModel.filteredMachines.find((m) => m.id === id) ??
        sqliteStorage.getAll('machines').find((m) => m.id === id);
      const idLower = id.trim().toLowerCase();
      const codeLower = (row?.code ?? '').trim().toLowerCase();
      const session =
        currentLanSessions.find((s) => s.clientId === id) ??
        currentLanSessions.find((s) => s.clientId.toLowerCase() === idLower) ??
        currentLanSessions.find(
          (s) =>
            (codeLower && s.clientId.toLowerCase() === codeLower) ||
            (codeLower && s.machineName.toLowerCase() === codeLower) ||
            s.machineName.toLowerCase() === idLower
        );
      return {
        machineId: id,
        machineName: row?.code ?? session?.machineName ?? id,
        clientId: session?.clientId?.trim() || id.trim(),
        session,
      };
    };

    const resolvedList = ids.map(resolveMachineAndClient);
    const missingClient = resolvedList.filter((r) => !r.clientId);
    if (missingClient.length === resolvedList.length) {
      setMenuFeedback({
        message: 'Thiếu clientId hợp lệ — không thể phát lệnh tới máy con.',
        tone: 'error',
      });
      return;
    }

    const validClientIds = resolvedList.map((r) => r.clientId).filter(Boolean);
    const activeLanCtx = browserLanBridgeClient.getActiveContext();
    const firstSession = resolvedList.find((r) => r.session)?.session;
    const requestId = `cmd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const sessionMeta = {
      campusId:
        sharedBridge?.activeCampus?.id ||
        activeLanCtx.campusId ||
        firstSession?.campusId ||
        monitorCtx.campusId,
      classId:
        sharedBridge?.activeClass?.id ||
        activeLanCtx.classId ||
        firstSession?.classId ||
        monitorCtx.classId,
      sessionId:
        resolveEffectiveSessionId(
          firstSession?.sessionId,
          activeLanCtx.sessionId,
          monitorCtx.sessionId
        ) || 'default',
    };

    // Đồng bộ trực tiếp trạng thái SQLite của bảng machines (riêng khóa/mở máy chờ command.ack thực tế)
    if (commandType === 'curtain_screen') {
      ids.forEach((id) =>
        sqliteStorage.update('machines', id, {
          controlState: 'screen_blanked',
          activeApp: 'Đã che màn hình',
        })
      );
    } else if (commandType === 'uncurtain_screen') {
      ids.forEach((id) =>
        sqliteStorage.update('machines', id, {
          controlState: 'normal',
          activeApp: 'Scratch 3.0',
        })
      );
    } else if (commandType === 'mute_audio' || commandType === 'unmute_audio') {
      ids.forEach((id) =>
        sqliteStorage.update('machines', id, { muted: commandType === 'mute_audio' })
      );
    } else if (commandType === 'block_internet' || commandType === 'allow_internet') {
      ids.forEach((id) =>
        sqliteStorage.update('machines', id, {
          internetBlocked: commandType === 'block_internet',
        })
      );
    } else if (commandType === 'shutdown_machine') {
      ids.forEach((id) =>
        sqliteStorage.update('machines', id, {
          powerState: 'offline',
          networkOk: false,
          activeApp: 'Đã tắt nguồn',
        })
      );
    } else if (commandType === 'wake_on_lan' || commandType === 'restart_machine') {
      ids.forEach((id) =>
        sqliteStorage.update('machines', id, {
          powerState: 'online',
          networkOk: true,
        })
      );
    } else if (commandType === 'rename_machine' && typeof payload?.newMachineName === 'string') {
      sqliteStorage.update('machines', ids[0], {
        code: payload.newMachineName,
      });
    }

    // Định tuyến toàn bộ lệnh qua cổng chung Command Dispatcher (kèm correlationId, requestId & session)
    const lockControlOverrides =
      commandType === 'lock_machine'
        ? { action: 'set_control', controlState: 'locked' }
        : commandType === 'unlock_machine'
        ? { action: 'set_control', controlState: 'normal' }
        : {};
    const outcome = classMonitorController.dispatchMonitorCommand(
      commandType,
      validClientIds,
      {
        ...lockControlOverrides,
        ...(payload ?? {}),
        requestId,
        correlationId: requestId,
        campusId: sessionMeta.campusId,
        classId: sessionMeta.classId,
        sessionId: sessionMeta.sessionId,
        ...(resolvedList.length === 1
          ? {
              clientId: resolvedList[0].clientId,
              machineName: resolvedList[0].machineName,
            }
          : {}),
      }
    );

    const bridgeReady = browserLanBridgeClient.isConnected();
    const hasOfflineOrUnregistered = resolvedList.some(
      (r) => !r.session || r.session.status !== 'online'
    );
    if (!bridgeReady) {
      setMenuFeedback({
        message: `Đã ghi TX (${outcome.commandId}) nhưng LAN-Bridge chưa kết nối SSE (kiểm tra cổng 8765).`,
        tone: 'error',
      });
    } else if (hasOfflineOrUnregistered) {
      const names = resolvedList
        .filter((r) => !r.session || r.session.status !== 'online')
        .map((r) => `${r.machineName} (${r.clientId})`)
        .join(', ');
      setMenuFeedback({
        message: `Đã ghi TX "${outcome.commandLabel}" (${outcome.commandId}) — máy chưa online/chưa đăng ký LAN: ${names}`,
        tone: 'warning',
      });
    } else {
      setMenuFeedback({
        message: `Đã phát TX "${outcome.commandLabel}" (${outcome.commandId}) tới ${validClientIds.length} máy`,
        tone: 'success',
      });
    }
  };

  const gridColsClass =
    settings.enlargeGridCards || settings.zoomPercent >= 115
      ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
      : settings.zoomPercent <= 85
      ? 'grid-cols-1 sm:grid-cols-3 lg:grid-cols-5'
      : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4';

  return (
    <div className={sectionGap}>
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Lọc trạng thái:
            </span>
            {(
              [
                ['all', `Tất cả (${totalCampusMachinesCount})`],
                ['online', 'Đang bật'],
                ['locked', 'Đang khóa/che'],
                ['offline', 'Tắt nguồn'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => actions.setStatusFilter(key)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  viewModel.statusFilter === key
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
            {sharedBridge && sharedBridge.campuses.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  sharedBridge.setViewAllCampuses(!sharedBridge.viewAllCampuses)
                }
                title="Bật để xem và đối chiếu cả máy con đang gắn phân hiệu khác"
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  sharedBridge.viewAllCampuses
                    ? 'border-indigo-600 bg-indigo-600 text-white'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                <Building2 className="h-3.5 w-3.5" />
                <span>Xem tất cả phân hiệu</span>
                {!sharedBridge.viewAllCampuses && sharedBridge.crossCampusOnlineCount > 0 && (
                  <span className="font-mono text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                    +{sharedBridge.crossCampusOnlineCount}
                  </span>
                )}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-500 dark:text-slate-400 tabular-nums">
              Đang chọn:{' '}
              {activeSelectedIds.length > 0
                ? activeSelectedIds.length
                : 'Toàn phòng'}
            </span>
            <ActionButton
              size="sm"
              onClick={() => {
                const selectable = displayedMachines.filter(
                  (m) => !isSampleOfflineMachine(m.id)
                );
                const nextIds = (selectable.length > 0 ? selectable : displayedMachines).map(
                  (m) => m.id
                );
                if (sharedBridge) {
                  sharedBridge.setSelectedMachineIds(nextIds);
                }
                actions.selectAllVisible();
              }}
            >
              Chọn tất cả
            </ActionButton>
            {activeSelectedIds.length > 0 && (
              <ActionButton
                size="sm"
                onClick={() => {
                  if (sharedBridge) sharedBridge.setSelectedMachineIds([]);
                  actions.clearSelection();
                }}
              >
                Bỏ chọn
              </ActionButton>
            )}
            <select
              aria-label="Chu kỳ gửi ảnh màn hình"
              value={monitorSnap.captureIntervalMode}
              onChange={(e) =>
                handleCaptureIntervalChange(e.target.value as CaptureIntervalMode)
              }
              title="Chu kỳ gửi ảnh màn hình"
              className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-700 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="500ms">Chu kỳ ảnh: 0.5 giây</option>
              <option value="1000ms">Chu kỳ ảnh: 1 giây</option>
              <option value="auto">Chu kỳ ảnh: Tự động (theo mạng)</option>
            </select>
            <ActionButton size="sm" onClick={actions.refreshThumbnails}>
              <RefreshCw className="h-3.5 w-3.5" />
              Làm mới màn hình
            </ActionButton>
          </div>
        </div>
      </div>

      {(() => {
        const getOccupantNames = (machineId: string) => {
          const seatStudentIds = viewModel.seats
            .filter((s) => s.machineId === machineId)
            .map((s) => s.studentId);
          return viewModel.students
            .filter((st) => seatStudentIds.includes(st.id))
            .map((st) => st.fullName);
        };

        const unassignedLanMachines: MachineRow[] = [];
        const assignedMachines: MachineRow[] = [];
        const sampleOfflineMachines: MachineRow[] = [];

        for (const m of displayedMachines) {
          if (isSampleOfflineMachine(m.id)) {
            sampleOfflineMachines.push(m);
          } else if (getOccupantNames(m.id).length === 0) {
            unassignedLanMachines.push(m);
          } else {
            assignedMachines.push(m);
          }
        }

        const renderMachineCard = (machine: MachineRow) => {
          const occupantNames = getOccupantNames(machine.id);
          const { clientId, session, frame, frameDiagnostics, monitorNode } =
            resolveClientForMachine(machine);
          const isSampleOffline = isSampleOfflineMachine(machine.id);
          const isUnassignedSeat = !isSampleOffline && occupantNames.length === 0;
          const isMachineOnline = session
            ? session.status === 'online'
            : machine.powerState === 'online';
          const locks = monitorNode?.realtime.activeLocks;
          const cardMachine: MachineRow = locks
            ? {
                ...machine,
                controlState: locks.screenLocked
                  ? 'locked'
                  : locks.screenCurtained
                  ? 'screen_blanked'
                  : machine.controlState,
                internetBlocked: locks.internetBlocked || machine.internetBlocked,
                muted: locks.muted || machine.muted,
              }
            : machine;
          const cap = monitorNode?.realtime.captureInterval;
          const effectiveIntervalMs =
            cap?.effectiveIntervalMs ??
            (monitorSnap.captureIntervalMode === '500ms'
              ? 500
              : monitorSnap.captureIntervalMode === '1000ms'
              ? 1000
              : 1000);
          const capturePaused = Boolean(cap && cap.effectiveIntervalMs <= 0);
          const captureLabel = cap
            ? formatIntervalLabel(cap.effectiveIntervalMs, cap.effectiveIntervalMs <= 0)
            : monitorSnap.captureIntervalMode === '500ms'
            ? '0.5s'
            : monitorSnap.captureIntervalMode === '1000ms'
            ? '1s'
            : 'Auto';
          const captureTitle = cap
            ? `Chu kỳ hiệu lực: ${captureLabel}`
            : `Chế độ chu kỳ: ${monitorSnap.captureIntervalMode}`;
          const unsupportedWarning =
            cap?.unsupportedNotice ??
            unsupportedWarnings[clientId] ??
            unsupportedWarnings[machine.id] ??
            ((session?.unsupportedCommands?.length ?? 0) > 0
              ? `Bản LapClient/DclapClient cũ chưa hỗ trợ: ${session!.unsupportedCommands!.join(', ')}`
              : undefined);

          const liveFrameView =
            isMachineOnline && (frame || frameDiagnostics || monitorNode?.realtime.screenshotFrame)
              ? {
                  imageData:
                    frame?.imageData ?? monitorNode?.realtime.screenshotFrame.imageData,
                  url: frame?.url ?? monitorNode?.realtime.screenshotFrame.url,
                  mimeType:
                    frame?.mimeType ?? monitorNode?.realtime.screenshotFrame.mimeType,
                  width:
                    frame?.width ?? monitorNode?.realtime.screenshotFrame.width,
                  height:
                    frame?.height ?? monitorNode?.realtime.screenshotFrame.height,
                  activeApp:
                    frame?.activeApp ?? monitorNode?.realtime.screenshotFrame.activeApp,
                  capturedAt:
                    frame?.capturedAt ?? monitorNode?.realtime.screenshotFrame.capturedAt,
                  lastFrameAt:
                    frame?.lastFrameAt ??
                    frameDiagnostics?.lastFrameAt ??
                    monitorNode?.realtime.screenshotFrame.lastFrameAt,
                  framesRxCount:
                    frame?.framesRxCount ??
                    frameDiagnostics?.framesRxCount ??
                    monitorNode?.realtime.screenshotFrame.framesRxCount ??
                    0,
                  bytesRx:
                    frame?.bytesRx ??
                    frameDiagnostics?.bytesRx ??
                    monitorNode?.realtime.screenshotFrame.bytesRx ??
                    0,
                  lastFrameBytes:
                    frame?.lastFrameBytes ??
                    frameDiagnostics?.lastFrameBytes ??
                    monitorNode?.realtime.screenshotFrame.lastFrameBytes ??
                    0,
                  lastFrameError:
                    frame?.lastFrameError ??
                    frameDiagnostics?.lastFrameError ??
                    monitorNode?.realtime.screenshotFrame.lastFrameError,
                }
              : undefined;

          const activeHover = monitorSnap.hoverPreview;
          const hoverTargetId = clientId || machine.id;
          const isHoverPreview = Boolean(
            activeHover &&
              isMachineOnline &&
              (activeHover.clientId.toLowerCase() === hoverTargetId.toLowerCase() ||
                activeHover.machineId.toLowerCase() === machine.id.toLowerCase())
          );

          const matchingHelpReq = viewModel.helpRequests.find(
            (req) =>
              req.status !== 'resolved' &&
              (req.machineId === machine.id ||
                req.machineId === clientId ||
                req.machineCode.toLowerCase() === machine.code.toLowerCase())
          );
          const hasPendingHelp = Boolean(
            (monitorNode?.realtime.helpRequest.hasHelp &&
              monitorNode.realtime.helpRequest.helpStatus === 'pending') ||
              matchingHelpReq
          );
          const helpMessage =
            monitorNode?.realtime.helpRequest.helpMessage || matchingHelpReq?.message;

          const campusBadge =
            sharedBridge &&
            sharedBridge.activeCampus &&
            machine.campusId &&
            machine.campusId !== sharedBridge.activeCampus.id
              ? sharedBridge.campuses.find((c) => c.id === machine.campusId)?.code ||
                machine.campusId
              : undefined;

          return (
            <MachineCard
              key={machine.id}
              machine={cardMachine}
              isSelected={activeSelectedIds.includes(machine.id)}
              occupantNames={occupantNames}
              isOnline={isMachineOnline}
              isSampleOffline={isSampleOffline}
              isUnassignedSeat={isUnassignedSeat}
              isHoverPreview={isHoverPreview}
              hoverPreviewReceivedHd={isHoverPreview ? activeHover?.receivedHdFrame : false}
              hoverPreviewUnsupported={
                isHoverPreview ? Boolean(activeHover?.unsupportedFallback) : false
              }
              helpRequested={hasPendingHelp}
              helpMessage={helpMessage}
              liveFrame={liveFrameView}
              effectiveIntervalMs={isMachineOnline ? effectiveIntervalMs : undefined}
              capturePaused={capturePaused}
              captureLabel={isMachineOnline ? captureLabel : undefined}
              captureTitle={captureTitle}
              unsupportedWarning={unsupportedWarning}
              campusBadge={campusBadge}
              onHoverStart={() => classMonitorController.startHoverPreview(hoverTargetId)}
              onHoverEnd={() => classMonitorController.stopHoverPreview(hoverTargetId)}
              onDoubleClick={() => handleOpenRemoteViewer(cardMachine)}
              onToggle={(ev) => {
                if (ev && (ev.ctrlKey || ev.metaKey || ev.shiftKey)) {
                  if (sharedBridge) {
                    sharedBridge.toggleMachineSelection(machine.id);
                  }
                  actions.toggleMachineSelect(machine.id);
                  return;
                }
                if (sharedBridge) {
                  sharedBridge.toggleMachineSelection(machine.id);
                }
                actions.toggleMachineSelect(machine.id);
              }}
              onContextMenu={(ev) => handleCardContextMenu(cardMachine, ev)}
            />
          );
        };

        if (displayedMachines.length === 0) {
          return (
            <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/80 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Chưa có máy con nào đang bật trong phân hiệu này (chờ máy con gửi client.register qua LAN-Bridge hoặc chọn tab &quot;Tất cả&quot;).
            </div>
          );
        }

        const hasMultipleGroups =
          (unassignedLanMachines.length > 0 ? 1 : 0) +
            (assignedMachines.length > 0 ? 1 : 0) +
            (sampleOfflineMachines.length > 0 ? 1 : 0) >
          1;

        return (
          <div
            className="space-y-4"
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
          >
            {unassignedLanMachines.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-sky-700 dark:text-sky-300">
                  <span>
                    Máy mới kết nối / Chưa gán ghế ({unassignedLanMachines.length})
                  </span>
                </div>
                <div className={`grid ${gridColsClass} gap-4`}>
                  {unassignedLanMachines.map(renderMachineCard)}
                </div>
              </div>
            )}

            {assignedMachines.length > 0 && (
              <div className="space-y-2">
                {hasMultipleGroups && (
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Máy trạm đã gán ghế ({assignedMachines.length})
                  </div>
                )}
                <div className={`grid ${gridColsClass} gap-4`}>
                  {assignedMachines.map(renderMachineCard)}
                </div>
              </div>
            )}

            {sampleOfflineMachines.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Mẫu / Chưa kết nối LAN ({sampleOfflineMachines.length})
                </div>
                <div className={`grid ${gridColsClass} gap-4`}>
                  {sampleOfflineMachines.map(renderMachineCard)}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {menuFeedback && (
        <div
          className={`fixed right-4 bottom-4 z-50 max-w-md rounded-lg border px-3.5 py-2 text-xs text-white shadow-xl ${
            menuFeedback.tone === 'error'
              ? 'border-rose-500/70 bg-rose-950/95'
              : menuFeedback.tone === 'warning'
              ? 'border-amber-500/70 bg-amber-950/95'
              : 'border-emerald-500/60 bg-slate-900/95'
          }`}
        >
          {menuFeedback.message}
        </div>
      )}

      {contextMenu && (
        <div
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          style={{ left: contextMenu.x, top: contextMenu.y }}
          className="fixed z-50 max-h-[calc(100vh-16px)] w-64 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1.5 text-xs shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        >
          <div className="mb-1 border-b border-slate-100 px-3 pb-1.5 font-semibold text-slate-800 dark:border-slate-800 dark:text-slate-100">
            {isMultiMenu
              ? `${menuTargetIds.length} máy đang chọn`
              : contextMenu.machine.code}
          </div>

          <LabMenuSection label="1. Màn hình & hiển thị">
            <LabMenuItem
              icon={
                contextMenu.machine.controlState === 'locked' ? (
                  <Unlock className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Lock className="h-3.5 w-3.5 text-amber-600" />
                )
              }
              label={
                contextMenu.machine.controlState === 'locked'
                  ? 'Mở khóa máy'
                  : 'Khóa máy (fail-safe)'
              }
              onClick={() =>
                runDispatchCommand(
                  contextMenu.machine.controlState === 'locked'
                    ? 'unlock_machine'
                    : 'lock_machine'
                )
              }
            />
            <LabMenuItem
              icon={<Keyboard className="h-3.5 w-3.5" />}
              label="Khóa chuột & bàn phím"
              onClick={() => runDispatchCommand('lock_input')}
            />
            <LabMenuItem
              icon={
                contextMenu.machine.controlState === 'screen_blanked' ? (
                  <Eye className="h-3.5 w-3.5" />
                ) : (
                  <EyeOff className="h-3.5 w-3.5" />
                )
              }
              label={
                contextMenu.machine.controlState === 'screen_blanked'
                  ? 'Tắt che màn hình'
                  : 'Che màn hình đen'
              }
              onClick={() =>
                runDispatchCommand(
                  contextMenu.machine.controlState === 'screen_blanked'
                    ? 'uncurtain_screen'
                    : 'curtain_screen'
                )
              }
            />
            <LabMenuItem
              icon={
                contextMenu.machine.muted ? (
                  <Volume2 className="h-3.5 w-3.5" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5" />
                )
              }
              label={contextMenu.machine.muted ? 'Mở tiếng' : 'Tắt tiếng'}
              onClick={() =>
                runDispatchCommand(
                  contextMenu.machine.muted ? 'unmute_audio' : 'mute_audio'
                )
              }
            />
            <div className="flex items-center justify-between gap-1 px-3 py-1">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Overlay
              </span>
              <div className="flex items-center gap-0.5">
                {(
                  [
                    { id: 'top_bar', label: 'Thanh trên' },
                    { id: 'corner_widget', label: 'Góc' },
                    { id: 'hidden', label: 'Ẩn' },
                  ] as Array<{ id: StudentAgentUiMode; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      runDispatchCommand('set_overlay_mode', { uiMode: opt.id })
                    }
                    className="rounded border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </LabMenuSection>

          <LabMenuSection label="2. Giám sát & tương tác">
            <LabMenuItem
              icon={<Eye className="h-3.5 w-3.5" />}
              label="Xem lớn / Điều khiển"
              disabled={isMultiMenu}
              onClick={() => runDispatchCommand('view_control_machine')}
            />
            <LabMenuItem
              icon={<Cast className="h-3.5 w-3.5" />}
              label="Chiếu máy này → cả lớp"
              disabled={isMultiMenu || contextMenu.machine.powerState !== 'online'}
              onClick={() =>
                runDispatchCommand('broadcast_from_machine', undefined, [
                  contextMenu.machine.id,
                ])
              }
            />
            <LabMenuItem
              icon={<MessageSquare className="h-3.5 w-3.5" />}
              label="Gửi tin nhắn nhanh"
              onClick={() =>
                runDispatchCommand('send_message', {
                  messageText: 'Thầy cô nhắc các em tập trung thực hành!',
                })
              }
            />
            <LabMenuItem
              icon={<FileOutput className="h-3.5 w-3.5" />}
              label="Chuyển tệp đến máy con"
              onClick={() =>
                runDispatchCommand('transfer_file', { fileName: 'bai-thuc-hanh.pdf' })
              }
            />
            <LabMenuItem
              icon={<FileInput className="h-3.5 w-3.5" />}
              label="Thu bài từ máy con"
              onClick={() =>
                runDispatchCommand('collect_file', { targetFolder: 'Desktop' })
              }
            />
          </LabMenuSection>

          <LabMenuSection label="3. Mạng & ứng dụng">
            <LabMenuItem
              icon={
                contextMenu.machine.internetBlocked ? (
                  <Globe className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <GlobeLock className="h-3.5 w-3.5 text-rose-600" />
                )
              }
              label={
                contextMenu.machine.internetBlocked
                  ? 'Mở Internet'
                  : 'Chặn Internet (giữ LAN)'
              }
              onClick={() =>
                runDispatchCommand(
                  contextMenu.machine.internetBlocked
                    ? 'allow_internet'
                    : 'block_internet'
                )
              }
            />
            <LabMenuItem
              icon={<AppWindow className="h-3.5 w-3.5" />}
              label="Mở ứng dụng / web"
              onClick={() =>
                runDispatchCommand('quick_launch_app_web', {
                  launchType: 'app',
                  launchTarget: 'Scratch 3.0',
                })
              }
            />
            <LabMenuItem
              icon={<Eraser className="h-3.5 w-3.5" />}
              label="Dọn Desktop / Đóng app"
              onClick={() => runDispatchCommand('cleanup_desktop_apps')}
            />
          </LabMenuSection>

          <LabMenuSection label="4. Định danh & chỗ ngồi">
            <LabMenuItem
              icon={<Monitor className="h-3.5 w-3.5" />}
              label="Đổi tên hiển thị"
              disabled={isMultiMenu}
              onClick={() => {
                const nextName = window.prompt(
                  'Nhập tên hiển thị mới cho máy trạm:',
                  contextMenu.machine.code
                );
                if (nextName && nextName.trim()) {
                  runDispatchCommand(
                    'rename_machine',
                    { newMachineName: nextName.trim() },
                    [contextMenu.machine.id]
                  );
                } else {
                  setContextMenu(null);
                }
              }}
            />
            <LabMenuItem
              icon={<UserCheck className="h-3.5 w-3.5" />}
              label="Gán học sinh"
              disabled={isMultiMenu}
              onClick={() => runDispatchCommand('assign_student_seat')}
            />
            <LabMenuItem
              icon={<BellRing className="h-3.5 w-3.5" />}
              label="Nhận diện trên màn hình"
              onClick={() => runDispatchCommand('identify_machine_on_screen')}
            />
            <LabMenuItem
              icon={<Hand className="h-3.5 w-3.5" />}
              label="Yêu cầu tự chọn chỗ ngồi"
              onClick={() => runDispatchCommand('request_self_selection')}
            />
            {sharedBridge && sharedBridge.campuses.length > 0 && (
              <div className="px-3 py-1.5 space-y-1">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <Building2 className="h-3.5 w-3.5" />
                  <span>Gán phân hiệu (giữ clientId)</span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {sharedBridge.campuses.map((c) => {
                    const isCurrent = contextMenu.machine.campusId === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          menuTargetIds.forEach((id) =>
                            uiBridge.reassignMachineCampus(id, c.id)
                          );
                          setContextMenu(null);
                          setMenuFeedback({
                            message: `Đã chuyển ${menuTargetIds.length} máy sang phân hiệu ${c.name} (giữ nguyên clientId).`,
                            tone: 'success',
                          });
                        }}
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                          isCurrent
                            ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {c.code || c.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </LabMenuSection>

          <LabMenuSection label="5. Hệ thống & nguồn điện" noBorder>
            <LabMenuItem
              icon={<Cpu className="h-3.5 w-3.5" />}
              label="Thông tin phần cứng"
              disabled={isMultiMenu}
              onClick={() => runDispatchCommand('view_hardware_info')}
            />
            <LabMenuItem
              icon={<Activity className="h-3.5 w-3.5" />}
              label="Tiến trình đang chạy"
              disabled={isMultiMenu}
              onClick={() => runDispatchCommand('view_processes')}
            />
            <LabMenuItem
              icon={<RotateCw className="h-3.5 w-3.5" />}
              label="Khởi động lại"
              onClick={() => runDispatchCommand('restart_machine')}
            />
            <LabMenuItem
              icon={<Power className="h-3.5 w-3.5 text-rose-600" />}
              label="Tắt nguồn"
              onClick={() => runDispatchCommand('shutdown_machine')}
            />
            <LabMenuItem
              icon={<Power className="h-3.5 w-3.5 text-emerald-600" />}
              label="Bật máy (Wake-on-LAN)"
              onClick={() => runDispatchCommand('wake_on_lan')}
            />
            {contextMenu.machine.powerState === 'offline' && (
              <LabMenuItem
                icon={<Trash2 className="h-3.5 w-3.5 text-rose-600" />}
                label="Ẩn khỏi danh sách ngoại tuyến"
                onClick={() =>
                  runDispatchCommand('remove_this_offline_tile', undefined, [
                    contextMenu.machine.id,
                  ])
                }
              />
            )}
          </LabMenuSection>
        </div>
      )}

      {Object.entries(ackWarnings).length > 0 && (
        <div className="space-y-1">
          {Object.entries(ackWarnings).map(([reqId, message]) => (
            <div
              key={reqId}
              className="flex items-center gap-1.5 rounded border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-200"
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{message}</span>
            </div>
          ))}
        </div>
      )}

      {viewerState && viewerMachineNode && (
        <RemoteViewerModal
          machine={viewerMachineNode}
          mode={viewerState.mode}
          qualityPreset={monitorSnap.remoteViewer.qualityPreset}
          tuningMode={monitorSnap.remoteViewer.tuningMode ?? 'auto'}
          soloStreamActive={
            monitorSnap.remoteViewer.soloStreamActive && viewerMachineNode.realtime.isOnline
          }
          cursorCss={
            monitorSnap.remoteViewer.soloStreamActive && viewerMachineNode.realtime.isOnline
              ? remoteCursorCss
              : 'default'
          }
          dpiScale={
            monitorSnap.remoteViewer.soloStreamActive && viewerMachineNode.realtime.isOnline
              ? remoteDpiScale
              : undefined
          }
          disconnectedNotice={
            monitorSnap.remoteViewer.disconnectedNotice ?? viewerState.disconnectedNotice
          }
          onSetMode={(nextMode) => {
            const effectiveMode =
              nextMode === 'control' && !viewerMachineNode.realtime.isOnline
                ? 'view_only'
                : nextMode;
            classMonitorController.setRemoteViewerMode(effectiveMode);
            setViewerState((prev) =>
              prev
                ? {
                    ...prev,
                    mode: effectiveMode,
                    disconnectedNotice:
                      nextMode === 'control' && !viewerMachineNode.realtime.isOnline
                        ? 'Máy con đang ngoại tuyến — chỉ có thể xem.'
                        : null,
                  }
                : null
            );
          }}
          onSetQualityPreset={(preset) => {
            classMonitorController.setRemoteQualityPreset(preset);
          }}
          onSetTuningMode={(nextTuning) => {
            classMonitorController.setRemoteTuningMode(nextTuning);
          }}
          onApplyAdaptiveCapture={(plan, _metrics, opts) => {
            classMonitorController.applyAdaptiveRemoteCapturePlan(plan, opts);
          }}
          onResetCursor={() => {
            const targetCid =
              viewerMachineNode.realtime.clientId || viewerMachineNode.topology.machineId;
            setRemoteCursorCss('default');
            if (targetCid) {
              browserLanBridgeClient.resetCursorState(targetCid);
            }
          }}
          onSwitchToThumbnail={() => {
            const targetCid =
              viewerMachineNode.realtime.clientId || viewerMachineNode.topology.machineId;
            setRemoteCursorCss('default');
            setRemoteDpiScale(undefined);
            if (targetCid) {
              browserLanBridgeClient.resetCursorState(targetCid);
            }
            try {
              classMonitorController.closeRemoteViewer();
            } finally {
              setViewerState(null);
            }
          }}
          onClose={() => {
            const targetCid =
              viewerMachineNode.realtime.clientId || viewerMachineNode.topology.machineId;
            setRemoteCursorCss('default');
            setRemoteDpiScale(undefined);
            if (targetCid) {
              browserLanBridgeClient.resetCursorState(targetCid);
            }
            try {
              classMonitorController.closeRemoteViewer();
            } finally {
              setViewerState(null);
            }
          }}
          onSendInput={(_machineId, inputEv) => {
            classMonitorController.sendRemoteInput(
              viewerMachineNode.realtime.clientId || viewerMachineNode.topology.machineId,
              inputEv
            );
          }}
          onToggleLock={(machineId, locked) => {
            runDispatchCommand(
              locked ? 'lock_machine' : 'unlock_machine',
              undefined,
              [machineId]
            );
          }}
        />
      )}
    </div>
  );
};

const LabMenuSection: React.FC<{
  label: string;
  noBorder?: boolean;
  children: React.ReactNode;
}> = ({ label, noBorder, children }) => (
  <div
    className={`py-1 ${
      noBorder ? '' : 'border-b border-slate-100 dark:border-slate-800'
    }`}
  >
    <div className="px-3 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
      {label}
    </div>
    {children}
  </div>
);

const LabMenuItem: React.FC<{
  icon: React.ReactNode;
  label: string;
  disabled?: boolean;
  onClick: () => void;
}> = ({ icon, label, disabled, onClick }) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onClick}
    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:text-slate-200 dark:hover:bg-slate-800"
  >
    <span className="shrink-0 text-slate-500 dark:text-slate-400">{icon}</span>
    <span className="truncate">{label}</span>
  </button>
);

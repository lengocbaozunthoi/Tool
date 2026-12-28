import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AppWindow,
  BellRing,
  Cast,
  CheckCircle2,
  Cpu,
  Eraser,
  Eye,
  EyeOff,
  FileInput,
  FileOutput,
  Globe,
  GlobeLock,
  Hand,
  History,
  Keyboard,
  Lock,
  Maximize2,
  MessageSquare,
  Minimize2,
  Monitor,
  Plus,
  Power,
  RotateCcw,
  RotateCw,
  Search,
  Settings,
  Trash2,
  Undo2,
  Unlock,
  UserCheck,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useClassMonitorBridge } from '../../logic/bridge';
import {
  CaptureIntervalMode,
  MonitorCommandType,
  MonitorGridFilter,
  MonitorImageQuality,
  MonitorMachineNode,
  MonitorSortMode,
  SeatIndex,
  StudentAgentUiMode,
} from '../../logic/class-monitor/types';
import { eventBus } from '../../../core/event-bus/EventBus';
import {
  browserLanBridgeClient,
  LAN_CURSOR_STATE_EVENT,
  LanCursorStateSnapshot,
} from '../../../network-connector/lan-bridge/browserLanBridgeClient';
import { RemoteCssCursor } from '../../../network-connector/lan-bridge/protocol';
import { ClassMonitorTile } from './ClassMonitorTile';
import { RemoteViewerModal } from './RemoteViewerModal';

type PromptDialogMode =
  | { type: 'send_message'; targetIds: string[]; title: string }
  | { type: 'transfer_file'; targetIds: string[]; title: string }
  | { type: 'collect_file'; targetIds: string[]; title: string }
  | { type: 'quick_launch'; targetIds: string[]; title: string }
  | { type: 'lock_with_message'; targetIds: string[]; title: string }
  | { type: 'rename_machine'; machineId: string; currentName: string }
  | {
      type: 'assign_student';
      machineId: string;
      machineName: string;
      seatCount: SeatIndex;
      initialSeatIndex: SeatIndex;
    };

type ConfirmActionMode = {
  commandType: MonitorCommandType;
  targetIds?: string[];
  title: string;
  dangerLabel: string;
};

interface MarqueeBox {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  additive: boolean;
}

const BASE_TILE_MIN_WIDTH_PX = 220;
const DRAG_THRESHOLD_PX = 6;

export const ClassMonitorView: React.FC = () => {
  const {
    state,
    hasRealLanClients,
    filteredMachines,
    hiddenCount,
    counts,
    inspectedMachine,
    remoteViewerMachine,
    actions,
  } = useClassMonitorBridge();

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showSettingsPopover, setShowSettingsPopover] = useState(false);
  const [showLogPopover, setShowLogPopover] = useState(false);
  const [peekingMachineId, setPeekingMachineId] = useState<string | null>(null);
  const [lastClickedId, setLastClickedId] = useState<string | null>(null);
  const [remoteCursorCss, setRemoteCursorCss] = useState<RemoteCssCursor>('default');
  const [remoteDpiScale, setRemoteDpiScale] = useState<number | undefined>(undefined);

  useEffect(() => {
    const targetCid =
      remoteViewerMachine?.realtime.clientId || remoteViewerMachine?.topology.machineId || '';
    if (!state.remoteViewer.isOpen || !remoteViewerMachine?.realtime.isOnline || !targetCid) {
      setRemoteCursorCss('default');
      setRemoteDpiScale(undefined);
      return;
    }
    const existing = browserLanBridgeClient.getLatestCursorState(targetCid);
    setRemoteCursorCss(existing ? existing.cssCursor : 'default');
    setRemoteDpiScale(existing ? existing.dpiScale : undefined);
    const offCursor = eventBus.on<LanCursorStateSnapshot>(
      'class-monitor-view-cursor',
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
  }, [
    state.remoteViewer.isOpen,
    remoteViewerMachine?.realtime.clientId,
    remoteViewerMachine?.topology.machineId,
    remoteViewerMachine?.realtime.isOnline,
  ]);

  const [contextMenu, setContextMenu] = useState<{
    machine: MonitorMachineNode;
    x: number;
    y: number;
  } | null>(null);

  const [promptDialog, setPromptDialog] = useState<PromptDialogMode | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmActionMode | null>(null);
  const [inputText, setInputText] = useState('');
  const [launchType, setLaunchType] = useState<'app' | 'url'>('app');
  const [selectedSeatIdx, setSelectedSeatIdx] = useState<SeatIndex>(1);
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');

  // Quét vùng (marquee drag-select)
  const gridContainerRef = useRef<HTMLDivElement | null>(null);
  const [marquee, setMarquee] = useState<MarqueeBox | null>(null);
  const [marqueeHitIds, setMarqueeHitIds] = useState<string[]>([]);
  const marqueeActiveRef = useRef(false);
  const suppressNextClickRef = useRef(false);

  const settingsRef = useRef<HTMLDivElement | null>(null);
  const logPopoverRef = useRef<HTMLDivElement | null>(null);

  // Tự đóng toast sau 7 giây (vẫn đủ thời gian bấm Hoàn tác)
  useEffect(() => {
    if (!state.lastToast) return;
    const t = setTimeout(() => {
      actions.dismissToast();
    }, 7000);
    return () => clearTimeout(t);
  }, [state.lastToast?.id, actions]);

  // Đóng menu chuột phải & popover cài đặt/nhật ký khi bấm ngoài / nhấn Esc
  useEffect(() => {
    const closeMenus = (ev: MouseEvent) => {
      setContextMenu(null);
      if (settingsRef.current && !settingsRef.current.contains(ev.target as Node)) {
        setShowSettingsPopover(false);
      }
      if (logPopoverRef.current && !logPopoverRef.current.contains(ev.target as Node)) {
        setShowLogPopover(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setContextMenu(null);
        setShowSettingsPopover(false);
        setShowLogPopover(false);
        if (isFullscreen && !state.remoteViewer.isOpen && !promptDialog && !confirmDialog) {
          setIsFullscreen(false);
        }
      }
    };
    window.addEventListener('click', closeMenus);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('click', closeMenus);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullscreen, state.remoteViewer.isOpen, promptDialog, confirmDialog]);

  const selectedSet = useMemo(
    () => new Set(state.selectedMachineIds),
    [state.selectedMachineIds]
  );

  const marqueeHitSet = useMemo(() => new Set(marqueeHitIds), [marqueeHitIds]);

  // Chỉ biến CSS --tile-min-w thay đổi kích thước ô máy (không dùng zoom/transform scale lưới)
  const tileMinWidthPx = Math.round(BASE_TILE_MIN_WIDTH_PX * (state.tileZoomPct / 100));

  const gridStyle = useMemo(
    () =>
      ({
        '--tile-min-w': `${tileMinWidthPx}px`,
        gridTemplateColumns: 'repeat(auto-fill, minmax(var(--tile-min-w), 1fr))',
      }) as React.CSSProperties,
    [tileMinWidthPx]
  );

  const scopeLabel =
    state.selectedMachineIds.length > 0
      ? `Áp dụng cho: ${state.selectedMachineIds.length} máy đã chọn`
      : 'Áp dụng cho: tất cả máy';

  // ---- Tương tác chuột trái trên ô máy ----
  const handleTileSelect = useCallback(
    (machineId: string, ev: React.MouseEvent) => {
      setContextMenu(null);
      if (ev.shiftKey && lastClickedId) {
        const idxA = filteredMachines.findIndex((m) => m.topology.machineId === lastClickedId);
        const idxB = filteredMachines.findIndex((m) => m.topology.machineId === machineId);
        if (idxA >= 0 && idxB >= 0) {
          const [start, end] = idxA < idxB ? [idxA, idxB] : [idxB, idxA];
          const rangeIds = filteredMachines
            .slice(start, end + 1)
            .map((m) => m.topology.machineId);
          actions.selectMachines(rangeIds, ev.ctrlKey || ev.metaKey ? 'add' : 'replace');
          return;
        }
      }
      if (ev.ctrlKey || ev.metaKey) {
        actions.selectMachines([machineId], 'toggle');
        setLastClickedId(machineId);
        return;
      }
      actions.selectMachines([machineId], 'replace');
      setLastClickedId(machineId);
    },
    [actions, filteredMachines, lastClickedId]
  );

  const handleTileDoubleClick = useCallback(
    (machineId: string) => {
      // Mở trực tiếp RemoteViewerModal full-screen trong cùng cửa sổ để ẩn thanh địa chỉ localhost & tab trình duyệt
      actions.stopHoverPreview(machineId);
      setRemoteCursorCss('default');
      setRemoteDpiScale(undefined);
      actions.openRemoteViewer(machineId);
    },
    [actions]
  );

  const handleTileContextMenu = useCallback(
    (machine: MonitorMachineNode, ev: React.MouseEvent) => {
      if (!selectedSet.has(machine.topology.machineId)) {
        actions.selectMachines([machine.topology.machineId], 'replace');
        setLastClickedId(machine.topology.machineId);
      }
      const menuWidth = 264;
      const menuHeight = 520;
      const x = Math.min(ev.clientX, Math.max(8, window.innerWidth - menuWidth - 8));
      const y = Math.min(ev.clientY, Math.max(8, window.innerHeight - menuHeight - 8));
      setContextMenu({ machine, x, y });
    },
    [actions, selectedSet]
  );

  const handlePeekStart = useCallback((machineId: string) => {
    setPeekingMachineId(machineId);
  }, []);

  const handlePeekEnd = useCallback(() => {
    setPeekingMachineId(null);
  }, []);

  const handleHoverStart = useCallback(
    (machineId: string) => {
      actions.startHoverPreview(machineId);
    },
    [actions]
  );

  const handleHoverEnd = useCallback(
    (machineId: string) => {
      actions.stopHoverPreview(machineId);
    },
    [actions]
  );

  useEffect(() => {
    const onBlur = () => actions.stopHoverPreview();
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('blur', onBlur);
      actions.stopHoverPreview();
    };
  }, [actions]);

  const handleRetryCommand = useCallback(
    (machineId: string) => {
      actions.retryLastFailedCommand(machineId);
    },
    [actions]
  );

  const remoteViewerIndex = useMemo(() => {
    if (!remoteViewerMachine) return -1;
    return filteredMachines.findIndex(
      (m) => m.topology.machineId === remoteViewerMachine.topology.machineId
    );
  }, [filteredMachines, remoteViewerMachine]);

  const handleNavigateRemotePrev = useMemo(() => {
    if (remoteViewerIndex <= 0) return undefined;
    const prevId = filteredMachines[remoteViewerIndex - 1]?.topology.machineId;
    return prevId ? () => actions.openRemoteViewer(prevId) : undefined;
  }, [filteredMachines, remoteViewerIndex, actions]);

  const handleNavigateRemoteNext = useMemo(() => {
    if (remoteViewerIndex < 0 || remoteViewerIndex >= filteredMachines.length - 1) {
      return undefined;
    }
    const nextId = filteredMachines[remoteViewerIndex + 1]?.topology.machineId;
    return nextId ? () => actions.openRemoteViewer(nextId) : undefined;
  }, [filteredMachines, remoteViewerIndex, actions]);

  // ---- Quét vùng chọn (Marquee drag-select) ----
  const computeIntersectingIds = (box: MarqueeBox): string[] => {
    const container = gridContainerRef.current;
    if (!container) return [];
    const left = Math.min(box.startX, box.currentX);
    const right = Math.max(box.startX, box.currentX);
    const top = Math.min(box.startY, box.currentY);
    const bottom = Math.max(box.startY, box.currentY);
    const tiles = container.querySelectorAll<HTMLElement>('[data-machine-tile="true"]');
    const hit: string[] = [];
    tiles.forEach((tile) => {
      const rect = tile.getBoundingClientRect();
      const intersects =
        rect.left < right && rect.right > left && rect.top < bottom && rect.bottom > top;
      if (intersects) {
        const id = tile.getAttribute('data-machine-id');
        if (id) hit.push(id);
      }
    });
    return hit;
  };

  const handleGridPointerDown = (ev: React.PointerEvent<HTMLDivElement>) => {
    if (ev.button !== 0) return;
    const target = ev.target as HTMLElement;
    const startedOnTile = Boolean(target.closest('[data-machine-tile="true"]'));
    // Chỉ cho phép quét vùng khi kéo từ khoảng trống hoặc giữ Shift/Ctrl
    if (startedOnTile && !ev.shiftKey && !ev.ctrlKey && !ev.metaKey) return;

    const additive = ev.shiftKey || ev.ctrlKey || ev.metaKey;
    marqueeActiveRef.current = false;
    setMarquee({
      startX: ev.clientX,
      startY: ev.clientY,
      currentX: ev.clientX,
      currentY: ev.clientY,
      additive,
    });
  };

  useEffect(() => {
    if (!marquee) return;

    const onMove = (ev: PointerEvent) => {
      const dx = Math.abs(ev.clientX - marquee.startX);
      const dy = Math.abs(ev.clientY - marquee.startY);
      const next: MarqueeBox = {
        ...marquee,
        currentX: ev.clientX,
        currentY: ev.clientY,
      };
      if (!marqueeActiveRef.current && (dx >= DRAG_THRESHOLD_PX || dy >= DRAG_THRESHOLD_PX)) {
        marqueeActiveRef.current = true;
      }
      setMarquee(next);
      if (marqueeActiveRef.current) {
        setMarqueeHitIds(computeIntersectingIds(next));
      }
    };

    const onUp = (ev: PointerEvent) => {
      if (marqueeActiveRef.current) {
        const finalBox: MarqueeBox = {
          ...marquee,
          currentX: ev.clientX,
          currentY: ev.clientY,
        };
        const ids = computeIntersectingIds(finalBox);
        if (ids.length > 0) {
          actions.selectMachines(ids, marquee.additive ? 'add' : 'replace');
        } else if (!marquee.additive) {
          actions.clearSelection();
        }
        // Ngăn sự kiện click ngay sau pointerup xóa mất vùng vừa quét chọn
        suppressNextClickRef.current = true;
      }
      marqueeActiveRef.current = false;
      setMarqueeHitIds([]);
      setMarquee(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [marquee, actions]);

  // Danh sách máy áp dụng khi mở menu chuột phải
  const menuTargetIds = useMemo(() => {
    if (!contextMenu) return [];
    if (selectedSet.has(contextMenu.machine.topology.machineId)) {
      return state.selectedMachineIds;
    }
    return [contextMenu.machine.topology.machineId];
  }, [contextMenu, selectedSet, state.selectedMachineIds]);

  const isMultiMenu = menuTargetIds.length > 1;
  const menuMachine = contextMenu?.machine ?? null;
  const menuHasPendingHelp = Boolean(
    menuMachine?.realtime.helpRequest.hasHelp &&
      menuMachine?.realtime.helpRequest.helpStatus === 'pending'
  );

  const runMenuCommand = (
    cmd: MonitorCommandType,
    payload?: Record<string, unknown>,
    explicitIds?: string[]
  ) => {
    const ids = explicitIds ?? menuTargetIds;
    setContextMenu(null);
    actions.dispatchMonitorCommand(cmd, ids, payload);
  };

  const submitPromptDialog = () => {
    if (!promptDialog) return;
    if (promptDialog.type === 'send_message' && inputText.trim()) {
      actions.dispatchMonitorCommand('send_message', promptDialog.targetIds, {
        messageText: inputText.trim(),
      });
    } else if (promptDialog.type === 'lock_with_message') {
      actions.dispatchMonitorCommand('lock_machine', promptDialog.targetIds, {
        lockMessage: inputText.trim() || undefined,
      });
    } else if (promptDialog.type === 'transfer_file' && inputText.trim()) {
      actions.dispatchMonitorCommand('transfer_file', promptDialog.targetIds, {
        fileName: inputText.trim(),
      });
    } else if (promptDialog.type === 'collect_file' && inputText.trim()) {
      actions.dispatchMonitorCommand('collect_file', promptDialog.targetIds, {
        targetFolder: inputText.trim(),
      });
    } else if (promptDialog.type === 'quick_launch' && inputText.trim()) {
      actions.dispatchMonitorCommand('quick_launch_app_web', promptDialog.targetIds, {
        launchType,
        launchTarget: inputText.trim(),
      });
    } else if (promptDialog.type === 'rename_machine' && inputText.trim()) {
      actions.dispatchMonitorCommand('rename_machine', [promptDialog.machineId], {
        newMachineName: inputText.trim(),
      });
    } else if (promptDialog.type === 'assign_student') {
      actions.dispatchMonitorCommand('assign_student_seat', [promptDialog.machineId], {
        seatIndex: selectedSeatIdx,
        studentId: selectedStudentId || null,
      });
    }
    setPromptDialog(null);
    setInputText('');
  };

  const tabItems: Array<{
    mode: MonitorGridFilter;
    label: string;
    count?: number;
    dotClass?: string;
  }> = [
    {
      mode: 'online',
      label: 'Trực tuyến',
      count: counts.online,
      dotClass: 'bg-emerald-500',
    },
    {
      mode: 'offline',
      label: 'Ngoại tuyến',
      count: counts.offline,
      dotClass: 'bg-slate-400 dark:bg-slate-500',
    },
    {
      mode: 'all',
      label: 'Tất cả',
    },
  ];

  return (
    <div
      className={`flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950 ${
        isFullscreen
          ? 'fixed inset-0 z-40 h-screen rounded-none border-0'
          : 'h-[calc(100vh-14.5rem)] min-h-[520px]'
      }`}
    >
      {/* ==================== VÙNG A: THANH CÔNG CỤ 1 DÒNG ==================== */}
      <header className="flex h-11 shrink-0 items-center justify-between gap-2 overflow-x-auto border-b border-slate-200 bg-white px-3 dark:border-slate-800 dark:bg-slate-900">
        {/* Bên trái: 3 tab kết nối tích hợp */}
        <div className="flex shrink-0 items-center gap-1" role="tablist">
          {tabItems.map((tab) => {
            const active = state.filterMode === tab.mode;
            return (
              <button
                key={tab.mode}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => actions.setFilterMode(tab.mode)}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-slate-900 text-white dark:bg-sky-600 dark:text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                }`}
              >
                {tab.dotClass && (
                  <span className={`h-2 w-2 rounded-full ${tab.dotClass}`} />
                )}
                <span>
                  {tab.label}
                  {typeof tab.count === 'number' ? `: ${tab.count}` : ''}
                </span>
              </button>
            );
          })}
        </div>

        {/* Ở giữa: Tìm kiếm nhanh · Sắp xếp · Chất lượng ảnh · Toàn màn hình */}
        <div className="flex shrink-0 items-center gap-2">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={state.searchQuery}
              onChange={(e) => actions.setSearchQuery(e.target.value)}
              placeholder="Tìm máy / HS..."
              aria-label="Tìm máy hoặc học sinh"
              className="h-7 w-32 rounded-md border border-slate-200 bg-slate-50 pr-6 pl-7 text-xs text-slate-700 outline-none focus:border-sky-500 sm:w-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            />
            {state.searchQuery && (
              <button
                type="button"
                aria-label="Xóa tìm kiếm"
                onClick={() => actions.setSearchQuery('')}
                className="absolute right-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          <select
            aria-label="Sắp xếp"
            value={state.sortMode}
            onChange={(e) => actions.setSortMode(e.target.value as MonitorSortMode)}
            className="h-7 rounded-md border border-slate-200 bg-slate-50 px-2 text-xs text-slate-700 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <option value="name">Sắp xếp: Theo tên máy</option>
            <option value="status">Sắp xếp: Trạng thái</option>
            <option value="help">Sắp xếp: Giơ tay</option>
          </select>

          <select
            aria-label="Chất lượng ảnh"
            value={state.imageQuality}
            onChange={(e) =>
              actions.setImageQuality(e.target.value as MonitorImageQuality)
            }
            className="h-7 rounded-md border border-slate-200 bg-slate-50 px-2 text-xs text-slate-700 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <option value="auto">Tự động theo đường truyền</option>
            <option value="low">Thấp</option>
            <option value="medium">Vừa</option>
            <option value="high">Cao</option>
          </select>

          <select
            aria-label="Chu kỳ gửi ảnh màn hình"
            value={state.captureIntervalMode}
            onChange={(e) =>
              actions.setCaptureIntervalMode(e.target.value as CaptureIntervalMode)
            }
            title="Chu kỳ gửi ảnh màn hình"
            className="h-7 rounded-md border border-slate-200 bg-slate-50 px-2 text-xs text-slate-700 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <option value="500ms">Chu kỳ: 0.5 giây</option>
            <option value="1000ms">Chu kỳ: 1 giây</option>
            <option value="auto">Chu kỳ: Tự động (theo mạng)</option>
          </select>

          <button
            type="button"
            title={isFullscreen ? 'Thu gọn lưới' : 'Toàn màn hình'}
            onClick={() => setIsFullscreen((v) => !v)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
          >
            {isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        {/* Bên phải: Phạm vi áp dụng + 3 nút icon +, ×, ⚙ */}
        <div className="relative flex shrink-0 items-center gap-1.5" ref={settingsRef}>
          <span className="hidden text-xs font-medium text-slate-600 whitespace-nowrap md:inline dark:text-slate-300">
            {scopeLabel}
          </span>

          <button
            type="button"
            title="Chọn tất cả máy đang hiển thị"
            onClick={(e) => {
              if (e.shiftKey && hiddenCount > 0) {
                actions.dispatchMonitorCommand('restore_removed_tiles');
              } else {
                actions.selectAllVisible();
              }
            }}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            title={
              state.selectedMachineIds.length > 0
                ? 'Bỏ chọn máy'
                : 'Ẩn tất cả ô máy ngoại tuyến khỏi lưới'
            }
            onClick={() => {
              if (state.selectedMachineIds.length > 0) {
                actions.clearSelection();
              } else if (counts.offline > 0) {
                setConfirmDialog({
                  commandType: 'remove_all_offline_tiles',
                  title: 'Ẩn tất cả ô máy ngoại tuyến?',
                  dangerLabel: 'Ẩn ô ngoại tuyến',
                });
              }
            }}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            title="Cài đặt hiển thị lưới"
            onClick={(e) => {
              e.stopPropagation();
              setShowSettingsPopover((v) => !v);
            }}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-md border transition-colors ${
              showSettingsPopover
                ? 'border-sky-500 bg-sky-50 text-sky-700 dark:bg-sky-900/30 dark:text-sky-300'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            <Settings className="h-3.5 w-3.5" />
          </button>

          {showSettingsPopover && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute top-9 right-0 z-50 w-64 rounded-lg border border-slate-200 bg-white p-3 shadow-xl dark:border-slate-700 dark:bg-slate-900"
            >
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Hiển thị lưới
              </div>
              <div className="space-y-2 text-xs text-slate-700 dark:text-slate-200">
                <label className="flex cursor-pointer items-center justify-between gap-2">
                  <span>Hiện tên học sinh (khi phóng to)</span>
                  <input
                    type="checkbox"
                    checked={state.gridSettings.showStudentNames}
                    onChange={(e) =>
                      actions.updateGridSettings({ showStudentNames: e.target.checked })
                    }
                    className="accent-sky-600"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between gap-2">
                  <span>Thanh ứng dụng đang mở</span>
                  <input
                    type="checkbox"
                    checked={state.gridSettings.showAppBar}
                    onChange={(e) =>
                      actions.updateGridSettings({ showAppBar: e.target.checked })
                    }
                    className="accent-sky-600"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between gap-2">
                  <span>Độ trễ mạng (khi phóng to)</span>
                  <input
                    type="checkbox"
                    checked={state.gridSettings.showNetworkIndicators}
                    onChange={(e) =>
                      actions.updateGridSettings({
                        showNetworkIndicators: e.target.checked,
                      })
                    }
                    className="accent-sky-600"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between gap-2">
                  <span>Tạm dừng nền khi điều khiển 1 máy</span>
                  <input
                    type="checkbox"
                    checked={state.gridSettings.pauseBackgroundDuringRemote}
                    onChange={(e) =>
                      actions.updateGridSettings({
                        pauseBackgroundDuringRemote: e.target.checked,
                      })
                    }
                    className="accent-sky-600"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between gap-2">
                  <span>Huy hiệu gọn (chỉ biểu tượng)</span>
                  <input
                    type="checkbox"
                    checked={state.gridSettings.compactBadges}
                    onChange={(e) =>
                      actions.updateGridSettings({ compactBadges: e.target.checked })
                    }
                    className="accent-sky-600"
                  />
                </label>
              </div>
              {hiddenCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    actions.dispatchMonitorCommand('restore_removed_tiles');
                    setShowSettingsPopover(false);
                  }}
                  className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Khôi phục {hiddenCount} ô đã ẩn
                </button>
              )}
            </div>
          )}
        </div>
      </header>

      {/* ==================== VÙNG B: LƯỚI ẢNH THU NHỎ ==================== */}
      <div
        ref={gridContainerRef}
        onPointerDown={handleGridPointerDown}
        onClick={() => {
          if (suppressNextClickRef.current) {
            suppressNextClickRef.current = false;
            return;
          }
          if (state.selectedMachineIds.length > 0 && !marqueeActiveRef.current) {
            actions.clearSelection();
          }
        }}
        className="relative flex-1 min-h-0 overflow-y-auto p-3"
      >
        {filteredMachines.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-slate-400 dark:text-slate-500">
            <Monitor className="h-8 w-8 opacity-50" />
            <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
              {state.filterMode === 'online'
                ? 'Chưa có máy trạm nào đang trực tuyến'
                : state.filterMode === 'offline'
                ? 'Không có máy nào đang ngoại tuyến'
                : 'Không có máy trạm nào để hiển thị'}
            </p>
            {hiddenCount > 0 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  actions.dispatchMonitorCommand('restore_removed_tiles');
                }}
                className="mt-1 rounded-md border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Khôi phục {hiddenCount} ô đã ẩn
              </button>
            )}
          </div>
        ) : (
          <div className="grid gap-3" style={gridStyle}>
            {filteredMachines.map((machine) => {
              const mId = machine.topology.machineId;
              const cIdLower = (machine.realtime.clientId || '').toLowerCase();
              const activeHover = state.hoverPreview;
              const isHoverPreview = Boolean(
                activeHover &&
                  (activeHover.machineId === mId ||
                    (cIdLower && activeHover.clientId.toLowerCase() === cIdLower))
              );
              return (
                <ClassMonitorTile
                  key={machine.realtime.clientId || mId}
                  machine={machine}
                  selected={selectedSet.has(mId)}
                  isMarqueeHit={marqueeHitSet.has(mId)}
                  isPeeking={peekingMachineId === mId}
                  isHoverPreview={isHoverPreview}
                  hoverPreviewReceivedHd={isHoverPreview ? activeHover?.receivedHdFrame : false}
                  hoverPreviewUnsupported={
                    isHoverPreview ? Boolean(activeHover?.unsupportedFallback) : false
                  }
                  tileZoomPct={state.tileZoomPct}
                  settings={state.gridSettings}
                  onSelect={handleTileSelect}
                  onDoubleClick={handleTileDoubleClick}
                  onContextMenu={handleTileContextMenu}
                  onPeekStart={handlePeekStart}
                  onPeekEnd={handlePeekEnd}
                  onHoverStart={handleHoverStart}
                  onHoverEnd={handleHoverEnd}
                  onRetryCommand={handleRetryCommand}
                />
              );
            })}
          </div>
        )}

        {/* Hộp quét chọn Marquee */}
        {marquee && marqueeActiveRef.current && (
          <div
            className="pointer-events-none fixed z-50 rounded border border-sky-500 bg-sky-500/15"
            style={{
              left: Math.min(marquee.startX, marquee.currentX),
              top: Math.min(marquee.startY, marquee.currentY),
              width: Math.abs(marquee.currentX - marquee.startX),
              height: Math.abs(marquee.currentY - marquee.startY),
            }}
          />
        )}

        {/* Toast 1 dòng + nút Hoàn tác cho lệnh hàng loạt */}
        {state.lastToast && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="pointer-events-auto sticky bottom-2 z-30 mx-auto mt-3 flex w-fit max-w-full items-center gap-3 rounded-lg border border-slate-700 bg-slate-900/95 px-3.5 py-2 text-xs text-white shadow-xl"
          >
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                state.lastToast.tone === 'warning' ? 'bg-amber-400' : 'bg-emerald-400'
              }`}
            />
            <span className="truncate">{state.lastToast.message}</span>
            {state.lastToast.undoAction && (
              <button
                type="button"
                onClick={() => actions.undoLastCommand()}
                className="inline-flex shrink-0 items-center gap-1 rounded bg-sky-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-sky-500"
              >
                <Undo2 className="h-3 w-3" />
                Hoàn tác
              </button>
            )}
            <button
              type="button"
              onClick={() => actions.dismissToast()}
              className="shrink-0 text-slate-400 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* ==================== VÙNG C: CHÂN TRANG MỎNG 1 DÒNG ==================== */}
      <footer className="relative flex h-9 shrink-0 items-center justify-between gap-3 overflow-x-auto border-t border-slate-200 bg-white px-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
        {/* Thanh trượt kích thước ô máy (CHỈ điều khiển CSS variable --tile-min-w) */}
        <div className="flex shrink-0 items-center gap-2">
          <span className="text-[11px] text-slate-500 whitespace-nowrap dark:text-slate-400">
            Cỡ ô
          </span>
          <input
            type="range"
            min={70}
            max={140}
            step={5}
            value={state.tileZoomPct}
            onChange={(e) => actions.setTileZoomPct(Number(e.target.value))}
            aria-label="Kích thước ô máy"
            className="h-1.5 w-24 cursor-pointer accent-sky-600 sm:w-32"
          />
          <span className="w-8 font-mono text-[11px] text-slate-600 dark:text-slate-300">
            {state.tileZoomPct}%
          </span>
        </div>

        {/* Preset 1 chạm */}
        <div className="flex shrink-0 items-center gap-1 whitespace-nowrap">
          <button
            type="button"
            title="Vào tiết"
            onClick={() => actions.applyPreset('start_class')}
            className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-emerald-950/50 dark:hover:text-emerald-300"
          >
            Vào tiết
          </button>
          <button
            type="button"
            title="Trình chiếu"
            onClick={() => actions.applyPreset('present_mode')}
            className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-sky-50 hover:text-sky-700 hover:border-sky-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-sky-950/50 dark:hover:text-sky-300"
          >
            Trình chiếu
          </button>
          <button
            type="button"
            title="Chặn Net"
            onClick={() => actions.applyPreset('exam_block_net')}
            className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-amber-50 hover:text-amber-700 hover:border-amber-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-amber-950/50 dark:hover:text-amber-300"
          >
            Chặn Net
          </button>
        </div>

        {/* Tổng hợp gọn + Nhật ký hàng loạt có Hoàn tác */}
        <div className="relative flex shrink-0 items-center gap-2.5 whitespace-nowrap" ref={logPopoverRef}>
          {counts.helpPending > 0 && (
            <button
              type="button"
              onClick={() => actions.setSortMode('help')}
              className="inline-flex items-center gap-1 font-medium text-amber-600 hover:underline dark:text-amber-400"
            >
              <Hand className="h-3 w-3" />
              {counts.helpPending} giơ tay
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setShowLogPopover((v) => !v);
            }}
            className="inline-flex items-center gap-1 rounded border border-slate-200 px-1.5 py-0.5 text-[11px] text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <History className="h-3 w-3" />
            <span>Nhật ký ({state.commandLogs.length})</span>
          </button>
          <span className="font-mono text-[11px] font-medium text-slate-700 dark:text-slate-200">
            {counts.online}/{counts.total} máy trực tuyến
          </span>
          {!hasRealLanClients && counts.total > 0 && (
            <span className="text-[11px] text-slate-400">· dữ liệu mẫu</span>
          )}

          {showLogPopover && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="fixed right-4 bottom-12 z-50 w-80 max-w-[calc(100vw-2rem)] rounded-lg border border-slate-200 bg-white p-3 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
            >
              <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-1.5 dark:border-slate-800">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  Nhật ký lệnh hàng loạt
                </span>
                <button
                  type="button"
                  onClick={() => setShowLogPopover(false)}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              {state.commandLogs.length === 0 ? (
                <p className="py-4 text-center text-[11px] text-slate-400">
                  Chưa có lệnh nào được gửi trong phiên này.
                </p>
              ) : (
                <ul className="max-h-60 divide-y divide-slate-100 overflow-y-auto text-[11px] dark:divide-slate-800">
                  {state.commandLogs.slice(0, 20).map((entry) => (
                    <li
                      key={entry.commandId}
                      className="flex items-start justify-between gap-2 py-2"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-slate-800 dark:text-slate-100">
                          {entry.summaryMessage || `${entry.commandLabel} (${entry.successCount}/${entry.results.length})`}
                        </div>
                      </div>
                      {entry.undoAction && (
                        <button
                          type="button"
                          onClick={() => actions.undoCommandOutcome(entry.commandId)}
                          className="inline-flex shrink-0 items-center gap-1 rounded bg-sky-600 px-1.5 py-0.5 text-[10px] font-medium text-white hover:bg-sky-500"
                        >
                          <Undo2 className="h-2.5 w-2.5" />
                          Hoàn tác
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </footer>

      {/* ==================== MENU CHUỘT PHẢI 5 NHÓM ==================== */}
      {contextMenu && menuMachine && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{ left: contextMenu.x, top: contextMenu.y }}
          className="fixed z-50 max-h-[calc(100vh-16px)] w-64 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1.5 text-xs shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        >
          <div className="mb-1 border-b border-slate-100 px-3 pb-1.5 font-semibold text-slate-800 dark:border-slate-800 dark:text-slate-100">
            {isMultiMenu
              ? `${menuTargetIds.length} máy đang chọn`
              : menuMachine.topology.machineName}
          </div>

          {!isMultiMenu && menuMachine.realtime.lastCommandAck?.status === 'error' && (
            <div className="mx-2 mb-1 flex items-center justify-between gap-2 rounded bg-rose-50 px-2 py-1.5 text-[11px] text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
              <span className="truncate">
                Lỗi lệnh: {menuMachine.realtime.lastCommandAck.detail || 'không rõ'}
              </span>
              {menuMachine.realtime.lastCommandAck.commandType && (
                <button
                  type="button"
                  onClick={() => {
                    setContextMenu(null);
                    actions.retryLastFailedCommand(menuMachine.topology.machineId);
                  }}
                  className="shrink-0 rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-medium text-white hover:bg-rose-500"
                >
                  Gửi lại
                </button>
              )}
            </div>
          )}

          {/* Nhóm 1: Màn hình & Chế độ hiển thị */}
          <MenuSection label="Màn hình & Chế độ hiển thị">
            <MenuItem
              icon={<Lock className="h-3.5 w-3.5" />}
              label={
                menuMachine.realtime.activeLocks.screenLocked
                  ? 'Mở khóa màn hình'
                  : 'Khóa màn hình'
              }
              onClick={() =>
                menuMachine.realtime.activeLocks.screenLocked
                  ? runMenuCommand('unlock_machine')
                  : (setContextMenu(null),
                    setInputText(menuMachine.realtime.activeLocks.lockMessage || ''),
                    setPromptDialog({
                      type: 'lock_with_message',
                      targetIds: menuTargetIds,
                      title: 'Khóa màn hình (kèm thông báo)',
                    }))
              }
            />
            <MenuItem
              icon={<Keyboard className="h-3.5 w-3.5" />}
              label={
                menuMachine.realtime.activeLocks.inputLocked
                  ? 'Mở khóa chuột & phím'
                  : 'Khóa chuột & phím'
              }
              onClick={() =>
                runMenuCommand(
                  menuMachine.realtime.activeLocks.inputLocked
                    ? 'unlock_input'
                    : 'lock_input'
                )
              }
            />
            <MenuItem
              icon={
                menuMachine.realtime.activeLocks.screenCurtained ? (
                  <Eye className="h-3.5 w-3.5" />
                ) : (
                  <EyeOff className="h-3.5 w-3.5" />
                )
              }
              label={
                menuMachine.realtime.activeLocks.screenCurtained
                  ? 'Tắt che màn hình'
                  : 'Che màn hình đen'
              }
              onClick={() =>
                runMenuCommand(
                  menuMachine.realtime.activeLocks.screenCurtained
                    ? 'uncurtain_screen'
                    : 'curtain_screen'
                )
              }
            />
            <MenuItem
              icon={
                menuMachine.realtime.activeLocks.muted ? (
                  <Volume2 className="h-3.5 w-3.5" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5" />
                )
              }
              label={
                menuMachine.realtime.activeLocks.muted ? 'Mở tiếng' : 'Tắt tiếng'
              }
              onClick={() =>
                runMenuCommand(
                  menuMachine.realtime.activeLocks.muted ? 'unmute_audio' : 'mute_audio'
                )
              }
            />
            <div className="flex items-center justify-between gap-1 px-3 py-1">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Giao diện con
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
                    onClick={() => runMenuCommand('set_overlay_mode', { uiMode: opt.id })}
                    className="rounded border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </MenuSection>

          {/* Nhóm 2: Giám sát & Tương tác */}
          <MenuSection label="Giám sát & Tương tác">
            <MenuItem
              icon={<Eye className="h-3.5 w-3.5" />}
              label="Xem màn hình lớn / Điều khiển"
              disabled={isMultiMenu}
              onClick={() => {
                setContextMenu(null);
                actions.openRemoteViewer(menuMachine.topology.machineId);
              }}
            />
            <MenuItem
              icon={<Cast className="h-3.5 w-3.5" />}
              label="Trình chiếu máy này → cả lớp"
              disabled={isMultiMenu || !menuMachine.realtime.isOnline}
              onClick={() =>
                runMenuCommand('broadcast_from_machine', undefined, [
                  menuMachine.topology.machineId,
                ])
              }
            />
            <MenuItem
              icon={<MessageSquare className="h-3.5 w-3.5" />}
              label="Gửi thông báo nhanh"
              onClick={() => {
                setContextMenu(null);
                setInputText('');
                setPromptDialog({
                  type: 'send_message',
                  targetIds: menuTargetIds,
                  title: 'Gửi thông báo nhanh',
                });
              }}
            />
            <MenuItem
              icon={<FileOutput className="h-3.5 w-3.5" />}
              label="Chuyển tệp đến máy con"
              onClick={() => {
                setContextMenu(null);
                setInputText('');
                setPromptDialog({
                  type: 'transfer_file',
                  targetIds: menuTargetIds,
                  title: 'Chuyển tệp đến máy con',
                });
              }}
            />
            <MenuItem
              icon={<FileInput className="h-3.5 w-3.5" />}
              label="Thu bài từ máy con"
              onClick={() => {
                setContextMenu(null);
                setInputText('Desktop');
                setPromptDialog({
                  type: 'collect_file',
                  targetIds: menuTargetIds,
                  title: 'Thu bài từ máy con',
                });
              }}
            />
            {menuHasPendingHelp && (
              <MenuItem
                icon={<CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />}
                label="Đánh dấu đã hỗ trợ"
                onClick={() => runMenuCommand('resolve_help')}
              />
            )}
          </MenuSection>

          {/* Nhóm 3: Mạng & Ứng dụng */}
          <MenuSection label="Mạng & Ứng dụng">
            <MenuItem
              icon={
                menuMachine.realtime.activeLocks.internetBlocked ? (
                  <Globe className="h-3.5 w-3.5" />
                ) : (
                  <GlobeLock className="h-3.5 w-3.5" />
                )
              }
              label={
                menuMachine.realtime.activeLocks.internetBlocked
                  ? 'Mở Internet'
                  : 'Chặn Internet (giữ LAN)'
              }
              onClick={() =>
                runMenuCommand(
                  menuMachine.realtime.activeLocks.internetBlocked
                    ? 'allow_internet'
                    : 'block_internet'
                )
              }
            />
            <MenuItem
              icon={<AppWindow className="h-3.5 w-3.5" />}
              label="Mở nhanh ứng dụng / website"
              onClick={() => {
                setContextMenu(null);
                setInputText('');
                setLaunchType('app');
                setPromptDialog({
                  type: 'quick_launch',
                  targetIds: menuTargetIds,
                  title: 'Mở nhanh ứng dụng / website',
                });
              }}
            />
            <MenuItem
              icon={<Eraser className="h-3.5 w-3.5" />}
              label="Dọn Desktop / Đóng ứng dụng"
              onClick={() => runMenuCommand('cleanup_desktop_apps')}
            />
          </MenuSection>

          {/* Nhóm 4: Định danh & Chỗ ngồi */}
          <MenuSection label="Định danh & Chỗ ngồi">
            <MenuItem
              icon={<Monitor className="h-3.5 w-3.5" />}
              label="Đổi tên hiển thị"
              disabled={isMultiMenu}
              onClick={() => {
                setContextMenu(null);
                setInputText(menuMachine.topology.machineName);
                setPromptDialog({
                  type: 'rename_machine',
                  machineId: menuMachine.topology.machineId,
                  currentName: menuMachine.topology.machineName,
                });
              }}
            />
            <MenuItem
              icon={<UserCheck className="h-3.5 w-3.5" />}
              label="Gán học sinh"
              disabled={isMultiMenu}
              onClick={() => {
                setContextMenu(null);
                setSelectedSeatIdx(1);
                setSelectedStudentId(
                  menuMachine.topology.seats[0]?.assignedStudentId ?? ''
                );
                setPromptDialog({
                  type: 'assign_student',
                  machineId: menuMachine.topology.machineId,
                  machineName: menuMachine.topology.machineName,
                  seatCount: menuMachine.topology.seatCount,
                  initialSeatIndex: 1,
                });
              }}
            />
            <MenuItem
              icon={<BellRing className="h-3.5 w-3.5" />}
              label="Nhận diện trên màn hình"
              onClick={() => runMenuCommand('identify_machine_on_screen')}
            />
            <MenuItem
              icon={<Hand className="h-3.5 w-3.5" />}
              label="Yêu cầu học sinh tự chọn chỗ"
              onClick={() => runMenuCommand('request_self_selection')}
            />
          </MenuSection>

          {/* Nhóm 5: Hệ thống & Nguồn điện */}
          <MenuSection label="Hệ thống & Nguồn điện" noBorder>
            <MenuItem
              icon={<Cpu className="h-3.5 w-3.5" />}
              label="Thông tin phần cứng"
              disabled={isMultiMenu}
              onClick={() => {
                setContextMenu(null);
                actions.openInspector(menuMachine.topology.machineId, 'hardware');
              }}
            />
            <MenuItem
              icon={<Activity className="h-3.5 w-3.5" />}
              label="Tiến trình đang chạy"
              disabled={isMultiMenu}
              onClick={() => {
                setContextMenu(null);
                actions.openInspector(menuMachine.topology.machineId, 'processes');
              }}
            />
            <MenuItem
              icon={<RotateCw className="h-3.5 w-3.5" />}
              label="Khởi động lại"
              onClick={() => {
                setContextMenu(null);
                setConfirmDialog({
                  commandType: 'restart_machine',
                  targetIds: menuTargetIds,
                  title: 'Khởi động lại máy trạm?',
                  dangerLabel: 'Khởi động lại',
                });
              }}
            />
            <MenuItem
              icon={<Power className="h-3.5 w-3.5" />}
              label="Tắt nguồn"
              onClick={() => {
                setContextMenu(null);
                setConfirmDialog({
                  commandType: 'shutdown_machine',
                  targetIds: menuTargetIds,
                  title: 'Tắt nguồn máy trạm?',
                  dangerLabel: 'Tắt nguồn',
                });
              }}
            />
            <MenuItem
              icon={<Power className="h-3.5 w-3.5 text-emerald-600" />}
              label="Bật máy (Wake-on-LAN)"
              onClick={() => runMenuCommand('wake_on_lan')}
            />
            {(state.filterMode === 'offline' || state.filterMode === 'all') &&
              !menuMachine.realtime.isOnline && (
                <MenuItem
                  icon={<Trash2 className="h-3.5 w-3.5 text-rose-600" />}
                  label="Ẩn khỏi danh sách ngoại tuyến"
                  onClick={() =>
                    runMenuCommand('remove_this_offline_tile', undefined, [
                      menuMachine.topology.machineId,
                    ])
                  }
                />
              )}
          </MenuSection>
        </div>
      )}

      {/* ==================== ULTRAVIEW REMOTE VIEWER MODAL ==================== */}
      {state.remoteViewer.isOpen && remoteViewerMachine && (
        <RemoteViewerModal
          machine={remoteViewerMachine}
          mode={state.remoteViewer.mode}
          qualityPreset={state.remoteViewer.qualityPreset}
          tuningMode={state.remoteViewer.tuningMode ?? 'auto'}
          soloStreamActive={state.remoteViewer.soloStreamActive}
          cursorCss={
            state.remoteViewer.soloStreamActive && remoteViewerMachine.realtime.isOnline
              ? remoteCursorCss
              : 'default'
          }
          dpiScale={
            state.remoteViewer.soloStreamActive && remoteViewerMachine.realtime.isOnline
              ? remoteDpiScale
              : undefined
          }
          disconnectedNotice={state.remoteViewer.disconnectedNotice}
          onSetMode={actions.setRemoteViewerMode}
          onSetImeDisabled={actions.setRemoteImeDisabled}
          onSetQualityPreset={actions.setRemoteQualityPreset}
          onSetTuningMode={actions.setRemoteTuningMode}
          onApplyAdaptiveCapture={(plan, _metrics, opts) =>
            actions.applyAdaptiveRemoteCapturePlan(plan, opts)
          }
          onResetCursor={() => {
            const targetCid =
              remoteViewerMachine.realtime.clientId || remoteViewerMachine.topology.machineId;
            setRemoteCursorCss('default');
            if (targetCid) {
              browserLanBridgeClient.resetCursorState(targetCid);
            }
          }}
          onSwitchToThumbnail={() => {
            const targetCid =
              remoteViewerMachine.realtime.clientId || remoteViewerMachine.topology.machineId;
            setRemoteCursorCss('default');
            setRemoteDpiScale(undefined);
            if (targetCid) {
              browserLanBridgeClient.resetCursorState(targetCid);
            }
            actions.closeRemoteViewer();
          }}
          onClose={() => {
            const targetCid =
              remoteViewerMachine.realtime.clientId || remoteViewerMachine.topology.machineId;
            setRemoteCursorCss('default');
            setRemoteDpiScale(undefined);
            if (targetCid) {
              browserLanBridgeClient.resetCursorState(targetCid);
            }
            actions.closeRemoteViewer();
          }}
          onSendInput={actions.sendRemoteInput}
          onToggleLock={(machineId, shouldLock) =>
            actions.dispatchMonitorCommand(
              shouldLock ? 'lock_machine' : 'unlock_machine',
              [machineId]
            )
          }
          onNavigatePrev={handleNavigateRemotePrev}
          onNavigateNext={handleNavigateRemoteNext}
          positionLabel={
            remoteViewerIndex >= 0
              ? `${remoteViewerIndex + 1}/${filteredMachines.length}`
              : undefined
          }
        />
      )}

      {/* ==================== NGĂN XEM PHẦN CỨNG / TIẾN TRÌNH ==================== */}
      {inspectedMachine && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="flex w-full max-w-lg flex-col rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Cpu className="h-4 w-4 text-sky-600" />
                <span className="font-semibold text-sm text-slate-900 dark:text-white">
                  {inspectedMachine.topology.machineName}
                </span>
              </div>
              <button
                type="button"
                onClick={() => actions.openInspector(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex gap-1 border-b border-slate-200 px-4 pt-2 dark:border-slate-800">
              {(
                [
                  { id: 'hardware', label: 'Phần cứng', icon: Cpu },
                  { id: 'processes', label: 'Tiến trình', icon: Activity },
                  { id: 'app_history', label: 'Lịch sử ứng dụng', icon: History },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                const active = state.inspectorTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => actions.setInspectorTab(t.id)}
                    className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium ${
                      active
                        ? 'border-sky-600 text-sky-600 dark:border-sky-400 dark:text-sky-400'
                        : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {t.label}
                  </button>
                );
              })}
            </div>
            <div className="max-h-80 overflow-y-auto p-4 text-xs">
              {state.inspectorTab === 'hardware' && (
                <dl className="grid grid-cols-2 gap-y-2.5 gap-x-4 text-slate-700 dark:text-slate-300">
                  <dt className="text-slate-400">Địa chỉ IP</dt>
                  <dd className="font-mono">{inspectedMachine.topology.ipAddress}</dd>
                  <dt className="text-slate-400">MAC</dt>
                  <dd className="font-mono">
                    {inspectedMachine.topology.hardwareInfo.macAddress}
                  </dd>
                  <dt className="text-slate-400">CPU</dt>
                  <dd>{inspectedMachine.topology.hardwareInfo.cpu}</dd>
                  <dt className="text-slate-400">RAM</dt>
                  <dd>{inspectedMachine.topology.hardwareInfo.ram}</dd>
                  <dt className="text-slate-400">Ổ cứng</dt>
                  <dd>{inspectedMachine.topology.hardwareInfo.disk}</dd>
                  <dt className="text-slate-400">Hệ điều hành</dt>
                  <dd>{inspectedMachine.topology.hardwareInfo.os}</dd>
                </dl>
              )}
              {state.inspectorTab === 'processes' && (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(inspectedMachine.runningProcesses ??
                    inspectedMachine.realtime.screenshotFrame.openApps
                  ).map((proc, i) => (
                    <li
                      key={`${proc}-${i}`}
                      className="flex items-center justify-between py-2 text-slate-700 dark:text-slate-200"
                    >
                      <span>{proc}</span>
                      <span className="font-mono text-[11px] text-slate-400">
                        Đang chạy
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {state.inspectorTab === 'app_history' && (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {inspectedMachine.appHistory.length === 0 ? (
                    <li className="py-4 text-center text-slate-400">
                      Chưa ghi nhận lịch sử ứng dụng
                    </li>
                  ) : (
                    inspectedMachine.appHistory.map((h, i) => (
                      <li
                        key={`${h.appName}-${i}`}
                        className="flex items-center justify-between py-2"
                      >
                        <span className="text-slate-700 dark:text-slate-200">
                          {h.appName}
                        </span>
                        <span className="font-mono text-[11px] text-slate-400">
                          {h.openedAt} · {h.durationMin}p
                        </span>
                      </li>
                    ))
                  )}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== HỘP THOẠI NHẬP LIỆU ==================== */}
      {promptDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {promptDialog.type === 'rename_machine'
                ? 'Đổi tên hiển thị máy trạm'
                : promptDialog.type === 'assign_student'
                ? `Gán học sinh · ${promptDialog.machineName}`
                : promptDialog.title}
            </h3>

            {promptDialog.type === 'assign_student' ? (
              <div className="mt-3 space-y-3 text-xs">
                <div>
                  <label className="mb-1 block text-slate-500 dark:text-slate-400">
                    Vị trí lưu trữ nội bộ (chỉ hiển thị phía giáo viên)
                  </label>
                  <select
                    value={selectedSeatIdx}
                    onChange={(e) => setSelectedSeatIdx(Number(e.target.value) as SeatIndex)}
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    {Array.from({ length: promptDialog.seatCount }, (_, i) => i + 1).map(
                      (n) => (
                        <option key={n} value={n}>
                          Vị trí {n}
                        </option>
                      )
                    )}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-slate-500 dark:text-slate-400">
                    Học sinh
                  </label>
                  <select
                    value={selectedStudentId}
                    onChange={(e) => setSelectedStudentId(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    <option value="">— Trống —</option>
                    {state.students.map((st) => (
                      <option key={st.studentId} value={st.studentId}>
                        {st.studentName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : (
              <div className="mt-3 space-y-2.5 text-xs">
                {promptDialog.type === 'quick_launch' && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setLaunchType('app')}
                      className={`flex-1 rounded-md border px-2 py-1.5 font-medium ${
                        launchType === 'app'
                          ? 'border-sky-600 bg-sky-50 text-sky-700 dark:bg-sky-900/30 dark:text-sky-300'
                          : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                      }`}
                    >
                      Ứng dụng
                    </button>
                    <button
                      type="button"
                      onClick={() => setLaunchType('url')}
                      className={`flex-1 rounded-md border px-2 py-1.5 font-medium ${
                        launchType === 'url'
                          ? 'border-sky-600 bg-sky-50 text-sky-700 dark:bg-sky-900/30 dark:text-sky-300'
                          : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                      }`}
                    >
                      Website (URL)
                    </button>
                  </div>
                )}
                <input
                  type="text"
                  autoFocus
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') submitPromptDialog();
                  }}
                  placeholder={
                    promptDialog.type === 'send_message'
                      ? 'Nhập nội dung thông báo gửi học sinh...'
                      : promptDialog.type === 'lock_with_message'
                      ? 'Lời nhắn trên màn hình khóa...'
                      : promptDialog.type === 'transfer_file'
                      ? 'Tên tệp hoặc đường dẫn cần gửi...'
                      : promptDialog.type === 'collect_file'
                      ? 'Thư mục nguồn (VD: Desktop)...'
                      : promptDialog.type === 'quick_launch'
                      ? launchType === 'url'
                        ? 'https://olm.vn'
                        : 'Scratch 3.0'
                      : 'Tên hiển thị mới...'
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            )}

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPromptDialog(null)}
                className="rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={submitPromptDialog}
                className="rounded-md bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-500"
              >
                Áp dụng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== HỘP THOẠI XÁC NHẬN ==================== */}
      {confirmDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {confirmDialog.title}
            </h3>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => {
                  actions.dispatchMonitorCommand(
                    confirmDialog.commandType,
                    confirmDialog.targetIds
                  );
                  setConfirmDialog(null);
                }}
                className="rounded-md bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-500"
              >
                {confirmDialog.dangerLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const MenuSection: React.FC<{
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

const MenuItem: React.FC<{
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

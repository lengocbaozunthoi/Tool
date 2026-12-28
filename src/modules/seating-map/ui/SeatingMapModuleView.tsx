import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Bell,
  Check,
  CheckSquare,
  ClipboardCheck,
  Edit3,
  Eye,
  FileText,
  FolderDown,
  FolderUp,
  GripVertical,
  Hand,
  Keyboard,
  Laptop,
  LayoutGrid,
  Lock,
  Minus,
  Monitor,
  MonitorOff,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Shuffle,
  Sparkles,
  Trash2,
  Unlock,
  UserCheck,
  Users,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useSeatingMapModule } from '../services/useSeatingMapModule';
import { AttendanceMark, SeatNumber } from '../state/types';
import { SeatingErrorBoundary } from './SeatingErrorBoundary';

type ViewModeTab = 'split' | 'server' | 'client';
type RosterTab = 'unassigned' | 'assigned' | 'all';
type PowerTab = 'online' | 'offline';

const SEAT_OPTIONS: SeatNumber[] = [1, 2, 3, 4, 5];

function getZoomGridClass(zoomPercent: number, perspective: '2d' | 'perspective'): string {
  const base =
    zoomPercent >= 115
      ? 'grid-cols-1 md:grid-cols-2'
      : zoomPercent <= 85
      ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'
      : 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3';
  return perspective === 'perspective'
    ? `${base} gap-4 bg-slate-50/80 dark:bg-slate-950/60 p-3 rounded-lg border border-slate-200 dark:border-slate-800`
    : `${base} gap-3`;
}

function getSourceLabel(source?: string): string {
  if (source === 'self-select') return 'HS tự chọn';
  if (source === 'random') return 'Ngẫu nhiên';
  return 'Kéo thả';
}

const SeatingMapModuleInner: React.FC = () => {
  const {
    manifest,
    state,
    contextMachines,
    classAssignments,
    classPendingClaims,
    pendingDuplicateConflicts,
    duplicateWarnings,
    unassignedStudents,
    assignedStudents,
    pendingStudents,
    unseatedMachines,
    machineCards,
    offlineMachineCards,
    activeClientPayload,
    connectedCount,
    offlineHiddenCount,
    totalOnlineSeats,
    totalOfflineSeats,
    actions,
  } = useSeatingMapModule();

  const [viewMode, setViewMode] = useState<ViewModeTab>('split');
  const [rosterTab, setRosterTab] = useState<RosterTab>('unassigned');
  const [powerTab, setPowerTab] = useState<PowerTab>('online');
  const [searchText, setSearchText] = useState('');
  const [selectedStudentIdForClick, setSelectedStudentIdForClick] = useState<string | null>(null);
  const [dragStudentId, setDragStudentId] = useState<string | null>(null);
  const [dragLayoutMachineId, setDragLayoutMachineId] = useState<string | null>(null);
  const prevConnectedIdsRef = useRef<Set<string> | null>(null);

  useEffect(() => {
    const currentConnectedIds = new Set(
      machineCards.map((mc) => mc.machine.machineId)
    );
    if (prevConnectedIdsRef.current !== null) {
      let hasNewlyConnected = false;
      for (const id of currentConnectedIds) {
        if (!prevConnectedIdsRef.current.has(id)) {
          hasNewlyConnected = true;
          break;
        }
      }
      if (hasNewlyConnected) {
        setPowerTab((prev) => (prev === 'offline' ? 'online' : prev));
      }
    }
    prevConnectedIdsRef.current = currentConnectedIds;
  }, [machineCards]);

  // Đổi tên máy nội tuyến
  const [editingMachineId, setEditingMachineId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  // Điểm danh & In sơ đồ
  const [showAttendancePanel, setShowAttendancePanel] = useState(false);
  const [showPrintPreview, setShowPrintPreview] = useState(false);

  // Gửi thông báo & gửi file nhanh xuống máy con
  const [noticeDraft, setNoticeDraft] = useState('');
  const [fileDraft, setFileDraft] = useState('');

  // Form chọn chỗ phía Máy con
  const [clientStudentId, setClientStudentId] = useState<string>('');
  const [clientSeatIndex, setClientSeatIndex] = useState<SeatNumber>(1);
  const [clientFeedback, setClientFeedback] = useState<{ ok: boolean; message: string } | null>(
    null
  );
  const [showAddMachineModal, setShowAddMachineModal] = useState(false);
  const [newMachineCode, setNewMachineCode] = useState('');
  const [newMachineIp, setNewMachineIp] = useState('192.168.10.101');
  const [newMachineSeats, setNewMachineSeats] = useState<number>(1);

  const effectiveClientStudentId = state.activeContext.roster.some(
    (s) => s.studentId === clientStudentId
  )
    ? clientStudentId
    : (state.activeContext.roster[0]?.studentId ?? '');

  const assignmentByStudent = useMemo(() => {
    const map = new Map<
      string,
      { machineName: string; seatIndex: SeatNumber; source: string; isPending: boolean }
    >();
    classPendingClaims.forEach((p) => {
      const m = state.machines.find((node) => node.machineId === p.machineId);
      map.set(p.studentId, {
        machineName: m?.displayName ?? p.machineId,
        seatIndex: p.seatIndex,
        source: 'self-select',
        isPending: true,
      });
    });
    classAssignments.forEach((a) => {
      const m = state.machines.find((node) => node.machineId === a.machineId);
      map.set(a.studentId, {
        machineName: m?.displayName ?? a.machineId,
        seatIndex: a.seatIndex,
        source: a.source,
        isPending: false,
      });
    });
    return map;
  }, [classAssignments, classPendingClaims, state.machines]);

  const seatedAndPendingStudents = useMemo(
    () => [...pendingStudents, ...assignedStudents],
    [pendingStudents, assignedStudents]
  );

  const visibleRoster = useMemo(() => {
    const source =
      rosterTab === 'unassigned'
        ? unassignedStudents
        : rosterTab === 'assigned'
        ? seatedAndPendingStudents
        : state.activeContext.roster;

    const q = searchText.trim().toLowerCase();
    if (!q) return source;
    return source.filter(
      (s) =>
        s.fullName.toLowerCase().includes(q) || s.studentCode.toLowerCase().includes(q)
    );
  }, [
    rosterTab,
    unassignedStudents,
    seatedAndPendingStudents,
    state.activeContext.roster,
    searchText,
  ]);

  const handleConfirmClientSeat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClientPayload) return;
    const res = actions.confirmClientSelfSelection({
      clientId: activeClientPayload.machineId,
      machineId: activeClientPayload.machineId,
      machineName: activeClientPayload.machineName,
      seatIndex: clientSeatIndex,
      studentId: effectiveClientStudentId,
      sessionId: state.activeContext.sessionId,
    });
    setClientFeedback(res);
  };

  const nowTs = Date.now();
  const tb = state.toolbar;

  const renderServerPanel = () => (
    <div className="space-y-4">
      {/* Thanh công cụ chính của Máy chủ */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => actions.updateToolbar({ editLayoutMode: !tb.editLayoutMode })}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              tb.editLayoutMode
                ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <Edit3 className="h-3.5 w-3.5" />
            <span>Sửa sơ đồ</span>
          </button>

          <button
            type="button"
            onClick={() => actions.autoArrangeLayout()}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            <span>Sắp xếp tự động</span>
          </button>

          <button
            type="button"
            onClick={() => actions.requestStudentSelfSelection()}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              state.selfSelectionMode
                ? 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <UserCheck className="h-3.5 w-3.5" />
            <span>
              {state.selfSelectionMode ? 'Chọn chỗ ngồi (Đang mở)' : 'Chọn chỗ ngồi'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => actions.saveSeatingPositions()}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              classPendingClaims.length > 0
                ? 'border-amber-600 bg-amber-500 text-white hover:bg-amber-600'
                : 'border-blue-600 bg-blue-600 text-white hover:bg-blue-700'
            }`}
          >
            <Save className="h-3.5 w-3.5" />
            <span>
              Lưu vị trí ngồi
              {classPendingClaims.length > 0 ? ` (${classPendingClaims.length} chờ lưu)` : ''}
            </span>
          </button>

          <button
            type="button"
            onClick={() => actions.assignRandomSeats(false)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Shuffle className="h-3.5 w-3.5" />
            <span>Chỗ ngồi ngẫu nhiên</span>
          </button>

          <button
            type="button"
            onClick={() =>
              actions.updateToolbar({
                perspective: tb.perspective === '2d' ? 'perspective' : '2d',
              })
            }
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
              tb.perspective === 'perspective'
                ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
            <span>Phối cảnh</span>
          </button>

          <button
            type="button"
            onClick={() =>
              actions.updateToolbar({
                classroomTheme:
                  tb.classroomTheme === 'classroom' ? 'compact' : 'classroom',
              })
            }
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Monitor className="h-3.5 w-3.5" />
            <span>
              {tb.classroomTheme === 'classroom'
                ? 'Giao diện Lớp học'
                : 'Giao diện Gọn'}
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              actions.updateToolbar({
                orientation:
                  tb.orientation === 'teacher_top'
                    ? 'teacher_bottom'
                    : 'teacher_top',
              })
            }
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <ArrowUpDown className="h-3.5 w-3.5" />
            <span>
              Chiều sơ đồ ({tb.orientation === 'teacher_top' ? 'Bục trên' : 'Bục dưới'})
            </span>
          </button>

          <button
            type="button"
            onClick={() => actions.identifyMachines()}
            className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/70 bg-amber-50 dark:bg-amber-950/30 px-2.5 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-300 hover:bg-amber-100 whitespace-nowrap shrink-0"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Nhận diện máy</span>
          </button>

          <button
            type="button"
            onClick={() => {
              actions.runAttendanceCheck();
              setShowAttendancePanel(true);
            }}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
              showAttendancePanel
                ? 'border-blue-600 bg-blue-600 text-white'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <ClipboardCheck className="h-3.5 w-3.5" />
            <span>Điểm danh</span>
          </button>

          <button
            type="button"
            onClick={() => setShowPrintPreview(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>In sơ đồ</span>
          </button>

          <div className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
            <button
              type="button"
              aria-label="Thu nhỏ sơ đồ"
              onClick={() =>
                actions.updateToolbar({
                  zoomPercent: Math.max(75, tb.zoomPercent - 15),
                })
              }
              className="px-2 py-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-900"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="px-2 text-xs font-mono tabular-nums text-slate-700 dark:text-slate-200">
              {tb.zoomPercent}%
            </span>
            <button
              type="button"
              aria-label="Phóng to sơ đồ"
              onClick={() =>
                actions.updateToolbar({
                  zoomPercent: Math.min(130, tb.zoomPercent + 15),
                })
              }
              className="px-2 py-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-900"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Hàng 2: Bộ lọc & Tùy chọn hiển thị */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span
              title="Máy đang kết nối hiển thị ở tab Đang kết nối; máy tắt nguồn hiển thị ở tab Tắt nguồn và giữ nguyên chỗ ngồi đã lưu."
              className="inline-flex items-center gap-1.5 rounded border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300"
            >
              <Wifi className="h-3 w-3" />
              <span>
                Đang kết nối: {connectedCount} · Tắt nguồn: {offlineHiddenCount}
              </span>
            </span>

            <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={tb.filterExcludeNonContest}
                onChange={(e) =>
                  actions.updateToolbar({
                    filterExcludeNonContest: e.target.checked,
                  })
                }
                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
              />
              <span>Ngoài cuộc thi</span>
            </label>

            <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={tb.sortByOrderNumber}
                onChange={(e) =>
                  actions.updateToolbar({ sortByOrderNumber: e.target.checked })
                }
                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
              />
              <span>Sắp xếp theo số thứ tự</span>
            </label>

            <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
              <span>Chất lượng ảnh:</span>
              <select
                value={tb.imageQuality}
                onChange={(e) =>
                  actions.updateToolbar({
                    imageQuality: e.target.value as 'auto' | 'high' | 'low',
                  })
                }
                className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-0.5 text-xs text-slate-800 dark:text-slate-100"
              >
                <option value="auto">Tự động (theo đường truyền)</option>
                <option value="high">Cao (Mạng LAN)</option>
                <option value="low">Tiết kiệm băng thông</option>
              </select>
            </label>

            <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={tb.applyScope === 'all'}
                onChange={(e) =>
                  actions.updateToolbar({
                    applyScope: e.target.checked ? 'all' : 'selected',
                  })
                }
                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
              />
              <span>Áp dụng cho tất cả máy</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-slate-400">
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={tb.autoSync}
                onChange={(e) =>
                  actions.updateToolbar({ autoSync: e.target.checked })
                }
                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
              />
              <span>Tự động</span>
            </label>
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={tb.showAppLabel}
                onChange={(e) =>
                  actions.updateToolbar({ showAppLabel: e.target.checked })
                }
                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
              />
              <span>Ứng dụng</span>
            </label>
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={tb.showStudentName}
                onChange={(e) =>
                  actions.updateToolbar({ showStudentName: e.target.checked })
                }
                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
              />
              <span>Tên học sinh</span>
            </label>
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={tb.showClassroomName}
                onChange={(e) =>
                  actions.updateToolbar({ showClassroomName: e.target.checked })
                }
                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
              />
              <span>Phòng học</span>
            </label>
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={tb.touchMode}
                onChange={(e) =>
                  actions.updateToolbar({ touchMode: e.target.checked })
                }
                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
              />
              <Hand className="h-3 w-3" />
              <span>Tay chạm</span>
            </label>
          </div>
        </div>
      </div>

      {/* Bảng Điểm danh trực tiếp khi bấm Điểm danh */}
      {showAttendancePanel && (
        <div className="rounded-lg border border-blue-200 dark:border-blue-900 bg-white dark:bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Bảng điểm danh lớp {state.activeContext.className} (đồng bộ sang Sổ điểm TT27)
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Phát sự kiện <span className="font-mono">attendance.updated</span> qua EventBus khi giáo viên cập nhật.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAttendancePanel(false)}
              className="rounded-md border border-slate-200 dark:border-slate-700 p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2">
            {state.activeContext.roster.map((st) => {
              const rec = state.attendance[st.studentId];
              const seat = assignmentByStudent.get(st.studentId);
              const mark: AttendanceMark = rec?.status ?? (seat ? 'present' : 'absent');
              return (
                <div
                  key={st.studentId}
                  className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {st.studentCode} · {st.fullName}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {seat ? `${seat.machineName} · Ghế ${seat.seatIndex}` : 'Chưa ngồi máy'}
                    </div>
                  </div>
                  <select
                    value={mark}
                    onChange={(e) =>
                      actions.setStudentAttendance(
                        st.studentId,
                        e.target.value as AttendanceMark
                      )
                    }
                    className={`rounded border px-1.5 py-1 text-[11px] font-medium ${
                      mark === 'present'
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : mark === 'late'
                        ? 'border-amber-300 bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                        : 'border-red-300 bg-red-50 text-red-800 dark:bg-red-950/50 dark:text-red-300'
                    }`}
                  >
                    <option value="present">Có mặt</option>
                    <option value="late">Đến muộn</option>
                    <option value="absent">Vắng</option>
                  </select>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Bố cục 2 cột Máy chủ: Sơ đồ phòng máy (Trái) + Danh sách lớp (Phải) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Cột trái: Sơ đồ phòng máy */}
        <div className="lg:col-span-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          {/* Thanh chuyển Tab Đang kết nối / Tắt nguồn */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-slate-800">
            <div
              role="tablist"
              aria-label="Phân loại trạng thái kết nối máy trạm trên sơ đồ"
              className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/80 p-0.5 gap-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={powerTab === 'online'}
                onClick={() => setPowerTab('online')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  powerTab === 'online'
                    ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
                <span>Đang kết nối</span>
                <span className="rounded bg-emerald-50 dark:bg-emerald-950/60 px-1.5 py-0.2 font-mono text-[11px] tabular-nums text-emerald-700 dark:text-emerald-300">
                  {machineCards.length}
                </span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={powerTab === 'offline'}
                onClick={() => setPowerTab('offline')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  powerTab === 'offline'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <span className="h-2 w-2 rounded-full bg-slate-400 shrink-0" />
                <span>Tắt nguồn</span>
                <span className="rounded bg-slate-200/80 dark:bg-slate-700 px-1.5 py-0.2 font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-300">
                  {offlineMachineCards.length}
                </span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                <Laptop className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                <span className="font-semibold">
                  {powerTab === 'online'
                    ? `${machineCards.length} máy trực tuyến · ${totalOnlineSeats} ghế`
                    : `${offlineMachineCards.length} máy tắt nguồn · ${totalOfflineSeats} ghế`}
                </span>
              </div>
              {tb.showClassroomName && (
                <span className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:text-slate-300">
                  {state.activeContext.campusName} · Lớp {state.activeContext.className}
                </span>
              )}
            </div>
          </div>

          {powerTab === 'online' ? (
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Kéo thả hoặc chọn học sinh để xếp chỗ vào máy đang kết nối.
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => actions.selectAllMachines()}
                  className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <CheckSquare className="h-3 w-3" />
                  Chọn tất cả
                </button>
                {state.selectedMachineIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => actions.clearMachineSelection()}
                    className="rounded border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] text-slate-600 dark:text-slate-400 hover:bg-slate-50"
                  >
                    Bỏ chọn ({state.selectedMachineIds.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => actions.setMachinesLockState([], true)}
                  className="inline-flex items-center gap-1 rounded bg-red-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-red-700 whitespace-nowrap shrink-0"
                >
                  <Lock className="h-3 w-3" />
                  Khóa máy
                </button>
                <button
                  type="button"
                  onClick={() => actions.setMachinesLockState([], false)}
                  className="inline-flex items-center gap-1 rounded border border-emerald-600 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 whitespace-nowrap shrink-0"
                >
                  <Unlock className="h-3 w-3" />
                  Mở khóa
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const onlineMachines = machineCards.map((mc) => mc.machine);
                    const targets =
                      tb.applyScope === 'selected' && state.selectedMachineIds.length > 0
                        ? onlineMachines.filter((m) => state.selectedMachineIds.includes(m.machineId))
                        : onlineMachines;
                    const allCurtained = targets.length > 0 && targets.every((m) => m.isCurtained);
                    actions.setCurtainScreen(!allCurtained);
                  }}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <MonitorOff className="h-3 w-3" />
                  Che màn
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const onlineMachines = machineCards.map((mc) => mc.machine);
                    const targets =
                      tb.applyScope === 'selected' && state.selectedMachineIds.length > 0
                        ? onlineMachines.filter((m) => state.selectedMachineIds.includes(m.machineId))
                        : onlineMachines;
                    const allLocked = targets.length > 0 && targets.every((m) => m.isInputLocked);
                    actions.setInputLocked(!allLocked);
                  }}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <Keyboard className="h-3 w-3" />
                  Phím/chuột
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const onlineMachines = machineCards.map((mc) => mc.machine);
                    const targets =
                      tb.applyScope === 'selected' && state.selectedMachineIds.length > 0
                        ? onlineMachines.filter((m) => state.selectedMachineIds.includes(m.machineId))
                        : onlineMachines;
                    const allBlocked = targets.length > 0 && targets.every((m) => m.isInternetBlocked);
                    actions.setInternetBlocked(!allBlocked);
                  }}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <WifiOff className="h-3 w-3" />
                  Internet
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const onlineMachines = machineCards.map((mc) => mc.machine);
                    const targets =
                      tb.applyScope === 'selected' && state.selectedMachineIds.length > 0
                        ? onlineMachines.filter((m) => state.selectedMachineIds.includes(m.machineId))
                        : onlineMachines;
                    const allMuted = targets.length > 0 && targets.every((m) => m.isMuted);
                    actions.setMute(!allMuted);
                  }}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  {machineCards.some((mc) => mc.machine.isMuted) ? (
                    <VolumeX className="h-3 w-3" />
                  ) : (
                    <Volume2 className="h-3 w-3" />
                  )}
                  Âm thanh
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2">
              <span>
                Chế độ chỉ xem máy đang tắt nguồn: toàn bộ chỗ ngồi đã lưu của lớp{' '}
                <strong>{state.activeContext.className || 'hiện tại'}</strong> vẫn được giữ nguyên. Không thể xếp chỗ ngồi mới vào máy đang tắt cho đến khi máy kết nối lại.
              </span>
              <button
                type="button"
                onClick={() => setPowerTab('online')}
                className="rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                Về tab Đang kết nối
              </button>
            </div>
          )}

          {tb.orientation === 'teacher_top' && (
            <div className="rounded-md border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 py-1.5 text-center text-xs font-semibold text-slate-600 dark:text-slate-300">
              BỤC GIẢNG / MÁY CHỦ GIÁO VIÊN
            </div>
          )}

          {selectedStudentIdForClick && powerTab === 'online' && (
            <div className="rounded-md border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-3 py-2 flex items-center justify-between text-xs text-blue-900 dark:text-blue-200">
              <span>
                Đang chọn học sinh:{' '}
                <strong>
                  {
                    state.activeContext.roster.find(
                      (s) => s.studentId === selectedStudentIdForClick
                    )?.fullName
                  }
                </strong>{' '}
                — hãy bấm vào ô ghế trống bất kỳ để gán chỗ ngồi.
              </span>
              <button
                type="button"
                onClick={() => setSelectedStudentIdForClick(null)}
                className="text-blue-700 dark:text-blue-300 underline font-medium"
              >
                Hủy chọn
              </button>
            </div>
          )}

          {powerTab === 'offline' ? (
            offlineMachineCards.length === 0 ? (
              <div
                role="tabpanel"
                className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/50 p-8 text-center space-y-2"
              >
                <Wifi className="h-8 w-8 text-emerald-500 mx-auto" />
                <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                  Không có máy nào đang tắt nguồn
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  Tất cả máy trạm trong phòng hiện đang kết nối ở tab Đang kết nối.
                </p>
              </div>
            ) : (
              <div
                role="tabpanel"
                className={`grid ${getZoomGridClass(tb.zoomPercent, tb.perspective)}`}
              >
                {offlineMachineCards.map(({ machine, slots, occupiedCount }) => {
                  const isPreviewTarget = state.activeClientMachineId === machine.machineId;
                  return (
                    <div
                      key={machine.machineId}
                      className={`rounded-lg border p-3 space-y-2.5 opacity-90 transition-colors ${
                        isPreviewTarget
                          ? 'border-blue-400 bg-slate-100/80 dark:bg-slate-900/80'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-100/60 dark:bg-slate-900/60'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full bg-slate-400 shrink-0" />
                            <span className="text-sm font-bold text-slate-800 dark:text-slate-200 truncate">
                              {machine.displayName}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            {machine.accountName} · {machine.networkMedium}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => actions.setActiveClientMachine(machine.machineId)}
                          className={`rounded px-2 py-0.5 text-[11px] font-medium whitespace-nowrap shrink-0 ${
                            isPreviewTarget
                              ? 'bg-blue-600 text-white'
                              : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          Xem máy con
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <button
                          type="button"
                          onClick={() => actions.toggleClientConnection(machine.machineId)}
                          className="inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-300"
                          title="Mô phỏng máy con bật nguồn và kết nối lại máy chủ"
                        >
                          <WifiOff className="h-3 w-3 text-slate-500" />
                          <span>Tắt nguồn · Chưa kết nối</span>
                        </button>

                        <span className="font-mono font-semibold tabular-nums text-slate-600 dark:text-slate-400">
                          Đã lưu: {occupiedCount}/{machine.seatCount} ghế
                        </span>
                      </div>

                      {occupiedCount > 0 && (
                        <div className="rounded-md border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-800/60 px-2.5 py-1.5 text-[11px] space-y-0.5">
                          <div className="font-semibold text-slate-700 dark:text-slate-200">
                            Chỗ ngồi đã lưu · Lớp {state.activeContext.className || 'Chưa chọn'}
                          </div>
                          <div className="text-slate-600 dark:text-slate-300 break-words leading-snug">
                            {slots
                              .map((sl) => sl.student?.fullName ?? sl.pendingStudent?.fullName)
                              .filter(Boolean)
                              .join(', ')}
                          </div>
                        </div>
                      )}

                      <div className="space-y-1.5 pt-1">
                        {slots.map(({ seatIndex, assignment, student, pendingStudent }) => {
                          const activeOccupant = student ?? pendingStudent;
                          const isPending = Boolean(!student && pendingStudent);
                          return (
                            <div
                              key={`${machine.machineId}_offline_${seatIndex}`}
                              title="Không thể xếp chỗ mới khi máy đang tắt nguồn"
                              className={`rounded-md border px-2.5 py-1.5 text-xs flex items-center justify-between gap-2 ${
                                activeOccupant
                                  ? 'border-slate-300 dark:border-slate-700 bg-white/90 dark:bg-slate-800/70'
                                  : 'border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/30'
                              }`}
                            >
                              <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                                <span className="font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                                  Ghế {seatIndex}:
                                </span>
                                {activeOccupant ? (
                                  <>
                                    <span className="font-semibold text-slate-800 dark:text-slate-200 break-words">
                                      {tb.showStudentName
                                        ? activeOccupant.fullName
                                        : activeOccupant.studentCode}
                                    </span>
                                    <span className="rounded bg-slate-100 dark:bg-slate-700 px-1 py-0.2 text-[10px] text-slate-600 dark:text-slate-300 shrink-0">
                                      {isPending ? 'Chờ lưu' : getSourceLabel(assignment?.source)}
                                    </span>
                                  </>
                                ) : (
                                  <span className="text-[11px] text-slate-400 dark:text-slate-500 italic">
                                    Trống (chỉ xem khi tắt nguồn)
                                  </span>
                                )}
                              </div>
                              <span className="text-[10px] text-slate-400 shrink-0">Chỉ xem</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : machineCards.length === 0 ? (
            <div
              role="tabpanel"
              className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/50 p-8 text-center space-y-3"
            >
              {offlineHiddenCount > 0 ? (
                <>
                  <WifiOff className="h-8 w-8 text-slate-400 mx-auto" />
                  <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                    Chưa có máy trạm nào đang kết nối ({offlineHiddenCount} máy đang ở tab Tắt nguồn)
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    Toàn bộ vị trí ngồi đã lưu vẫn được giữ nguyên và sẽ tự động chuyển về tab Đang kết nối kèm tên học sinh khi máy bật lại.
                  </p>
                  <button
                    type="button"
                    onClick={() => setPowerTab('offline')}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50"
                  >
                    Xem {offlineHiddenCount} máy ở tab Tắt nguồn
                  </button>
                </>
              ) : (
                <>
                  <Monitor className="h-8 w-8 text-slate-400 mx-auto" />
                  <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                    Chưa có máy trạm nào trong sơ đồ phòng máy
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    Hãy thêm máy trạm thực tế của phòng tin học để gán chỗ ngồi cho học sinh từ Sổ điểm TT27.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowAddMachineModal(true)}
                    className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Thêm máy trạm
                  </button>
                </>
              )}
            </div>
          ) : (
            <div
              role="tabpanel"
              className={`grid ${getZoomGridClass(tb.zoomPercent, tb.perspective)}`}
            >
            {machineCards.map(({ machine, slots, occupiedCount }) => {
              const isConnected = machine.connectionStatus === 'Đã kết nối với máy chủ';
              const isIdentified = Boolean(
                machine.identifiedUntil && machine.identifiedUntil > nowTs
              );
              const isPreviewTarget = state.activeClientMachineId === machine.machineId;

              return (
                <div
                  key={machine.machineId}
                  draggable={tb.editLayoutMode}
                  onDragStart={() => {
                    if (tb.editLayoutMode) setDragLayoutMachineId(machine.machineId);
                  }}
                  onDragOver={(e) => {
                    if (tb.editLayoutMode && dragLayoutMachineId) e.preventDefault();
                  }}
                  onDrop={() => {
                    if (tb.editLayoutMode && dragLayoutMachineId) {
                      actions.swapMachinePositions(dragLayoutMachineId, machine.machineId);
                      setDragLayoutMachineId(null);
                    }
                  }}
                  className={`rounded-lg border p-3 space-y-2.5 transition-colors ${
                    isIdentified
                      ? 'border-amber-500 bg-amber-50/70 dark:bg-amber-950/30 ring-2 ring-amber-400'
                      : isPreviewTarget
                      ? 'border-blue-500 bg-blue-50/20 dark:bg-blue-950/20'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900'
                  }`}
                >
                  {/* Đầu thẻ máy */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={machine.isSelected}
                        onChange={() => actions.toggleMachineSelection(machine.machineId)}
                        className="mt-1 h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                      />
                      <div className="min-w-0">
                        {editingMachineId === machine.machineId ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              actions.renameMachine(machine.machineId, renameDraft);
                              setEditingMachineId(null);
                            }}
                            className="flex items-center gap-1"
                          >
                            <input
                              type="text"
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              className="w-28 rounded border border-blue-500 bg-white dark:bg-slate-800 px-1.5 py-0.5 text-xs font-bold text-slate-900 dark:text-slate-100"
                              autoFocus
                            />
                            <button
                              type="submit"
                              className="rounded bg-blue-600 p-1 text-white"
                              aria-label="Lưu tên máy"
                            >
                              <Check className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingMachineId(null)}
                              className="rounded border border-slate-300 p-1 text-slate-500"
                              aria-label="Hủy sửa tên"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </form>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                              {machine.displayName}
                            </span>
                            <button
                              type="button"
                              title="Đổi tên máy (đồng bộ xuống máy con)"
                              onClick={() => {
                                setEditingMachineId(machine.machineId);
                                setRenameDraft(machine.displayName);
                              }}
                              className="rounded p-0.5 text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800 hover:text-slate-700"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                          </div>
                        )}
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {machine.accountName} · {machine.networkMedium}
                        </div>
                        {(() => {
                          const ack = state.commandAckByMachineId?.[machine.machineId];
                          if (!ack) return null;
                          return (
                            <div
                              title={ack.detail || ack.requestId}
                              className={`mt-1 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                ack.status === 'ok'
                                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                                  : ack.status === 'error'
                                  ? 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300 border border-red-200 dark:border-red-800'
                                  : 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                              }`}
                            >
                              {ack.status === 'ok'
                                ? 'ACK OK'
                                : ack.status === 'error'
                                ? 'ACK lỗi'
                                : 'ACK chờ'}
                              {ack.commandType ? ` · ${ack.commandType}` : ''}
                            </div>
                          );
                        })()}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => actions.setActiveClientMachine(machine.machineId)}
                      className={`rounded px-2 py-0.5 text-[11px] font-medium whitespace-nowrap shrink-0 ${
                        isPreviewTarget
                          ? 'bg-blue-600 text-white'
                          : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      Xem máy con
                    </button>
                  </div>

                  {/* Trạng thái mạng + Lock + Số ghế (1..5) */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => actions.toggleClientConnection(machine.machineId)}
                      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium ${
                        isConnected
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                          : 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800'
                      }`}
                      title="Bấm để mô phỏng kết nối / ngắt kết nối máy con"
                    >
                      {isConnected ? (
                        <Wifi className="h-3 w-3" />
                      ) : (
                        <WifiOff className="h-3 w-3" />
                      )}
                      <span>
                        {isConnected ? 'Đã kết nối' : 'Chưa kết nối'}
                      </span>
                    </button>

                    <div className="flex items-center gap-1">
                      <span className="text-slate-500 dark:text-slate-400">Ghế:</span>
                      <button
                        type="button"
                        aria-label="Giảm số ghế"
                        onClick={() =>
                          actions.setSeatCount(machine.machineId, machine.seatCount - 1)
                        }
                        className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="px-1 font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                        {occupiedCount}/{machine.seatCount}
                      </span>
                      <button
                        type="button"
                        aria-label="Tăng số ghế"
                        onClick={() =>
                          actions.setSeatCount(machine.machineId, machine.seatCount + 1)
                        }
                        className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  {tb.showAppLabel && (
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="truncate">Ứng dụng: {machine.activeApp}</span>
                      <button
                        type="button"
                        onClick={() =>
                          actions.setMachinesLockState([machine.machineId], !machine.isLocked)
                        }
                        className={`inline-flex items-center gap-1 font-medium ${
                          machine.isLocked
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                        }`}
                      >
                        {machine.isLocked ? (
                          <>
                            <Lock className="h-3 w-3" /> Đang khóa
                          </>
                        ) : (
                          <>
                            <Unlock className="h-3 w-3" /> Đang mở
                          </>
                        )}
                      </button>
                    </div>
                  )}

                  {/* Tóm tắt đầy đủ Tên lớp & toàn bộ Tên HS khi máy có nhiều HS ngồi chung */}
                  {occupiedCount > 0 && (
                    <div className="rounded-md border border-blue-100 dark:border-blue-900/60 bg-blue-50/50 dark:bg-blue-950/30 px-2.5 py-1.5 text-[11px] space-y-0.5">
                      <div className="font-semibold text-blue-800 dark:text-blue-200">
                        Lớp: {state.activeContext.className || 'Chưa chọn lớp'} · {occupiedCount}/{machine.seatCount} HS
                      </div>
                      <div className="text-slate-700 dark:text-slate-200 break-words leading-snug">
                        {slots
                          .map((sl) => sl.student?.fullName ?? sl.pendingStudent?.fullName)
                          .filter(Boolean)
                          .join(', ')}
                      </div>
                    </div>
                  )}

                  {/* Danh sách ghế 1..5 của máy */}
                  <div className="space-y-1.5 pt-1">
                    {slots.map(({ seatIndex, assignment, student, pendingStudent, hasDuplicateConflict }) => {
                      const activeOccupant = student ?? pendingStudent;
                      const isPending = Boolean(!student && pendingStudent);
                      return (
                        <div
                          key={`${machine.machineId}_${seatIndex}`}
                          onDragOver={(e) => {
                            if (dragStudentId) e.preventDefault();
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            const droppedId =
                              dragStudentId || e.dataTransfer.getData('text/student-id');
                            if (droppedId) {
                              actions.assignStudentToSeat({
                                machineId: machine.machineId,
                                seatIndex,
                                studentId: droppedId,
                                source: 'drag-drop',
                              });
                              setDragStudentId(null);
                            }
                          }}
                          onClick={() => {
                            if (selectedStudentIdForClick) {
                              actions.assignStudentToSeat({
                                machineId: machine.machineId,
                                seatIndex,
                                studentId: selectedStudentIdForClick,
                                source: 'drag-drop',
                              });
                              setSelectedStudentIdForClick(null);
                            }
                          }}
                          className={`rounded-md border px-2.5 py-1.5 text-xs flex items-start justify-between gap-2 transition-colors ${
                            hasDuplicateConflict
                              ? 'border-red-400 dark:border-red-700 bg-red-50/70 dark:bg-red-950/30'
                              : student
                              ? 'border-blue-200 dark:border-blue-800/80 bg-white dark:bg-slate-800'
                              : isPending
                              ? 'border-dashed border-amber-400 dark:border-amber-600 bg-amber-50/70 dark:bg-amber-950/30'
                              : selectedStudentIdForClick || dragStudentId
                              ? 'border-dashed border-blue-400 bg-blue-50/40 dark:bg-blue-950/20 cursor-pointer'
                              : 'border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/30'
                          }`}
                        >
                          <div className="min-w-0 flex items-start gap-1.5 flex-wrap">
                            <span className="font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                              Ghế {seatIndex}:
                            </span>
                            {activeOccupant ? (
                              <div
                                draggable={Boolean(student)}
                                onDragStart={(e) => {
                                  if (!student) return;
                                  setDragStudentId(student.studentId);
                                  e.dataTransfer.setData('text/student-id', student.studentId);
                                }}
                                className={`min-w-0 flex flex-wrap items-center gap-1 ${
                                  student ? 'cursor-grab' : ''
                                }`}
                              >
                                {tb.showStudentName ? (
                                  <span className="font-semibold text-slate-900 dark:text-slate-100 break-words">
                                    {activeOccupant.fullName}
                                  </span>
                                ) : (
                                  <span className="font-mono text-slate-700 dark:text-slate-200">
                                    {activeOccupant.studentCode}
                                  </span>
                                )}
                                {hasDuplicateConflict ? (
                                  <span className="inline-flex items-center gap-0.5 rounded bg-red-100 dark:bg-red-900/60 px-1.5 py-0.5 text-[10px] font-semibold text-red-800 dark:text-red-200 shrink-0">
                                    <AlertTriangle className="h-2.5 w-2.5" />
                                    Trùng máy
                                  </span>
                                ) : isPending ? (
                                  <span className="rounded bg-amber-100 dark:bg-amber-900/60 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-200 shrink-0">
                                    Chờ lưu
                                  </span>
                                ) : (
                                  <span className="rounded bg-slate-100 dark:bg-slate-700 px-1 py-0.2 text-[10px] text-slate-600 dark:text-slate-300 shrink-0">
                                    {getSourceLabel(assignment?.source)}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-400 dark:text-slate-500 italic">
                                Trống (kéo thả HS vào đây)
                              </span>
                            )}
                          </div>

                          {activeOccupant && (
                            <button
                              type="button"
                              aria-label={
                                isPending ? 'Bỏ lựa chọn chờ lưu' : 'Gỡ học sinh khỏi ghế'
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                if (isPending) {
                                  actions.dismissPendingClaim(machine.machineId, seatIndex);
                                } else {
                                  actions.unassignSeat(machine.machineId, seatIndex);
                                }
                              }}
                              className="rounded p-0.5 text-slate-400 hover:bg-red-50 hover:text-red-600 shrink-0"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
          )}

          {tb.orientation === 'teacher_bottom' && (
            <div className="rounded-md border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 py-1.5 text-center text-xs font-semibold text-slate-600 dark:text-slate-300">
              BỤC GIẢNG / MÁY CHỦ GIÁO VIÊN
            </div>
          )}
        </div>

        {/* Cột phải: Danh sách lớp học sinh + Đẩy thông báo / File nhanh */}
        <div className="lg:col-span-4 space-y-4">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Danh sách lớp {state.activeContext.className}
                </h3>
              </div>
              <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {assignedStudents.length}/{state.activeContext.roster.length} đã lưu
                {pendingStudents.length > 0 ? ` · ${pendingStudents.length} chờ lưu` : ''}
              </span>
            </div>

            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Tìm mã HS hoặc họ tên..."
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="grid grid-cols-3 gap-1 rounded-md bg-slate-100 dark:bg-slate-800 p-1 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setRosterTab('unassigned')}
                className={`rounded py-1.5 transition-colors ${
                  rosterTab === 'unassigned'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                CHƯA CÓ CHỖ ({unassignedStudents.length})
              </button>
              <button
                type="button"
                onClick={() => setRosterTab('assigned')}
                className={`rounded py-1.5 transition-colors ${
                  rosterTab === 'assigned'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                ĐÃ CÓ CHỖ ({seatedAndPendingStudents.length})
              </button>
              <button
                type="button"
                onClick={() => setRosterTab('all')}
                className={`rounded py-1.5 transition-colors ${
                  rosterTab === 'all'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                TẤT CẢ ({state.activeContext.roster.length})
              </button>
            </div>

            {Object.keys(pendingDuplicateConflicts).length > 0 && (
              <div className="rounded-md border border-red-300 dark:border-red-800 bg-red-50/90 dark:bg-red-950/40 px-2.5 py-2 text-[11px] text-red-800 dark:text-red-200 flex items-start gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">
                    Phát hiện {Object.keys(pendingDuplicateConflicts).length} học sinh đang trùng máy (chờ lưu)
                  </div>
                  <div className="text-red-700 dark:text-red-300">
                    Khi bấm &quot;Lưu vị trí ngồi&quot;, hệ thống tự giữ máy số thứ tự nhỏ hơn và loại khỏi máy lớn hơn.
                  </div>
                </div>
              </div>
            )}

            {Object.keys(pendingDuplicateConflicts).length === 0 &&
              Object.keys(duplicateWarnings).length > 0 && (
                <div className="rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50/90 dark:bg-amber-950/40 px-2.5 py-2 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <div>
                    Có {Object.keys(duplicateWarnings).length} cảnh báo trùng máy đã được xử lý khi lưu vị trí ngồi.
                  </div>
                </div>
              )}

            {unseatedMachines.length > 0 && (
              <div className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 px-2.5 py-2 text-[11px]">
                <div className="font-semibold text-slate-700 dark:text-slate-200">
                  Máy chưa có chỗ ngồi ({unseatedMachines.length}):
                </div>
                <div className="mt-0.5 text-slate-500 dark:text-slate-400 break-words">
                  {unseatedMachines.map((m) => m.displayName).join(', ')}
                </div>
              </div>
            )}

            <div className="max-h-72 overflow-y-auto space-y-2">
              {visibleRoster.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">
                  Không có học sinh phù hợp trong mục này.
                </p>
              ) : (
                (() => {
                  const renderRow = (st: (typeof visibleRoster)[number]) => {
                    const seat = assignmentByStudent.get(st.studentId);
                    const liveConflict = pendingDuplicateConflicts[st.studentId];
                    const savedWarning = duplicateWarnings[st.studentId];
                    const isClicked = selectedStudentIdForClick === st.studentId;
                    return (
                      <div
                        key={st.studentId}
                        draggable
                        onDragStart={(e) => {
                          setDragStudentId(st.studentId);
                          e.dataTransfer.setData('text/student-id', st.studentId);
                        }}
                        onClick={() =>
                          setSelectedStudentIdForClick(isClicked ? null : st.studentId)
                        }
                        className={`py-2 px-2 flex items-start justify-between gap-2 cursor-grab rounded transition-colors ${
                          isClicked
                            ? 'bg-blue-50 dark:bg-blue-950/50 border border-blue-300 dark:border-blue-700'
                            : liveConflict
                            ? 'bg-red-50/70 dark:bg-red-950/30 border border-red-200 dark:border-red-900'
                            : savedWarning
                            ? 'bg-amber-50/60 dark:bg-amber-950/20'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <div className="flex items-start gap-2 min-w-0">
                          <GripVertical className="h-3.5 w-3.5 text-slate-400 shrink-0 mt-0.5" />
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {st.studentCode} - {st.fullName}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {seat
                                ? seat.isPending
                                  ? `Chờ lưu · ${seat.machineName} · Ghế ${seat.seatIndex}`
                                  : `Đang ngồi ${seat.machineName} · Ghế ${seat.seatIndex}`
                                : 'Chưa có chỗ ngồi (kéo hoặc bấm để xếp)'}
                            </div>
                            {liveConflict && (
                              <div className="flex items-start gap-1 text-[10px] font-medium text-red-700 dark:text-red-300">
                                <AlertTriangle className="h-3 w-3 shrink-0 mt-0.5" />
                                <span>
                                  Trùng máy chờ xử lý: {liveConflict.machineNames.join(', ')} (khi lưu sẽ giữ máy số nhỏ hơn)
                                </span>
                              </div>
                            )}
                            {!liveConflict && savedWarning && (
                              <div className="flex items-start justify-between gap-1 text-[10px] font-medium text-amber-800 dark:text-amber-300">
                                <span className="flex items-start gap-1">
                                  <AlertTriangle className="h-3 w-3 shrink-0 mt-0.5" />
                                  <span>{savedWarning.reason}</span>
                                </span>
                                <button
                                  type="button"
                                  title="Đóng cảnh báo trùng máy"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    actions.dismissDuplicateWarning(st.studentId);
                                  }}
                                  className="rounded p-0.5 text-amber-700 hover:bg-amber-200/70 dark:text-amber-300 dark:hover:bg-amber-900/60 shrink-0"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-medium shrink-0 ${
                            liveConflict
                              ? 'bg-red-100 dark:bg-red-900/60 text-red-800 dark:text-red-200'
                              : seat
                              ? seat.isPending
                                ? 'bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200'
                                : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {liveConflict
                            ? 'Trùng máy'
                            : seat
                            ? seat.isPending
                              ? 'Chờ lưu'
                              : 'Đã lưu'
                            : 'Chưa xếp'}
                        </span>
                      </div>
                    );
                  };

                  if (rosterTab === 'all') {
                    const q = searchText.trim().toLowerCase();
                    const filterFn = (s: (typeof visibleRoster)[number]) =>
                      !q ||
                      s.fullName.toLowerCase().includes(q) ||
                      s.studentCode.toLowerCase().includes(q);
                    const unseatedGroup = unassignedStudents.filter(filterFn);
                    const seatedGroup = seatedAndPendingStudents.filter(filterFn);
                    return (
                      <>
                        {unseatedGroup.length > 0 && (
                          <div className="divide-y divide-slate-100 dark:divide-slate-800">
                            <div className="pb-1 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                              Chưa có chỗ ngồi ({unseatedGroup.length})
                            </div>
                            {unseatedGroup.map(renderRow)}
                          </div>
                        )}
                        {seatedGroup.length > 0 && (
                          <div className="divide-y divide-slate-100 dark:divide-slate-800 pt-1">
                            <div className="pb-1 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                              Đã có chỗ ngồi / Chờ lưu ({seatedGroup.length})
                            </div>
                            {seatedGroup.map(renderRow)}
                          </div>
                        )}
                      </>
                    );
                  }

                  return (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {visibleRoster.map(renderRow)}
                    </div>
                  );
                })()
              )}
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => actions.clearClassSeats()}
                className="inline-flex items-center gap-1 rounded border border-red-200 dark:border-red-900 px-2.5 py-1.5 text-xs font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Xóa tất cả
              </button>
              <button
                type="button"
                onClick={() => actions.saveSeatingPositions()}
                className={`inline-flex items-center gap-1 rounded px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${
                  classPendingClaims.length > 0
                    ? 'bg-amber-500 text-white hover:bg-amber-600'
                    : 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800'
                }`}
              >
                <Save className="h-3.5 w-3.5" />
                Lưu vị trí ngồi
                {classPendingClaims.length > 0 ? ` (${classPendingClaims.length})` : ''}
              </button>
            </div>
          </div>

          {/* Gửi thông báo & file dữ liệu xuống máy con */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              Đẩy thông báo &amp; Tệp xuống Máy con
            </h4>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                actions.sendNoticeToTargets(noticeDraft);
                setNoticeDraft('');
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={noticeDraft}
                onChange={(e) => setNoticeDraft(e.target.value)}
                placeholder="Nhập thông báo gửi học sinh..."
                className="flex-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
              >
                <Send className="h-3.5 w-3.5" />
                Gửi tin
              </button>
            </form>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                actions.sendFileToTargets(fileDraft);
                setFileDraft('');
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={fileDraft}
                onChange={(e) => setFileDraft(e.target.value)}
                placeholder="Tên file gửi (VD: Bai_tap_tuan5.docx)"
                className="flex-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <FolderDown className="h-3.5 w-3.5" />
                Gửi file
              </button>
              <button
                type="button"
                onClick={() => actions.collectFilesFromTargets(fileDraft || 'C:/DCLab_NopBai/')}
                className="inline-flex items-center gap-1 rounded-md border border-indigo-300 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/40 px-2.5 py-1.5 text-xs font-medium text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 whitespace-nowrap shrink-0"
              >
                <FolderUp className="h-3.5 w-3.5" />
                Thu tệp
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );

  const renderClientPanel = () => {
    if (!activeClientPayload) {
      return (
        <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50 p-6 text-center space-y-2">
          <Monitor className="h-7 w-7 text-slate-400 mx-auto" />
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            Chưa có máy trạm để hiển thị màn hình máy con
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Thêm máy trạm hoặc kết nối máy học sinh để xem trạng thái chỗ ngồi trực tiếp.
          </p>
        </div>
      );
    }
    const isConnected =
      activeClientPayload.connectionStatus === 'Đã kết nối với máy chủ';

    return (
      <div className="space-y-3">
        {/* Thanh chuyển nhanh máy con giả lập (nằm ngoài khung màn hình máy con) */}
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 p-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 mr-1">
              Chọn Máy con kiểm thử:
            </span>
            {contextMachines.map((m) => (
              <button
                key={m.machineId}
                type="button"
                onClick={() => {
                  actions.setActiveClientMachine(m.machineId);
                  setClientSeatIndex(1);
                  setClientFeedback(null);
                }}
                className={`rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 ${
                  state.activeClientMachineId === m.machineId
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                    : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {m.displayName} ({m.seatCount} ghế)
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => actions.toggleClientConnection(activeClientPayload.machineId)}
            className="inline-flex items-center gap-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 whitespace-nowrap shrink-0"
          >
            {isConnected ? (
              <>
                <WifiOff className="h-3.5 w-3.5 text-red-600" />
                Ngắt kết nối thử nghiệm
              </>
            ) : (
              <>
                <Wifi className="h-3.5 w-3.5 text-emerald-600" />
                Kết nối lại máy chủ
              </>
            )}
          </button>
        </div>

        {/* MÀN HÌNH MÁY CON — CHỈ HIỂN THỊ ĐÚNG 6 MỤC THEO ĐẶC TẢ */}
        <div className="rounded-xl border-2 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
          <div className="bg-slate-900 dark:bg-slate-950 text-white px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
            <span className="font-bold tracking-wide">
              MÀN HÌNH MÁY CON (HIỂN THỊ ĐÚNG 6 MỤC)
            </span>
            <span className="font-mono text-slate-300">Client Agent</span>
          </div>

          <div className="p-4 space-y-4">
            {/* MỤC 1 & MỤC 2: Tên máy & Trạng thái kết nối */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-3">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  1. Tên máy
                </div>
                <div className="mt-1 text-base font-bold text-slate-900 dark:text-slate-100">
                  {activeClientPayload.machineName}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-3">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  2. Trạng thái kết nối
                </div>
                <div
                  className={`mt-1 inline-flex items-center gap-1.5 text-sm font-bold ${
                    isConnected
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-red-700 dark:text-red-400'
                  }`}
                >
                  {isConnected ? (
                    <Wifi className="h-4 w-4" />
                  ) : (
                    <WifiOff className="h-4 w-4" />
                  )}
                  <span>{activeClientPayload.connectionStatus}</span>
                </div>
              </div>
            </div>

            {/* MỤC 3: Tên học sinh + Tên lớp học sinh (+ Chọn chỗ & Xác nhận khi Máy chủ mở) */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    3. Tên học sinh + Tên lớp học sinh
                  </div>
                  <div className="mt-1 text-sm font-bold text-slate-900 dark:text-slate-100">
                    {activeClientPayload.studentName}
                  </div>
                  <div className="text-xs font-medium text-blue-700 dark:text-blue-400">
                    Lớp: {activeClientPayload.className}
                  </div>
                </div>
              </div>

              {activeClientPayload.selfSelectionRequested && (
                <form
                  onSubmit={handleConfirmClientSeat}
                  className="rounded-md border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 p-3 space-y-2.5"
                >
                  <div className="text-xs font-semibold text-blue-800 dark:text-blue-300">
                    Học sinh tự chọn chỗ ngồi trên máy này và bấm Xác nhận
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <select
                      value={effectiveClientStudentId}
                      onChange={(e) => setClientStudentId(e.target.value)}
                      className="sm:col-span-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                    >
                      {state.activeContext.roster.length === 0 ? (
                        <option value="">-- Chưa có học sinh trong lớp --</option>
                      ) : (
                        state.activeContext.roster.map((s) => (
                          <option key={s.studentId} value={s.studentId}>
                            {s.studentCode} - {s.fullName}
                          </option>
                        ))
                      )}
                    </select>

                    <select
                      value={clientSeatIndex}
                      onChange={(e) =>
                        setClientSeatIndex(Number(e.target.value) as SeatNumber)
                      }
                      className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                    >
                      {Array.from(
                        { length: activeClientPayload.seatCount },
                        (_, i) => (i + 1) as SeatNumber
                      ).map((idx) => (
                        <option key={idx} value={idx}>
                          Ghế {idx}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap shrink-0"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Xác nhận chỗ ngồi
                    </button>
                    {clientFeedback && (
                      <span
                        className={`text-xs font-medium ${
                          clientFeedback.ok
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {clientFeedback.message}
                      </span>
                    )}
                  </div>
                </form>
              )}
            </div>

            {/* MỤC 4: Các thông báo từ máy chủ */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <Bell className="h-3.5 w-3.5 text-amber-600" />
                <span>4. Các thông báo từ máy chủ ({activeClientPayload.serverNotices.length})</span>
              </div>
              <div className="space-y-1.5 max-h-32 overflow-y-auto">
                {activeClientPayload.serverNotices.map((n) => (
                  <div
                    key={n.id}
                    className="rounded border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200"
                  >
                    {n.content}
                  </div>
                ))}
              </div>
            </div>

            {/* MỤC 5: Trạng thái & giao diện Khóa / Mở máy từ máy chủ */}
            <div
              className={`rounded-lg border p-3 ${
                activeClientPayload.isLocked
                  ? 'border-red-400 bg-red-600 text-white'
                  : 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/20'
              }`}
            >
              <div
                className={`text-[11px] font-medium ${
                  activeClientPayload.isLocked
                    ? 'text-red-100'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                5. Trạng thái &amp; giao diện Khóa / Mở máy từ máy chủ
              </div>
              {activeClientPayload.isLocked ? (
                <div className="mt-1.5 flex items-start gap-2">
                  <Lock className="h-5 w-5 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-sm font-bold">
                      MÁY ĐANG BỊ KHÓA TỪ MÁY CHỦ
                    </div>
                    <div className="text-xs text-red-100 mt-0.5">
                      {activeClientPayload.lockReason}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="mt-1 flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                  <Unlock className="h-4 w-4" />
                  <span>Máy đang mở khóa — Học sinh thao tác bình thường</span>
                </div>
              )}
            </div>

            {/* MỤC 6: Các file dữ liệu mà máy chủ gửi cho máy con */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <FileText className="h-3.5 w-3.5 text-blue-600" />
                <span>
                  6. Các file dữ liệu mà máy chủ gửi cho máy con ({activeClientPayload.serverFiles.length})
                </span>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-700 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                {activeClientPayload.serverFiles.map((f) => (
                  <div
                    key={f.id}
                    className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                      {f.fileName}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                      {f.fileSize}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Thanh tiêu đề phân hệ & đồng bộ ActiveSessionContext */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {manifest.name}
              </h2>
              <span className="rounded bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 px-2 py-0.5 font-mono text-[11px] font-semibold text-blue-700 dark:text-blue-300">
                v{manifest.version} · {manifest.id}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Phân hiệu: <strong className="text-slate-700 dark:text-slate-200">{state.activeContext.campusName}</strong> · Lớp:{' '}
              <strong className="text-slate-700 dark:text-slate-200">{state.activeContext.className}</strong> · Phiên:{' '}
              <span className="font-mono">{state.activeContext.sessionId}</span> · Kết nối:{' '}
              <span className="font-mono tabular-nums">
                {connectedCount}/{contextMachines.length}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={state.activeContext.classId}
              onChange={(e) => actions.switchContext(e.target.value)}
              className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100"
            >
              {state.availableContexts.length === 0 ? (
                <option value="">-- Chưa có lớp trong Sổ điểm --</option>
              ) : (
                state.availableContexts.map((ctx) => (
                  <option key={ctx.classId} value={ctx.classId}>
                    {ctx.campusName} — Lớp {ctx.className}
                  </option>
                ))
              )}
            </select>

            <button
              type="button"
              onClick={() => setShowAddMachineModal(true)}
              className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Thêm máy trạm
            </button>

            <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-0.5 text-xs font-medium">
              <button
                type="button"
                onClick={() => setViewMode('split')}
                className={`rounded px-2.5 py-1 whitespace-nowrap shrink-0 ${
                  viewMode === 'split'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Song song Máy chủ &amp; Máy con
              </button>
              <button
                type="button"
                onClick={() => setViewMode('server')}
                className={`rounded px-2.5 py-1 whitespace-nowrap shrink-0 ${
                  viewMode === 'server'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Máy chủ
              </button>
              <button
                type="button"
                onClick={() => setViewMode('client')}
                className={`rounded px-2.5 py-1 whitespace-nowrap shrink-0 ${
                  viewMode === 'client'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Máy con
              </button>
            </div>

            <button
              type="button"
              onClick={() => actions.createVersionsSnapshot()}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              Lưu Versions
            </button>

            <button
              type="button"
              onClick={() => actions.resetToCleanData()}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Đặt lại sạch
            </button>
          </div>
        </div>

        {state.lastFeedback && (
          <div
            className={`rounded-md border px-3 py-2 text-xs flex items-center justify-between gap-2 ${
              state.lastFeedback.ok
                ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                : 'border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 text-red-900 dark:text-red-200'
            }`}
          >
            <span>{state.lastFeedback.message}</span>
            <span className="font-mono text-[11px] opacity-75 shrink-0">
              {new Date(state.lastFeedback.timestamp).toLocaleTimeString('vi-VN')}
            </span>
          </div>
        )}
      </div>

      {/* Hiển thị theo chế độ Máy chủ / Máy con / Song song */}
      {viewMode === 'split' ? (
        <div className="grid grid-cols-1 2xl:grid-cols-12 gap-4 items-start">
          <div className="2xl:col-span-8">{renderServerPanel()}</div>
          <div className="2xl:col-span-4">{renderClientPanel()}</div>
        </div>
      ) : viewMode === 'server' ? (
        renderServerPanel()
      ) : (
        renderClientPanel()
      )}

      {/* Modal xem trước In sơ đồ (không dùng window.open) */}
      {showPrintPreview && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="w-full max-w-3xl rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Bản in Sơ đồ phòng máy — {state.activeContext.campusName} · Lớp{' '}
                  {state.activeContext.className}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Phiên học: {state.activeContext.sessionId} · Năm học:{' '}
                  {state.activeContext.schoolYear}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                >
                  <Printer className="h-3.5 w-3.5" />
                  In ngay
                </button>
                <button
                  type="button"
                  onClick={() => setShowPrintPreview(false)}
                  className="rounded-md border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200"
                >
                  Đóng
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {machineCards.map(({ machine, slots }) => (
                <div
                  key={`print_${machine.machineId}`}
                  className="rounded-md border border-slate-300 dark:border-slate-700 p-2.5 text-xs space-y-1"
                >
                  <div className="font-bold text-slate-900 dark:text-slate-100">
                    {machine.displayName} ({machine.accountName})
                  </div>
                  {slots.map((s) => (
                    <div
                      key={`print_slot_${machine.machineId}_${s.seatIndex}`}
                      className="text-slate-700 dark:text-slate-300"
                    >
                      Ghế {s.seatIndex}:{' '}
                      {s.student ? `${s.student.studentCode} - ${s.student.fullName}` : 'Trống'}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {showAddMachineModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const res = actions.addMachine({
                code: newMachineCode,
                ipAddress: newMachineIp,
                seatCount: newMachineSeats,
              });
              if (res.ok) {
                setNewMachineCode('');
                setShowAddMachineModal(false);
              }
            }}
            className="w-full max-w-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-3 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Thêm máy trạm vào phòng máy
              </h3>
              <button
                type="button"
                onClick={() => setShowAddMachineModal(false)}
                className="rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                Mã máy trạm (VD: MAY-01, PC-01)
              </label>
              <input
                type="text"
                required
                value={newMachineCode}
                onChange={(e) => setNewMachineCode(e.target.value.toUpperCase())}
                placeholder="VD: MAY-01"
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2 font-mono"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Địa chỉ IP
                </label>
                <input
                  type="text"
                  value={newMachineIp}
                  onChange={(e) => setNewMachineIp(e.target.value)}
                  className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Số ghế ngồi (1–5)
                </label>
                <select
                  value={newMachineSeats}
                  onChange={(e) => setNewMachineSeats(Number(e.target.value))}
                  className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2"
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n} ghế
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="pt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddMachineModal(false)}
                className="rounded-md border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-medium text-slate-700 dark:text-slate-200"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="rounded-md bg-blue-600 px-3.5 py-1.5 font-semibold text-white hover:bg-blue-700"
              >
                Thêm máy
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export const SeatingMapModuleView: React.FC = () => (
  <SeatingErrorBoundary>
    <SeatingMapModuleInner />
  </SeatingErrorBoundary>
);

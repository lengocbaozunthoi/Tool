import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Bell,
  Check,
  CheckSquare,
  ClipboardCheck,
  Edit3,
  EyeOff,
  FileText,
  FolderDown,
  GripVertical,
  Hand,
  Laptop,
  LayoutGrid,
  Lock,
  Minus,
  Monitor,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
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
  Wifi,
  WifiOff,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useSeatingMapBridge } from '../../logic/bridge';
import { AttendanceStatus, SeatIndex } from '../../logic/seating-map/types';

export const SeatingMapView: React.FC = () => {
  const {
    state,
    contextMachines,
    visibleMachines,
    classSeats,
    unassignedStudents,
    assignedStudents,
    previewClientPackage,
    actions,
  } = useSeatingMapBridge();

  const [simMode, setSimMode] = useState<'server' | 'client'>('server');
  const [rosterTab, setRosterTab] = useState<'unassigned' | 'assigned'>('unassigned');
  const [searchQuery, setSearchQuery] = useState('');
  const [draggingStudentId, setDraggingStudentId] = useState<string | null>(null);
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [draggingMachineId, setDraggingMachineId] = useState<string | null>(null);

  const [renamingMachineId, setRenamingMachineId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const [showAttendanceModal, setShowAttendanceModal] = useState(false);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [noticeDraft, setNoticeDraft] = useState(
    'Các em kiểm tra tên mình và chọn đúng ghế ngồi trên sơ đồ.'
  );

  // State cho bảng Máy con tự chọn chỗ ngồi
  const [clientPickStudentId, setClientPickStudentId] = useState<string>('');
  const [clientPickSeatIndex, setClientPickSeatIndex] = useState<SeatIndex>(1);
  const [clientConfirmNotice, setClientConfirmNotice] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const { toolbar, context } = state;

  const filteredRoster = useMemo(() => {
    const list = rosterTab === 'unassigned' ? unassignedStudents : assignedStudents;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (s) =>
        s.fullName.toLowerCase().includes(q) ||
        s.studentCode.toLowerCase().includes(q)
    );
  }, [rosterTab, unassignedStudents, assignedStudents, searchQuery]);

  const studentById = useMemo(() => {
    const map = new Map(state.students.map((s) => [s.studentId, s]));
    return map;
  }, [state.students]);

  const gridColsClass = useMemo(() => {
    if (toolbar.zoomPercent >= 120) return 'grid-cols-1 md:grid-cols-2';
    if (toolbar.zoomPercent <= 80) return 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-4';
    return 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3';
  }, [toolbar.zoomPercent]);

  const handleAssignSeat = (machineId: string, seatIndex: SeatIndex) => {
    const studentId = draggingStudentId ?? selectedStudentId;
    if (!studentId) return;
    actions.assignStudentToSeat({
      machineId,
      seatIndex,
      studentId,
      source: 'drag-drop',
    });
    setDraggingStudentId(null);
    setSelectedStudentId(null);
  };

  const handleCommitRename = (machineId: string) => {
    if (renameDraft.trim()) {
      actions.renameMachine(machineId, renameDraft.trim());
    }
    setRenamingMachineId(null);
    setRenameDraft('');
  };

  const handleClientSelfConfirm = () => {
    if (!previewClientPackage) return;
    const targetStudentId =
      clientPickStudentId || unassignedStudents[0]?.studentId || '';
    const res = actions.confirmClientSelfSelection({
      clientId: `cli_${previewClientPackage.machineId}`,
      machineId: previewClientPackage.machineId,
      machineName: previewClientPackage.machineName,
      seatIndex: clientPickSeatIndex,
      studentId: targetStudentId,
      sessionId: context.sessionId,
    });
    setClientConfirmNotice({ ok: res.ok, text: res.message });
  };

  const teacherPodium = (
    <div className="rounded-md border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/80 px-4 py-2 flex items-center justify-between text-xs text-slate-700 dark:text-slate-200">
      <span className="font-semibold">
        BỤC GIẢNG GIÁO VIÊN · Máy chủ ({context.campusName})
      </span>
      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
        Lớp {context.className} · Năm học {context.schoolYear} · Chiều:{' '}
        {toolbar.orientation === 'teacher_front' ? 'Chuẩn trên xuống' : 'Đảo chiều'}
      </span>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Thanh ngữ cảnh phiên học & Bộ chuyển đổi mô phỏng Máy chủ ↔ Máy con */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Sơ đồ phòng máy &amp; Đồng bộ chỗ ngồi (1–5 ghế/máy)
              </h2>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                v{state.moduleVersion}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>{context.campusName}</span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                Lớp {context.className}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                Đã xếp: {assignedStudents.length}/{state.students.length} HS
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                Đã chọn: {state.selectedMachineIds.length}/{contextMachines.length} máy
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Bộ chuyển đổi mô phỏng Máy chủ ↔ Máy con */}
            <div className="flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-0.5">
              <button
                type="button"
                onClick={() => setSimMode('server')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  simMode === 'server'
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span>Máy chủ (Giáo viên)</span>
              </button>
              <button
                type="button"
                onClick={() => setSimMode('client')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  simMode === 'client'
                    ? 'bg-blue-700 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Laptop className="h-3.5 w-3.5" />
                <span>Máy con (Học sinh)</span>
              </button>
            </div>

            <button
              type="button"
              onClick={actions.saveLayoutForNextSessions}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              <Save className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              <span>Lưu buổi sau ({state.savedPresetCount})</span>
            </button>

            <button
              type="button"
              onClick={() =>
                actions.createSafeVersionBackup('Sao lưu sơ đồ phòng máy trước khi thay đổi')
              }
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
              title="Tạo điểm chụp an toàn trong Versions / BackupManager"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Sao lưu Versions</span>
            </button>
          </div>
        </div>

        {state.lastFeedback && (
          <div
            className={`rounded-md border px-3 py-2 text-xs flex items-center justify-between gap-2 ${
              state.lastFeedback.ok
                ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                : 'border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/40 text-red-800 dark:text-red-200'
            }`}
          >
            <span>{state.lastFeedback.message}</span>
            <span className="font-mono text-[11px] opacity-75 shrink-0 tabular-nums">
              {new Date(state.lastFeedback.timestamp).toLocaleTimeString('vi-VN')}
            </span>
          </div>
        )}
      </div>

      {simMode === 'server' ? (
        <>
          {/* Thanh công cụ sơ đồ & bộ lọc/hiển thị */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-3">
            {/* Hàng 1: 11 công cụ sơ đồ chính */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => actions.updateToolbar({ editMode: !toolbar.editMode })}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  toolbar.editMode
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>Sửa sơ đồ</span>
              </button>

              <button
                type="button"
                onClick={actions.autoArrangeLayout}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
              >
                <Sparkles className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>Sắp xếp tự động</span>
              </button>

              <button
                type="button"
                onClick={() => actions.toggleSelfSelectionMode()}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  state.selfSelectActive
                    ? 'border-emerald-600 bg-emerald-600 text-white'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                <UserCheck className="h-3.5 w-3.5" />
                <span>
                  {state.selfSelectActive ? 'Đang bật: Chỗ ngồi tự chọn' : 'Chỗ ngồi tự chọn'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => actions.assignRandomSeats(false)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
              >
                <Shuffle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                <span>Chỗ ngồi ngẫu nhiên</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  actions.updateToolbar({
                    perspectiveMode:
                      toolbar.perspectiveMode === '2d' ? 'perspective' : '2d',
                  })
                }
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                  toolbar.perspectiveMode === 'perspective'
                    ? 'border-slate-900 dark:border-slate-100 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                <span>Phối cảnh</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  actions.updateToolbar({
                    classroomUiMode:
                      toolbar.classroomUiMode === 'classroom' ? 'standard' : 'classroom',
                  })
                }
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                  toolbar.classroomUiMode === 'classroom'
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                <span>Giao diện Lớp học</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  actions.updateToolbar({
                    orientation:
                      toolbar.orientation === 'teacher_front'
                        ? 'top_down'
                        : 'teacher_front',
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
              >
                <ArrowUpDown className="h-3.5 w-3.5" />
                <span>Chiều sơ đồ</span>
              </button>

              <button
                type="button"
                onClick={() => actions.identifyMachines()}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
              >
                <Bell className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                <span>Nhận diện máy</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  actions.runAttendanceCheck();
                  setShowAttendanceModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
              >
                <ClipboardCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Điểm danh</span>
              </button>

              <button
                type="button"
                onClick={() => setShowPrintModal(true)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>In sơ đồ</span>
              </button>

              {/* Thu phóng % */}
              <div className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-1.5 py-1 gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    actions.updateToolbar({
                      zoomPercent: Math.max(70, toolbar.zoomPercent - 15),
                    })
                  }
                  className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300"
                  title="Thu nhỏ sơ đồ"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-800 dark:text-slate-100 min-w-[38px] text-center">
                  {toolbar.zoomPercent}%
                </span>
                <button
                  type="button"
                  onClick={() =>
                    actions.updateToolbar({
                      zoomPercent: Math.min(130, toolbar.zoomPercent + 15),
                    })
                  }
                  className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300"
                  title="Phóng to sơ đồ"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Hàng 2: Bộ lọc & Tùy chọn hiển thị đầy đủ */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-100 dark:border-slate-800 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                  <span>Trực tuyến:</span>
                  <select
                    value={toolbar.filterOnline}
                    onChange={(e) =>
                      actions.updateToolbar({
                        filterOnline: e.target.value as 'all' | 'online' | 'offline',
                      })
                    }
                    className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs"
                  >
                    <option value="all">Tất cả</option>
                    <option value="online">Đang kết nối</option>
                    <option value="offline">Mất kết nối</option>
                  </select>
                </label>

                <label className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                  <span>Ngoài cuộc thi:</span>
                  <select
                    value={toolbar.filterNonContest}
                    onChange={(e) =>
                      actions.updateToolbar({
                        filterNonContest: e.target.value as
                          | 'all'
                          | 'contest_only'
                          | 'non_contest_only',
                      })
                    }
                    className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs"
                  >
                    <option value="all">Tất cả</option>
                    <option value="contest_only">Trong cuộc thi</option>
                    <option value="non_contest_only">Ngoài cuộc thi</option>
                  </select>
                </label>

                <label className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                  <span>Sắp xếp:</span>
                  <select
                    value={toolbar.sortBy}
                    onChange={(e) =>
                      actions.updateToolbar({
                        sortBy: e.target.value as 'name' | 'online_first' | 'seat_count',
                      })
                    }
                    className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs"
                  >
                    <option value="name">Theo tên máy</option>
                    <option value="online_first">Trực tuyến trước</option>
                    <option value="seat_count">Theo số ghế</option>
                  </select>
                </label>

                <label className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                  <span>Chất lượng ảnh:</span>
                  <select
                    value={toolbar.imageQuality}
                    onChange={(e) =>
                      actions.updateToolbar({
                        imageQuality: e.target.value as 'auto' | 'hd' | 'low',
                      })
                    }
                    className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs"
                  >
                    <option value="auto">Tự động</option>
                    <option value="hd">HD (Cao)</option>
                    <option value="low">Tiết kiệm băng thông</option>
                  </select>
                </label>

                <label className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                  <span>Áp dụng cho:</span>
                  <select
                    value={toolbar.applyScope}
                    onChange={(e) =>
                      actions.updateToolbar({
                        applyScope: e.target.value as 'selected' | 'all',
                      })
                    }
                    className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs"
                  >
                    <option value="selected">
                      Máy đang chọn ({state.selectedMachineIds.length})
                    </option>
                    <option value="all">Toàn phòng ({contextMachines.length})</option>
                  </select>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    ['autoRefresh', 'Tự động'],
                    ['showAppLabel', 'Ứng dụng'],
                    ['showStudentName', 'Tên học sinh'],
                    ['showClassroomLabel', 'Phòng học'],
                    ['touchMode', 'Tay chạm'],
                  ] as const
                ).map(([key, label]) => {
                  const active = toolbar[key];
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => actions.updateToolbar({ [key]: !active })}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                        active
                          ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {key === 'touchMode' && <Hand className="h-3 w-3" />}
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Không gian chính: Danh sách lớp (trái) + Sơ đồ ghế 1-5/máy (phải) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Bảng danh sách học sinh theo Thông tư 27 */}
            <aside className="lg:col-span-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <Users className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  <span>Danh sách lớp {context.className}</span>
                </h3>
                <button
                  type="button"
                  onClick={actions.syncFromGradebook}
                  className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  title="Đồng bộ lại danh sách từ Sổ điểm TT27"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>Đồng bộ 2.1</span>
                </button>
              </div>

              {/* Tab CHƯA CÓ CHỖ / ĐÃ CÓ CHỖ */}
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setRosterTab('unassigned')}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors tabular-nums ${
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
                  className={`rounded-md px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors tabular-nums ${
                    rosterTab === 'assigned'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  ĐÃ CÓ CHỖ ({assignedStudents.length})
                </button>
              </div>

              {/* Tìm kiếm học sinh */}
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm theo tên hoặc mã HS..."
                  className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {toolbar.touchMode
                  ? 'Chế độ Tay chạm: Chạm vào học sinh rồi chạm vào ghế trống để xếp.'
                  : 'Kéo thả học sinh vào ghế 1–5 trên sơ đồ, hoặc bấm chọn HS rồi bấm ghế.'}
              </p>

              {/* Danh sách học sinh */}
              <div className="max-h-[420px] overflow-y-auto space-y-1.5 pr-0.5">
                {filteredRoster.length === 0 ? (
                  <div className="rounded border border-dashed border-slate-200 dark:border-slate-700 p-4 text-center text-xs text-slate-500 dark:text-slate-400">
                    {rosterTab === 'unassigned'
                      ? 'Không còn học sinh nào chưa có chỗ ngồi.'
                      : 'Chưa có học sinh nào được xếp chỗ.'}
                  </div>
                ) : (
                  filteredRoster.map((st) => {
                    const isSelected = selectedStudentId === st.studentId;
                    const seatInfo = classSeats.find(
                      (s) => s.studentId === st.studentId
                    );
                    const seatMachine = seatInfo
                      ? state.machines.find(
                          (m) => m.machineId === seatInfo.machineId
                        )
                      : undefined;

                    return (
                      <div
                        key={st.studentId}
                        draggable
                        onDragStart={() => setDraggingStudentId(st.studentId)}
                        onDragEnd={() => setDraggingStudentId(null)}
                        onClick={() =>
                          setSelectedStudentId(isSelected ? null : st.studentId)
                        }
                        className={`flex items-center justify-between gap-2 rounded-md border px-2.5 ${
                          toolbar.touchMode ? 'py-2.5' : 'py-2'
                        } text-xs cursor-grab active:cursor-grabbing transition-colors ${
                          isSelected
                            ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-900 dark:text-blue-200'
                            : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70 text-slate-800 dark:text-slate-100 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <GripVertical className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          <div className="min-w-0">
                            <div className="font-medium truncate">{st.fullName}</div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              {st.studentCode}
                              {seatMachine
                                ? ` · ${seatMachine.machineAccountName} (Ghế ${seatInfo?.seatIndex})`
                                : ''}
                            </div>
                          </div>
                        </div>

                        {st.status === 'transferred' && (
                          <span className="text-[10px] font-medium text-amber-700 dark:text-amber-400 shrink-0">
                            Chuyển lớp
                          </span>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {/* Thanh tác vụ nhanh danh sách + gửi thông báo xuống máy con */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={actions.selectAllMachines}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 dark:text-blue-400 hover:underline"
                  >
                    <CheckSquare className="h-3 w-3" />
                    <span>Chọn tất cả máy</span>
                  </button>
                  <button
                    type="button"
                    onClick={actions.clearSelection}
                    className="text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                  >
                    Bỏ chọn
                  </button>
                  <button
                    type="button"
                    onClick={actions.clearAllClassSeats}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-red-600 dark:text-red-400 hover:underline"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Xóa sơ đồ lớp</span>
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={noticeDraft}
                    onChange={(e) => setNoticeDraft(e.target.value)}
                    placeholder="Gửi thông báo tới máy con..."
                    className="flex-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => actions.sendServerNotice(noticeDraft)}
                    className="inline-flex items-center gap-1 rounded bg-slate-900 dark:bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-white dark:text-slate-900 whitespace-nowrap shrink-0"
                    title="Đẩy thông báo xuống máy con"
                  >
                    <Send className="h-3 w-3" />
                    <span>Gửi</span>
                  </button>
                </div>
              </div>
            </aside>

            {/* Vùng sơ đồ phòng máy 1–5 ghế */}
            <section className="lg:col-span-8 space-y-3">
              {toolbar.classroomUiMode === 'classroom' &&
                toolbar.orientation === 'teacher_front' &&
                teacherPodium}

              {visibleMachines.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  Không có máy trạm nào khớp với bộ lọc hiện tại.
                </div>
              ) : (
                <div
                  className={`grid ${gridColsClass} gap-4 ${
                    toolbar.perspectiveMode === 'perspective'
                      ? 'bg-slate-100/70 dark:bg-slate-950/50 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-inner'
                      : ''
                  }`}
                >
                  {visibleMachines.map((machine) => {
                    const isIdentified = Boolean(
                      machine.identifiedUntil && machine.identifiedUntil > Date.now()
                    );
                    const seatNumbers = ([1, 2, 3, 4, 5] as const).slice(
                      0,
                      machine.seatCount
                    );
                    const isConnected = machine.connectionStatus === 'connected';
                    const isRenaming = renamingMachineId === machine.machineId;

                    return (
                      <div
                        key={machine.machineId}
                        draggable={toolbar.editMode}
                        onDragStart={() => {
                          if (toolbar.editMode) setDraggingMachineId(machine.machineId);
                        }}
                        onDragOver={(e) => {
                          if (toolbar.editMode && draggingMachineId) e.preventDefault();
                        }}
                        onDrop={() => {
                          if (
                            toolbar.editMode &&
                            draggingMachineId &&
                            draggingMachineId !== machine.machineId
                          ) {
                            actions.swapMachinePositions(
                              draggingMachineId,
                              machine.machineId
                            );
                            setDraggingMachineId(null);
                          }
                        }}
                        className={`rounded-lg border bg-white dark:bg-slate-900 p-3.5 space-y-3 transition-transform ${
                          isIdentified
                            ? 'border-blue-600 ring-2 ring-blue-500/40'
                            : machine.isSelected
                            ? 'border-blue-500 ring-1 ring-blue-500/30'
                            : 'border-slate-200 dark:border-slate-800'
                        } ${toolbar.perspectiveMode === 'perspective' ? 'shadow-md' : ''}`}
                      >
                        {/* Header máy: tên tài khoản máy + sửa tên + trạng thái mạng + điều chỉnh 1-5 ghế */}
                        <div className="flex items-start justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="checkbox"
                                checked={machine.isSelected}
                                onChange={() =>
                                  actions.toggleMachineSelection(machine.machineId)
                                }
                                aria-label={`Chọn máy ${machine.machineAccountName}`}
                                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 shrink-0"
                              />
                              <Monitor className="h-3.5 w-3.5 text-slate-500 shrink-0" />

                              {isRenaming ? (
                                <div className="flex items-center gap-1">
                                  <input
                                    type="text"
                                    value={renameDraft}
                                    onChange={(e) => setRenameDraft(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        handleCommitRename(machine.machineId);
                                      }
                                      if (e.key === 'Escape') {
                                        setRenamingMachineId(null);
                                      }
                                    }}
                                    autoFocus
                                    className="w-24 rounded border border-blue-500 bg-white dark:bg-slate-800 px-1.5 py-0.5 font-mono text-xs"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleCommitRename(machine.machineId)
                                    }
                                    className="rounded p-0.5 text-emerald-600 hover:bg-emerald-50"
                                    title="Lưu tên máy"
                                  >
                                    <Check className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <div className="flex items-center gap-1 min-w-0">
                                  <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                                    {machine.machineAccountName}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRenamingMachineId(machine.machineId);
                                      setRenameDraft(machine.machineAccountName);
                                    }}
                                    className="p-0.5 rounded text-slate-400 hover:text-blue-600"
                                    title="Đổi tên máy (đồng bộ xuống Máy con)"
                                  >
                                    <Pencil className="h-3 w-3" />
                                  </button>
                                </div>
                              )}
                            </div>

                            {/* Metadata dòng gọn không dùng pill */}
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                              <span
                                className={
                                  isConnected
                                    ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                    : 'text-red-600 dark:text-red-400 font-medium'
                                }
                              >
                                {isConnected ? 'Kết nối' : 'Mất kết nối'}
                              </span>
                              <span>·</span>
                              <span>{machine.connectionType}</span>
                              <span>·</span>
                              <span>{machine.ipAddress}</span>
                            </div>

                            {(toolbar.showAppLabel || toolbar.showClassroomLabel) && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {toolbar.showClassroomLabel && (
                                  <span>Phòng {context.campusName.split(' ')[0]}</span>
                                )}
                                {toolbar.showClassroomLabel && toolbar.showAppLabel && (
                                  <span> · </span>
                                )}
                                {toolbar.showAppLabel && <span>{machine.activeApp}</span>}
                              </div>
                            )}
                          </div>

                          {/* Điều chỉnh nhanh 1–5 ghế ngay trên máy */}
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            <div className="inline-flex items-center rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                              <button
                                type="button"
                                disabled={machine.seatCount <= 1}
                                onClick={() =>
                                  actions.setSeatCount(
                                    machine.machineId,
                                    machine.seatCount - 1
                                  )
                                }
                                className="p-1 text-slate-600 dark:text-slate-300 disabled:opacity-30 hover:bg-slate-200 dark:hover:bg-slate-700"
                                title="Bớt ghế"
                              >
                                <Minus className="h-3 w-3" />
                              </button>
                              <span className="px-1.5 font-mono text-[11px] font-semibold tabular-nums text-slate-800 dark:text-slate-100">
                                {machine.seatCount} ghế
                              </span>
                              <button
                                type="button"
                                disabled={machine.seatCount >= 5}
                                onClick={() =>
                                  actions.setSeatCount(
                                    machine.machineId,
                                    machine.seatCount + 1
                                  )
                                }
                                className="p-1 text-slate-600 dark:text-slate-300 disabled:opacity-30 hover:bg-slate-200 dark:hover:bg-slate-700"
                                title="Thêm ghế (tối đa 5)"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                            </div>

                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  actions.setPreviewMachine(machine.machineId);
                                  setSimMode('client');
                                }}
                                className="text-[11px] font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
                              >
                                Xem máy con
                              </button>
                              {toolbar.editMode && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    actions.toggleExcludeNonContest(machine.machineId)
                                  }
                                  className={`text-[10px] px-1.5 py-0.5 rounded border ${
                                    machine.excludeFromContest
                                      ? 'border-amber-500 text-amber-700 dark:text-amber-300'
                                      : 'border-slate-300 dark:border-slate-700 text-slate-500'
                                  }`}
                                >
                                  {machine.excludeFromContest
                                    ? 'Ngoài thi'
                                    : 'Trong thi'}
                                </button>
                              )}
                            </div>
                          </div>
                        </div>

                        {isIdentified && (
                          <div className="rounded bg-blue-600 text-white px-2.5 py-1 text-center font-mono text-xs font-bold">
                            NHẬN DIỆN: {machine.machineAccountName} · {machine.ipAddress}
                          </div>
                        )}

                        {/* Danh sách 1–5 ghế ngồi của máy */}
                        <div className="space-y-1.5">
                          {seatNumbers.map((seatIndex) => {
                            const seat = classSeats.find(
                              (s) =>
                                s.machineId === machine.machineId &&
                                s.seatIndex === seatIndex
                            );
                            const student = seat
                              ? studentById.get(seat.studentId)
                              : undefined;
                            const isPendingSelf =
                              !student &&
                              (state.selfSelectActive || machine.selfSelectEnabled);

                            return (
                              <div
                                key={seatIndex}
                                onDragOver={(e) => {
                                  if (draggingStudentId) e.preventDefault();
                                }}
                                onDrop={() =>
                                  handleAssignSeat(machine.machineId, seatIndex)
                                }
                                onClick={() => {
                                  if (
                                    !student &&
                                    (draggingStudentId || selectedStudentId)
                                  ) {
                                    handleAssignSeat(machine.machineId, seatIndex);
                                  }
                                }}
                                className={`flex items-center justify-between gap-2 rounded border px-2.5 ${
                                  toolbar.touchMode ? 'py-2.5' : 'py-1.5'
                                } text-xs transition-colors ${
                                  student
                                    ? 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80'
                                    : isPendingSelf
                                    ? 'border-dashed border-amber-400 dark:border-amber-700 bg-amber-50/60 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                                    : 'border-dashed border-slate-300 dark:border-slate-700 text-slate-400 hover:border-blue-500 cursor-pointer'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                                    Ghế {seatIndex}:
                                  </span>
                                  {student ? (
                                    <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                                      {toolbar.showStudentName
                                        ? student.fullName
                                        : student.studentCode}
                                    </span>
                                  ) : isPendingSelf ? (
                                    <span className="text-[11px]">
                                      Chờ HS tự chọn &amp; xác nhận
                                    </span>
                                  ) : (
                                    <span className="text-[11px]">
                                      Trống (thả HS vào đây)
                                    </span>
                                  )}
                                </div>

                                {student && seat && (
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <span className="text-[10px] text-slate-500 dark:text-slate-400">
                                      {seat.source === 'self-select'
                                        ? 'HS chọn'
                                        : seat.source === 'random'
                                        ? 'Ngẫu nhiên'
                                        : 'GV xếp'}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        actions.unassignSeat(
                                          machine.machineId,
                                          seatIndex
                                        );
                                      }}
                                      className="p-0.5 rounded text-slate-400 hover:text-red-600"
                                      title="Gỡ học sinh khỏi ghế"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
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

              {toolbar.classroomUiMode === 'classroom' &&
                toolbar.orientation === 'top_down' &&
                teacherPodium}
            </section>
          </div>
        </>
      ) : (
        /* ====================================================================
         * CHẾ ĐỘ MÔ PHỎNG MÁY CON (CHỈ HIỂN THỊ ĐÚNG 6 MỤC THEO ĐẶC TẢ 2.B)
         * ================================================================== */
        <div className="space-y-4">
          {/* Thanh điều khiển giả lập (nằm ngoài khung màn hình máy con) */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                Chọn máy con kiểm thử:
              </span>
              <select
                value={previewClientPackage?.machineId ?? ''}
                onChange={(e) => {
                  actions.setPreviewMachine(e.target.value);
                  setClientConfirmNotice(null);
                }}
                className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 font-mono text-xs"
              >
                {contextMachines.map((m) => (
                  <option key={m.machineId} value={m.machineId}>
                    {m.machineAccountName} ({m.ipAddress})
                  </option>
                ))}
              </select>
            </div>

            {previewClientPackage && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    actions.toggleMachineConnection(previewClientPackage.machineId)
                  }
                  className="inline-flex items-center gap-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                >
                  {previewClientPackage.isConnectedToServer ? (
                    <>
                      <WifiOff className="h-3.5 w-3.5 text-red-600" />
                      <span>Giả lập mất kết nối</span>
                    </>
                  ) : (
                    <>
                      <Wifi className="h-3.5 w-3.5 text-emerald-600" />
                      <span>Giả lập kết nối lại</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    actions.runQuickControl('lock_screen', [
                      previewClientPackage.machineId,
                    ])
                  }
                  className="inline-flex items-center gap-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                >
                  {previewClientPackage.lockState.screenLocked ? (
                    <>
                      <Unlock className="h-3.5 w-3.5 text-emerald-600" />
                      <span>Thử Mở máy</span>
                    </>
                  ) : (
                    <>
                      <Lock className="h-3.5 w-3.5 text-amber-600" />
                      <span>Thử Khóa máy</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Màn hình Máy con: CHỈ HIỂN THỊ ĐÚNG 6 MỤC ĐƯỢC PHÉP */}
          {previewClientPackage && (
            <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
              {/* Mục 1 & 2: Tên máy + Trạng thái kết nối (chỉ 2 trạng thái) */}
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Monitor className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      1. Tên máy
                    </div>
                    <div className="font-mono text-base font-bold text-slate-900 dark:text-slate-100">
                      {previewClientPackage.machineName}
                    </div>
                  </div>
                </div>

                <div className="text-right">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    2. Trạng thái kết nối
                  </div>
                  <div
                    className={`inline-flex items-center gap-1.5 text-sm font-semibold ${
                      previewClientPackage.isConnectedToServer
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {previewClientPackage.isConnectedToServer ? (
                      <Wifi className="h-4 w-4" />
                    ) : (
                      <WifiOff className="h-4 w-4" />
                    )}
                    <span>{previewClientPackage.connectionLabel}</span>
                  </div>
                </div>
              </div>

              {/* Mục 5: Trạng thái & giao diện Khóa / Mở máy từ máy chủ */}
              {previewClientPackage.lockState.blackScreen ? (
                <div className="bg-black text-white p-10 text-center space-y-2 min-h-[280px] flex flex-col items-center justify-center">
                  <EyeOff className="h-9 w-9 text-slate-400" />
                  <div className="text-base font-semibold">
                    5. Trạng thái máy: Đang bị Khóa / Che màn hình từ máy chủ
                  </div>
                </div>
              ) : previewClientPackage.lockState.screenLocked ? (
                <div className="bg-slate-950 text-white p-10 text-center space-y-3 min-h-[280px] flex flex-col items-center justify-center">
                  <Lock className="h-9 w-9 text-amber-400" />
                  <div className="text-base font-semibold text-amber-200">
                    5. Trạng thái máy: Đang bị Khóa từ máy chủ
                  </div>
                  <p className="text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-md px-4 py-2.5 max-w-md">
                    &ldquo;{previewClientPackage.lockState.lockMessage}&rdquo;
                  </p>
                </div>
              ) : (
                <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-5">
                  {/* Mục 3: Tên học sinh + Tên lớp học sinh & Bảng chọn xác nhận */}
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                    <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                      <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        3. Tên học sinh &amp; Tên lớp học sinh
                      </h3>
                      <span className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                        Lớp {previewClientPackage.className}
                      </span>
                    </div>

                    {previewClientPackage.assignedSeats.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Chưa có học sinh nào được phân công hoặc xác nhận trên máy này.
                      </p>
                    ) : (
                      <ul className="space-y-1.5 text-xs">
                        {previewClientPackage.assignedSeats.map((item) => (
                          <li
                            key={item.seatIndex}
                            className="flex items-center justify-between rounded bg-slate-50 dark:bg-slate-800 px-3 py-2"
                          >
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              Ghế {item.seatIndex}: {item.studentName}
                            </span>
                            <span className="text-slate-500 dark:text-slate-400">
                              Lớp {previewClientPackage.className}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}

                    {/* Bảng chọn & xác nhận khi máy chủ yêu cầu */}
                    {previewClientPackage.selfSelectRequested && (
                      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                        <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                          Máy chủ đang yêu cầu học sinh chọn chỗ ngồi &amp; xác nhận:
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <select
                            value={
                              clientPickStudentId ||
                              unassignedStudents[0]?.studentId ||
                              ''
                            }
                            onChange={(e) => setClientPickStudentId(e.target.value)}
                            className="sm:col-span-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
                          >
                            <option value="">-- Chọn tên học sinh --</option>
                            {state.students.map((st) => (
                              <option key={st.studentId} value={st.studentId}>
                                {st.fullName} ({st.studentCode})
                              </option>
                            ))}
                          </select>

                          <select
                            value={clientPickSeatIndex}
                            onChange={(e) =>
                              setClientPickSeatIndex(
                                Number(e.target.value) as SeatIndex
                              )
                            }
                            className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-mono"
                          >
                            {Array.from(
                              { length: previewClientPackage.seatCount },
                              (_, i) => i + 1
                            ).map((n) => (
                              <option key={n} value={n}>
                                Ghế {n}
                              </option>
                            ))}
                          </select>
                        </div>

                        <button
                          type="button"
                          onClick={handleClientSelfConfirm}
                          className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 hover:bg-blue-800 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap"
                        >
                          <UserCheck className="h-3.5 w-3.5" />
                          <span>Xác nhận chỗ ngồi</span>
                        </button>

                        {clientConfirmNotice && (
                          <div
                            className={`rounded px-2.5 py-1.5 text-xs ${
                              clientConfirmNotice.ok
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200'
                                : 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300'
                            }`}
                          >
                            {clientConfirmNotice.text}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Mục 5 (khi mở), Mục 4 (Thông báo) và Mục 6 (File dữ liệu) */}
                  <div className="space-y-4">
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        5. Trạng thái Khóa / Mở máy
                      </span>
                      <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
                        <Unlock className="h-3.5 w-3.5" />
                        <span>
                          Đang mở khóa
                          {previewClientPackage.lockState.inputLocked
                            ? ' (Bàn phím/chuột đang khóa)'
                            : ''}
                        </span>
                      </span>
                    </div>

                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                      <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        4. Các thông báo từ máy chủ
                      </h3>
                      {previewClientPackage.serverMessages.length === 0 ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Chưa có thông báo mới từ máy chủ.
                        </p>
                      ) : (
                        <ul className="space-y-1.5 max-h-32 overflow-y-auto text-xs">
                          {previewClientPackage.serverMessages.map((msg) => (
                            <li
                              key={msg.id}
                              className="rounded bg-slate-50 dark:bg-slate-800 px-3 py-2 space-y-0.5"
                            >
                              <div className="text-slate-800 dark:text-slate-100">
                                {msg.text}
                              </div>
                              <div className="font-mono text-[10px] text-slate-400">
                                {msg.from} ·{' '}
                                {new Date(msg.sentAt).toLocaleTimeString('vi-VN')}
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                      <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                        <FolderDown className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                        <span>6. Các file dữ liệu máy chủ gửi cho máy con</span>
                      </h3>
                      {previewClientPackage.receivedFiles.length === 0 ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Chưa có file dữ liệu nào được gửi.
                        </p>
                      ) : (
                        <ul className="space-y-1.5 text-xs">
                          {previewClientPackage.receivedFiles.map((file) => (
                            <li
                              key={file.id}
                              className="flex items-center justify-between gap-2 rounded bg-slate-50 dark:bg-slate-800 px-3 py-2"
                            >
                              <div className="min-w-0">
                                <div className="font-medium text-slate-900 dark:text-slate-100 truncate flex items-center gap-1.5">
                                  <FileText className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                  <span className="truncate">{file.title}</span>
                                </div>
                                <div className="font-mono text-[10px] text-slate-400 truncate">
                                  {file.targetPath}
                                </div>
                              </div>
                              <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 shrink-0">
                                Đã nhận
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Hộp thoại Điểm danh lớp đồng bộ sang Sổ điểm TT27 */}
      {showAttendanceModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Điểm danh theo Sơ đồ phòng máy · Lớp {context.className}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Đồng bộ sự kiện <span className="font-mono">attendance.updated</span> về
                  Sổ điểm TT27 (2.1) theo phiên {context.sessionId}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAttendanceModal(false)}
                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {state.students.map((st) => {
                const rec = state.attendance[st.studentId];
                const currentStatus: AttendanceStatus = rec?.status ?? 'absent';
                return (
                  <div
                    key={st.studentId}
                    className="py-2 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {st.fullName}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {st.studentCode}
                        {rec?.machineName
                          ? ` · ${rec.machineName} (Ghế ${rec.seatIndex})`
                          : ' · Chưa ngồi máy'}
                      </div>
                    </div>

                    <div className="flex items-center gap-1">
                      {(
                        [
                          ['present', 'Có mặt'],
                          ['late', 'Đi muộn'],
                          ['absent', 'Vắng'],
                        ] as const
                      ).map(([statusKey, label]) => (
                        <button
                          key={statusKey}
                          type="button"
                          onClick={() =>
                            actions.setStudentAttendance(st.studentId, statusKey)
                          }
                          className={`rounded px-2.5 py-1 text-[11px] font-medium border ${
                            currentStatus === statusKey
                              ? statusKey === 'present'
                                ? 'border-emerald-600 bg-emerald-600 text-white'
                                : statusKey === 'late'
                                ? 'border-amber-600 bg-amber-600 text-white'
                                : 'border-red-600 bg-red-600 text-white'
                              : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowAttendanceModal(false)}
                className="rounded-md bg-slate-900 dark:bg-slate-100 px-4 py-1.5 text-xs font-semibold text-white dark:text-slate-900"
              >
                Hoàn tất điểm danh
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hộp thoại Xem trước In sơ đồ phòng máy */}
      {showPrintModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="w-full max-w-3xl rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Bản in Sơ đồ phòng máy · {context.campusName} · Lớp {context.className}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Năm học {context.schoolYear} · Ngày in:{' '}
                  {new Date().toLocaleDateString('vi-VN')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPrintModal(false)}
                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-96 overflow-y-auto text-xs">
              {visibleMachines.map((m) => {
                const seats = classSeats.filter((s) => s.machineId === m.machineId);
                return (
                  <div
                    key={m.machineId}
                    className="rounded border border-slate-300 dark:border-slate-700 p-3 space-y-1.5"
                  >
                    <div className="font-mono font-bold text-slate-900 dark:text-slate-100">
                      {m.machineAccountName} ({m.seatCount} ghế)
                    </div>
                    {Array.from({ length: m.seatCount }, (_, i) => i + 1).map(
                      (idx) => {
                        const found = seats.find((s) => s.seatIndex === idx);
                        const st = found
                          ? studentById.get(found.studentId)
                          : undefined;
                        return (
                          <div
                            key={idx}
                            className="text-[11px] text-slate-700 dark:text-slate-300"
                          >
                            Ghế {idx}: {st ? st.fullName : 'Trống'}
                          </div>
                        );
                      }
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowPrintModal(false)}
                className="rounded-md border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium"
              >
                Đóng
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-4 py-1.5 text-xs font-semibold text-white"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>In sơ đồ ngay</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

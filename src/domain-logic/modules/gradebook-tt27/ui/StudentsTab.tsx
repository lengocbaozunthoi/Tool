import React, { useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  FileDown,
  FileSpreadsheet,
  FileUp,
  FolderPlus,
  MonitorCheck,
  Search,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { CampusRow } from '../../../../core/types';
import {
  GradebookClassRow,
  GradebookStudentRow,
  StudentGender,
  StudentStatus,
} from '../state/types';

interface StudentsTabProps {
  campuses: CampusRow[];
  classes: GradebookClassRow[];
  activeClass: GradebookClassRow | undefined;
  students: GradebookStudentRow[];
  isLocked: boolean;
  onUpdateStudent: (
    studentId: string,
    patch: Partial<
      Pick<
        GradebookStudentRow,
        'student_code' | 'full_name' | 'date_of_birth' | 'gender' | 'status' | 'note_tt27'
      >
    >
  ) => void;
  onDeleteStudent: (studentId: string) => void;
  onOpenAddClass: () => void;
  onOpenAddStudent: () => void;
  onOpenQuickImport: () => void;
  onOpenExcelExport: () => void;
  onOpenExcelImport: () => void;
  onOpenTransferModal: (student?: GradebookStudentRow) => void;
  onSyncToSeating: () => void;
}

const STATUS_LABELS: Record<StudentStatus, string> = {
  active: 'Đang học',
  transferred: 'Chuyển đi',
  inactive: 'Nghỉ',
};

export const StudentsTab: React.FC<StudentsTabProps> = ({
  classes,
  activeClass,
  students,
  isLocked,
  onUpdateStudent,
  onDeleteStudent,
  onOpenAddClass,
  onOpenAddStudent,
  onOpenQuickImport,
  onOpenExcelExport,
  onOpenExcelImport,
  onOpenTransferModal,
  onSyncToSeating,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StudentStatus | 'all'>('all');

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...students]
      .sort((a, b) => a.order_index - b.order_index)
      .filter((st) => {
        if (statusFilter !== 'all' && st.status !== statusFilter) return false;
        if (!q) return true;
        return (
          st.full_name.toLowerCase().includes(q) ||
          st.student_code.toLowerCase().includes(q) ||
          st.note_tt27.toLowerCase().includes(q)
        );
      });
  }, [students, searchQuery, statusFilter]);

  const activeCount = students.filter((s) => s.status === 'active').length;

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
      {/* Thanh nút thao tác nhanh & tìm kiếm */}
      <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenAddClass}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
          >
            <FolderPlus className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
            Thêm lớp
          </button>

          <button
            type="button"
            disabled={isLocked || !activeClass}
            onClick={onOpenAddStudent}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Thêm học sinh
          </button>

          <button
            type="button"
            disabled={isLocked || !activeClass}
            onClick={onOpenQuickImport}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <FileUp className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            Nhập nhanh (Dán text)
          </button>

          <button
            type="button"
            disabled={classes.length === 0}
            onClick={onOpenExcelExport}
            className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <FileDown className="h-3.5 w-3.5" />
            Xuất mẫu Excel
          </button>

          <button
            type="button"
            disabled={classes.length === 0}
            onClick={onOpenExcelImport}
            className="inline-flex items-center gap-1.5 rounded-md border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-2.5 py-1.5 text-xs font-semibold text-blue-800 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Nhập từ Excel
          </button>

          <button
            type="button"
            disabled={isLocked || classes.length < 2 || students.length === 0}
            onClick={() => onOpenTransferModal(undefined)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <ArrowRightLeft className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
            Chuyển lớp / phân hiệu
          </button>

          <button
            type="button"
            disabled={!activeClass}
            onClick={onSyncToSeating}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
          >
            <MonitorCheck className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
            Đồng bộ xuống sơ đồ ghế
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm mã HS, họ tên, ghi chú..."
              className="w-56 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 pl-8 pr-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StudentStatus | 'all')}
            className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5 text-xs text-slate-700 dark:text-slate-200"
          >
            <option value="all">Tất cả trạng thái ({students.length})</option>
            <option value="active">Đang học ({activeCount})</option>
            <option value="transferred">Chuyển đi</option>
            <option value="inactive">Nghỉ</option>
          </select>
        </div>
      </div>

      {/* Bảng danh sách học sinh chỉnh sửa trực tiếp */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-600 dark:text-slate-300 font-semibold">
              <th className="py-2.5 px-3 w-12 text-center">STT</th>
              <th className="py-2.5 px-3 w-28">Mã HS</th>
              <th className="py-2.5 px-3 min-w-[180px]">Họ và tên</th>
              <th className="py-2.5 px-3 w-32">Ngày sinh</th>
              <th className="py-2.5 px-3 w-24">Giới tính</th>
              <th className="py-2.5 px-3 w-32">Trạng thái</th>
              <th className="py-2.5 px-3 min-w-[220px]">Ghi chú hồ sơ</th>
              <th className="py-2.5 px-3 w-28 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredStudents.length === 0 ? (
              <tr>
                <td
                  colSpan={8}
                  className="py-8 text-center text-xs text-slate-500 dark:text-slate-400"
                >
                  {!activeClass
                    ? 'Chưa có lớp học nào. Hãy bấm "Thêm lớp" để tạo lớp học thực tế của bạn.'
                    : 'Lớp hiện chưa có học sinh nào khớp bộ lọc. Hãy bấm "Thêm học sinh", "Nhập nhanh (Dán text)" hoặc "Nhập từ Excel".'}
                </td>
              </tr>
            ) : (
              filteredStudents.map((st, idx) => (
                <tr
                  key={st.id}
                  className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <td className="py-2 px-3 text-center font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {idx + 1}
                  </td>
                  <td className="py-2 px-3">
                    <input
                      type="text"
                      disabled={isLocked}
                      value={st.student_code}
                      onChange={(e) =>
                        onUpdateStudent(st.id, {
                          student_code: e.target.value.toUpperCase(),
                        })
                      }
                      className="w-full rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-500 bg-transparent px-1.5 py-1 font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300 disabled:opacity-70"
                    />
                  </td>
                  <td className="py-2 px-3">
                    <input
                      type="text"
                      disabled={isLocked}
                      value={st.full_name}
                      onChange={(e) =>
                        onUpdateStudent(st.id, { full_name: e.target.value })
                      }
                      className="w-full rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-500 bg-transparent px-1.5 py-1 font-medium text-slate-900 dark:text-slate-100 disabled:opacity-70"
                    />
                  </td>
                  <td className="py-2 px-3">
                    <input
                      type="text"
                      disabled={isLocked}
                      value={st.date_of_birth}
                      onChange={(e) =>
                        onUpdateStudent(st.id, { date_of_birth: e.target.value })
                      }
                      placeholder="DD/MM/YYYY"
                      className="w-full rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-500 bg-transparent px-1.5 py-1 font-mono tabular-nums text-slate-700 dark:text-slate-300 disabled:opacity-70"
                    />
                  </td>
                  <td className="py-2 px-3">
                    <select
                      disabled={isLocked}
                      value={st.gender}
                      onChange={(e) =>
                        onUpdateStudent(st.id, {
                          gender: e.target.value as StudentGender,
                        })
                      }
                      className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-1.5 py-1 text-xs text-slate-800 dark:text-slate-200 disabled:opacity-60"
                    >
                      <option value="Nam">Nam</option>
                      <option value="Nữ">Nữ</option>
                    </select>
                  </td>
                  <td className="py-2 px-3">
                    <select
                      disabled={isLocked}
                      value={st.status}
                      onChange={(e) =>
                        onUpdateStudent(st.id, {
                          status: e.target.value as StudentStatus,
                        })
                      }
                      className={`w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-1.5 py-1 text-xs font-medium disabled:opacity-60 ${
                        st.status === 'active'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : st.status === 'transferred'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {(Object.keys(STATUS_LABELS) as StudentStatus[]).map((k) => (
                        <option key={k} value={k}>
                          {STATUS_LABELS[k]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-2 px-3">
                    <input
                      type="text"
                      disabled={isLocked}
                      value={st.note_tt27}
                      onChange={(e) =>
                        onUpdateStudent(st.id, { note_tt27: e.target.value })
                      }
                      placeholder="Thêm ghi chú..."
                      className="w-full rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-500 bg-transparent px-1.5 py-1 text-slate-600 dark:text-slate-300 disabled:opacity-70"
                    />
                  </td>
                  <td className="py-2 px-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        disabled={isLocked || classes.length < 2}
                        onClick={() => onOpenTransferModal(st)}
                        title="Chuyển lớp / phân hiệu"
                        className="rounded border border-slate-200 dark:border-slate-700 p-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                      >
                        <ArrowRightLeft className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={isLocked}
                        onClick={() => onDeleteStudent(st.id)}
                        title="Xóa khỏi lớp"
                        className="rounded border border-slate-200 dark:border-slate-700 p-1 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

import React from 'react';
import {
  BookOpen,
  Building2,
  ClipboardList,
  FileSpreadsheet,
  Lock,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  Unlock,
  Users,
} from 'lucide-react';
import { CampusRow } from '../../../../core/types';
import { GradebookClassRow, SemesterCode } from '../state/types';

export type GradebookTabId = 'students' | 'gradebook' | 'report';

interface FilterHeaderBarProps {
  campuses: CampusRow[];
  selectedCampusId: string;
  onSelectCampus: (campusId: string) => void;
  gradeLevels: number[];
  selectedGradeLevel: number | 'all';
  onSelectGradeLevel: (grade: number | 'all') => void;
  classes: GradebookClassRow[];
  selectedClassId: string;
  onSelectClass: (classId: string) => void;
  schoolYears: string[];
  selectedSchoolYear: string;
  onSelectSchoolYear: (year: string) => void;
  selectedSemester: SemesterCode;
  onSelectSemester: (sem: SemesterCode) => void;
  activeClass: GradebookClassRow | undefined;
  studentCount: number;
  isLocked: boolean;
  onToggleLock: () => void;
  onSyncNewScores: () => void;
  onOpenConfig: () => void;
  onOpenCampusManager: () => void;
  onRequestResetData: () => void;
  activeTab: GradebookTabId;
  onSelectTab: (tab: GradebookTabId) => void;
}

export const FilterHeaderBar: React.FC<FilterHeaderBarProps> = ({
  campuses,
  selectedCampusId,
  onSelectCampus,
  gradeLevels,
  selectedGradeLevel,
  onSelectGradeLevel,
  classes,
  selectedClassId,
  onSelectClass,
  schoolYears,
  selectedSchoolYear,
  onSelectSchoolYear,
  selectedSemester,
  onSelectSemester,
  activeClass,
  studentCount,
  isLocked,
  onToggleLock,
  onSyncNewScores,
  onOpenConfig,
  onOpenCampusManager,
  onRequestResetData,
  activeTab,
  onSelectTab,
}) => {
  const tabs: Array<{ id: GradebookTabId; label: string; icon: React.ReactNode }> = [
    {
      id: 'students',
      label: 'Danh sách lớp & Học sinh',
      icon: <Users className="h-4 w-4" />,
    },
    {
      id: 'gradebook',
      label: 'Bảng điểm & Theo dõi chi tiết',
      icon: <ClipboardList className="h-4 w-4" />,
    },
    {
      id: 'report',
      label: 'Học bạ Thông tư 27 & Xuất báo cáo',
      icon: <FileSpreadsheet className="h-4 w-4" />,
    },
  ];

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
      {/* Thanh lọc cố định phía trên: Phân hiệu -> Khối -> Lớp -> Năm học -> Học kỳ */}
      <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-2.5">
          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Phân hiệu
            </label>
            <div className="flex items-center gap-1.5">
              <select
                value={selectedCampusId}
                onChange={(e) => onSelectCampus(e.target.value)}
                className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100"
              >
                {campuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={onOpenCampusManager}
                title="Thêm, sửa, xóa phân hiệu"
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
              >
                <Building2 className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                Quản lý phân hiệu
              </button>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Khối
            </label>
            <select
              value={String(selectedGradeLevel)}
              onChange={(e) =>
                onSelectGradeLevel(
                  e.target.value === 'all' ? 'all' : Number(e.target.value)
                )
              }
              className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100"
            >
              <option value="all">Tất cả khối</option>
              {gradeLevels.map((g) => (
                <option key={g} value={String(g)}>
                  Khối {g}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Lớp
            </label>
            <select
              value={selectedClassId}
              onChange={(e) => onSelectClass(e.target.value)}
              className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100"
            >
              {classes.length === 0 ? (
                <option value="">-- Chưa có lớp --</option>
              ) : (
                classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    Lớp {c.name}
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Năm học
            </label>
            <select
              value={selectedSchoolYear}
              onChange={(e) => onSelectSchoolYear(e.target.value)}
              className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-800 dark:text-slate-100"
            >
              {schoolYears.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Học kỳ
            </label>
            <select
              value={selectedSemester}
              onChange={(e) => onSelectSemester(e.target.value as SemesterCode)}
              className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300"
            >
              <option value="HK1">Học kỳ I (HK1)</option>
              <option value="HK2">Học kỳ II (HK2)</option>
              <option value="CN">Cả năm (CN)</option>
            </select>
          </div>
        </div>

        {/* Góc phải: Khóa/Mở sổ điểm & Đồng bộ điểm mới */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRequestResetData}
            className="inline-flex items-center gap-1.5 rounded-md border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-2.5 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/50 whitespace-nowrap shrink-0"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Xóa dữ liệu mẫu / Đặt lại
          </button>

          <button
            type="button"
            onClick={onOpenConfig}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Quy tắc tính điểm
          </button>

          <button
            type="button"
            onClick={onSyncNewScores}
            disabled={isLocked || !activeClass}
            className="inline-flex items-center gap-1.5 rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-2.5 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Đồng bộ điểm mới
          </button>

          <button
            type="button"
            onClick={onToggleLock}
            disabled={!activeClass}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors disabled:opacity-50 ${
              isLocked
                ? 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50'
                : 'border-slate-800 dark:border-slate-200 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200'
            }`}
          >
            {isLocked ? (
              <>
                <Lock className="h-3.5 w-3.5" />
                Đang khóa sổ (Bấm để mở)
              </>
            ) : (
              <>
                <Unlock className="h-3.5 w-3.5" />
                Khóa sổ điểm
              </>
            )}
          </button>
        </div>
      </div>

      {/* Dòng thông tin tóm tắt + Thanh chuyển 3 Tab */}
      <div className="px-3.5 pt-2.5 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-950/40">
        <div className="flex items-center gap-1 overflow-x-auto">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-blue-600 text-blue-700 dark:text-blue-400 bg-white dark:bg-slate-900 rounded-t-md'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab.icon}
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="pb-2 text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-2 whitespace-nowrap">
          <BookOpen className="h-3.5 w-3.5 text-slate-400" />
          <span>
            Môn: <strong className="text-slate-700 dark:text-slate-200">{activeClass?.subject_name ?? 'Tin học'}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            GV: <strong className="text-slate-700 dark:text-slate-200">{activeClass?.homeroom_teacher ?? '—'}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            Sĩ số: <strong className="text-slate-700 dark:text-slate-200">{studentCount}</strong>
          </span>
          {isLocked && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-amber-700 dark:text-amber-400">
                Chế độ chỉ đọc (Đã khóa)
              </span>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

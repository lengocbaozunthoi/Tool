import React, { useMemo, useState } from 'react';
import { Building2, Check, Database, Pencil, Plus, Trash2, Upload, X } from 'lucide-react';
import { CampusRow } from '../../../../core/types';
import {
  ParsedStudentImportItem,
  parseQuickStudentImportText,
} from '../services/zipAndExcelExport';
import {
  GameAggregationMode,
  GradebookCalculationConfig,
  GradebookClassRow,
  GradebookStudentRow,
  StudentGender,
} from '../state/types';

/* ============================================================================
 * MODAL 1: THÊM LỚP HỌC MỚI
 * ========================================================================== */

export const AddClassModal: React.FC<{
  campuses: CampusRow[];
  defaultCampusId: string;
  defaultSchoolYear: string;
  onClose: () => void;
  onSubmit: (data: {
    campusId: string;
    name: string;
    gradeLevel: number;
    schoolYear: string;
    homeroomTeacher: string;
  }) => void;
}> = ({ campuses, defaultCampusId, defaultSchoolYear, onClose, onSubmit }) => {
  const [campusId, setCampusId] = useState(defaultCampusId);
  const [name, setName] = useState('');
  const [gradeLevel, setGradeLevel] = useState(5);
  const [schoolYear, setSchoolYear] = useState(defaultSchoolYear);
  const [homeroomTeacher, setHomeroomTeacher] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSubmit({ campusId, name, gradeLevel, schoolYear, homeroomTeacher });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
      <div className="w-full max-w-md rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3 mb-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Thêm lớp học mới
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <div>
            <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
              Phân hiệu
            </label>
            <select
              value={campusId}
              onChange={(e) => setCampusId(e.target.value)}
              className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2"
            >
              {campuses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                Khối lớp (1–5)
              </label>
              <select
                value={gradeLevel}
                onChange={(e) => setGradeLevel(Number(e.target.value))}
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2"
              >
                {[1, 2, 3, 4, 5].map((g) => (
                  <option key={g} value={g}>
                    Khối {g}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                Tên lớp (VD: 5C, 3A)
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="VD: 5C"
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                Năm học
              </label>
              <input
                type="text"
                value={schoolYear}
                onChange={(e) => setSchoolYear(e.target.value)}
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2 font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                Giáo viên phụ trách
              </label>
              <input
                type="text"
                value={homeroomTeacher}
                onChange={(e) => setHomeroomTeacher(e.target.value)}
                placeholder="VD: Cô Nguyễn Thị Lan"
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2"
              />
            </div>
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="rounded-md bg-blue-600 px-3.5 py-1.5 font-semibold text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              Tạo lớp học
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

/* ============================================================================
 * MODAL 2: THÊM 1 HỌC SINH MỚI
 * ========================================================================== */

export const AddStudentModal: React.FC<{
  activeClass: GradebookClassRow;
  nextIndex: number;
  onClose: () => void;
  onSubmit: (data: {
    studentCode: string;
    fullName: string;
    dateOfBirth: string;
    gender: StudentGender;
    noteTt27: string;
  }) => void;
}> = ({ activeClass, nextIndex, onClose, onSubmit }) => {
  const defaultPrefix = `HS${activeClass.name.replace(/\s+/g, '').slice(0, 3).toUpperCase()}`;
  const [studentCode, setStudentCode] = useState(
    `${defaultPrefix}${String(nextIndex).padStart(2, '0')}`
  );
  const [fullName, setFullName] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('15/05/2016');
  const [gender, setGender] = useState<StudentGender>('Nam');
  const [noteTt27, setNoteTt27] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !studentCode.trim()) return;
    onSubmit({ studentCode, fullName, dateOfBirth, gender, noteTt27 });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
      <div className="w-full max-w-md rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3 mb-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Thêm học sinh vào Lớp {activeClass.name}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                Mã học sinh
              </label>
              <input
                type="text"
                required
                value={studentCode}
                onChange={(e) => setStudentCode(e.target.value.toUpperCase())}
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2 font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                Giới tính
              </label>
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value as StudentGender)}
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2"
              >
                <option value="Nam">Nam</option>
                <option value="Nữ">Nữ</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
              Họ và tên học sinh
            </label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="VD: Trần Minh Quân"
              className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2"
            />
          </div>

          <div>
            <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
              Ngày sinh (DD/MM/YYYY)
            </label>
            <input
              type="text"
              value={dateOfBirth}
              onChange={(e) => setDateOfBirth(e.target.value)}
              className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2 font-mono tabular-nums"
            />
          </div>

          <div>
            <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
              Ghi chú ban đầu
            </label>
            <input
              type="text"
              value={noteTt27}
              onChange={(e) => setNoteTt27(e.target.value)}
              placeholder="VD: Học sinh chuyển trường từ HK1..."
              className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2"
            />
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="rounded-md bg-blue-600 px-3.5 py-1.5 font-semibold text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              Thêm học sinh
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

/* ============================================================================
 * MODAL 3: NHẬP NHANH TỪ EXCEL / CSV
 * ========================================================================== */

export const QuickImportModal: React.FC<{
  activeClass: GradebookClassRow;
  startOrder: number;
  onClose: () => void;
  onConfirmImport: (items: ParsedStudentImportItem[]) => void;
}> = ({ activeClass, startOrder, onClose, onConfirmImport }) => {
  const [rawText, setRawText] = useState('');

  const prefix = `HS${activeClass.name.replace(/\s+/g, '').slice(0, 3).toUpperCase()}`;
  const preview = useMemo(
    () => parseQuickStudentImportText(rawText, prefix, startOrder),
    [rawText, prefix, startOrder]
  );

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawText(reader.result);
      }
    };
    reader.readAsText(file, 'utf-8');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
      <div className="w-full max-w-2xl rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Nhập nhanh danh sách học sinh từ Excel / CSV — Lớp {activeClass.name}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Dán trực tiếp các cột từ Excel (Mã HS, Họ tên, Ngày sinh, Giới tính, Ghi chú) hoặc chọn tệp .csv / .tsv.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 text-xs">
          <label className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 font-medium text-slate-700 dark:text-slate-200 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0">
            <Upload className="h-3.5 w-3.5" />
            Tải tệp .csv / .tsv
            <input
              type="file"
              accept=".csv,.tsv,.txt"
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            Nhận diện hợp lệ: <strong>{preview.length}</strong> học sinh
          </span>
        </div>

        <textarea
          rows={5}
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder={'Dán dữ liệu từ Excel vào đây (Mã HS\tHọ tên\tNgày sinh\tGiới tính\tGhi chú)...'}
          className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 p-2.5 text-xs font-mono"
        />

        <div className="max-h-44 overflow-y-auto rounded border border-slate-200 dark:border-slate-800">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                <th className="py-1.5 px-2.5">Mã HS</th>
                <th className="py-1.5 px-2.5">Họ tên</th>
                <th className="py-1.5 px-2.5">Ngày sinh</th>
                <th className="py-1.5 px-2.5">Giới tính</th>
                <th className="py-1.5 px-2.5">Ghi chú</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {preview.map((item, i) => (
                <tr key={i}>
                  <td className="py-1.5 px-2.5 font-mono">{item.student_code}</td>
                  <td className="py-1.5 px-2.5 font-medium">{item.full_name}</td>
                  <td className="py-1.5 px-2.5 font-mono tabular-nums">
                    {item.date_of_birth}
                  </td>
                  <td className="py-1.5 px-2.5">{item.gender}</td>
                  <td className="py-1.5 px-2.5 text-slate-500 dark:text-slate-400">
                    {item.note_tt27 || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex justify-end gap-2 text-xs">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={preview.length === 0}
            onClick={() => onConfirmImport(preview)}
            className="rounded-md bg-emerald-600 px-3.5 py-1.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            Nhập {preview.length} học sinh vào lớp
          </button>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * MODAL 4: CHUYỂN LỚP / PHÂN HIỆU
 * ========================================================================== */

export const TransferStudentModal: React.FC<{
  campuses: CampusRow[];
  classes: GradebookClassRow[];
  studentsInCurrentClass: GradebookStudentRow[];
  initialStudent?: GradebookStudentRow;
  currentClassId: string;
  onClose: () => void;
  onConfirmTransfer: (studentId: string, targetClassId: string) => void;
}> = ({
  campuses,
  classes,
  studentsInCurrentClass,
  initialStudent,
  currentClassId,
  onClose,
  onConfirmTransfer,
}) => {
  const [studentId, setStudentId] = useState(
    initialStudent?.id ?? studentsInCurrentClass[0]?.id ?? ''
  );
  const availableTargets = classes.filter((c) => c.id !== currentClassId);
  const [targetClassId, setTargetClassId] = useState(availableTargets[0]?.id ?? '');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
      <div className="w-full max-w-md rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Chuyển lớp / Phân hiệu học sinh
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 text-xs">
          <div>
            <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
              Chọn học sinh cần chuyển
            </label>
            <select
              value={studentId}
              onChange={(e) => setStudentId(e.target.value)}
              className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2"
            >
              {studentsInCurrentClass.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.student_code} — {st.full_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
              Lớp / Phân hiệu chuyển đến
            </label>
            <select
              value={targetClassId}
              onChange={(e) => setTargetClassId(e.target.value)}
              className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2"
            >
              {availableTargets.map((cls) => {
                const campus = campuses.find((cp) => cp.id === cls.campus_id);
                return (
                  <option key={cls.id} value={cls.id}>
                    Lớp {cls.name} — {campus?.name ?? cls.campus_id}
                  </option>
                );
              })}
            </select>
          </div>
        </div>

        <div className="flex justify-end gap-2 text-xs">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={!studentId || !targetClassId}
            onClick={() => onConfirmTransfer(studentId, targetClassId)}
            className="rounded-md bg-blue-600 px-3.5 py-1.5 font-semibold text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            Xác nhận chuyển lớp
          </button>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * MODAL 5: CẤU HÌNH QUY TẮC TÍNH ĐIỂM THÔNG TƯ 27
 * ========================================================================== */

export const CalculationConfigModal: React.FC<{
  config: GradebookCalculationConfig;
  isLocked: boolean;
  onClose: () => void;
  onSave: (next: GradebookCalculationConfig) => void;
}> = ({ config, isLocked, onClose, onSave }) => {
  const [gameMode, setGameMode] = useState<GameAggregationMode>(config.gameAggregationMode);
  const [wPractice, setWPractice] = useState(config.processWeights.practice);
  const [wPart, setWPart] = useState(config.processWeights.participation);
  const [wAttend, setWAttend] = useState(config.processWeights.attendance);
  const [goodMin, setGoodMin] = useState(config.tt27Thresholds.goodMin);
  const [completeMin, setCompleteMin] = useState(config.tt27Thresholds.completeMin);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      gameAggregationMode: gameMode,
      processWeights: {
        practice: wPractice,
        participation: wPart,
        attendance: wAttend,
      },
      tt27Thresholds: {
        goodMin,
        completeMin,
      },
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
      <div className="w-full max-w-lg rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3 mb-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Cấu hình quy tắc tính điểm & Quy đổi Thông tư 27
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
              1. Quy tắc tổng hợp TB Game tương tác (activities-hub)
            </label>
            <select
              disabled={isLocked}
              value={gameMode}
              onChange={(e) => setGameMode(e.target.value as GameAggregationMode)}
              className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2"
            >
              <option value="average">Trung bình cộng các lượt đã tham gia (Mặc định)</option>
              <option value="highest">Lấy điểm cao nhất trong học kỳ</option>
              <option value="latest_session">Lấy lượt gần nhất theo buổi học (sessionId)</option>
              <option value="drop_lowest_if_ge3">
                Loại bỏ 1 điểm thấp nhất khi tham gia từ 3 lượt trở lên
              </option>
            </select>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              Luôn bỏ qua lượt học sinh vắng / chưa tham gia và quy đổi tối đa về thang 10.
            </p>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
              2. Trọng số Đánh giá qua quá trình học
            </label>
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <span className="block text-[11px] text-slate-500 mb-1">Thực hành / Sản phẩm</span>
                <input
                  type="number"
                  step={0.05}
                  min={0}
                  max={1}
                  disabled={isLocked}
                  value={wPractice}
                  onChange={(e) => setWPractice(Number(e.target.value))}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5 font-mono tabular-nums"
                />
              </div>
              <div>
                <span className="block text-[11px] text-slate-500 mb-1">Tham gia / Nhóm</span>
                <input
                  type="number"
                  step={0.05}
                  min={0}
                  max={1}
                  disabled={isLocked}
                  value={wPart}
                  onChange={(e) => setWPart(Number(e.target.value))}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5 font-mono tabular-nums"
                />
              </div>
              <div>
                <span className="block text-[11px] text-slate-500 mb-1">Chuyên cần / Ý thức</span>
                <input
                  type="number"
                  step={0.05}
                  min={0}
                  max={1}
                  disabled={isLocked}
                  value={wAttend}
                  onChange={(e) => setWAttend(Number(e.target.value))}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5 font-mono tabular-nums"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
              3. Ngưỡng quy đổi mức đạt Thông tư 27 (T / H / C)
            </label>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="block text-[11px] text-slate-500 mb-1">
                  Hoàn thành tốt (T) từ điểm:
                </span>
                <input
                  type="number"
                  step={0.5}
                  min={5}
                  max={10}
                  disabled={isLocked}
                  value={goodMin}
                  onChange={(e) => setGoodMin(Number(e.target.value))}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 font-mono tabular-nums"
                />
              </div>
              <div>
                <span className="block text-[11px] text-slate-500 mb-1">
                  Hoàn thành (H) từ điểm:
                </span>
                <input
                  type="number"
                  step={0.5}
                  min={1}
                  max={8}
                  disabled={isLocked}
                  value={completeMin}
                  onChange={(e) => setCompleteMin(Number(e.target.value))}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 font-mono tabular-nums"
                />
              </div>
            </div>
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={isLocked}
              className="rounded-md bg-blue-600 px-3.5 py-1.5 font-semibold text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              Áp dụng & tính lại điểm
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

/* ============================================================================
 * MODAL 6: QUẢN LÝ PHÂN HIỆU (CRUD + CHẶN XÓA KHI CÒN LỚP / MÁY TRẠM)
 * ========================================================================== */

export const CampusManagementModal: React.FC<{
  campuses: CampusRow[];
  activeCampusId: string;
  getUsageCounts: (campusId: string) => { classCount: number; machineCount: number };
  onCreateCampus: (input: {
    name: string;
    code: string;
    address?: string;
    machinePrefix?: string;
  }) => { ok: boolean; error?: string };
  onUpdateCampus: (
    campusId: string,
    patch: { name?: string; code?: string; address?: string; machinePrefix?: string }
  ) => { ok: boolean; error?: string };
  onDeleteCampus: (campusId: string) => { ok: boolean; error?: string };
  onLoadSampleData: () => { ok: boolean; message: string };
  onSelectCampus: (campusId: string) => void;
  onClose: () => void;
}> = ({
  campuses,
  activeCampusId,
  getUsageCounts,
  onCreateCampus,
  onUpdateCampus,
  onDeleteCampus,
  onLoadSampleData,
  onSelectCampus,
  onClose,
}) => {
  const [newName, setNewName] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newPrefix, setNewPrefix] = useState('PC');
  const [newAddress, setNewAddress] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editCode, setEditCode] = useState('');
  const [editPrefix, setEditPrefix] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const res = onCreateCampus({
      name: newName,
      code: newCode,
      machinePrefix: newPrefix,
      address: newAddress,
    });
    if (res.ok) {
      setNewName('');
      setNewCode('');
      setNewPrefix('PC');
      setNewAddress('');
      setFeedback({ type: 'ok', text: 'Đã thêm phân hiệu mới thành công.' });
    } else {
      setFeedback({ type: 'err', text: res.error ?? 'Không thể thêm phân hiệu.' });
    }
  };

  const startEdit = (c: CampusRow) => {
    setEditingId(c.id);
    setEditName(c.name);
    setEditCode(c.code);
    setEditPrefix(c.machinePrefix);
    setEditAddress(c.address);
    setFeedback(null);
  };

  const saveEdit = (campusId: string) => {
    const res = onUpdateCampus(campusId, {
      name: editName,
      code: editCode,
      machinePrefix: editPrefix,
      address: editAddress,
    });
    if (res.ok) {
      setEditingId(null);
      setFeedback({ type: 'ok', text: 'Đã cập nhật thông tin phân hiệu.' });
    } else {
      setFeedback({ type: 'err', text: res.error ?? 'Không thể cập nhật phân hiệu.' });
    }
  };

  const handleDelete = (c: CampusRow) => {
    const res = onDeleteCampus(c.id);
    if (res.ok) {
      setFeedback({ type: 'ok', text: `Đã xóa phân hiệu "${c.name}".` });
    } else {
      setFeedback({
        type: 'err',
        text: res.error ?? 'Không thể xóa phân hiệu đang có lớp hoặc máy.',
      });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
      <div className="w-full max-w-2xl rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-4 max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3 shrink-0">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Quản lý phân hiệu (Phòng máy &amp; Lớp học)
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {feedback && (
          <div
            className={`rounded-md border px-3 py-2 text-xs font-medium shrink-0 ${
              feedback.type === 'err'
                ? 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                : 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Danh sách phân hiệu hiện có */}
        <div className="overflow-y-auto flex-1 rounded-md border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
          {campuses.map((c) => {
            const usage = getUsageCounts(c.id);
            const isActive = c.id === activeCampusId;
            const isEditing = editingId === c.id;
            const hasAttachedData = usage.classCount > 0 || usage.machineCount > 0;

            return (
              <div
                key={c.id}
                className={`p-3 text-xs ${
                  isActive ? 'bg-blue-50/50 dark:bg-blue-950/20' : ''
                }`}
              >
                {isEditing ? (
                  <div className="space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        placeholder="Tên phân hiệu"
                        className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5"
                      />
                      <input
                        type="text"
                        value={editCode}
                        onChange={(e) => setEditCode(e.target.value.toUpperCase())}
                        placeholder="Mã (VD: CS1)"
                        className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5 font-mono"
                      />
                      <input
                        type="text"
                        value={editPrefix}
                        onChange={(e) => setEditPrefix(e.target.value.toUpperCase())}
                        placeholder="Tiền tố máy (PC)"
                        className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5 font-mono"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={editAddress}
                        onChange={(e) => setEditAddress(e.target.value)}
                        placeholder="Địa chỉ / Mô tả khu vực"
                        className="flex-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5"
                      />
                      <button
                        type="button"
                        onClick={() => saveEdit(c.id)}
                        className="inline-flex items-center gap-1 rounded bg-blue-600 px-2.5 py-1.5 font-semibold text-white hover:bg-blue-700"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Lưu
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-slate-600 dark:text-slate-300"
                      >
                        Hủy
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-[11px] rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-slate-700 dark:text-slate-200">
                          {c.code}
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {c.name}
                        </span>
                        {isActive && (
                          <span className="text-[10px] font-semibold text-blue-700 dark:text-blue-400">
                            Đang chọn
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2">
                        <span className="font-mono tabular-nums">
                          {usage.classCount} lớp · {usage.machineCount} máy
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>Tiền tố: {c.machinePrefix || 'PC'}</span>
                        {c.address && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{c.address}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {!isActive && (
                        <button
                          type="button"
                          onClick={() => onSelectCampus(c.id)}
                          className="rounded border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-2 py-1 text-[11px] font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50"
                        >
                          Chọn
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => startEdit(c)}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <Pencil className="h-3 w-3" />
                        Sửa
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(c)}
                        title={
                          hasAttachedData
                            ? 'Phân hiệu đang có lớp hoặc máy gắn (bấm để xem chi tiết chặn xóa)'
                            : 'Xóa phân hiệu'
                        }
                        className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium ${
                          hasAttachedData || campuses.length <= 1
                            ? 'border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800'
                            : 'border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                        }`}
                      >
                        <Trash2 className="h-3 w-3" />
                        Xóa
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Form thêm phân hiệu mới */}
        <form
          onSubmit={handleAdd}
          className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3 space-y-2 text-xs shrink-0"
        >
          <div className="font-semibold text-slate-800 dark:text-slate-200">
            Thêm phân hiệu mới
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Tên (VD: CS2 - Khu B)"
              className="sm:col-span-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
            />
            <input
              type="text"
              required
              value={newCode}
              onChange={(e) => setNewCode(e.target.value.toUpperCase())}
              placeholder="Mã (VD: CS2)"
              className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 font-mono"
            />
            <input
              type="text"
              value={newPrefix}
              onChange={(e) => setNewPrefix(e.target.value.toUpperCase())}
              placeholder="Tiền tố máy (PC)"
              className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 font-mono"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={newAddress}
              onChange={(e) => setNewAddress(e.target.value)}
              placeholder="Địa chỉ / ghi chú phòng máy (không bắt buộc)"
              className="flex-1 min-w-[200px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Thêm phân hiệu
            </button>
          </div>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs shrink-0">
          <button
            type="button"
            onClick={() => {
              const res = onLoadSampleData();
              setFeedback({ type: res.ok ? 'ok' : 'err', text: res.message });
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/40 px-3 py-1.5 font-medium text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50"
          >
            <Database className="h-3.5 w-3.5" />
            Nạp dữ liệu mẫu CS1 / CS2
          </button>

          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-300 dark:border-slate-700 px-3.5 py-1.5 font-medium text-slate-700 dark:text-slate-200"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
};


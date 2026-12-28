import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  FileDown,
  FileSpreadsheet,
  FlaskConical,
  Plus,
  RotateCcw,
} from 'lucide-react';
import {
  computeProcessScore,
  mapScoreToTt27,
} from '../services/gradeCalculator';
import {
  GradebookCalculationConfig,
  GradebookLearningResultRow,
  GradebookStudentRow,
  GradeColumnRow,
  GradeEntryRow,
  SemesterCode,
  Tt27Rating,
} from '../state/types';

interface GradeMatrixTabProps {
  classId: string;
  semester: SemesterCode;
  students: GradebookStudentRow[];
  columns: GradeColumnRow[];
  entriesByKey: Record<string, GradeEntryRow>;
  learningResults: GradebookLearningResultRow[];
  config: GradebookCalculationConfig;
  isLocked: boolean;
  onUpdateEntry: (params: {
    columnId: string;
    studentId: string;
    score: number | null;
    ratingTt27?: Tt27Rating;
    clearManualOverride?: boolean;
  }) => void;
  onAddRegularColumn: (title: string) => void;
  onSimulateActivitySync: () => void;
  onSimulateExamSync: () => void;
  onOpenExcelExport: () => void;
  onOpenExcelImport: () => void;
}

const RATING_TEXT_CLASS: Record<Tt27Rating, string> = {
  T: 'text-emerald-700 dark:text-emerald-400',
  H: 'text-blue-700 dark:text-blue-400',
  C: 'text-rose-700 dark:text-rose-400',
};

const GAME_MODE_LABELS: Record<GradebookCalculationConfig['gameAggregationMode'], string> = {
  average: 'Trung bình cộng các lượt đã tham gia',
  highest: 'Điểm cao nhất trong học kỳ',
  latest_session: 'Điểm lượt gần nhất theo buổi học',
  drop_lowest_if_ge3: 'Loại 1 điểm thấp nhất (khi >= 3 lượt)',
};

export const GradeMatrixTab: React.FC<GradeMatrixTabProps> = ({
  semester,
  students,
  columns,
  entriesByKey,
  learningResults,
  config,
  isLocked,
  onUpdateEntry,
  onAddRegularColumn,
  onSimulateActivitySync,
  onSimulateExamSync,
  onOpenExcelExport,
  onOpenExcelImport,
}) => {
  const [newColTitle, setNewColTitle] = useState('');
  const [showAddCol, setShowAddCol] = useState(false);

  const activeStudents = useMemo(
    () =>
      [...students]
        .filter((s) => s.status === 'active')
        .sort((a, b) => a.order_index - b.order_index),
    [students]
  );

  const regularCols = useMemo(
    () => columns.filter((c) => c.category === 'regular'),
    [columns]
  );
  const gameCols = useMemo(
    () => columns.filter((c) => c.category === 'game_avg'),
    [columns]
  );
  const processCols = useMemo(
    () => columns.filter((c) => c.category === 'process'),
    [columns]
  );
  const examCols = useMemo(
    () => columns.filter((c) => c.category === 'final' || c.category === 'midterm'),
    [columns]
  );

  const orderedCols = useMemo(
    () => [...regularCols, ...gameCols, ...processCols, ...examCols],
    [regularCols, gameCols, processCols, examCols]
  );

  const semesterResults = useMemo(
    () =>
      learningResults.filter((r) =>
        semester === 'CN' ? true : r.semester === semester
      ),
    [learningResults, semester]
  );

  const handleScoreInput = (
    col: GradeColumnRow,
    studentId: string,
    raw: string
  ) => {
    const trimmed = raw.trim();
    if (trimmed === '') {
      onUpdateEntry({ columnId: col.id, studentId, score: null });
      return;
    }
    const parsed = Number(trimmed.replace(',', '.'));
    if (Number.isNaN(parsed)) return;
    const bounded = Math.max(0, Math.min(10, parsed));
    onUpdateEntry({
      columnId: col.id,
      studentId,
      score: bounded,
      ratingTt27: mapScoreToTt27(bounded, config.tt27Thresholds),
    });
  };

  const handleCreateCol = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newColTitle.trim()) return;
    onAddRegularColumn(newColTitle.trim());
    setNewColTitle('');
    setShowAddCol(false);
  };

  return (
    <div className="space-y-4">
      {/* Thanh công cụ & chú thích quy tắc */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Ma trận điểm theo Thông tư 27 ({GAME_MODE_LABELS[config.gameAggregationMode]})
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Ngưỡng quy đổi: <span className="font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">T ≥ {config.tt27Thresholds.goodMin}</span>
            <span aria-hidden="true"> · </span>
            <span className="font-mono tabular-nums font-semibold text-blue-700 dark:text-blue-400">H ≥ {config.tt27Thresholds.completeMin}</span>
            <span aria-hidden="true"> · </span>
            <span className="font-mono tabular-nums font-semibold text-rose-700 dark:text-rose-400">C &lt; {config.tt27Thresholds.completeMin}</span>
            <span aria-hidden="true"> · </span>
            <span>Quá trình: TH {Math.round(config.processWeights.practice * 100)}% / TG {Math.round(config.processWeights.participation * 100)}% / CC {Math.round(config.processWeights.attendance * 100)}%</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isLocked}
            onClick={onSimulateActivitySync}
            className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <FlaskConical className="h-3.5 w-3.5" />
            Nhận điểm Game (EventBus)
          </button>

          <button
            type="button"
            disabled={isLocked}
            onClick={onSimulateExamSync}
            className="inline-flex items-center gap-1.5 rounded-md border border-violet-200 dark:border-violet-800 bg-violet-50 dark:bg-violet-950/40 px-2.5 py-1.5 text-xs font-medium text-violet-700 dark:text-violet-300 hover:bg-violet-100 dark:hover:bg-violet-900/40 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            Nhận bài thi KTĐK (EventBus)
          </button>

          {showAddCol ? (
            <form onSubmit={handleCreateCol} className="flex items-center gap-1.5">
              <input
                type="text"
                value={newColTitle}
                onChange={(e) => setNewColTitle(e.target.value)}
                placeholder="Tên cột TX mới..."
                className="w-36 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs"
              />
              <button
                type="submit"
                className="rounded-md bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
              >
                Lưu
              </button>
              <button
                type="button"
                onClick={() => setShowAddCol(false)}
                className="rounded-md border border-slate-300 dark:border-slate-700 px-2 py-1 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0"
              >
                Hủy
              </button>
            </form>
          ) : (
            <button
              type="button"
              disabled={isLocked}
              onClick={() => setShowAddCol(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Thêm cột TX
            </button>
          )}

          <button
            type="button"
            onClick={onOpenExcelExport}
            className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 whitespace-nowrap shrink-0"
          >
            <FileDown className="h-3.5 w-3.5" />
            Xuất mẫu Excel
          </button>

          <button
            type="button"
            onClick={onOpenExcelImport}
            className="inline-flex items-center gap-1.5 rounded-md border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-2.5 py-1.5 text-xs font-semibold text-blue-800 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Nhập từ Excel
          </button>
        </div>
      </div>

      {/* Bảng điểm nhóm cột theo màu nền nhẹ */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-xs border-collapse">
          <thead>
            {/* Dòng nhóm cột */}
            <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              <th
                colSpan={2}
                className="py-2 px-3 text-left bg-slate-50 dark:bg-slate-950/60 border-r border-slate-200 dark:border-slate-800"
              >
                Học sinh (Đang học)
              </th>
              {regularCols.length > 0 && (
                <th
                  colSpan={regularCols.length}
                  className="py-2 px-3 text-center bg-sky-50/80 dark:bg-sky-950/30 border-r border-slate-200 dark:border-slate-800 text-sky-900 dark:text-sky-200"
                >
                  Thường xuyên (GV nhập)
                </th>
              )}
              {gameCols.length > 0 && (
                <th
                  colSpan={gameCols.length}
                  className="py-2 px-3 text-center bg-emerald-50/80 dark:bg-emerald-950/30 border-r border-slate-200 dark:border-slate-800 text-emerald-900 dark:text-emerald-200"
                >
                  TB Game tương tác (Tự động)
                </th>
              )}
              {processCols.length > 0 && (
                <th
                  colSpan={processCols.length + 1}
                  className="py-2 px-3 text-center bg-amber-50/80 dark:bg-amber-950/30 border-r border-slate-200 dark:border-slate-800 text-amber-900 dark:text-amber-200"
                >
                  Quá trình học (Trọng số)
                </th>
              )}
              {examCols.length > 0 && (
                <th
                  colSpan={examCols.length}
                  className="py-2 px-3 text-center bg-violet-50/80 dark:bg-violet-950/30 text-violet-900 dark:text-violet-200"
                >
                  Kiểm tra cuối kỳ (quiz-exam)
                </th>
              )}
            </tr>

            {/* Dòng tên từng cột chi tiết */}
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 text-[11px] font-medium text-slate-600 dark:text-slate-300">
              <th className="py-2 px-2.5 w-10 text-center">STT</th>
              <th className="py-2 px-3 text-left min-w-[165px] border-r border-slate-200 dark:border-slate-800">
                Họ và tên
              </th>
              {regularCols.map((col) => (
                <th
                  key={col.id}
                  className="py-2 px-2 text-center min-w-[105px] bg-sky-50/40 dark:bg-sky-950/15 border-r border-slate-200/70 dark:border-slate-800"
                >
                  {col.title}
                </th>
              ))}
              {gameCols.map((col) => (
                <th
                  key={col.id}
                  className="py-2 px-2 text-center min-w-[115px] bg-emerald-50/40 dark:bg-emerald-950/15 border-r border-slate-200/70 dark:border-slate-800"
                >
                  {col.title}
                </th>
              ))}
              {processCols.map((col) => (
                <th
                  key={col.id}
                  className="py-2 px-2 text-center min-w-[105px] bg-amber-50/40 dark:bg-amber-950/15 border-r border-slate-200/70 dark:border-slate-800"
                >
                  {col.title}
                </th>
              ))}
              {processCols.length > 0 && (
                <th className="py-2 px-2 text-center min-w-[82px] bg-amber-100/40 dark:bg-amber-950/30 border-r border-slate-200 dark:border-slate-800 font-semibold">
                  TB Quá trình
                </th>
              )}
              {examCols.map((col) => (
                <th
                  key={col.id}
                  className="py-2 px-2 text-center min-w-[120px] bg-violet-50/40 dark:bg-violet-950/15"
                >
                  {col.title}
                </th>
              ))}
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {activeStudents.length === 0 ? (
              <tr>
                <td
                  colSpan={orderedCols.length + 3}
                  className="py-8 text-center text-xs text-slate-500 dark:text-slate-400"
                >
                  Lớp chưa có học sinh đang học. Vui lòng thêm học sinh ở Tab 1.
                </td>
              </tr>
            ) : (
              activeStudents.map((st, idx) => {
                const pPractice = processCols[0]
                  ? entriesByKey[`${processCols[0].id}:${st.id}`]?.score ?? null
                  : null;
                const pPart = processCols[1]
                  ? entriesByKey[`${processCols[1].id}:${st.id}`]?.score ?? null
                  : null;
                const pAttend = processCols[2]
                  ? entriesByKey[`${processCols[2].id}:${st.id}`]?.score ?? null
                  : null;
                const procAvg = computeProcessScore(
                  pPractice,
                  pPart,
                  pAttend,
                  config.processWeights
                );

                const renderScoreCell = (
                  col: GradeColumnRow,
                  tintClass: string,
                  isAutoColumn: boolean
                ) => {
                  const entry = entriesByKey[`${col.id}:${st.id}`];
                  const val = entry?.score ?? null;
                  const rating = entry?.rating_tt27 ?? 'H';
                  const isManual = entry?.is_manual_override === 1;

                  return (
                    <td
                      key={col.id}
                      className={`py-1.5 px-2 text-center align-top border-r border-slate-100 dark:border-slate-800/80 ${tintClass}`}
                    >
                      <div className="flex items-center justify-center gap-1">
                        <input
                          type="number"
                          min={0}
                          max={10}
                          step={0.1}
                          disabled={isLocked}
                          value={val === null ? '' : val}
                          onChange={(e) => handleScoreInput(col, st.id, e.target.value)}
                          placeholder="—"
                          className="w-14 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-1.5 py-1 text-center font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 disabled:opacity-60"
                        />
                        <span
                          className={`text-[11px] font-bold w-4 text-center ${
                            val === null
                              ? 'text-slate-300 dark:text-slate-600'
                              : RATING_TEXT_CLASS[rating]
                          }`}
                        >
                          {val === null ? '·' : rating}
                        </span>
                      </div>

                      {isManual && (
                        <div className="mt-0.5 flex items-center justify-center gap-1 text-[10px] text-amber-700 dark:text-amber-400">
                          <span>Đã chỉnh tay</span>
                          {isAutoColumn && !isLocked && (
                            <button
                              type="button"
                              title="Cho phép đồng bộ tự động trở lại"
                              onClick={() =>
                                onUpdateEntry({
                                  columnId: col.id,
                                  studentId: st.id,
                                  score: val,
                                  clearManualOverride: true,
                                })
                              }
                              className="text-slate-500 hover:text-blue-600 dark:hover:text-blue-400"
                            >
                              <RotateCcw className="h-2.5 w-2.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  );
                };

                return (
                  <tr
                    key={st.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                  >
                    <td className="py-2 px-2.5 text-center font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {idx + 1}
                    </td>
                    <td className="py-2 px-3 border-r border-slate-200 dark:border-slate-800">
                      <div className="font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {st.full_name}
                      </div>
                      <div className="text-[10px] font-mono tabular-nums text-slate-400">
                        {st.student_code}
                      </div>
                    </td>

                    {regularCols.map((col) =>
                      renderScoreCell(col, 'bg-sky-50/20 dark:bg-sky-950/10', false)
                    )}
                    {gameCols.map((col) =>
                      renderScoreCell(col, 'bg-emerald-50/20 dark:bg-emerald-950/10', true)
                    )}
                    {processCols.map((col) =>
                      renderScoreCell(col, 'bg-amber-50/20 dark:bg-amber-950/10', false)
                    )}

                    {processCols.length > 0 && (
                      <td className="py-2 px-2 text-center font-mono tabular-nums font-semibold bg-amber-50/40 dark:bg-amber-950/20 border-r border-slate-200 dark:border-slate-800 text-amber-900 dark:text-amber-200">
                        {procAvg !== null ? procAvg.toFixed(1) : '—'}
                      </td>
                    )}

                    {examCols.map((col) =>
                      renderScoreCell(col, 'bg-violet-50/20 dark:bg-violet-950/10', true)
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Nhật ký dữ liệu đã nhận từ activities-hub & quiz-exam */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
        <div className="flex items-center justify-between mb-2.5">
          <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            Lịch sử kết quả đồng bộ từ Trò chơi & Kiểm tra ({semesterResults.length} lượt)
          </h3>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Các ô có nhãn &quot;Đã chỉnh tay&quot; sẽ được bảo vệ khi đồng bộ tự động
          </span>
        </div>

        <div className="overflow-x-auto max-h-56">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                <th className="py-1.5 pr-3">Học sinh</th>
                <th className="py-1.5 pr-3">Nguồn module</th>
                <th className="py-1.5 pr-3">Hoạt động / Đề thi</th>
                <th className="py-1.5 pr-3 text-right">Điểm gốc</th>
                <th className="py-1.5 pr-3 text-right">Quy đổi thang 10</th>
                <th className="py-1.5 text-right">Chính xác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {semesterResults.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="py-4 text-center text-xs text-slate-400"
                  >
                    Chưa có lượt nộp bài nào trong học kỳ {semester}.
                  </td>
                </tr>
              ) : (
                semesterResults.slice(0, 20).map((res) => {
                  const st = students.find((s) => s.id === res.student_id);
                  return (
                    <tr key={res.id}>
                      <td className="py-1.5 pr-3 font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {st?.full_name ?? res.student_id}
                      </td>
                      <td className="py-1.5 pr-3 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {res.source_module}
                      </td>
                      <td className="py-1.5 pr-3 text-slate-700 dark:text-slate-300">
                        {res.title}
                      </td>
                      <td className="py-1.5 pr-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {res.raw_score}/{res.max_raw_score}
                      </td>
                      <td className="py-1.5 pr-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {res.normalized_score.toFixed(1)}
                      </td>
                      <td className="py-1.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {res.accuracy_pct}%
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

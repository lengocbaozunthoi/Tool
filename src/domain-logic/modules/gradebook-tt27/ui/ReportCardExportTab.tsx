import React, { useMemo } from 'react';
import {
  Archive,
  CheckCheck,
  FileSpreadsheet,
  Sparkles,
} from 'lucide-react';
import { ModuleAuditLogRow } from '../../../../core/types';
import {
  GradebookClassRow,
  GradebookStudentRow,
  SemesterCode,
  Tt27Rating,
  Tt27ReportCardRow,
} from '../state/types';

interface ReportCardExportTabProps {
  activeClass: GradebookClassRow | undefined;
  semester: SemesterCode;
  students: GradebookStudentRow[];
  reportCards: Tt27ReportCardRow[];
  auditLogs: ModuleAuditLogRow[];
  isLocked: boolean;
  onUpdateReportCard: (
    studentId: string,
    patch: Partial<Pick<Tt27ReportCardRow, 'final_rating_tt27' | 'teacher_comment'>>
  ) => void;
  onSuggestComments: () => void;
  onFinalizeAll: (finalized: boolean) => void;
  onExportExcel: () => void;
  onBackupZip: () => void;
}

const RATING_LABELS: Record<Tt27Rating, string> = {
  T: 'T — Hoàn thành tốt',
  H: 'H — Hoàn thành',
  C: 'C — Chưa hoàn thành',
};

export const ReportCardExportTab: React.FC<ReportCardExportTabProps> = ({
  activeClass,
  semester,
  students,
  reportCards,
  auditLogs,
  isLocked,
  onUpdateReportCard,
  onSuggestComments,
  onFinalizeAll,
  onExportExcel,
  onBackupZip,
}) => {
  const rows = useMemo(() => {
    const reportMap = new Map(reportCards.map((r) => [r.student_id, r]));
    return [...students]
      .filter((s) => s.status === 'active')
      .sort((a, b) => a.order_index - b.order_index)
      .map((st) => {
        const rc = reportMap.get(st.id) ?? {
          id: `temp_${st.id}`,
          class_id: activeClass?.id ?? '',
          student_id: st.id,
          semester,
          avg_regular: null,
          avg_game: null,
          avg_process: null,
          exam_score: null,
          final_rating_tt27: 'H' as Tt27Rating,
          teacher_comment: st.note_tt27 ?? '',
          is_finalized: 0 as const,
          updated_at: st.updated_at,
        };
        return { student: st, reportCard: rc };
      });
  }, [students, reportCards, activeClass, semester]);

  const counts = useMemo(() => {
    let t = 0;
    let h = 0;
    let c = 0;
    let finalized = 0;
    for (const r of rows) {
      if (r.reportCard.final_rating_tt27 === 'T') t += 1;
      else if (r.reportCard.final_rating_tt27 === 'C') c += 1;
      else h += 1;
      if (r.reportCard.is_finalized === 1) finalized += 1;
    }
    return { t, h, c, finalized };
  }, [rows]);

  const allFinalized = rows.length > 0 && counts.finalized === rows.length;

  return (
    <div className="space-y-4">
      {/* Thanh thống kê nhanh & nút xuất báo cáo */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div>
            <span className="text-slate-500 dark:text-slate-400">Hoàn thành tốt (T): </span>
            <strong className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
              {counts.t}
            </strong>
          </div>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
            /
          </span>
          <div>
            <span className="text-slate-500 dark:text-slate-400">Hoàn thành (H): </span>
            <strong className="font-mono tabular-nums text-blue-700 dark:text-blue-400">
              {counts.h}
            </strong>
          </div>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
            /
          </span>
          <div>
            <span className="text-slate-500 dark:text-slate-400">Chưa hoàn thành (C): </span>
            <strong className="font-mono tabular-nums text-rose-700 dark:text-rose-400">
              {counts.c}
            </strong>
          </div>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
            ·
          </span>
          <div>
            <span className="text-slate-500 dark:text-slate-400">Đã chốt học bạ: </span>
            <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {counts.finalized}/{rows.length}
            </strong>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isLocked || rows.length === 0}
            onClick={onSuggestComments}
            className="inline-flex items-center gap-1.5 rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-2.5 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Gợi ý nhận xét tự động
          </button>

          <button
            type="button"
            disabled={isLocked || rows.length === 0}
            onClick={() => onFinalizeAll(!allFinalized)}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium disabled:opacity-50 whitespace-nowrap shrink-0 ${
              allFinalized
                ? 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
            }`}
          >
            <CheckCheck className="h-3.5 w-3.5" />
            {allFinalized ? 'Mở chốt học bạ' : 'Chốt học bạ'}
          </button>

          <button
            type="button"
            disabled={rows.length === 0}
            onClick={onExportExcel}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Xuất Excel (.xlsx)
          </button>

          <button
            type="button"
            disabled={rows.length === 0}
            onClick={onBackupZip}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-900 dark:bg-slate-100 px-3 py-1.5 text-xs font-semibold text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Archive className="h-3.5 w-3.5" />
            Sao lưu dữ liệu (.zip)
          </button>
        </div>
      </div>

      {/* Bảng Học bạ tổng hợp Thông tư 27 */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-600 dark:text-slate-300 font-semibold">
              <th className="py-2.5 px-3 w-12 text-center">STT</th>
              <th className="py-2.5 px-3 min-w-[175px]">Họ và tên</th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">TB Thường xuyên</th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">TB Game</th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">Quá trình</th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">Điểm KTĐK</th>
              <th className="py-2.5 px-3 min-w-[165px]">Mức đạt được (TT27)</th>
              <th className="py-2.5 px-3 min-w-[320px]">Nhận xét học bạ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={8}
                  className="py-8 text-center text-xs text-slate-500 dark:text-slate-400"
                >
                  Chưa có học sinh đang học để lập học bạ.
                </td>
              </tr>
            ) : (
              rows.map(({ student, reportCard }, idx) => {
                const rowLocked = isLocked || reportCard.is_finalized === 1;
                return (
                  <tr
                    key={student.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                  >
                    <td className="py-2.5 px-3 text-center font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {student.full_name}
                      </div>
                      <div className="text-[10px] font-mono tabular-nums text-slate-400">
                        {student.student_code}
                        {reportCard.is_finalized === 1 ? ' · Đã chốt' : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {reportCard.avg_regular !== null
                        ? reportCard.avg_regular.toFixed(1)
                        : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {reportCard.avg_game !== null
                        ? reportCard.avg_game.toFixed(1)
                        : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                      {reportCard.avg_process !== null
                        ? reportCard.avg_process.toFixed(1)
                        : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-violet-700 dark:text-violet-400">
                      {reportCard.exam_score !== null
                        ? reportCard.exam_score.toFixed(1)
                        : '—'}
                    </td>
                    <td className="py-2.5 px-3">
                      <select
                        disabled={rowLocked}
                        value={reportCard.final_rating_tt27}
                        onChange={(e) =>
                          onUpdateReportCard(student.id, {
                            final_rating_tt27: e.target.value as Tt27Rating,
                          })
                        }
                        className={`w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs font-semibold disabled:opacity-60 ${
                          reportCard.final_rating_tt27 === 'T'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : reportCard.final_rating_tt27 === 'C'
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-blue-700 dark:text-blue-400'
                        }`}
                      >
                        {(Object.keys(RATING_LABELS) as Tt27Rating[]).map((key) => (
                          <option key={key} value={key}>
                            {RATING_LABELS[key]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2.5 px-3">
                      <textarea
                        rows={2}
                        disabled={rowLocked}
                        value={reportCard.teacher_comment}
                        onChange={(e) =>
                          onUpdateReportCard(student.id, {
                            teacher_comment: e.target.value,
                          })
                        }
                        placeholder="Nhập nhận xét học bạ theo Thông tư 27..."
                        className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100 disabled:opacity-60 resize-y"
                      />
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Nhật ký thay đổi sổ điểm (module_audit_logs) */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
        <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-2">
          Nhật ký chỉnh sửa & khóa sổ điểm gần đây ({auditLogs.length})
        </h3>
        {auditLogs.length === 0 ? (
          <p className="text-xs text-slate-400">Chưa có thao tác nào được ghi nhận.</p>
        ) : (
          <div className="space-y-1.5 max-h-40 overflow-y-auto text-xs">
            {auditLogs.slice(0, 12).map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 py-1 border-b border-slate-100 dark:border-slate-800 last:border-b-0"
              >
                <div className="text-slate-700 dark:text-slate-300">
                  <span className="font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400 mr-2">
                    [{log.action}]
                  </span>
                  {log.detail}
                </div>
                <div className="text-[11px] text-slate-400 font-mono tabular-nums whitespace-nowrap">
                  {log.actor} · {new Date(log.createdAt).toLocaleString('vi-VN')}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

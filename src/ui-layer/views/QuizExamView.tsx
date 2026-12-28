import React, { useState } from 'react';
import { CheckCircle2, FileUp, Play, Plus, Send, Sparkles, Square } from 'lucide-react';
import {
  QuizQuestion,
  useQuizExamAdapter,
} from '../../domain-logic/modules/quiz-exam/logic/quizLogic';
import { ActionButton } from '../components/ActionButton';
import { DataTable } from '../components/DataTable';
import { useUiTheme } from '../themes/ThemeContext';

export const QuizExamView: React.FC = () => {
  const { viewModel, actions } = useQuizExamAdapter();
  const { cardPadding, sectionGap } = useUiTheme();

  const { quiz } = viewModel;
  const [newPrompt, setNewPrompt] = useState('');
  const [newSource, setNewSource] = useState<QuizQuestion['source']>('manual');

  const steps = [
    { step: 1 as const, label: 'Bước 1. Ngân hàng đề (Môn → Khối → Lớp)' },
    { step: 2 as const, label: 'Bước 2. Ma trận & Sinh mã đề' },
    { step: 3 as const, label: 'Bước 3. Phòng thi trực tuyến' },
    { step: 4 as const, label: 'Bước 4. Chấm điểm & Đẩy về Sổ điểm TT27' },
  ];

  const handleAddQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPrompt.trim()) return;
    actions.addQuestion(newPrompt.trim(), newSource);
    setNewPrompt('');
  };

  return (
    <div className={sectionGap}>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
        {steps.map((item) => (
          <button
            key={item.step}
            type="button"
            onClick={() => actions.setStep(item.step)}
            className={`rounded-lg border px-3.5 py-2.5 text-left text-xs font-medium transition-colors ${
              quiz.activeStep === item.step
                ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-900 dark:text-blue-200'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {quiz.activeStep === 1 && (
        <div
          className={`rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-5`}
        >
          <div className="flex flex-wrap items-center gap-4 border-b border-slate-100 dark:border-slate-800 pb-4 text-xs">
            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1">
                Môn học
              </label>
              <select
                value={quiz.subject}
                onChange={(e) => actions.updateFilter({ subject: e.target.value })}
                className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
              >
                <option value="Tin học">Tin học</option>
                <option value="Công nghệ">Công nghệ</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1">Khối</label>
              <select
                value={quiz.grade}
                onChange={(e) => actions.updateFilter({ grade: Number(e.target.value) })}
                className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 font-mono"
              >
                <option value={3}>Khối 3</option>
                <option value={4}>Khối 4</option>
                <option value={5}>Khối 5</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1">
                Lớp áp dụng
              </label>
              <select
                value={quiz.className}
                onChange={(e) => actions.updateFilter({ className: e.target.value })}
                className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
              >
                <option value="">Chọn lớp</option>
                {viewModel.classes.map((cls) => (
                  <option key={cls.id} value={cls.name}>
                    Lớp {cls.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <form onSubmit={handleAddQuestion} className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                Phương thức tạo:
              </span>
              {(
                [
                  ['manual', 'Nhập thủ công'],
                  ['ai', 'Sinh bằng AI (Khung)'],
                  ['word', 'Nhập từ Word (.docx)'],
                  ['quick_poll', 'Bình chọn nhanh'],
                ] as const
              ).map(([src, label]) => (
                <button
                  key={src}
                  type="button"
                  onClick={() => setNewSource(src)}
                  className={`rounded-md px-3 py-1.5 font-medium ${
                    newSource === src
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={newPrompt}
                onChange={(e) => setNewPrompt(e.target.value)}
                placeholder="Nhập nội dung câu hỏi hoặc yêu cầu sinh câu hỏi..."
                className="flex-1 min-w-[260px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs"
              />
              <ActionButton type="submit" variant="primary">
                {newSource === 'ai' ? (
                  <Sparkles className="h-3.5 w-3.5" />
                ) : newSource === 'word' ? (
                  <FileUp className="h-3.5 w-3.5" />
                ) : (
                  <Plus className="h-3.5 w-3.5" />
                )}
                Thêm vào ngân hàng đề
              </ActionButton>
            </div>
          </form>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
            {quiz.questions.map((q, idx) => (
              <div key={q.id} className="p-3.5 text-xs space-y-1">
                <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                  <span>
                    Câu {idx + 1} · {q.level} · Nguồn: {q.source}
                  </span>
                  <span className="font-mono">
                    {q.subject} · Khối {q.grade}
                  </span>
                </div>
                <div className="font-medium text-slate-900 dark:text-slate-100">
                  {q.prompt}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {quiz.activeStep === 2 && (
        <div
          className={`rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-4 text-xs`}
        >
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Thiết lập ma trận đề & trộn mã đề tự động
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1">
                Tên kỳ kiểm tra
              </label>
              <input
                type="text"
                value={quiz.examTitle}
                onChange={(e) => actions.updateFilter({ examTitle: e.target.value })}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1">
                Số mã đề trộn
              </label>
              <input
                type="number"
                min={1}
                max={8}
                value={quiz.examCodeCount}
                onChange={(e) =>
                  actions.updateFilter({ examCodeCount: Number(e.target.value) })
                }
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1">
                Thời lượng làm bài (phút)
              </label>
              <input
                type="number"
                min={5}
                max={60}
                value={quiz.durationMinutes}
                onChange={(e) =>
                  actions.updateFilter({ durationMinutes: Number(e.target.value) })
                }
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-mono"
              />
            </div>
          </div>

          <div className="rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                Phân bổ ma trận ({quiz.questions.length} câu hỏi hiện có)
              </div>
              <div className="text-slate-600 dark:text-slate-400">
                Nhận biết: 40% · Thông hiểu: 40% · Vận dụng: 20% · Sinh {quiz.examCodeCount}{' '}
                mã đề (MĐ-101 → MĐ-10{quiz.examCodeCount})
              </div>
            </div>
            <ActionButton variant="primary" onClick={() => actions.setStep(3)}>
              Chuyển sang Phòng thi →
            </ActionButton>
          </div>
        </div>
      )}

      {quiz.activeStep === 3 && (
        <div
          className={`rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-4`}
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Phòng thi: {quiz.examTitle}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                Thời gian: {quiz.durationMinutes} phút · {quiz.questions.length} câu ·{' '}
                {quiz.examRoomOpen ? 'Đang mở cho máy con làm bài' : 'Đang đóng'}
              </p>
            </div>
            <ActionButton
              variant={quiz.examRoomOpen ? 'danger' : 'primary'}
              onClick={() => actions.toggleExamRoom(!quiz.examRoomOpen)}
            >
              {quiz.examRoomOpen ? (
                <>
                  <Square className="h-3.5 w-3.5" />
                  Đóng phòng thi
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" />
                  Mở phòng thi tới máy con
                </>
              )}
            </ActionButton>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded p-3">
            Khi mở phòng thi, học sinh chuyển sang chế độ{' '}
            <span className="font-medium text-slate-900 dark:text-slate-100">
              Máy con (Học sinh)
            </span>{' '}
            có thể làm bài trắc nghiệm trực tiếp và nộp bài tự động về Bước 4.
          </p>
        </div>
      )}

      {quiz.activeStep === 4 && (
        <div
          className={`rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-4`}
        >
          <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Bảng chấm điểm & Đồng bộ về Sổ điểm Thông tư 27
            </h2>
          </div>

          <DataTable
            headers={[
              { label: 'Học sinh' },
              { label: 'Mã đề' },
              { label: 'Điểm số', align: 'right' },
              { label: 'Đồng bộ Sổ điểm', align: 'right' },
            ]}
          >
            {quiz.submissions.map((sub) => (
              <tr key={sub.id}>
                <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-slate-100">
                  {sub.studentName}
                </td>
                <td className="py-2.5 pr-4 font-mono text-slate-600 dark:text-slate-400">
                  {sub.examCode}
                </td>
                <td className="py-2.5 pr-4 text-right font-mono tabular-nums font-semibold">
                  {sub.score.toFixed(1)}/{sub.maxScore}
                </td>
                <td className="py-2.5 text-right">
                  {sub.pushedToGradebook ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Đã đẩy sang TT27
                    </span>
                  ) : (
                    <ActionButton
                      size="sm"
                      onClick={() => actions.pushSubmissionToGradebook(sub.id)}
                    >
                      <Send className="h-3 w-3" />
                      Đẩy về Sổ điểm
                    </ActionButton>
                  )}
                </td>
              </tr>
            ))}
          </DataTable>
        </div>
      )}
    </div>
  );
};

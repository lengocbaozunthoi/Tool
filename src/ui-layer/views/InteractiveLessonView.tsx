import React, { useState } from 'react';
import { Award, BarChart3, ChevronLeft, ChevronRight, Play, Plus, Square } from 'lucide-react';
import { useInteractiveLessonAdapter } from '../../domain-logic/modules/interactive-lesson/logic/lessonLogic';
import { ActionButton } from '../components/ActionButton';
import { useUiTheme } from '../themes/ThemeContext';

export const InteractiveLessonView: React.FC = () => {
  const { viewModel, actions } = useInteractiveLessonAdapter();
  const { cardPadding, sectionGap } = useUiTheme();

  const { lesson, activeSlide, totalAnswers } = viewModel;
  const [newTitle, setNewTitle] = useState('');
  const [newPrompt, setNewPrompt] = useState('');

  const handleAddSlide = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    actions.addQuickSlide(newTitle.trim(), newPrompt.trim());
    setNewTitle('');
    setNewPrompt('');
  };

  return (
    <div className={sectionGap}>
      <div
        className={`rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} flex flex-wrap items-center justify-between gap-4`}
      >
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div>
            <label className="block text-slate-500 dark:text-slate-400 mb-1">Lớp</label>
            <select
              value={lesson.gradeClass}
              onChange={(e) => actions.setMeta({ gradeClass: e.target.value })}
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
          <div>
            <label className="block text-slate-500 dark:text-slate-400 mb-1">Môn học</label>
            <input
              type="text"
              value={lesson.subject}
              onChange={(e) => actions.setMeta({ subject: e.target.value })}
              className="w-28 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block text-slate-500 dark:text-slate-400 mb-1">Tuần</label>
            <input
              type="number"
              min={1}
              max={35}
              value={lesson.week}
              onChange={(e) => actions.setMeta({ week: Number(e.target.value) })}
              className="w-20 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 font-mono"
            />
          </div>
          <div>
            <label className="block text-slate-500 dark:text-slate-400 mb-1">
              Tên bài trình chiếu
            </label>
            <input
              type="text"
              value={lesson.lessonTitle}
              onChange={(e) => actions.setMeta({ lessonTitle: e.target.value })}
              className="w-72 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
            />
          </div>
        </div>

        <ActionButton
          variant={lesson.isPresenting ? 'danger' : 'primary'}
          onClick={() => actions.togglePresent(!lesson.isPresenting)}
        >
          {lesson.isPresenting ? (
            <>
              <Square className="h-3.5 w-3.5" />
              Dừng chiếu đồng bộ
            </>
          ) : (
            <>
              <Play className="h-3.5 w-3.5" />
              Chiếu đồng bộ tới học sinh
            </>
          )}
        </ActionButton>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-5">
          <div
            className={`rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-4`}
          >
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span className="font-mono">
                Slide {lesson.activeSlideIndex + 1} / {lesson.slides.length}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={lesson.activeSlideIndex === 0}
                  onClick={() => actions.setSlideIndex(lesson.activeSlideIndex - 1)}
                  className="rounded border border-slate-200 dark:border-slate-700 p-1 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={lesson.activeSlideIndex >= lesson.slides.length - 1}
                  onClick={() => actions.setSlideIndex(lesson.activeSlideIndex + 1)}
                  className="rounded border border-slate-200 dark:border-slate-700 p-1 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            {activeSlide && (
              <div className="rounded-lg bg-slate-900 text-white p-6 space-y-4 border border-slate-800">
                <h2 className="text-lg font-semibold">{activeSlide.title}</h2>
                <p className="text-sm text-slate-300 leading-relaxed">
                  {activeSlide.content}
                </p>

                {activeSlide.question && (
                  <div className="mt-4 rounded-lg bg-slate-800/90 border border-slate-700 p-4 space-y-2.5">
                    <div className="text-xs font-medium text-blue-300">
                      Câu hỏi tương tác trên slide
                    </div>
                    <div className="text-sm font-medium">{activeSlide.question.prompt}</div>
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      {activeSlide.question.options.map((opt, idx) => (
                        <div
                          key={opt}
                          className={`rounded border px-3 py-1.5 text-xs ${
                            idx === activeSlide.question?.correctIndex
                              ? 'border-emerald-500/60 bg-emerald-950/60 text-emerald-200'
                              : 'border-slate-700 bg-slate-900/50 text-slate-200'
                          }`}
                        >
                          {String.fromCharCode(65 + idx)}. {opt}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <form
            onSubmit={handleAddSlide}
            className={`rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-3`}
          >
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Thêm slide mới kèm câu hỏi tương tác
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <input
                type="text"
                placeholder="Tiêu đề slide mới..."
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs"
              />
              <input
                type="text"
                placeholder="Câu hỏi gắn trên slide (tùy chọn)..."
                value={newPrompt}
                onChange={(e) => setNewPrompt(e.target.value)}
                className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs"
              />
            </div>
            <ActionButton type="submit">
              <Plus className="h-3.5 w-3.5" />
              Thêm slide vào bài giảng
            </ActionButton>
          </form>
        </div>

        <div className="lg:col-span-5 space-y-5">
          <div
            className={`rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-3`}
          >
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              Thống kê đáp án trực tiếp
            </h3>
            <div className="space-y-2.5 text-xs">
              {['A', 'B', 'C', 'D'].map((letter, idx) => {
                const count = lesson.answerCounts[idx] ?? 0;
                const pct = Math.round((count / totalAnswers) * 100);
                return (
                  <div key={letter} className="space-y-1">
                    <div className="flex justify-between font-mono tabular-nums">
                      <span>Phương án {letter}</span>
                      <span>
                        {count} lượt ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-blue-600 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div
            className={`rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-3`}
          >
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Award className="h-4 w-4 text-amber-600" />
              Vinh danh Top 3 tương tác nhanh
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {lesson.leaderboard.slice(0, 3).map((item, idx) => (
                <div
                  key={item.studentName}
                  className="py-2 flex items-center justify-between"
                >
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    Hạng {idx + 1}. {item.studentName}
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-blue-700 dark:text-blue-400">
                    {item.score} điểm
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div
            className={`rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-2`}
          >
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Cảm xúc phản hồi từ học sinh
            </h3>
            <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400 max-h-32 overflow-y-auto">
              {lesson.reactions.map((r, i) => (
                <div key={`${r.studentName}-${i}`} className="flex justify-between">
                  <span>
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {r.studentName}
                    </span>
                    : {r.type}
                  </span>
                  <span className="font-mono text-slate-400 tabular-nums">{r.at}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

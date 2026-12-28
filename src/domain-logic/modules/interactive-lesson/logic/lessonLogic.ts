import { useEffect, useState } from 'react';
import { eventBus } from '../../../../core/event-bus/EventBus';
import { useSqliteData } from '../../../../core/hooks/useCoreStore';
import { ModuleManifest } from '../../../../core/types';
import { UiModuleAdapter } from '../../../adapters/types';
import manifestJson from '../manifest.json';

export const interactiveLessonManifest = manifestJson as ModuleManifest;

export interface LessonSlide {
  id: string;
  order: number;
  title: string;
  content: string;
  question?: {
    prompt: string;
    options: string[];
    correctIndex: number;
  };
}

export interface InteractiveLessonState {
  isPresenting: boolean;
  gradeClass: string;
  subject: string;
  week: number;
  lessonTitle: string;
  activeSlideIndex: number;
  slides: LessonSlide[];
  answerCounts: number[];
  reactions: Array<{ studentName: string; type: string; at: string }>;
  leaderboard: Array<{ studentName: string; score: number }>;
}

const LESSON_KEY = 'dclab_interactive_lesson_v1';

const DEFAULT_LESSON: InteractiveLessonState = {
  isPresenting: false,
  gradeClass: '',
  subject: 'Tin học',
  week: 14,
  lessonTitle: 'Cấu trúc rẽ nhánh trong Scratch 3.0',
  activeSlideIndex: 0,
  slides: [
    {
      id: 'sl_1',
      order: 1,
      title: 'Khởi động: Khối lệnh điều kiện Nếu... thì...',
      content:
        'Trong cuộc sống và lập trình, máy tính cần kiểm tra điều kiện đúng/sai trước khi thực hiện hành động tiếp theo.',
      question: {
        prompt: 'Nhóm lệnh nào chứa khối "nếu ... thì ..." trong Scratch 3.0?',
        options: ['Chuyển động', 'Điều khiển', 'Hiển thị', 'Âm thanh'],
        correctIndex: 1,
      },
    },
    {
      id: 'sl_2',
      order: 2,
      title: 'Thực hành: Nhân vật chạm cạnh sân khấu thì bật lại',
      content:
        'Kết hợp khối điều kiện cùng khối cảm biến "đang chạm cạnh" để tạo chuyển động liên tục.',
      question: {
        prompt: 'Khối lệnh điều kiện rẽ nhánh đủ gồm những từ khóa nào?',
        options: ['Nếu - Thì', 'Nếu - Thì - Nếu không thì', 'Lặp lại mãi mãi', 'Đợi 1 giây'],
        correctIndex: 1,
      },
    },
  ],
  answerCounts: [0, 0, 0, 0],
  reactions: [],
  leaderboard: [],
};

class LessonDomainService {
  private state: InteractiveLessonState = DEFAULT_LESSON;
  private listeners: Set<() => void> = new Set();

  constructor() {
    try {
      const raw = window.localStorage.getItem(LESSON_KEY);
      if (raw) this.state = JSON.parse(raw) as InteractiveLessonState;
    } catch {
      // Dùng mặc định
    }
  }

  getState(): InteractiveLessonState {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private save(next: InteractiveLessonState): void {
    this.state = next;
    try {
      window.localStorage.setItem(LESSON_KEY, JSON.stringify(next));
    } catch {
      // Bỏ qua lỗi ghi
    }
    for (const l of this.listeners) l();
  }

  setMeta(
    patch: Partial<Pick<InteractiveLessonState, 'gradeClass' | 'subject' | 'week' | 'lessonTitle'>>
  ): void {
    this.save({ ...this.state, ...patch });
  }

  togglePresent(presenting: boolean): void {
    const next = { ...this.state, isPresenting: presenting };
    this.save(next);
    eventBus.emit({
      fromModule: 'interactive-lesson',
      channel: 'command',
      eventOrCommand: presenting ? 'LESSON_SLIDE_SYNC' : 'LESSON_STOPPED',
      targetMachineIds: ['*'],
      payload: {
        lessonTitle: next.lessonTitle,
        slideIndex: next.activeSlideIndex,
        slide: next.slides[next.activeSlideIndex],
      },
    });
  }

  setSlideIndex(index: number): void {
    const bounded = Math.max(0, Math.min(this.state.slides.length - 1, index));
    const next = { ...this.state, activeSlideIndex: bounded };
    this.save(next);
    if (next.isPresenting) {
      eventBus.emit({
        fromModule: 'interactive-lesson',
        channel: 'command',
        eventOrCommand: 'LESSON_SLIDE_SYNC',
        targetMachineIds: ['*'],
        payload: {
          lessonTitle: next.lessonTitle,
          slideIndex: bounded,
          slide: next.slides[bounded],
        },
      });
    }
  }

  addQuickSlide(title: string, questionPrompt: string): void {
    const newSlide: LessonSlide = {
      id: `sl_${Date.now().toString(36)}`,
      order: this.state.slides.length + 1,
      title,
      content: 'Nội dung slide được tạo từ lớp nghiệp vụ bài giảng tương tác.',
      question: questionPrompt
        ? {
            prompt: questionPrompt,
            options: ['Phương án A', 'Phương án B', 'Phương án C', 'Phương án D'],
            correctIndex: 0,
          }
        : undefined,
    };
    this.save({
      ...this.state,
      slides: [...this.state.slides, newSlide],
    });
  }

  submitStudentAnswer(studentName: string, optionIndex: number): void {
    const counts = [...this.state.answerCounts];
    counts[optionIndex] = (counts[optionIndex] ?? 0) + 1;
    const currentSlide = this.state.slides[this.state.activeSlideIndex];
    const isCorrect = currentSlide?.question?.correctIndex === optionIndex;

    const existingIdx = this.state.leaderboard.findIndex(
      (l) => l.studentName === studentName
    );
    const updatedBoard = [...this.state.leaderboard];
    if (existingIdx >= 0 && isCorrect) {
      updatedBoard[existingIdx] = {
        ...updatedBoard[existingIdx],
        score: updatedBoard[existingIdx].score + 10,
      };
    } else if (existingIdx < 0) {
      updatedBoard.push({ studentName, score: isCorrect ? 90 : 50 });
    }
    updatedBoard.sort((a, b) => b.score - a.score);

    this.save({
      ...this.state,
      answerCounts: counts,
      leaderboard: updatedBoard,
    });

    eventBus.emit({
      fromModule: 'client-agent',
      toModule: 'interactive-lesson',
      channel: 'event',
      eventOrCommand: 'STUDENT_SLIDE_ANSWER',
      payload: { studentName, optionIndex, isCorrect },
    });
  }

  sendStudentReaction(studentName: string, type: string): void {
    const time = new Date().toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
    });
    this.save({
      ...this.state,
      reactions: [{ studentName, type, at: time }, ...this.state.reactions].slice(0, 12),
    });
    eventBus.emit({
      fromModule: 'client-agent',
      toModule: 'interactive-lesson',
      channel: 'event',
      eventOrCommand: 'STUDENT_REACTION',
      payload: { studentName, type },
    });
  }
}

export const lessonDomainService = new LessonDomainService();

export function useInteractiveLessonAdapter() {
  const db = useSqliteData();
  const [lesson, setLesson] = useState<InteractiveLessonState>(() =>
    lessonDomainService.getState()
  );

  useEffect(() => {
    return lessonDomainService.subscribe(() => {
      setLesson({ ...lessonDomainService.getState() });
    });
  }, []);

  const viewModel = {
    classes: db.classes,
    lesson,
    activeSlide: lesson.slides[lesson.activeSlideIndex],
    totalAnswers: lesson.answerCounts.reduce((a, b) => a + b, 0) || 1,
  };

  const actions = {
    setMeta: (
      patch: Partial<Pick<InteractiveLessonState, 'gradeClass' | 'subject' | 'week' | 'lessonTitle'>>
    ) => lessonDomainService.setMeta(patch),
    togglePresent: (presenting: boolean) => lessonDomainService.togglePresent(presenting),
    setSlideIndex: (idx: number) => lessonDomainService.setSlideIndex(idx),
    addQuickSlide: (title: string, questionPrompt: string) =>
      lessonDomainService.addQuickSlide(title, questionPrompt),
  };

  return { viewModel, actions } satisfies UiModuleAdapter<typeof viewModel, typeof actions>;
}

import { useEffect, useState } from 'react';
import { eventBus } from '../../../../core/event-bus/EventBus';
import { useSqliteData } from '../../../../core/hooks/useCoreStore';
import { sqliteStorage } from '../../../../core/storage-sqlite/SqliteStorage';
import { LearningResultRow, ModuleManifest } from '../../../../core/types';
import { UiModuleAdapter } from '../../../adapters/types';
import manifestJson from '../manifest.json';

export const quizExamManifest = manifestJson as ModuleManifest;

export interface QuizQuestion {
  id: string;
  subject: string;
  grade: number;
  className: string;
  level: 'Nhận biết' | 'Thông hiểu' | 'Vận dụng';
  source: 'manual' | 'ai' | 'word' | 'quick_poll';
  prompt: string;
  options: string[];
  correctIndex: number;
}

export interface QuizState {
  activeStep: 1 | 2 | 3 | 4;
  subject: string;
  grade: number;
  className: string;
  examTitle: string;
  examCodeCount: number;
  durationMinutes: number;
  examRoomOpen: boolean;
  questions: QuizQuestion[];
  submissions: Array<{
    id: string;
    studentId: string;
    studentName: string;
    machineId: string;
    examCode: string;
    score: number;
    maxScore: number;
    pushedToGradebook: boolean;
  }>;
}

const QUIZ_STORAGE_KEY = 'dclab_quiz_exam_v1';

const DEFAULT_QUIZ: QuizState = {
  activeStep: 1,
  subject: 'Tin học',
  grade: 5,
  className: '',
  examTitle: 'Kiểm tra định kỳ Cuối Học kỳ I',
  examCodeCount: 4,
  durationMinutes: 20,
  examRoomOpen: false,
  questions: [
    {
      id: 'q_01',
      subject: 'Tin học',
      grade: 5,
      className: '',
      level: 'Nhận biết',
      source: 'manual',
      prompt: 'Tổ hợp phím nào dùng để sao chép tệp hoặc thư mục trên Windows?',
      options: ['Ctrl + X', 'Ctrl + C', 'Ctrl + V', 'Ctrl + Z'],
      correctIndex: 1,
    },
    {
      id: 'q_02',
      subject: 'Tin học',
      grade: 5,
      className: '',
      level: 'Thông hiểu',
      source: 'ai',
      prompt: 'Khi tạo mật khẩu an toàn cho tài khoản học tập, em nên làm gì?',
      options: [
        'Dùng ngày sinh của mình',
        'Kết hợp chữ hoa, chữ thường, số và ký tự đặc biệt',
        'Đặt 123456 cho dễ nhớ',
        'Chia sẻ cho bạn cùng bàn',
      ],
      correctIndex: 1,
    },
    {
      id: 'q_03',
      subject: 'Tin học',
      grade: 5,
      className: '',
      level: 'Vận dụng',
      source: 'word',
      prompt: 'Trong Scratch, muốn nhân vật lặp lại 10 lần bước đi, ta dùng khối nào?',
      options: ['Lặp lại 10', 'Liên tục', 'Đợi 1 giây', 'Ẩn nhân vật'],
      correctIndex: 0,
    },
  ],
  submissions: [],
};

class QuizDomainService {
  private state: QuizState = DEFAULT_QUIZ;
  private listeners: Set<() => void> = new Set();

  constructor() {
    try {
      const raw = window.localStorage.getItem(QUIZ_STORAGE_KEY);
      if (raw) this.state = JSON.parse(raw) as QuizState;
    } catch {
      // Dùng mặc định
    }
  }

  getState(): QuizState {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private save(next: QuizState): void {
    this.state = next;
    try {
      window.localStorage.setItem(QUIZ_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Bỏ qua lỗi ghi
    }
    for (const l of this.listeners) l();
  }

  setStep(step: 1 | 2 | 3 | 4): void {
    this.save({ ...this.state, activeStep: step });
  }

  updateFilter(
    patch: Partial<
      Pick<
        QuizState,
        'subject' | 'grade' | 'className' | 'examTitle' | 'examCodeCount' | 'durationMinutes'
      >
    >
  ): void {
    this.save({ ...this.state, ...patch });
  }

  addQuestion(q: Omit<QuizQuestion, 'id'>): void {
    const newQ: QuizQuestion = { ...q, id: `q_${Date.now().toString(36)}` };
    this.save({ ...this.state, questions: [newQ, ...this.state.questions] });
  }

  toggleExamRoom(open: boolean): void {
    this.save({ ...this.state, examRoomOpen: open });
    eventBus.emit({
      fromModule: 'quiz-exam',
      channel: 'command',
      eventOrCommand: open ? 'QUIZ_EXAM_STARTED' : 'QUIZ_EXAM_CLOSED',
      targetMachineIds: ['*'],
      payload: {
        examTitle: this.state.examTitle,
        durationMinutes: this.state.durationMinutes,
        questionCount: this.state.questions.length,
      },
    });
  }

  submitFromStudent(params: {
    studentId: string;
    studentName: string;
    classId: string;
    machineId: string;
    answers: number[];
  }): number {
    let correct = 0;
    this.state.questions.forEach((q, idx) => {
      if (params.answers[idx] === q.correctIndex) correct += 1;
    });
    const total = this.state.questions.length || 1;
    const score = Math.round((correct / total) * 10 * 10) / 10;

    const submission = {
      id: `sub_${Date.now().toString(36)}`,
      studentId: params.studentId,
      studentName: params.studentName,
      machineId: params.machineId,
      examCode: `MĐ-10${Math.floor(Math.random() * 4) + 1}`,
      score,
      maxScore: 10,
      pushedToGradebook: false,
    };

    this.save({
      ...this.state,
      submissions: [submission, ...this.state.submissions],
    });

    eventBus.emit({
      fromModule: 'client-agent',
      toModule: 'quiz-exam',
      channel: 'event',
      eventOrCommand: 'STUDENT_QUIZ_SUBMITTED',
      payload: { ...submission, classId: params.classId },
    });

    return score;
  }

  pushSubmissionToGradebook(submissionId: string, classId: string): void {
    const sub = this.state.submissions.find((s) => s.id === submissionId);
    if (!sub || sub.pushedToGradebook) return;

    const resultRow: LearningResultRow = {
      id: `res_${Date.now().toString(36)}`,
      studentId: sub.studentId,
      classId,
      machineId: sub.machineId,
      sourceModule: 'quiz-exam',
      activityTitle: `${this.state.examTitle} (${sub.examCode})`,
      score: sub.score,
      maxScore: sub.maxScore,
      durationSec: this.state.durationMinutes * 40,
      tt27Suggested: sub.score >= 8 ? 'T' : sub.score >= 5 ? 'H' : 'C',
      submittedAt: new Date().toISOString(),
    };

    sqliteStorage.insert('learning_results', resultRow);

    this.save({
      ...this.state,
      submissions: this.state.submissions.map((s) =>
        s.id === submissionId ? { ...s, pushedToGradebook: true } : s
      ),
    });

    eventBus.emit({
      fromModule: 'quiz-exam',
      toModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'LEARNING_RESULT_SUBMITTED',
      payload: resultRow,
    });
  }
}

export const quizDomainService = new QuizDomainService();

export function useQuizExamAdapter() {
  const db = useSqliteData();
  const [quiz, setQuiz] = useState<QuizState>(() => quizDomainService.getState());

  useEffect(() => {
    return quizDomainService.subscribe(() => {
      setQuiz({ ...quizDomainService.getState() });
    });
  }, []);

  const activeClassId =
    (quiz.className
      ? db.classes.find((c) => c.name.startsWith(quiz.className))?.id
      : undefined) ??
    db.classes[0]?.id ??
    '';

  const viewModel = {
    classes: db.classes,
    quiz,
    activeClassId,
  };

  const actions = {
    setStep: (step: 1 | 2 | 3 | 4) => quizDomainService.setStep(step),
    updateFilter: (
      patch: Partial<
        Pick<
          QuizState,
          'subject' | 'grade' | 'className' | 'examTitle' | 'examCodeCount' | 'durationMinutes'
        >
      >
    ) => quizDomainService.updateFilter(patch),
    addQuestion: (prompt: string, source: QuizQuestion['source']) => {
      quizDomainService.addQuestion({
        subject: quiz.subject,
        grade: quiz.grade,
        className: quiz.className,
        level: 'Thông hiểu',
        source,
        prompt,
        options: [
          'Đáp án đúng mẫu',
          'Phương án nhiễu 1',
          'Phương án nhiễu 2',
          'Phương án nhiễu 3',
        ],
        correctIndex: 0,
      });
    },
    toggleExamRoom: (open: boolean) => quizDomainService.toggleExamRoom(open),
    pushSubmissionToGradebook: (submissionId: string) =>
      quizDomainService.pushSubmissionToGradebook(submissionId, activeClassId),
  };

  return { viewModel, actions } satisfies UiModuleAdapter<typeof viewModel, typeof actions>;
}

export type SemesterCode = 'HK1' | 'HK2' | 'CN';
export type Tt27Rating = 'T' | 'H' | 'C';
export type StudentGender = 'Nam' | 'Nữ';
export type StudentStatus = 'active' | 'transferred' | 'inactive';
export type GradeColumnCategory = 'regular' | 'game_avg' | 'process' | 'midterm' | 'final';

export interface ActiveSessionContext {
  campusId: string;
  classId: string;
  sessionId: string;
  schoolYear: string;
}

export interface GradebookClassRow {
  id: string;
  campus_id: string;
  name: string;
  grade_level: number; // 1..5
  school_year: string;
  homeroom_teacher: string;
  subject_name: string; // Mặc định: 'Tin học'
  is_gradebook_locked: 0 | 1;
  updated_at: string;
}

export interface GradebookStudentRow {
  id: string;
  class_id: string;
  order_index: number;
  student_code: string;
  full_name: string;
  date_of_birth: string; // DD/MM/YYYY hoặc YYYY-MM-DD
  gender: StudentGender;
  status: StudentStatus;
  note_tt27: string;
  updated_at: string;
}

export interface GradeColumnRow {
  id: string;
  class_id: string;
  semester: SemesterCode;
  category: GradeColumnCategory;
  title: string;
  weight: number;
  is_auto_synced: 0 | 1;
  created_at: string;
}

export interface GradeEntryRow {
  id: string;
  column_id: string;
  student_id: string;
  score: number | null; // 0..10 hoặc null nếu chưa nhập
  rating_tt27: Tt27Rating;
  comment_text: string;
  is_manual_override: 0 | 1;
  updated_by: string;
  updated_at: string;
}

export interface Tt27ReportCardRow {
  id: string;
  class_id: string;
  student_id: string;
  semester: SemesterCode;
  avg_regular: number | null;
  avg_game: number | null;
  avg_process: number | null;
  exam_score: number | null;
  final_rating_tt27: Tt27Rating;
  teacher_comment: string;
  is_finalized: 0 | 1;
  updated_at: string;
}

export interface GradebookLearningResultRow {
  id: string;
  class_id: string;
  student_id: string;
  source_module: 'activities-hub' | 'quiz-exam' | 'interactive-lesson' | string;
  source_type: 'game' | 'exam' | 'practice' | string;
  source_id: string;
  title: string;
  session_id: string;
  semester: SemesterCode;
  raw_score: number;
  max_raw_score: number;
  normalized_score: number; // Đã quy đổi về thang 10 (<= 10)
  accuracy_pct: number;
  streak_max?: number;
  duration_sec: number;
  is_official_exam?: boolean;
  submitted_at: string;
  synced_to_gradebook: 0 | 1;
}

export type GameAggregationMode =
  | 'average'
  | 'highest'
  | 'latest_session'
  | 'drop_lowest_if_ge3';

export interface ProcessWeights {
  practice: number; // Mặc định 0.50 (Thực hành / Sản phẩm)
  participation: number; // Mặc định 0.30 (Tham gia / Nhóm)
  attendance: number; // Mặc định 0.20 (Chuyên cần / Ý thức)
}

export interface Tt27Thresholds {
  goodMin: number; // Mặc định >= 8.5 -> 'T'
  completeMin: number; // Mặc định >= 5.0 -> 'H' (< 5.0 -> 'C')
}

export interface GradebookCalculationConfig {
  gameAggregationMode: GameAggregationMode;
  processWeights: ProcessWeights;
  tt27Thresholds: Tt27Thresholds;
}

export interface GradebookDatabaseState {
  classes: GradebookClassRow[];
  students: GradebookStudentRow[];
  grade_columns: GradeColumnRow[];
  grade_entries: GradeEntryRow[];
  tt27_report_cards: Tt27ReportCardRow[];
  learning_results: GradebookLearningResultRow[];
  config: GradebookCalculationConfig;
  activeSession: ActiveSessionContext;
}

export interface ActivityScoreSubmittedPayload {
  classId: string;
  sessionId?: string;
  sourceId: string;
  title?: string;
  semester?: SemesterCode;
  maxRawScore?: number;
  items: Array<{
    studentId: string;
    machineId?: string;
    rawScore: number;
    maxRawScore?: number;
    accuracyPct: number;
    streakMax?: number;
    durationSec: number;
  }>;
}

export interface ExamResultSubmittedPayload {
  classId: string;
  sessionId?: string;
  sourceId: string;
  title?: string;
  semester?: SemesterCode;
  isOfficial?: boolean;
  items: Array<{
    studentId: string;
    machineId?: string;
    score: number;
    maxScore?: number;
    accuracyPct?: number;
    durationSec: number;
    isOfficial?: boolean;
  }>;
}

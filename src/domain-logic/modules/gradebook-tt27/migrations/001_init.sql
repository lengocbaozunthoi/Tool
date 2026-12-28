-- =============================================================================
-- Migration 001: Khởi tạo lược đồ SQLite cục bộ (lab_system.db) cho gradebook-tt27
-- Tuân thủ Thông tư 27/2020/TT-BGDĐT & kiến trúc Modular độc lập
-- =============================================================================

PRAGMA foreign_keys = ON;

-- 1. Bảng classes: Lớp học gắn với phân hiệu (campuses)
CREATE TABLE IF NOT EXISTS classes (
  id TEXT PRIMARY KEY,
  campus_id TEXT NOT NULL,
  name TEXT NOT NULL,
  grade_level INTEGER NOT NULL CHECK (grade_level BETWEEN 1 AND 5),
  school_year TEXT NOT NULL,
  homeroom_teacher TEXT NOT NULL DEFAULT '',
  subject_name TEXT NOT NULL DEFAULT 'Tin học',
  is_gradebook_locked INTEGER NOT NULL DEFAULT 0 CHECK (is_gradebook_locked IN (0, 1)),
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_gb_classes_campus_year
  ON classes(campus_id, school_year, grade_level);

-- 2. Bảng students: Danh sách học sinh theo lớp
CREATE TABLE IF NOT EXISTS students (
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL,
  order_index INTEGER NOT NULL DEFAULT 1,
  student_code TEXT NOT NULL,
  full_name TEXT NOT NULL,
  date_of_birth TEXT NOT NULL DEFAULT '',
  gender TEXT NOT NULL DEFAULT 'Nam' CHECK (gender IN ('Nam', 'Nữ')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'transferred', 'inactive')),
  note_tt27 TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_gb_students_class_order
  ON students(class_id, order_index);

-- 3. Bảng grade_columns: Cột điểm theo lớp & học kỳ
CREATE TABLE IF NOT EXISTS grade_columns (
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL,
  semester TEXT NOT NULL CHECK (semester IN ('HK1', 'HK2', 'CN')),
  category TEXT NOT NULL CHECK (category IN ('regular', 'game_avg', 'process', 'midterm', 'final')),
  title TEXT NOT NULL,
  weight REAL NOT NULL DEFAULT 1.0,
  is_auto_synced INTEGER NOT NULL DEFAULT 0 CHECK (is_auto_synced IN (0, 1)),
  created_at TEXT NOT NULL,
  FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_gb_columns_class_sem
  ON grade_columns(class_id, semester, category);

-- 4. Bảng grade_entries: Giá trị từng ô điểm / mức đạt của học sinh
CREATE TABLE IF NOT EXISTS grade_entries (
  id TEXT PRIMARY KEY,
  column_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  score REAL CHECK (score IS NULL OR (score >= 0 AND score <= 10)),
  rating_tt27 TEXT NOT NULL DEFAULT 'H' CHECK (rating_tt27 IN ('T', 'H', 'C')),
  comment_text TEXT NOT NULL DEFAULT '',
  is_manual_override INTEGER NOT NULL DEFAULT 0 CHECK (is_manual_override IN (0, 1)),
  updated_by TEXT NOT NULL DEFAULT 'system',
  updated_at TEXT NOT NULL,
  UNIQUE(column_id, student_id),
  FOREIGN KEY (column_id) REFERENCES grade_columns(id) ON DELETE CASCADE,
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_gb_entries_student
  ON grade_entries(student_id, column_id);

-- 5. Bảng tt27_report_cards: Hồ sơ học bạ tổng hợp Thông tư 27
CREATE TABLE IF NOT EXISTS tt27_report_cards (
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  semester TEXT NOT NULL CHECK (semester IN ('HK1', 'HK2', 'CN')),
  avg_regular REAL,
  avg_game REAL,
  avg_process REAL,
  exam_score REAL,
  final_rating_tt27 TEXT NOT NULL DEFAULT 'H' CHECK (final_rating_tt27 IN ('T', 'H', 'C')),
  teacher_comment TEXT NOT NULL DEFAULT '',
  is_finalized INTEGER NOT NULL DEFAULT 0 CHECK (is_finalized IN (0, 1)),
  updated_at TEXT NOT NULL,
  UNIQUE(class_id, student_id, semester),
  FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE,
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_gb_report_cards_lookup
  ON tt27_report_cards(class_id, semester, student_id);

-- 6. Bảng learning_results: Kết quả tự động đồng bộ từ activities-hub & quiz-exam
CREATE TABLE IF NOT EXISTS learning_results (
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  source_module TEXT NOT NULL,
  source_type TEXT NOT NULL DEFAULT 'game',
  source_id TEXT NOT NULL,
  raw_score REAL NOT NULL DEFAULT 0,
  normalized_score REAL NOT NULL DEFAULT 0 CHECK (normalized_score >= 0 AND normalized_score <= 10),
  accuracy_pct REAL NOT NULL DEFAULT 0,
  duration_sec INTEGER NOT NULL DEFAULT 0,
  session_id TEXT NOT NULL DEFAULT '',
  submitted_at TEXT NOT NULL,
  synced_to_gradebook INTEGER NOT NULL DEFAULT 0 CHECK (synced_to_gradebook IN (0, 1)),
  FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE,
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_gb_learning_results_student_src
  ON learning_results(class_id, student_id, source_module, submitted_at);

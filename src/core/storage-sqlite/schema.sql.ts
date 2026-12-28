export const SQLITE_CORE_DDL = `-- LapManager Modular — Lược đồ cơ sở dữ liệu giao tiếp chuẩn SQLite
-- Phiên bản Schema: 1.0.0

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS campuses (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  address TEXT DEFAULT '',
  machine_prefix TEXT NOT NULL,
  isolated INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS machines (
  id TEXT PRIMARY KEY,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  ip_address TEXT NOT NULL,
  mac_address TEXT NOT NULL,
  seat_count INTEGER NOT NULL DEFAULT 2 CHECK (seat_count BETWEEN 1 AND 5),
  power_state TEXT NOT NULL DEFAULT 'online',
  control_state TEXT NOT NULL DEFAULT 'normal',
  internet_blocked INTEGER NOT NULL DEFAULT 0,
  muted INTEGER NOT NULL DEFAULT 0,
  active_app TEXT DEFAULT 'Màn hình nền',
  cpu_usage INTEGER DEFAULT 12,
  ram_usage INTEGER DEFAULT 38,
  network_ok INTEGER NOT NULL DEFAULT 1,
  last_heartbeat TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS classes (
  id TEXT PRIMARY KEY,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  grade INTEGER NOT NULL,
  academic_year TEXT NOT NULL,
  homeroom_teacher TEXT NOT NULL,
  is_active_session INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS students (
  id TEXT PRIMARY KEY,
  student_code TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
  tt27_level TEXT NOT NULL DEFAULT 'H' CHECK (tt27_level IN ('T', 'H', 'C')),
  average_score REAL NOT NULL DEFAULT 0,
  teacher_comment TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS seat_assignments (
  id TEXT PRIMARY KEY,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  machine_id TEXT NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
  seat_number INTEGER NOT NULL CHECK (seat_number BETWEEN 1 AND 5),
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  assigned_by TEXT NOT NULL DEFAULT 'teacher',
  updated_at TEXT NOT NULL,
  UNIQUE (class_id, machine_id, seat_number)
);

CREATE TABLE IF NOT EXISTS learning_results (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  machine_id TEXT NOT NULL,
  source_module TEXT NOT NULL,
  activity_title TEXT NOT NULL,
  score REAL NOT NULL,
  max_score REAL NOT NULL,
  duration_sec INTEGER NOT NULL DEFAULT 0,
  tt27_suggested TEXT NOT NULL CHECK (tt27_suggested IN ('T', 'H', 'C')),
  submitted_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS file_transfer_jobs (
  id TEXT PRIMARY KEY,
  direction TEXT NOT NULL CHECK (direction IN ('send', 'collect')),
  job_name TEXT NOT NULL,
  source_path TEXT NOT NULL,
  target_path TEXT NOT NULL,
  target_machine_ids TEXT NOT NULL, -- JSON array
  include_subfolders INTEGER NOT NULL DEFAULT 1,
  open_immediately INTEGER NOT NULL DEFAULT 0,
  extract_zip INTEGER NOT NULL DEFAULT 1,
  clear_old_files INTEGER NOT NULL DEFAULT 0,
  academic_year TEXT NOT NULL,
  semester TEXT NOT NULL,
  class_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'completed',
  processed_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS help_requests (
  id TEXT PRIMARY KEY,
  machine_id TEXT NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
  machine_code TEXT NOT NULL,
  student_id TEXT NOT NULL,
  student_name TEXT NOT NULL,
  class_id TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'resolved')),
  created_at TEXT NOT NULL,
  resolved_at TEXT
);

CREATE TABLE IF NOT EXISTS module_audit_logs (
  id TEXT PRIMARY KEY,
  module_id TEXT NOT NULL,
  action TEXT NOT NULL,
  actor TEXT NOT NULL,
  detail TEXT NOT NULL,
  snapshot_id TEXT,
  created_at TEXT NOT NULL
);`;

-- =============================================================================
-- Migration 001: Lược đồ lưu trữ độc lập cho Module Sơ đồ phòng máy (seating-map)
-- Tương thích SQLite cục bộ (lab_system.db) & Versions Snapshot / Rollback
-- =============================================================================

PRAGMA foreign_keys = ON;

-- 1. Cấu hình phòng máy & hồ sơ máy trạm (tên máy lấy từ tài khoản máy học sinh)
CREATE TABLE IF NOT EXISTS seating_machine_profiles (
  machine_id TEXT PRIMARY KEY,
  campus_id TEXT NOT NULL,
  machine_code TEXT NOT NULL,
  account_name TEXT NOT NULL,
  display_name TEXT NOT NULL,
  ip_address TEXT NOT NULL DEFAULT '',
  connection_type TEXT NOT NULL DEFAULT 'LAN' CHECK (connection_type IN ('LAN', 'Wi-Fi', 'Routed')),
  connection_status TEXT NOT NULL DEFAULT 'connected' CHECK (connection_status IN ('connected', 'disconnected')),
  seat_count INTEGER NOT NULL DEFAULT 1 CHECK (seat_count BETWEEN 1 AND 5),
  grid_row INTEGER NOT NULL DEFAULT 0,
  grid_col INTEGER NOT NULL DEFAULT 0,
  is_locked INTEGER NOT NULL DEFAULT 0 CHECK (is_locked IN (0, 1)),
  lock_message TEXT NOT NULL DEFAULT '',
  exclude_non_contest INTEGER NOT NULL DEFAULT 0 CHECK (exclude_non_contest IN (0, 1)),
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_seating_machines_campus
  ON seating_machine_profiles(campus_id, machine_code);

-- 2. Ánh xạ chỗ ngồi theo Phân hiệu + Lớp + Buổi học + Máy + Số ghế (1..5)
CREATE TABLE IF NOT EXISTS seating_assignments (
  id TEXT PRIMARY KEY,
  campus_id TEXT NOT NULL,
  class_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  machine_id TEXT NOT NULL,
  seat_index INTEGER NOT NULL CHECK (seat_index BETWEEN 1 AND 5),
  student_id TEXT NOT NULL,
  assignment_source TEXT NOT NULL CHECK (assignment_source IN ('drag-drop', 'random', 'self-select')),
  status TEXT NOT NULL DEFAULT 'assigned' CHECK (status IN ('assigned', 'pending_confirm')),
  updated_at TEXT NOT NULL,
  UNIQUE(campus_id, class_id, machine_id, seat_index),
  UNIQUE(campus_id, class_id, student_id),
  FOREIGN KEY (machine_id) REFERENCES seating_machine_profiles(machine_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_seating_assignments_session
  ON seating_assignments(campus_id, class_id, session_id);

-- 3. Nhật ký điểm danh từ sơ đồ chỗ ngồi (đồng bộ sang gradebook-tt27 qua attendance.updated)
CREATE TABLE IF NOT EXISTS seating_attendance_logs (
  id TEXT PRIMARY KEY,
  campus_id TEXT NOT NULL,
  class_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  machine_id TEXT,
  seat_index INTEGER CHECK (seat_index BETWEEN 1 AND 5),
  attendance_status TEXT NOT NULL CHECK (attendance_status IN ('present', 'absent', 'late')),
  marked_at TEXT NOT NULL,
  UNIQUE(campus_id, class_id, session_id, student_id)
);

-- 4. Bảng tin thông báo & tệp gửi xuống máy con
CREATE TABLE IF NOT EXISTS seating_client_deliveries (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  machine_id TEXT NOT NULL,
  delivery_type TEXT NOT NULL CHECK (delivery_type IN ('notice', 'file')),
  title_or_filename TEXT NOT NULL,
  size_label TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

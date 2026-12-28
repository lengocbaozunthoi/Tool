CREATE INDEX IF NOT EXISTS idx_machines_campus ON machines(campus_id);
CREATE INDEX IF NOT EXISTS idx_seats_class_machine ON seat_assignments(class_id, machine_id);

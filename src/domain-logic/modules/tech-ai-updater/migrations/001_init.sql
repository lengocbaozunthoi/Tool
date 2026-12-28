CREATE INDEX IF NOT EXISTS idx_audit_module ON module_audit_logs(module_id, created_at DESC);

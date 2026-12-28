CREATE INDEX IF NOT EXISTS idx_help_requests_status ON help_requests(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_machines_power ON machines(power_state);

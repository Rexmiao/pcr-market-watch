-- Raw ICE/FRED observations remain private; public APIs expose summary fields only.
CREATE TABLE hy_credit_snapshots (
  capture_id TEXT PRIMARY KEY NOT NULL,
  query_date TEXT NOT NULL,
  captured_at TEXT NOT NULL,
  source_date TEXT NOT NULL,
  mode TEXT NOT NULL,
  payload_json TEXT NOT NULL
);
CREATE INDEX hy_credit_snapshots_date ON hy_credit_snapshots(query_date,captured_at);
CREATE TABLE hy_credit_runs (
  run_id TEXT PRIMARY KEY NOT NULL,
  query_date TEXT NOT NULL,
  mode TEXT NOT NULL,
  status TEXT NOT NULL,
  started_at TEXT NOT NULL,
  completed_at TEXT NOT NULL,
  payload_json TEXT NOT NULL
);
CREATE TABLE hy_credit_state (
  id TEXT PRIMARY KEY NOT NULL,
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

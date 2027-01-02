// Batch 8 experience layer schema: custom dashboard layouts, quick capture inbox,
// command history, export history, encrypted backup metadata, schedule and restore log.

export const EXPERIENCE_BATCH8_TABLE_NAMES = [
  'dashboard_layouts',
  'quick_captures',
  'command_history',
  'export_history',
  'backup_records',
  'backup_schedule',
  'restore_history'
]

export const EXPERIENCE_BATCH8_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS dashboard_layouts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    layout TEXT NOT NULL DEFAULT '{"widgets":[]}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS quick_captures (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    capture_type TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT '',
    related_goal_id INTEGER,
    status TEXT NOT NULL DEFAULT 'inbox' CHECK (status IN ('inbox','processed','archived')),
    linked_module TEXT NOT NULL DEFAULT '',
    linked_record_id INTEGER,
    payload TEXT NOT NULL DEFAULT '{}',
    captured_at TEXT NOT NULL,
    processed_at TEXT,
    idempotency_key TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS command_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    command_id TEXT NOT NULL,
    label TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'action',
    payload TEXT NOT NULL DEFAULT '{}',
    executed_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS export_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    format TEXT NOT NULL,
    modules TEXT NOT NULL DEFAULT '[]',
    date_from TEXT,
    date_to TEXT,
    file_path TEXT NOT NULL DEFAULT '',
    file_size INTEGER NOT NULL DEFAULT 0,
    mime_type TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'ready' CHECK (status IN ('ready','failed','deleted')),
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS backup_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    filename TEXT NOT NULL,
    file_path TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    format_version INTEGER NOT NULL DEFAULT 2,
    schema_version INTEGER NOT NULL DEFAULT 0,
    algorithm TEXT NOT NULL DEFAULT '',
    kdf TEXT NOT NULL DEFAULT '',
    security TEXT NOT NULL DEFAULT '{}',
    size_bytes INTEGER NOT NULL DEFAULT 0,
    checksum TEXT NOT NULL DEFAULT '',
    modules TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    verified_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS backup_schedule (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    frequency TEXT NOT NULL DEFAULT 'manual' CHECK (frequency IN ('manual','daily','weekly','monthly')),
    enabled INTEGER NOT NULL DEFAULT 0,
    retention_count INTEGER NOT NULL DEFAULT 5 CHECK (retention_count >= 1),
    last_backup_at TEXT,
    next_backup_at TEXT,
    last_status TEXT NOT NULL DEFAULT '',
    last_error TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS restore_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    backup_id INTEGER,
    filename TEXT NOT NULL DEFAULT '',
    scope TEXT NOT NULL DEFAULT 'all',
    safety_backup TEXT NOT NULL DEFAULT '',
    restored TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed','failed')),
    created_at TEXT NOT NULL
  )`
]

export const EXPERIENCE_BATCH8_INDEX_STATEMENTS = [
  `CREATE INDEX IF NOT EXISTS idx_dashboard_layouts_updated ON dashboard_layouts(updated_at)`,
  `CREATE INDEX IF NOT EXISTS idx_quick_captures_status ON quick_captures(status, captured_at)`,
  `CREATE INDEX IF NOT EXISTS idx_quick_captures_type ON quick_captures(capture_type)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_quick_captures_idempotency
    ON quick_captures(idempotency_key)
    WHERE idempotency_key IS NOT NULL AND idempotency_key <> ''`,
  `CREATE INDEX IF NOT EXISTS idx_command_history_executed ON command_history(executed_at)`,
  `CREATE INDEX IF NOT EXISTS idx_export_history_created ON export_history(created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_backup_records_created ON backup_records(created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_restore_history_created ON restore_history(created_at)`
]

import { execute, query, run } from 'src/database/connection'
import { INDEX_STATEMENTS, SCHEMA_STATEMENTS, SCHEMA_VERSION } from 'src/database/schema/schema'
import {
  BUDGET_INDEX_STATEMENTS,
  BUDGET_SCHEMA_STATEMENTS,
  INTEGRATION_SEED_STATEMENTS
} from 'src/database/schema/budgetSchema'

// Each migration is applied once, in order, and the version is stored in PRAGMA user_version.
export const migrations = [
  {
    version: 1,
    name: 'initial_schema',
    statements: [...SCHEMA_STATEMENTS, ...INDEX_STATEMENTS]
  },
  {
    version: 2,
    name: 'cycle_tracking',
    statements: [
      `CREATE TABLE IF NOT EXISTS cycle_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        log_date TEXT NOT NULL UNIQUE,
        flow TEXT NOT NULL DEFAULT 'none' CHECK (flow IN ('none','light','medium','heavy')),
        symptoms TEXT NOT NULL DEFAULT '[]',
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_cycle_logs_date ON cycle_logs(log_date)`
    ]
  },
  {
    version: 3,
    name: 'step_tracking',
    statements: [
      `CREATE TABLE IF NOT EXISTS step_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        log_date TEXT NOT NULL UNIQUE,
        steps INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_step_logs_date ON step_logs(log_date)`
    ],
    async run() {
      // Fresh installs get the column from the schema. Older installs add it here.
      const columns = await query('PRAGMA table_info("wellness_logs")')
      if (!columns.some(column => column.name === 'steps_goal')) {
        await execute('ALTER TABLE wellness_logs ADD COLUMN steps_goal INTEGER NOT NULL DEFAULT 8000')
      }
    }
  },
  {
    version: 4,
    name: 'budget_intelligence',
    statements: [...BUDGET_SCHEMA_STATEMENTS, ...BUDGET_INDEX_STATEMENTS],
    async run() {
      for (const item of INTEGRATION_SEED_STATEMENTS) {
        await run(item.statement, item.values)
      }
    }
  },
  {
    version: 5,
    name: 'productivity_center',
    statements: [
      `CREATE TABLE IF NOT EXISTS focus_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
        session_type TEXT NOT NULL DEFAULT 'focus' CHECK (session_type IN ('focus','short_break','long_break')),
        planned_duration_seconds INTEGER NOT NULL DEFAULT 1500,
        actual_duration_seconds INTEGER NOT NULL DEFAULT 0,
        accumulated_seconds INTEGER NOT NULL DEFAULT 0,
        remaining_seconds INTEGER NOT NULL DEFAULT 0,
        started_at TEXT,
        target_end_at TEXT,
        paused_at TEXT,
        ended_at TEXT,
        status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running','paused','completed','interrupted','cancelled')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS kanban_columns (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        position INTEGER NOT NULL DEFAULT 0,
        color TEXT NOT NULL DEFAULT '#C9E1FA',
        tone TEXT NOT NULL DEFAULT 'sky',
        is_default INTEGER NOT NULL DEFAULT 0,
        is_archived INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS kanban_task_positions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        column_id INTEGER NOT NULL REFERENCES kanban_columns(id) ON DELETE CASCADE,
        position INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(task_id)
      )`,
      `CREATE TABLE IF NOT EXISTS task_time_blocks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        start_at TEXT NOT NULL,
        end_at TEXT NOT NULL,
        timezone TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','in_progress','completed','skipped','cancelled')),
        color TEXT NOT NULL DEFAULT '#C9E1FA',
        recurrence_rule TEXT NOT NULL DEFAULT 'none',
        actual_duration_seconds INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_focus_sessions_task ON focus_sessions(task_id, status)`,
      `CREATE INDEX IF NOT EXISTS idx_focus_sessions_started ON focus_sessions(started_at)`,
      `CREATE INDEX IF NOT EXISTS idx_focus_sessions_status ON focus_sessions(status)`,
      `CREATE INDEX IF NOT EXISTS idx_kanban_positions_column ON kanban_task_positions(column_id, position)`,
      `CREATE INDEX IF NOT EXISTS idx_kanban_positions_task ON kanban_task_positions(task_id)`,
      `CREATE INDEX IF NOT EXISTS idx_time_blocks_start ON task_time_blocks(start_at)`,
      `CREATE INDEX IF NOT EXISTS idx_time_blocks_end ON task_time_blocks(end_at)`,
      `CREATE INDEX IF NOT EXISTS idx_time_blocks_task ON task_time_blocks(task_id)`
    ],
    async run() {
      // Add urgency/importance columns to existing tasks table if missing.
      const taskCols = await query('PRAGMA table_info(tasks)')
      const colNames = taskCols.map(c => c.name)
      if (!colNames.includes('is_urgent')) {
        await execute('ALTER TABLE tasks ADD COLUMN is_urgent INTEGER NOT NULL DEFAULT 0')
      }
      if (!colNames.includes('is_important')) {
        await execute('ALTER TABLE tasks ADD COLUMN is_important INTEGER NOT NULL DEFAULT 0')
      }
      // Seed default kanban columns if none exist.
      const existing = await query('SELECT COUNT(*) AS c FROM kanban_columns')
      if (Number(existing[0]?.c ?? 0) === 0) {
        const now = new Date().toISOString()
        await run('INSERT INTO kanban_columns (name, position, color, tone, is_default, created_at, updated_at) VALUES (?,?,?,?,?,?,?)', ['Backlog', 0, '#F5C9D9', 'rose', 1, now, now])
        await run('INSERT INTO kanban_columns (name, position, color, tone, is_default, created_at, updated_at) VALUES (?,?,?,?,?,?,?)', ['To Do', 1, '#FFF8EF', 'butter', 0, now, now])
        await run('INSERT INTO kanban_columns (name, position, color, tone, is_default, created_at, updated_at) VALUES (?,?,?,?,?,?,?)', ['In Progress', 2, '#C9E1FA', 'sky', 0, now, now])
        await run('INSERT INTO kanban_columns (name, position, color, tone, is_default, created_at, updated_at) VALUES (?,?,?,?,?,?,?)', ['Review', 3, '#DCD2FF', 'lavender', 0, now, now])
        await run('INSERT INTO kanban_columns (name, position, color, tone, is_default, created_at, updated_at) VALUES (?,?,?,?,?,?,?)', ['Completed', 4, '#A97862', 'peach', 0, now, now])
      }
    }
  }
]

export async function getSchemaVersion() {
  try {
    const rows = await query('PRAGMA user_version')
    const row = rows[0] || {}
    return Number(row.user_version ?? 0)
  } catch {
    return 0
  }
}

export async function runMigrations() {
  let current = await getSchemaVersion()
  const applied = []

  for (const migration of [...migrations].sort((a, b) => a.version - b.version)) {
    if (migration.version <= current) continue
    for (const statement of migration.statements) {
      await execute(statement)
    }
    if (typeof migration.run === 'function') await migration.run()
    await execute(`PRAGMA user_version = ${migration.version}`)
    current = migration.version
    applied.push(migration.version)
  }

  return { from: current, version: current, applied, target: 5 }
}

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

  return { from: current, version: current, applied, target: SCHEMA_VERSION }
}
